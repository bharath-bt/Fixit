import { STATUS_META, isApprovedVerifiedTechnician } from '../utils/lifecycle';
import { DEVICE_SLUGS, formatINR, type PricingRuleInput } from '../utils/pricing';
import {
  assignApprovedTechnicianAdmin,
  deleteSparePartAdmin,
  listAllBookingsAdmin,
  listAllTechApplicationsAdmin,
  listAllUsersAdmin,
  listAllWarrantiesAdmin,
  listCredentials,
  loadPricingRulesCatalog,
  loadSparePartsCatalog,
  loadTechniciansCatalog,
  resolveDisputeAdmin,
  resolveWarrantyClaimAdmin,
  reviewCredentialAdmin,
  reviewTechApplicationAdmin,
  savePricingRuleAdmin,
  saveSparePartRecord,
  saveTechnicianAdmin,
  seedSampleCatalogAdmin,
  seedSampleSparePartsAdmin,
  updateUserRoleAdmin,
  type BookingRecord,
  type TechnicianApplicationRecord,
  type TechnicianRecord,
  type UserProfileRecord,
  type UserRole,
  type VerificationStatus,
  type WarrantyRecord,
} from '../services/db';
import { formatUserFacingError } from '../services/firestoreErrors';
import {
  actionBtn,
  badge,
  banner,
  el,
  emptyState,
  isSafeImageDataUrl,
  kvRow,
  labeledInput,
  labeledSelect,
  loadingState,
  showModal,
} from '../ui/dom';
import { formatTimestamp, openTrackingModal } from '../ui/trackingModal';
import { openLogisticsModal } from '../ui/logisticsModal';
import { renderNotificationsPanel } from '../ui/notificationsBar';
import {
  WARRANTY_STATUS_META,
  daysRemaining,
  getEffectiveWarrantyStatus,
  type WarrantyStatus,
} from '../utils/logistics';

import {
  PART_AVAILABILITIES,
  PART_AVAILABILITY_META,
  PART_CLASSIFICATIONS,
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  deriveProvenanceStatus,
  type PartAvailability,
  type PartCatalogItem,
  type PartClassification,
} from '../utils/parts';

type AdminTab = 'verification' | 'bookings' | 'warranties' | 'parts' | 'pricing' | 'technicians' | 'users' | 'notifications';
type BookingFilter = 'all' | 'unassigned' | 'active' | 'attention' | 'disputed' | 'completed';
type WarrantyFilter = 'all' | 'claimed' | 'active' | 'resolved';

let currentTab: AdminTab = 'verification';
let bookingFilter: BookingFilter = 'all';
let warrantyFilter: WarrantyFilter = 'all';

async function sha256FileHex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function renderAdminConsole(ctx: {
  container: HTMLElement;
  userProfile: UserProfileRecord;
  onNavigate?: (hash: string) => void;
}): void {
  const { container, userProfile } = ctx;
  container.textContent = '';

  const head = el('div', '', container, 'page-head');
  const titleWrap = el('div', '', head);
  el('h2', 'Administration console', titleWrap);
  el(
    'p',
    'Verify technician credentials, assign approved technicians, monitor repair lifecycles, resolve disputes, and manage pricing rules.',
    titleWrap,
    'muted',
  );

  if (userProfile.role !== 'admin') {
    banner(container, 'Access restricted. Administrator privileges are required.', 'error');
    return;
  }

  const seedMsg = el('div', '', container);
  const actions = el('div', '', head, 'head-actions');
  if (ctx.onNavigate) {
    actionBtn('Parts catalogue', () => ctx.onNavigate?.('parts'), actions);
    actionBtn('Demo mode', () => ctx.onNavigate?.('demo'), actions);
  }
  actionBtn(
    'Seed sample catalog',
    async () => {
      seedMsg.textContent = '';
      try {
        const res = await seedSampleCatalogAdmin();
        banner(
          seedMsg,
          `Seeded ${res.rulesSeeded} sample pricing rules and ${res.techsSeeded} sample technicians into Firestore (marked unverified/sample).`,
          'ok',
        );
        void loadTab();
      } catch (err) {
        banner(seedMsg, formatUserFacingError(err), 'error');
      }
    },
    actions,
  );

  const tabs = el('div', '', container, 'tabs');
  tabs.setAttribute('role', 'tablist');
  const tabDefs: Array<{ id: AdminTab; label: string }> = [
    { id: 'verification', label: 'Verification queue' },
    { id: 'bookings', label: 'Bookings & disputes' },
    { id: 'warranties', label: 'Warranty claims' },
    { id: 'parts', label: 'Spare parts' },
    { id: 'pricing', label: 'Pricing rules' },
    { id: 'technicians', label: 'Technicians' },
    { id: 'users', label: 'Users & roles' },
    { id: 'notifications', label: 'Notifications' },
  ];
  const panel = el('div', '', container, 'tab-panel');

  const drawTabs = () => {
    tabs.textContent = '';
    tabDefs.forEach((td) => {
      const b = actionBtn(
        td.label,
        () => {
          currentTab = td.id;
          drawTabs();
          void loadTab();
        },
        tabs,
        currentTab === td.id ? 'tab-on' : '',
      );
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(currentTab === td.id));
    });
  };

  async function loadTab() {
    panel.textContent = '';
    if (currentTab === 'notifications') {
      await renderNotificationsPanel(panel, userProfile.uid);
      return;
    }

    loadingState(panel, 'Loading Firestore records…');
    try {
      if (currentTab === 'verification') {
        const apps = await listAllTechApplicationsAdmin();
        apps.sort((a, b) => a.verificationStatus.localeCompare(b.verificationStatus));
        panel.textContent = '';
        renderVerificationQueue(panel, apps, loadTab);
      } else if (currentTab === 'bookings') {
        const [bookings, techs] = await Promise.all([
          listAllBookingsAdmin(),
          loadTechniciansCatalog(),
        ]);
        bookings.sort((a, b) => b.id.localeCompare(a.id));
        panel.textContent = '';
        renderBookingsMonitoring(panel, bookings, techs.items, userProfile, loadTab);
      } else if (currentTab === 'warranties') {
        const warranties = await listAllWarrantiesAdmin();
        warranties.sort((a, b) => b.id.localeCompare(a.id));
        panel.textContent = '';
        renderWarrantyClaimsAdmin(panel, warranties, loadTab);
      } else if (currentTab === 'parts') {
        const res = await loadSparePartsCatalog();
        panel.textContent = '';
        renderSparePartsAdmin(panel, res.items, res.source, userProfile, loadTab);
      } else if (currentTab === 'pricing') {
        const res = await loadPricingRulesCatalog();
        panel.textContent = '';
        const topBar = el('div', '', panel, 'section-head');
        el(
          'p',
          res.source === 'firestore'
            ? 'Live pricing rules stored in Firestore.'
            : 'Showing sample baseline rules (click "Seed sample catalog" to persist into Firestore).',
          topBar,
          'muted',
        );
        actionBtn('+ Add / edit rule', () => openRuleModal(null, loadTab), topBar, 'main');
        const wrap = el('div', '', panel, 'table-wrap');
        const table = el('table', '', wrap, 'data-table');
        const thead = el('thead', '', table);
        const hrow = el('tr', '', thead);
        ['Rule ID', 'Device / Fault', 'Parts Range', 'Labour', 'Duration', 'Uncertainty', 'Type', ''].forEach((h) =>
          el('th', h, hrow),
        );
        const tbody = el('tbody', '', table);
        res.items.forEach((r) => {
          const row = el('tr', '', tbody);
          el('td', r.id, row, 'mono');
          el('td', `${r.deviceSlug} / ${r.faultSlug}`, row);
          el('td', `${formatINR(r.partsMinInr)}–${formatINR(r.partsMaxInr)}`, row);
          el('td', formatINR(r.labourBaseInr), row);
          el('td', `${r.durationMinHours}–${r.durationMaxHours}h`, row);
          el('td', `±${r.uncertaintyPct}%`, row);
          const typeTd = el('td', '', row);
          badge(typeTd, r.isDemo ? 'Sample' : 'Live', r.isDemo ? 'neutral' : 'ok');
          const act = el('td', '', row);
          actionBtn('Edit', () => openRuleModal(r, loadTab), act);
        });
      } else if (currentTab === 'technicians') {
        const res = await loadTechniciansCatalog();
        panel.textContent = '';
        const topBar = el('div', '', panel, 'section-head');
        el(
          'p',
          res.source === 'firestore'
            ? 'Technician directory persisted in Firestore. Only approved non-sample technicians carry verified badges.'
            : 'Showing sample fallback technicians (unverified).',
          topBar,
          'muted',
        );
        actionBtn('+ Add technician', () => openTechModal(null, loadTab), topBar, 'main');
        const grid = el('div', '', panel, 'grid');
        res.items.forEach((tech) => {
          const isVerified = isApprovedVerifiedTechnician(tech);
          const c = el('article', '', grid, 'box');
          const headRow = el('div', '', c, 'card-head');
          el('strong', tech.name, headRow);
          badge(headRow, isVerified ? 'Verified' : tech.isDemo ? 'Sample' : tech.approvalStatus || 'Pending', isVerified ? 'ok' : 'neutral');
          el('p', `${tech.area} · ${tech.experienceYears} yrs · ${tech.priceMultiplier}× rate`, c, 'muted');
          el('p', `Linked UID: ${tech.ownerUid || 'Not linked'}`, c, 'mono muted');
          actionBtn('Edit', () => openTechModal(tech, loadTab), c);
        });
      } else if (currentTab === 'users') {
        const users = await listAllUsersAdmin();
        panel.textContent = '';
        const wrap = el('div', '', panel, 'table-wrap');
        const table = el('table', '', wrap, 'data-table');
        const thead = el('thead', '', table);
        const hrow = el('tr', '', thead);
        ['Name', 'Email', 'UID', 'Role'].forEach((h) => el('th', h, hrow));
        const tbody = el('tbody', '', table);
        users.forEach((u) => {
          const row = el('tr', '', tbody);
          el('td', u.displayName, row);
          el('td', u.email, row);
          el('td', u.uid, row, 'mono');
          const tdR = el('td', '', row);
          const sel = el('select', '', tdR);
          sel.setAttribute('aria-label', `Role for ${u.email}`);
          (['customer', 'technician', 'admin'] as UserRole[]).forEach((role) => {
            const opt = el('option', role, sel);
            opt.value = role;
            if (u.role === role) opt.selected = true;
          });
          sel.onchange = async () => {
            try {
              await updateUserRoleAdmin(u.uid, sel.value as UserRole);
              banner(panel, `Updated ${u.email} role to ${sel.value}.`, 'ok');
            } catch (err) {
              banner(panel, formatUserFacingError(err), 'error');
            }
          };
        });
      }
    } catch (err) {
      panel.textContent = '';
      banner(panel, formatUserFacingError(err), 'error');
    }
  }

  drawTabs();
  void loadTab();
}

function verTone(status: string): 'ok' | 'warn' | 'accent' | 'neutral' {
  if (status === 'approved' || status === 'verified') return 'ok';
  if (status === 'rejected' || status === 'suspended') return 'warn';
  if (status === 'under_review') return 'accent';
  return 'neutral';
}

function renderVerificationQueue(
  parent: HTMLElement,
  apps: TechnicianApplicationRecord[],
  reload: () => Promise<void>,
) {
  const kpiRow = el('div', '', parent, 'kpi-row');
  const kpi = (lbl: string, val: number) => {
    const c = el('div', '', kpiRow, 'kpi-card');
    el('span', lbl, c, 'muted');
    el('strong', String(val), c);
  };
  kpi('Total applications', apps.length);
  kpi('Pending / review', apps.filter((a) => a.verificationStatus === 'pending' || a.verificationStatus === 'under_review').length);
  kpi('Approved', apps.filter((a) => a.verificationStatus === 'approved').length);
  kpi('Rejected / suspended', apps.filter((a) => a.verificationStatus === 'rejected' || a.verificationStatus === 'suspended').length);

  if (apps.length === 0) {
    emptyState(
      parent,
      'No technician applications yet',
      'Technicians who register via #apply-tech will appear here with private credential records for verification.',
    );
    return;
  }

  const list = el('div', '', parent, 'stack');
  apps.forEach((app) => {
    const c = el('article', '', list, 'box');
    const top = el('div', '', c, 'card-head');
    const left = el('div', '', top);
    el('strong', `${app.displayName}${app.workshopName ? ` · ${app.workshopName}` : ''}`, left);
    el('p', `${app.email} · ${app.phone} · ${app.area}`, left, 'muted small-note');
    badge(top, app.verificationStatus.replace('_', ' '), verTone(app.verificationStatus));

    const g = el('div', '', c, 'kv-grid');
    kvRow(g, 'Experience', `${app.experienceYears} years`);
    kvRow(g, 'Rate multiplier', `${app.priceMultiplier}×`);
    kvRow(g, 'Specialties', (app.specialties || []).join(', '));
    kvRow(g, 'Updated', formatTimestamp(app.updatedAt));
    if (app.bio) el('p', app.bio, c, 'small-note');
    if (app.certificationsSummary) el('p', `Certifications: ${app.certificationsSummary}`, c, 'small-note');
    if (app.reviewerNotes) el('p', `Last reviewer note: ${app.reviewerNotes}`, c, 'muted small-note');

    const row = el('div', '', c, 'card-actions');
    actionBtn('Inspect credentials & review', () => openApplicationReviewModal(app, reload), row, 'main');
  });
}

function openApplicationReviewModal(app: TechnicianApplicationRecord, reload: () => Promise<void>) {
  showModal(`Review applicant · ${app.displayName}`, (body, close) => {
    el('p', `${app.email} · ${app.phone} · UID: ${app.uid}`, body, 'muted mono');
    const credWrap = el('div', '', body);
    loadingState(credWrap, 'Loading private credentials…');

    let reviewerNotes = app.reviewerNotes || '';
    labeledInput(body, {
      id: 'rev-notes',
      label: 'Reviewer notes (shared with applicant)',
      type: 'textarea',
      value: reviewerNotes,
      placeholder: 'Record verification outcome, missing documents, or suspension reason.',
      onInput: (v) => (reviewerNotes = v),
    });

    const msgBox = el('div', '', body);
    const actRow = el('div', '', body, 'card-actions');
    const decide = async (status: VerificationStatus) => {
      msgBox.textContent = '';
      try {
        await reviewTechApplicationAdmin(app, status, reviewerNotes);
        close();
        await reload();
      } catch (err) {
        banner(msgBox, formatUserFacingError(err), 'error');
      }
    };

    actionBtn('Mark under review', () => void decide('under_review'), actRow);
    actionBtn('Approve & verify', () => void decide('approved'), actRow, 'main');
    actionBtn('Reject', () => void decide('rejected'), actRow, 'danger-btn');
    if (app.verificationStatus === 'approved') {
      actionBtn('Suspend', () => void decide('suspended'), actRow, 'danger-btn');
    }

    const loadCreds = async () => {
      try {
        const creds = await listCredentials(app.uid);
        credWrap.textContent = '';
        el('h3', 'Uploaded credentials (private)', credWrap);
        if (creds.length === 0) {
          el('p', 'Applicant has not uploaded credential files yet.', credWrap, 'muted');
          return;
        }
        creds.forEach((cr) => {
          const item = el('div', '', credWrap, 'box');
          const top = el('div', '', item, 'card-head');
          el('strong', `${cr.docType.replace('_', ' ')} — ${cr.fileName}`, top);
          badge(top, cr.status, verTone(cr.status));
          if (isSafeImageDataUrl(cr.previewDataUrl)) {
            const img = el('img', '', item, 'cred-preview');
            img.src = cr.previewDataUrl;
            img.alt = cr.fileName;
          }
          kvRow(item, 'SHA-256', cr.sha256Hex);
          kvRow(item, 'Size / type', `${(cr.byteSize / 1024).toFixed(1)} KB · ${cr.mimeType}`);
          if (cr.notes) el('p', cr.notes, item, 'small-note');
          const cActs = el('div', '', item, 'card-actions');
          const vBtn = actionBtn('Verify doc', async () => {
            vBtn.disabled = true;
            try {
              await reviewCredentialAdmin(app.uid, cr.id, 'verified');
              await loadCreds();
            } catch (err) {
              vBtn.disabled = false;
              banner(credWrap, formatUserFacingError(err), 'error');
            }
          }, cActs);
          const rBtn = actionBtn('Reject doc', async () => {
            rBtn.disabled = true;
            try {
              await reviewCredentialAdmin(app.uid, cr.id, 'rejected');
              await loadCreds();
            } catch (err) {
              rBtn.disabled = false;
              banner(credWrap, formatUserFacingError(err), 'error');
            }
          }, cActs, 'danger-btn');
        });
      } catch (err) {
        credWrap.textContent = '';
        banner(credWrap, formatUserFacingError(err), 'error');
      }
    };
    void loadCreds();
  });
}

function renderBookingsMonitoring(
  parent: HTMLElement,
  bookings: BookingRecord[],
  techs: TechnicianRecord[],
  adminActor: UserProfileRecord,
  reload: () => Promise<void>,
) {
  const approvedTechs = techs.filter((t) => isApprovedVerifiedTechnician(t) && Boolean(t.ownerUid));
  if (approvedTechs.length === 0) {
    banner(
      parent,
      'No administrator-approved technicians with linked UIDs exist yet. Approve an applicant in Verification queue before assigning live repair jobs.',
      'info',
    );
  }

  const filterBar = el('div', '', parent, 'chip-grid');
  const filters: Array<{ id: BookingFilter; label: string }> = [
    { id: 'all', label: `All (${bookings.length})` },
    { id: 'unassigned', label: `Unassigned (${bookings.filter((b) => !b.technicianUid).length})` },
    { id: 'active', label: `Active (${bookings.filter((b) => !['completed', 'cancelled', 'disputed'].includes(b.status)).length})` },
    { id: 'attention', label: `Delayed / Parts (${bookings.filter((b) => ['delayed', 'awaiting_parts', 'quote_rejected'].includes(b.status)).length})` },
    { id: 'disputed', label: `Disputed (${bookings.filter((b) => b.status === 'disputed').length})` },
    { id: 'completed', label: `Completed (${bookings.filter((b) => b.status === 'completed').length})` },
  ];
  filters.forEach((f) => {
    const b = actionBtn(
      f.label,
      () => {
        bookingFilter = f.id;
        void reload();
      },
      filterBar,
      bookingFilter === f.id ? 'on' : '',
    );
    b.setAttribute('aria-pressed', String(bookingFilter === f.id));
  });

  const filtered = bookings.filter((b) => {
    if (bookingFilter === 'unassigned') return !b.technicianUid;
    if (bookingFilter === 'active') return !['completed', 'cancelled', 'disputed'].includes(b.status);
    if (bookingFilter === 'attention') return ['delayed', 'awaiting_parts', 'quote_rejected'].includes(b.status);
    if (bookingFilter === 'disputed') return b.status === 'disputed';
    if (bookingFilter === 'completed') return b.status === 'completed';
    return true;
  });

  if (filtered.length === 0) {
    emptyState(parent, 'No bookings match this filter', 'Try selecting another lifecycle filter chip above.');
    return;
  }

  const tableWrap = el('div', '', parent, 'table-wrap');
  const table = el('table', '', tableWrap, 'data-table');
  const thead = el('thead', '', table);
  const hrow = el('tr', '', thead);
  ['ID', 'Customer', 'Device', 'Status', 'Estimate', 'Approved technician', 'Actions'].forEach((h) =>
    el('th', h, hrow),
  );
  const tbody = el('tbody', '', table);
  filtered.forEach((b) => {
    const meta = STATUS_META[b.status] || { label: b.status, description: '', tone: 'neutral' };
    const tr = el('tr', '', tbody);
    el('td', b.id, tr, 'mono');
    el('td', b.ownerName, tr);
    el('td', `${b.brand} ${b.model}`, tr);
    const tdS = el('td', '', tr);
    badge(tdS, meta.label, meta.tone);
    el('td', `${formatINR(b.estimate.totalMin)}–${formatINR(b.estimate.totalMax)}`, tr);
    const tdA = el('td', '', tr);
    if (approvedTechs.length === 0) {
      el('small', 'No approved techs', tdA, 'muted');
    } else {
      const sel = el('select', '', tdA);
      sel.setAttribute('aria-label', `Assign approved technician for ${b.id}`);
      const placeholder = el('option', b.technicianUid ? b.technicianName : 'Select approved tech…', sel);
      placeholder.value = '';
      approvedTechs.forEach((t) => {
        const opt = el('option', `✓ ${t.name} (${t.area})`, sel);
        opt.value = t.id;
        if (t.id === b.technicianId && t.ownerUid === b.technicianUid) opt.selected = true;
      });
      sel.onchange = async () => {
        const chosen = approvedTechs.find((t) => t.id === sel.value);
        if (!chosen) return;
        try {
          await assignApprovedTechnicianAdmin(b, chosen, adminActor);
          banner(parent, `Assigned ${b.id} to verified technician ${chosen.name}.`, 'ok');
          await reload();
        } catch (err) {
          banner(parent, formatUserFacingError(err), 'error');
        }
      };
    }
    const tdAct = el('td', '', tr);
    const actWrap = el('div', '', tdAct, 'card-actions');
    actionBtn('Timeline', () => openTrackingModal(b, adminActor), actWrap);
    actionBtn('Logistics', () => openLogisticsModal(b, adminActor, reload), actWrap);
    if (b.status === 'disputed') {
      actionBtn('Resolve dispute', () => openDisputeResolveModal(b, adminActor, reload), actWrap, 'main');
    }
  });
}

function renderWarrantyClaimsAdmin(
  parent: HTMLElement,
  warranties: WarrantyRecord[],
  reload: () => Promise<void>,
) {
  const today = new Date().toLocaleDateString('en-CA');
  const effMap = new Map(warranties.map((w) => [w.id, getEffectiveWarrantyStatus(w.status, w.expiryDate, today)]));

  const pendingClaims = warranties.filter((w) => ['claimed', 'under_review'].includes(effMap.get(w.id)!)).length;
  const activeCount = warranties.filter((w) => effMap.get(w.id) === 'active').length;
  const resolvedCount = warranties.filter((w) => ['approved', 'rejected', 'resolved'].includes(effMap.get(w.id)!)).length;

  const kpiRow = el('div', '', parent, 'kpi-row');
  const kpi = (lbl: string, val: number) => {
    const c = el('div', '', kpiRow, 'kpi-card');
    el('span', lbl, c, 'muted');
    el('strong', String(val), c);
  };
  kpi('Total warranties', warranties.length);
  kpi('Pending claims', pendingClaims);
  kpi('Active', activeCount);
  kpi('Resolved', resolvedCount);

  const filterBar = el('div', '', parent, 'chip-grid');
  const filters: Array<{ id: WarrantyFilter; label: string }> = [
    { id: 'all', label: `All (${warranties.length})` },
    { id: 'claimed', label: `Claims (${pendingClaims})` },
    { id: 'active', label: `Active (${activeCount})` },
    { id: 'resolved', label: `Resolved (${resolvedCount})` },
  ];
  filters.forEach((f) => {
    const b = actionBtn(
      f.label,
      () => {
        warrantyFilter = f.id;
        void reload();
      },
      filterBar,
      warrantyFilter === f.id ? 'on' : '',
    );
    b.setAttribute('aria-pressed', String(warrantyFilter === f.id));
  });

  const filtered = warranties.filter((w) => {
    const eff = effMap.get(w.id)!;
    if (warrantyFilter === 'claimed') return eff === 'claimed' || eff === 'under_review';
    if (warrantyFilter === 'active') return eff === 'active';
    if (warrantyFilter === 'resolved') return ['approved', 'rejected', 'resolved'].includes(eff);
    return true;
  });

  if (filtered.length === 0) {
    emptyState(parent, 'No warranties match this filter', 'Warranties and customer claims appear here automatically as repairs complete.');
    return;
  }

  const list = el('div', '', parent, 'stack');
  filtered.forEach((w) => {
    const eff = effMap.get(w.id)!;
    const meta = WARRANTY_STATUS_META[eff];
    const c = el('article', '', list, 'box');
    const top = el('div', '', c, 'card-head');
    const left = el('div', '', top);
    el('strong', `${w.deviceSummary} · Booking ${w.bookingId}`, left);
    el('p', `Warranty ${w.id}${w.passportId ? ` · Passport ${w.passportId}` : ''}`, left, 'mono muted small-note');
    badge(top, meta.label, meta.tone);

    const g = el('div', '', c, 'kv-grid');
    kvRow(g, 'Window', `${w.startDate} to ${w.expiryDate}`);
    kvRow(g, 'Duration', `${w.durationDays} days`);
    if (eff === 'active') kvRow(g, 'Remaining', `${Math.max(0, daysRemaining(w.expiryDate, today))} days`);
    el('p', w.coverage, c, 'small-note');
    if (w.claimReason || w.claimNote) {
      banner(c, `Customer claim: ${w.claimReason || w.claimNote}`, 'info');
    }
    if (w.claimResolution) {
      banner(c, `Resolution: ${w.claimResolution}`, eff === 'rejected' ? 'error' : 'ok');
    }

    const row = el('div', '', c, 'card-actions');
    actionBtn('Update / resolve claim', () => openWarrantyResolveModal(w, eff, reload), row, eff === 'claimed' ? 'main' : '');
  });
}

function openWarrantyResolveModal(
  w: WarrantyRecord,
  currentEff: WarrantyStatus,
  reload: () => Promise<void>,
) {
  showModal(`Warranty claim · ${w.id}`, (body, close) => {
    if (w.claimReason || w.claimNote) {
      banner(body, `Customer claim: ${w.claimReason || w.claimNote}`, 'info');
    }
    let nextStatus: WarrantyStatus =
      currentEff === 'claimed' ? 'under_review' : currentEff === 'under_review' ? 'approved' : 'resolved';
    let note = w.claimResolution || '';

    labeledSelect(body, {
      id: 'war-res-status',
      label: 'Decision status',
      value: nextStatus,
      options: [
        { value: 'under_review', label: 'Under review' },
        { value: 'approved', label: 'Approve claim' },
        { value: 'rejected', label: 'Reject claim' },
        { value: 'resolved', label: 'Resolved & closed' },
      ],
      onChange: (v) => (nextStatus = v as WarrantyStatus),
    });
    labeledInput(body, {
      id: 'war-res-note',
      label: 'Administrator resolution note (notifies customer)',
      type: 'textarea',
      value: note,
      placeholder: 'Record inspection outcome, replacement schedule, or reason for rejection.',
      onInput: (v) => (note = v),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Save decision',
      async () => {
        if (note.trim().length < 5) {
          banner(msgBox, 'Please provide a brief resolution note (at least 5 characters).', 'error');
          return;
        }
        try {
          await resolveWarrantyClaimAdmin(w, nextStatus, note.trim());
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
        }
      },
      bar,
      'main',
    );
  });
}

function openDisputeResolveModal(
  b: BookingRecord,
  adminActor: UserProfileRecord,
  reload: () => Promise<void>,
) {
  showModal(`Resolve dispute · ${b.id}`, (body, close) => {
    if (b.disputeReason) {
      banner(body, `Customer / booking dispute reason: ${b.disputeReason}`, 'error');
    }
    let resolutionStatus: 'in_repair' | 'ready_delivery' | 'completed' | 'cancelled' = 'in_repair';
    let note = '';

    labeledSelect(body, {
      id: 'disp-res-status',
      label: 'Resolution outcome',
      value: resolutionStatus,
      options: [
        { value: 'in_repair', label: 'Resume repair (in_repair)' },
        { value: 'ready_delivery', label: 'Return device (ready_delivery)' },
        { value: 'completed', label: 'Close as completed' },
        { value: 'cancelled', label: 'Cancel booking' },
      ],
      onChange: (v) => {
        resolutionStatus = v as 'in_repair' | 'ready_delivery' | 'completed' | 'cancelled';
      },
    });
    labeledInput(body, {
      id: 'disp-res-note',
      label: 'Administrator decision & notes',
      type: 'textarea',
      placeholder: 'Record the agreed resolution, refund/waiver details, or next steps.',
      onInput: (v) => (note = v),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Commit resolution',
      async () => {
        if (note.trim().length < 5) {
          banner(msgBox, 'Please provide a resolution note (at least 5 characters).', 'error');
          return;
        }
        try {
          await resolveDisputeAdmin(b, resolutionStatus, note.trim(), adminActor);
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
        }
      },
      bar,
      'main',
    );
  });
}

function openRuleModal(existing: PricingRuleInput | null, reload: () => Promise<void>) {
  showModal(existing ? `Edit rule: ${existing.id}` : 'New pricing rule', (body, close) => {
    let id = existing?.id || '';
    let deviceSlug = existing?.deviceSlug || 'phone';
    let faultSlug = existing?.faultSlug || 'scr';
    let partsMin = String(existing?.partsMinInr ?? 1000);
    let partsMax = String(existing?.partsMaxInr ?? 2500);
    let labour = String(existing?.labourBaseInr ?? 500);
    let pickup = String(existing?.pickupFeeInr ?? 150);
    let durMin = String(existing?.durationMinHours ?? 2);
    let durMax = String(existing?.durationMaxHours ?? 6);
    let unc = String(existing?.uncertaintyPct ?? 25);
    let war = String(existing?.warrantyDays ?? 90);
    let notes = existing?.notes || '';
    let isDemo = existing?.isDemo ?? false;

    labeledInput(body, { id: 'pr-id', label: 'Rule ID (e.g. phone_scr)', value: id, onInput: (v) => (id = v) });
    labeledSelect(body, {
      id: 'pr-dev',
      label: 'Device category',
      value: deviceSlug,
      options: [...DEVICE_SLUGS, 'default'].map((s) => ({ value: s, label: s })),
      onChange: (v) => (deviceSlug = v),
    });
    labeledInput(body, { id: 'pr-fault', label: 'Fault slug (e.g. scr, bat, default)', value: faultSlug, onInput: (v) => (faultSlug = v) });
    labeledInput(body, { id: 'pr-pmin', label: 'Parts min (INR)', type: 'number', value: partsMin, onInput: (v) => (partsMin = v) });
    labeledInput(body, { id: 'pr-pmax', label: 'Parts max (INR)', type: 'number', value: partsMax, onInput: (v) => (partsMax = v) });
    labeledInput(body, { id: 'pr-lab', label: 'Base labour (INR)', type: 'number', value: labour, onInput: (v) => (labour = v) });
    labeledInput(body, { id: 'pr-pk', label: 'Pickup fee (INR)', type: 'number', value: pickup, onInput: (v) => (pickup = v) });
    labeledInput(body, { id: 'pr-dmin', label: 'Duration min (hours)', type: 'number', value: durMin, onInput: (v) => (durMin = v) });
    labeledInput(body, { id: 'pr-dmax', label: 'Duration max (hours)', type: 'number', value: durMax, onInput: (v) => (durMax = v) });
    labeledInput(body, { id: 'pr-unc', label: 'Uncertainty (%)', type: 'number', value: unc, onInput: (v) => (unc = v) });
    labeledInput(body, { id: 'pr-war', label: 'Warranty (days)', type: 'number', value: war, onInput: (v) => (war = v) });
    labeledInput(body, { id: 'pr-notes', label: 'Pricing notes', type: 'textarea', value: notes, onInput: (v) => (notes = v) });
    labeledSelect(body, {
      id: 'pr-demo',
      label: 'Rule classification',
      value: isDemo ? 'true' : 'false',
      options: [
        { value: 'false', label: 'Verified live rule' },
        { value: 'true', label: 'Sample demonstration rule' },
      ],
      onChange: (v) => (isDemo = v === 'true'),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Save rule',
      async () => {
        const cleanId = id.trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!cleanId) {
          banner(msgBox, 'Rule ID is required (letters, digits, _ or -).', 'error');
          return;
        }
        try {
          await savePricingRuleAdmin({
            id: cleanId,
            deviceSlug: deviceSlug.trim(),
            faultSlug: faultSlug.trim(),
            partsMinInr: Number(partsMin),
            partsMaxInr: Number(partsMax),
            labourBaseInr: Number(labour),
            pickupFeeInr: Number(pickup),
            durationMinHours: Number(durMin),
            durationMaxHours: Number(durMax),
            uncertaintyPct: Number(unc),
            warrantyDays: Number(war),
            notes,
            isDemo,
          });
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
        }
      },
      bar,
      'main',
    );
  });
}

function openTechModal(existing: TechnicianRecord | null, reload: () => Promise<void>) {
  showModal(existing ? `Edit technician: ${existing.name}` : 'New technician', (body, close) => {
    let id = existing?.id || `tech_${Date.now()}`;
    let name = existing?.name || '';
    let code = existing?.code || 'E';
    let area = existing?.area || 'Indiranagar';
    let exp = String(existing?.experienceYears ?? 5);
    let mult = String(existing?.priceMultiplier ?? 1.0);
    let avail: 0 | 1 | 2 = existing?.availabilityStatus ?? 0;
    let ownerUid = existing?.ownerUid || '';
    let isDemo = existing?.isDemo ?? false;

    labeledInput(body, { id: 'tc-id', label: 'Technician ID', value: id, onInput: (v) => (id = v) });
    labeledInput(body, { id: 'tc-name', label: 'Display name', value: name, onInput: (v) => (name = v) });
    labeledInput(body, { id: 'tc-area', label: 'Primary area', value: area, onInput: (v) => (area = v) });
    labeledInput(body, { id: 'tc-exp', label: 'Years of experience', type: 'number', value: exp, onInput: (v) => (exp = v) });
    labeledInput(body, { id: 'tc-mult', label: 'Rate multiplier (0.5–3.0)', type: 'number', step: '0.05', value: mult, onInput: (v) => (mult = v) });
    labeledSelect(body, {
      id: 'tc-avail',
      label: 'Availability',
      value: String(avail),
      options: [
        { value: '0', label: 'Available today' },
        { value: '1', label: 'Available tomorrow' },
        { value: '2', label: 'Not available' },
      ],
      onChange: (v) => (avail = Number(v) as 0 | 1 | 2),
    });
    labeledInput(body, { id: 'tc-uid', label: 'Linked user UID (required for assignments)', value: ownerUid, onInput: (v) => (ownerUid = v) });
    labeledSelect(body, {
      id: 'tc-demo',
      label: 'Record type',
      value: isDemo ? 'true' : 'false',
      options: [
        { value: 'false', label: 'Verified & approved technician' },
        { value: 'true', label: 'Sample demonstration profile (unverified)' },
      ],
      onChange: (v) => (isDemo = v === 'true'),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Save technician',
      async () => {
        if (!name.trim()) {
          banner(msgBox, 'Technician name is required.', 'error');
          return;
        }
        try {
          await saveTechnicianAdmin({
            id: id.trim().replace(/[^a-zA-Z0-9_-]/g, ''),
            name: name.trim(),
            code: code.trim() || 'T',
            area: area.trim(),
            experienceYears: Number(exp) || 0,
            languages: existing?.languages ?? [0, 1, 2],
            priceMultiplier: Number(mult) || 1.0,
            rating: existing?.rating ?? 4.5,
            reviewIds: existing?.reviewIds ?? [0],
            availabilityStatus: avail,
            specialties: existing?.specialties ?? [...DEVICE_SLUGS],
            verified: !isDemo,
            isDemo,
            ownerUid: ownerUid.trim(),
            approvalStatus: isDemo ? 'pending' : 'approved',
          });
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
        }
      },
      bar,
      'main',
    );
  });
}

function renderSparePartsAdmin(
  parent: HTMLElement,
  items: PartCatalogItem[],
  source: 'firestore' | 'sample_fallback',
  adminActor: UserProfileRecord,
  reload: () => Promise<void>,
) {
  const topBar = el('div', '', parent, 'section-head');
  el(
    'p',
    source === 'firestore'
      ? 'Live spare-part catalogue in Firestore. Only administrators can toggle independent "attestedVerified" provenance status.'
      : 'Showing sample fallback spare parts. Seed sample parts into Firestore to persist and manage them.',
    topBar,
    'muted',
  );
  const acts = el('div', '', topBar, 'head-actions');
  actionBtn(
    'Seed sample parts',
    async () => {
      try {
        const count = await seedSampleSparePartsAdmin();
        banner(parent, `Seeded ${count} sample spare parts into Firestore (marked Sample / unattested).`, 'ok');
        await reload();
      } catch (err) {
        banner(parent, formatUserFacingError(err), 'error');
      }
    },
    acts,
  );
  actionBtn('+ Add spare part', () => openSparePartModal(null, adminActor, reload), acts, 'main');

  const wrap = el('div', '', parent, 'table-wrap');
  const table = el('table', '', wrap, 'data-table');
  const hrow = el('tr', '', el('thead', '', table));
  ['Part / ID', 'Device / Fault', 'Grade', 'Price', 'Stock / Warranty', 'Provenance', 'Actions'].forEach((h) =>
    el('th', h, hrow),
  );
  const tbody = el('tbody', '', table);
  items.forEach((part) => {
    const prov = deriveProvenanceStatus(part);
    const classMeta = PART_CLASSIFICATION_META[part.classification];
    const provMeta = PROVENANCE_META[prov];
    const availMeta = PART_AVAILABILITY_META[part.availability];
    const row = el('tr', '', tbody);

    const tdName = el('td', '', row);
    el('strong', part.name, tdName);
    el('div', part.id, tdName, 'mono muted');
    if (part.isDemo) badge(tdName, 'Sample', 'neutral');

    el('td', `${part.deviceSlug} / ${part.faultSlug}`, row);
    const tdClass = el('td', '', row);
    badge(tdClass, classMeta.shortLabel, classMeta.tone);
    el('td', formatINR(part.priceInr), row);
    el('td', `${availMeta.label} · ${part.warrantyDays}d`, row);

    const tdProv = el('td', '', row);
    badge(tdProv, provMeta.label, provMeta.tone);
    if (part.qrLabelOnly) el('div', 'QR only', tdProv, 'muted');
    if (part.attestedVerified && part.attestedBy) el('div', `By ${part.attestedBy}`, tdProv, 'muted');

    const tdAct = el('td', '', row);
    const rowActs = el('div', '', tdAct, 'card-actions');
    actionBtn('Edit / attest', () => openSparePartModal(part, adminActor, reload), rowActs);
    actionBtn(
      'Delete',
      async () => {
        try {
          await deleteSparePartAdmin(part.id);
          await reload();
        } catch (err) {
          banner(parent, formatUserFacingError(err), 'error');
        }
      },
      rowActs,
      'danger-btn',
    );
  });
}

function openSparePartModal(
  existing: PartCatalogItem | null,
  adminActor: UserProfileRecord,
  reload: () => Promise<void>,
) {
  showModal(existing ? `Edit spare part: ${existing.name}` : 'Add spare part', (body, close) => {
    let id = existing?.id || `sp_${Date.now()}`;
    let name = existing?.name || '';
    let deviceSlug = existing?.deviceSlug || 'phone';
    let faultSlug = existing?.faultSlug || 'scr';
    let compatibleModels = existing?.compatibleModels?.join(', ') || 'universal';
    let manufacturer = existing?.manufacturer || '';
    let supplier = existing?.supplier || '';
    let classification: PartClassification = existing?.classification || 'oem_supplied';
    let priceInr = String(existing?.priceInr ?? 1500);
    let availability: PartAvailability = existing?.availability || 'in_stock';
    let leadTimeDays = String(existing?.leadTimeDays ?? 0);
    let warrantyDays = String(existing?.warrantyDays ?? 90);
    let mfrPartRef = existing?.mfrPartRef || '';
    let supplierInvoiceRef = existing?.supplierInvoiceRef || '';
    let batchNumber = existing?.batchNumber || '';
    let docFileName = existing?.docFileName || '';
    let docSha256Hex = existing?.docSha256Hex || '';
    let qrLabelOnly = existing?.qrLabelOnly ?? false;
    let attestedVerified = existing?.attestedVerified ?? false;
    let notes = existing?.notes || '';
    let isDemo = existing?.isDemo ?? false;

    const g1 = el('div', '', body, 'kv-grid');
    labeledInput(g1, { id: 'sp-id', label: 'Part ID', value: id, onInput: (v) => (id = v) });
    labeledInput(g1, { id: 'sp-name', label: 'Part name', value: name, onInput: (v) => (name = v) });
    labeledSelect(g1, {
      id: 'sp-dev',
      label: 'Device category',
      value: deviceSlug,
      options: DEVICE_SLUGS.map((s) => ({ value: s, label: s })),
      onChange: (v) => (deviceSlug = v),
    });
    labeledInput(g1, { id: 'sp-fault', label: 'Fault slug (scr, bat, chg, etc.)', value: faultSlug, onInput: (v) => (faultSlug = v) });
    labeledInput(g1, { id: 'sp-models', label: 'Compatible models (comma-separated)', value: compatibleModels, onInput: (v) => (compatibleModels = v) });
    labeledSelect(g1, {
      id: 'sp-class',
      label: 'Classification',
      value: classification,
      options: PART_CLASSIFICATIONS.map((c) => ({ value: c, label: PART_CLASSIFICATION_META[c].label })),
      onChange: (v) => (classification = v as PartClassification),
    });
    labeledInput(g1, { id: 'sp-mfr', label: 'Manufacturer', value: manufacturer, onInput: (v) => (manufacturer = v) });
    labeledInput(g1, { id: 'sp-sup', label: 'Supplier', value: supplier, onInput: (v) => (supplier = v) });
    labeledInput(g1, { id: 'sp-price', label: 'Component price (INR)', type: 'number', value: priceInr, onInput: (v) => (priceInr = v) });
    labeledSelect(g1, {
      id: 'sp-avail',
      label: 'Availability',
      value: availability,
      options: PART_AVAILABILITIES.map((a) => ({ value: a, label: PART_AVAILABILITY_META[a].label })),
      onChange: (v) => (availability = v as PartAvailability),
    });
    labeledInput(g1, { id: 'sp-lead', label: 'Lead time (days)', type: 'number', value: leadTimeDays, onInput: (v) => (leadTimeDays = v) });
    labeledInput(g1, { id: 'sp-war', label: 'Warranty (days)', type: 'number', value: warrantyDays, onInput: (v) => (warrantyDays = v) });

    el('h3', 'Authenticity & provenance records', body);
    const g2 = el('div', '', body, 'kv-grid');
    labeledInput(g2, { id: 'sp-mfrref', label: 'Manufacturer part ref', value: mfrPartRef, onInput: (v) => { mfrPartRef = v; updateProv(); } });
    labeledInput(g2, { id: 'sp-inv', label: 'Supplier invoice ref', value: supplierInvoiceRef, onInput: (v) => { supplierInvoiceRef = v; updateProv(); } });
    labeledInput(g2, { id: 'sp-batch', label: 'Batch / lot number', value: batchNumber, onInput: (v) => { batchNumber = v; updateProv(); } });

    const docWrap = el('div', '', body, 'field');
    el('label', 'Supporting document (optional — stores SHA-256 digest only)', docWrap);
    const fileIn = el('input', '', docWrap);
    fileIn.type = 'file';
    const hashNote = el('small', docSha256Hex ? `SHA-256: ${docSha256Hex.slice(0, 24)}… (${docFileName || 'file'})` : 'No document digest attached.', docWrap, 'mono muted');
    fileIn.onchange = async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        docFileName = f.name;
        docSha256Hex = await sha256FileHex(f);
        hashNote.textContent = `SHA-256: ${docSha256Hex.slice(0, 24)}… (${docFileName})`;
        updateProv();
      } catch {
        hashNote.textContent = 'Could not compute SHA-256 digest.';
      }
    };

    const provPreview = el('div', '', body, 'inline-row');

    const qrRow = el('label', '', body, 'check-row');
    const qrCb = el('input', '', qrRow);
    qrCb.type = 'checkbox';
    qrCb.checked = qrLabelOnly;
    qrCb.onchange = () => { qrLabelOnly = qrCb.checked; updateProv(); };
    el('span', 'QR sticker only (no invoice/manufacturer backing — never treated as verified)', qrRow);

    const attRow = el('label', '', body, 'check-row');
    const attCb = el('input', '', attRow);
    attCb.type = 'checkbox';
    attCb.checked = attestedVerified;
    attCb.onchange = () => { attestedVerified = attCb.checked; updateProv(); };
    el('span', 'Admin attestation: independently verified against supplier/manufacturer documentation', attRow);

    const demoRow = el('label', '', body, 'check-row');
    const demoCb = el('input', '', demoRow);
    demoCb.type = 'checkbox';
    demoCb.checked = isDemo;
    demoCb.onchange = () => (isDemo = demoCb.checked);
    el('span', 'Mark as Sample demonstration entry', demoRow);

    function updateProv() {
      const derived = deriveProvenanceStatus({
        mfrPartRef,
        supplierInvoiceRef,
        batchNumber,
        docSha256Hex,
        qrLabelOnly,
        attestedVerified,
      });
      provPreview.textContent = '';
      el('small', 'Derived provenance tier:', provPreview, 'muted');
      badge(provPreview, PROVENANCE_META[derived].label, PROVENANCE_META[derived].tone);
    }
    updateProv();

    labeledInput(body, { id: 'sp-notes', label: 'Notes', type: 'textarea', value: notes, onInput: (v) => (notes = v) });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    const saveBtn = actionBtn(
      'Save spare part',
      async () => {
        if (!name.trim()) {
          banner(msgBox, 'Part name is required.', 'error');
          return;
        }
        saveBtn.disabled = true;
        try {
          await saveSparePartRecord(
            {
              id: id.trim(),
              name: name.trim(),
              deviceSlug: deviceSlug.trim(),
              faultSlug: faultSlug.trim(),
              compatibleModels: compatibleModels
                .split(',')
                .map((m) => m.trim())
                .filter(Boolean),
              manufacturer: manufacturer.trim(),
              supplier: supplier.trim(),
              classification,
              priceInr: Math.max(0, Number(priceInr) || 0),
              availability,
              leadTimeDays: Math.max(0, Number(leadTimeDays) || 0),
              warrantyDays: Math.max(0, Number(warrantyDays) || 0),
              mfrPartRef: mfrPartRef.trim(),
              supplierInvoiceRef: supplierInvoiceRef.trim(),
              batchNumber: batchNumber.trim(),
              docFileName,
              docSha256Hex,
              qrLabelOnly,
              attestedVerified,
              attestedBy: attestedVerified ? adminActor.displayName : '',
              notes: notes.trim(),
              isDemo,
            },
            adminActor,
          );
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
          saveBtn.disabled = false;
        }
      },
      bar,
      'main',
    );
  });
}
