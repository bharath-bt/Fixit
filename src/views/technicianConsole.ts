import {
  STATUS_META,
  computeQuotationTotals,
  getAllowedNextStatuses,
  isApprovedVerifiedTechnician,
  sumSparePartsCost,
  type RepairStatus,
  type SparePartItem,
} from '../utils/lifecycle';
import { formatINR } from '../utils/pricing';
import { validateQuotationInput } from '../utils/validation';
import {
  createNotification,
  createRepairRecordAndWarranty,
  getOwnTechApplication,
  issueItemizedQuotation,
  listAllBookingsAdmin,
  listTechnicianBookings,
  listTechnicianQuotations,
  loadSparePartsCatalog,
  loadTechniciansCatalog,
  transitionBookingStatus,
  updateTechnicianAvailability,
  appendBookingEvent,
  type BookingRecord,
  type QuotationRecord,
  type TechnicianRecord,
  type UserProfileRecord,
} from '../services/db';
import { formatUserFacingError } from '../services/firestoreErrors';
import {
  actionBtn,
  badge,
  banner,
  el,
  emptyState,
  kvRow,
  labeledInput,
  labeledSelect,
  loadingState,
  showModal,
} from '../ui/dom';
import { openTrackingModal, renderProgressTrack } from '../ui/trackingModal';
import { openLogisticsModal } from '../ui/logisticsModal';
import { renderNotificationsPanel } from '../ui/notificationsBar';
import {
  LOGISTICS_META,
  buildDefaultLogisticsStatus,
  type AuthenticityRecord,
  type PartAuthenticity,
} from '../utils/logistics';
import {
  PART_CLASSIFICATIONS,
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  deriveProvenanceStatus,
  filterCompatibleParts,
  partToQuoteOption,
  type PartCatalogItem,
  type PartClassification,
  type QuotePartOption,
} from '../utils/parts';

async function sha256FileHex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function classToLegacyGrade(c: PartClassification): PartAuthenticity {
  if (c === 'genuine_manufacturer' || c === 'oem_supplied') return 'oem';
  if (c === 'refurbished') return 'certified_refurb';
  if (c === 'aftermarket') return 'aftermarket';
  return 'unspecified';
}

type TechTab = 'jobs' | 'quotes' | 'notifications' | 'profile';
let activeTab: TechTab = 'jobs';

export interface TechConsoleContext {
  container: HTMLElement;
  userProfile: UserProfileRecord;
  onNavigate?: (hash: string) => void;
}

const DEFAULT_QC_ITEMS = [
  'Power & charging stability tested',
  'Display, touch & sensor response verified',
  'Audio, mic & connectivity checked',
  'Thermal / safety stress test passed',
  'Exterior cleaned & fasteners secured',
];

export function renderTechnicianConsole(ctx: TechConsoleContext): void {
  const { container, userProfile } = ctx;
  container.textContent = '';

  const head = el('div', '', container, 'page-head');
  const titleWrap = el('div', '', head);
  el('h2', 'Technician workspace', titleWrap);
  el(
    'p',
    'Manage assigned repair requests, diagnostics, spare-part requirements, itemized quotations, quality inspection, and warranty issuance.',
    titleWrap,
    'muted',
  );
  const headActions = el('div', '', head, 'head-actions');
  if (ctx.onNavigate) {
    actionBtn('Parts catalogue', () => ctx.onNavigate?.('parts'), headActions);
    actionBtn('Application & credentials', () => ctx.onNavigate?.('apply-tech'), headActions);
  }

  const body = el('div', '', container, 'stack');

  if (userProfile.role !== 'technician' && userProfile.role !== 'admin') {
    loadingState(body, 'Checking technician verification status…');
    void (async () => {
      try {
        const app = await getOwnTechApplication(userProfile.uid);
        body.textContent = '';
        if (app) {
          banner(
            body,
            `Your technician application status is "${app.verificationStatus.replace('_', ' ')}". Only administrator-approved technicians can access job management.`,
            app.verificationStatus === 'rejected' || app.verificationStatus === 'suspended' ? 'error' : 'info',
          );
          if (app.reviewerNotes) el('p', `Reviewer notes: ${app.reviewerNotes}`, body, 'muted');
        } else {
          banner(
            body,
            'Access restricted. Submit a technician application and pass administrator verification to unlock this workspace.',
            'info',
          );
        }
        if (ctx.onNavigate) {
          const actions = el('div', '', body, 'card-actions');
          actionBtn(app ? 'View / update application' : 'Apply as technician', () => ctx.onNavigate?.('apply-tech'), actions, 'main');
        }
      } catch {
        body.textContent = '';
        banner(body, 'Access restricted. Only verified Technician or Admin accounts can open this workspace.', 'error');
      }
    })();
    return;
  }

  const tabs = el('div', '', container, 'tabs');
  tabs.setAttribute('role', 'tablist');
  const tabDefs: Array<{ id: TechTab; label: string }> = [
    { id: 'jobs', label: 'Assigned jobs' },
    { id: 'quotes', label: 'Quotations' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'profile', label: 'Availability & profile' },
  ];

  const drawTabs = () => {
    tabs.textContent = '';
    tabDefs.forEach((td) => {
      const b = actionBtn(
        td.label,
        () => {
          activeTab = td.id;
          drawTabs();
          void loadActiveTab();
        },
        tabs,
        activeTab === td.id ? 'tab-on' : '',
      );
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(activeTab === td.id));
    });
  };

  async function loadActiveTab() {
    body.textContent = '';
    if (activeTab === 'notifications') {
      await renderNotificationsPanel(body, userProfile.uid);
      return;
    }

    loadingState(body, 'Loading technician workspace…');
    try {
      const [bookings, catalog, quotes] = await Promise.all([
        userProfile.role === 'admin'
          ? listAllBookingsAdmin()
          : listTechnicianBookings(userProfile.uid),
        loadTechniciansCatalog(),
        listTechnicianQuotations(userProfile.uid),
      ]);
      bookings.sort((a, b) => b.id.localeCompare(a.id));
      quotes.sort((a, b) => b.id.localeCompare(a.id));
      const ownTech = catalog.items.find((t) => t.ownerUid === userProfile.uid) || null;

      body.textContent = '';
      if (activeTab === 'profile') {
        renderTechProfileTab(body, ownTech, userProfile, ctx.onNavigate);
        return;
      }
      if (activeTab === 'quotes') {
        renderTechQuotesTab(body, quotes, bookings, userProfile, loadActiveTab);
        return;
      }
      renderJobsTab(body, bookings, quotes, ownTech, userProfile, loadActiveTab);
    } catch (err) {
      body.textContent = '';
      banner(body, formatUserFacingError(err), 'error');
    }
  }

  drawTabs();
  void loadActiveTab();
}

function renderTechProfileTab(
  parent: HTMLElement,
  ownTech: TechnicianRecord | null,
  user: UserProfileRecord,
  onNavigate?: (hash: string) => void,
) {
  const card = el('div', '', parent, 'box form-card');
  if (!ownTech) {
    banner(
      card,
      'Your account is not yet linked to a published technician directory entry. Once an administrator approves your application, your public badge and availability controls appear here.',
      'info',
    );
    if (onNavigate) {
      actionBtn('Open application & credentials', () => onNavigate('apply-tech'), card, 'main');
    }
    return;
  }

  const top = el('div', '', card, 'card-head');
  el('h3', ownTech.name, top, 'card-title');
  badge(
    top,
    isApprovedVerifiedTechnician(ownTech) ? 'Verified' : ownTech.approvalStatus || 'Pending',
    isApprovedVerifiedTechnician(ownTech) ? 'ok' : 'neutral',
  );

  const details = el('div', '', card, 'kv-grid');
  kvRow(details, 'Area', ownTech.area);
  kvRow(details, 'Experience', `${ownTech.experienceYears} years`);
  kvRow(details, 'Rate multiplier', `${ownTech.priceMultiplier}×`);
  kvRow(details, 'Specialties', (ownTech.specialties || []).join(', '));
  if (ownTech.workshopName) kvRow(details, 'Workshop', ownTech.workshopName);
  if (ownTech.bio) el('p', ownTech.bio, card, 'small-note');

  const msgBox = el('div', '', card);
  labeledSelect(card, {
    id: 'tech-avail-profile',
    label: 'Live service availability',
    value: String(ownTech.availabilityStatus),
    options: [
      { value: '0', label: 'Available today' },
      { value: '1', label: 'Available tomorrow' },
      { value: '2', label: 'Not available' },
    ],
    onChange: async (v) => {
      msgBox.textContent = '';
      try {
        await updateTechnicianAvailability(ownTech.id, Number(v) as 0 | 1 | 2);
        banner(msgBox, 'Availability updated.', 'ok');
      } catch (err) {
        banner(msgBox, formatUserFacingError(err), 'error');
      }
    },
  });

  if (onNavigate) {
    const actions = el('div', '', card, 'card-actions');
    actionBtn('Update profile / credentials', () => onNavigate('apply-tech'), actions);
  }
  el('small', `Linked UID: ${user.uid}`, card, 'muted mono');
}

function renderTechQuotesTab(
  parent: HTMLElement,
  quotes: QuotationRecord[],
  bookings: BookingRecord[],
  user: UserProfileRecord,
  reload: () => Promise<void>,
) {
  const bMap = new Map(bookings.map((b) => [b.id, b]));
  if (quotes.length === 0) {
    emptyState(parent, 'No quotations issued yet', 'Send an itemized quotation from any assigned job after diagnosis.');
    return;
  }

  const list = el('div', '', parent, 'stack');
  quotes.forEach((q) => {
    const booking = bMap.get(q.bookingId);
    const c = el('article', '', list, 'box');
    const top = el('div', '', c, 'card-head');
    const left = el('div', '', top);
    el('strong', `v${q.revision || 1} · ${q.bookingId}`, left, 'mono');
    if (booking) el('p', `${booking.brand} ${booking.model}`, left, 'muted small-note');
    badge(top, q.status.replace('_', ' '), q.status === 'approved' ? 'ok' : q.status === 'rejected' ? 'warn' : 'accent');

    const g = el('div', '', c, 'kv-grid');
    if (q.diagnosisFee) kvRow(g, 'Diagnosis fee', formatINR(q.diagnosisFee));
    kvRow(g, 'Parts', formatINR(q.partsCost));
    kvRow(g, 'Labour', formatINR(q.labourCost));
    kvRow(g, 'Pickup', formatINR(q.pickupFee));
    if (q.otherCharges) kvRow(g, 'Other', formatINR(q.otherCharges));
    kvRow(g, 'Tax', formatINR(q.taxAmount));
    kvRow(g, 'Total', formatINR(q.totalCost));
    kvRow(g, 'Warranty', `${q.warrantyDays} days`);
    if (q.customerNote) banner(c, `Customer note: ${q.customerNote}`, q.status === 'clarification_requested' ? 'info' : 'ok');

    if (booking && ['sent', 'clarification_requested', 'rejected'].includes(q.status)) {
      const actions = el('div', '', c, 'card-actions');
      actionBtn(
        `Send revised quote (v${(q.revision || 1) + 1})`,
        () => openItemizedQuoteModal(booking, user, q, reload),
        actions,
        'main',
      );
    }
  });
}

function renderJobsTab(
  parent: HTMLElement,
  bookings: BookingRecord[],
  quotes: QuotationRecord[],
  ownTech: TechnicianRecord | null,
  user: UserProfileRecord,
  reload: () => Promise<void>,
) {
  const kpiRow = el('div', '', parent, 'kpi-row');
  const kpi = (label: string, val: number) => {
    const c = el('div', '', kpiRow, 'kpi-card');
    el('span', label, c, 'muted');
    el('strong', String(val), c);
  };
  kpi('Assigned jobs', bookings.length);
  kpi('Awaiting quote/approval', bookings.filter((b) => ['in_diagnosis', 'quoted', 'quote_rejected'].includes(b.status)).length);
  kpi('On bench / QC', bookings.filter((b) => ['approved', 'in_repair', 'quality_check', 'awaiting_parts'].includes(b.status)).length);
  kpi('Completed', bookings.filter((b) => b.status === 'completed').length);

  if (ownTech) {
    const avCard = el('div', '', parent, 'box inline-row');
    el('strong', `Availability: ${ownTech.name}`, avCard);
    labeledSelect(avCard, {
      id: 'tech-avail-inline',
      label: 'Status',
      value: String(ownTech.availabilityStatus),
      options: [
        { value: '0', label: 'Available today' },
        { value: '1', label: 'Available tomorrow' },
        { value: '2', label: 'Not available' },
      ],
      onChange: async (v) => {
        try {
          await updateTechnicianAvailability(ownTech.id, Number(v) as 0 | 1 | 2);
          banner(parent, 'Availability updated.', 'ok');
        } catch (err) {
          banner(parent, formatUserFacingError(err), 'error');
        }
      },
    });
  }

  if (bookings.length === 0) {
    emptyState(
      parent,
      'No assigned jobs yet',
      'Administrator-assigned repairs for your verified account UID will appear here automatically.',
    );
    return;
  }

  const latestQuoteByBooking = new Map<string, QuotationRecord>();
  quotes.forEach((q) => {
    const prev = latestQuoteByBooking.get(q.bookingId);
    if (!prev || (q.revision || 1) > (prev.revision || 1)) {
      latestQuoteByBooking.set(q.bookingId, q);
    }
  });

  bookings.forEach((b) => {
    const meta = STATUS_META[b.status] || { label: b.status, description: '', tone: 'neutral' };
    const card = el('article', '', parent, 'box booking-card');
    const top = el('div', '', card, 'card-head');
    const left = el('div', '', top);
    el('h3', `${b.brand} ${b.model}`, left, 'card-title');
    el('small', `${b.id} · Customer: ${b.ownerName}`, left, 'mono muted');
    const tRow = el('div', '', top, 'badge-row');
    badge(tRow, meta.label, meta.tone);
    const lStatus = b.logisticsStatus || buildDefaultLogisticsStatus(b.servicePreference);
    const lMeta = LOGISTICS_META[lStatus];
    if (lMeta) badge(tRow, lMeta.label, lMeta.tone);

    renderProgressTrack(card, b.status);

    const g = el('div', '', card, 'kv-grid');
    kvRow(g, 'Fault', b.faultSlug === 'oth' ? b.faultDescription : b.faultSlug.toUpperCase());
    kvRow(g, 'Description', b.faultDescription || '—');
    kvRow(g, 'Schedule', `${b.pickupDate} (${b.timeSlot})`);
    kvRow(g, 'Address', b.address);
    kvRow(g, 'Estimate', `${formatINR(b.estimate.totalMin)} – ${formatINR(b.estimate.totalMax)}`);
    if (b.etaDate) kvRow(g, 'Updated ETA', b.etaDate);
    if (b.photoSummary) kvRow(g, 'Photo intake note', b.photoSummary);
    if (b.diagnosisNotes) kvRow(g, 'Diagnosis', b.diagnosisNotes);
    if (b.delayReason) banner(card, `Delay reason: ${b.delayReason}`, 'info');
    if (b.disputeReason) banner(card, `Disputed: ${b.disputeReason} (awaiting admin resolution)`, 'error');

    const latestQuote = latestQuoteByBooking.get(b.id);
    if (latestQuote && latestQuote.status === 'clarification_requested') {
      banner(card, `Customer asked for clarification on quote v${latestQuote.revision || 1}: "${latestQuote.customerNote}"`, 'info');
    }

    const actions = el('div', '', card, 'card-actions');
    actionBtn('Track & timeline', () => openTrackingModal(b, user), actions);
    actionBtn('Logistics & custody', () => openLogisticsModal(b, user, reload), actions);

    if (b.status !== 'completed' && b.status !== 'cancelled' && b.status !== 'disputed') {
      const allowed = getAllowedNextStatuses(b.status, user.role === 'admin' ? 'admin' : 'technician');

      const simpleNext = (target: RepairStatus, label: string, primary = false) => {
        if (!allowed.includes(target)) return;
        actionBtn(
          label,
          async () => {
            try {
              await transitionBookingStatus(
                b,
                target,
                user,
                `${STATUS_META[target].label} — updated by ${user.displayName}.`,
              );
              await reload();
            } catch (err) {
              banner(parent, formatUserFacingError(err), 'error');
            }
          },
          actions,
          primary ? 'main' : '',
        );
      };

      simpleNext('collected', 'Mark collected', true);
      if (allowed.includes('in_diagnosis')) {
        actionBtn('Log diagnosis', () => openDiagnosisModal(b, user, reload), actions, b.status === 'collected' ? 'main' : '');
      }
      if (allowed.includes('quoted')) {
        actionBtn(
          latestQuote ? `Revise quote (v${(latestQuote.revision || 1) + 1})` : 'Issue itemized quote',
          () => openItemizedQuoteModal(b, user, latestQuote || null, reload),
          actions,
          b.status === 'in_diagnosis' || b.status === 'quote_rejected' ? 'main' : '',
        );
      }
      simpleNext('in_repair', 'Start repair', b.status === 'approved');
      if (allowed.includes('quality_check')) {
        actionBtn('Quality inspection', () => openQualityCheckModal(b, user, reload), actions, b.status === 'in_repair' ? 'main' : '');
      }
      simpleNext('ready_delivery', 'Mark ready for delivery', b.status === 'quality_check');
      if (allowed.includes('awaiting_parts')) {
        actionBtn('Awaiting parts', () => openPartsModal(b, user, reload), actions);
      }
      if (allowed.includes('delayed')) {
        actionBtn('Report delay', () => openDelayModal(b, user, reload), actions);
      }
      if (b.status === 'ready_delivery' || b.status === 'in_repair') {
        actionBtn(
          'Complete & issue passport',
          () => openCompleteModal(b, user, ownTech, latestQuote || null, reload),
          actions,
          b.status === 'ready_delivery' ? 'main' : '',
        );
      }
    }
  });
}

function openDiagnosisModal(b: BookingRecord, user: UserProfileRecord, reload: () => Promise<void>) {
  showModal(`Diagnosis notes · ${b.id}`, (body, close) => {
    let diag = b.diagnosisNotes || '';
    labeledInput(body, {
      id: 'diag-notes',
      label: 'Inspection findings & fault root cause',
      type: 'textarea',
      value: diag,
      placeholder: 'Document component damage, liquid indicators, battery health, or board shorts.',
      onInput: (v) => (diag = v),
    });
    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Save & move to diagnosis',
      async () => {
        if (diag.trim().length < 5) {
          banner(msgBox, 'Please record at least 5 characters of diagnostic notes.', 'error');
          return;
        }
        try {
          await transitionBookingStatus(b, 'in_diagnosis', user, `Diagnosis started: ${diag.trim()}`, {
            diagnosisNotes: diag.trim(),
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

function openPartsModal(b: BookingRecord, user: UserProfileRecord, reload: () => Promise<void>) {
  showModal(`Spare-part requirements · ${b.id}`, (body, close) => {
    const parts: SparePartItem[] = b.spareParts?.length
      ? b.spareParts.map((p) => ({ ...p }))
      : [{ name: '', quantity: 1, unitCost: 0, available: false }];
    let note = '';
    const rowsWrap = el('div', '', body, 'stack');

    const drawRows = () => {
      rowsWrap.textContent = '';
      parts.forEach((part, idx) => {
        const r = el('div', '', rowsWrap, 'part-row');
        const nameIn = el('input', '', r);
        nameIn.placeholder = 'Part name';
        nameIn.value = part.name;
        nameIn.oninput = () => (part.name = nameIn.value);

        const qtyIn = el('input', '', r);
        qtyIn.type = 'number';
        qtyIn.min = '1';
        qtyIn.value = String(part.quantity);
        qtyIn.oninput = () => (part.quantity = Math.max(1, Number(qtyIn.value) || 1));

        const costIn = el('input', '', r);
        costIn.type = 'number';
        costIn.min = '0';
        costIn.placeholder = 'INR';
        costIn.value = String(part.unitCost || '');
        costIn.oninput = () => (part.unitCost = Math.max(0, Number(costIn.value) || 0));

        const avLabel = el('label', '', r, 'part-avail');
        const cb = el('input', '', avLabel);
        cb.type = 'checkbox';
        cb.checked = part.available;
        cb.onchange = () => (part.available = cb.checked);
        el('span', 'In stock', avLabel);

        if (parts.length > 1) {
          actionBtn('×', () => {
            parts.splice(idx, 1);
            drawRows();
          }, r, 'icon-btn');
        }
      });
    };
    drawRows();

    actionBtn('+ Add part', () => {
      if (parts.length < 10) {
        parts.push({ name: '', quantity: 1, unitCost: 0, available: false });
        drawRows();
      }
    }, body);

    labeledInput(body, {
      id: 'parts-note',
      label: 'Supply / ETA update for customer',
      placeholder: 'e.g., OEM display module ordered; expected in 2 business days.',
      onInput: (v) => (note = v),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Mark awaiting parts',
      async () => {
        const cleanParts = parts.filter((p) => p.name.trim().length > 0);
        if (cleanParts.length === 0) {
          banner(msgBox, 'Add at least one required part.', 'error');
          return;
        }
        try {
          await transitionBookingStatus(
            b,
            'awaiting_parts',
            user,
            note.trim() || `Awaiting ${cleanParts.map((p) => p.name).join(', ')}`,
            { spareParts: cleanParts },
          );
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

function openDelayModal(b: BookingRecord, user: UserProfileRecord, reload: () => Promise<void>) {
  showModal(`Report schedule delay · ${b.id}`, (body, close) => {
    const minDate = new Date().toLocaleDateString('en-CA');
    let etaDate = b.etaDate && b.etaDate >= minDate ? b.etaDate : minDate;
    let reason = '';

    labeledInput(body, {
      id: 'del-eta',
      label: 'Revised estimated completion date',
      type: 'date',
      min: minDate,
      value: etaDate,
      onInput: (v) => (etaDate = v),
    });
    labeledInput(body, {
      id: 'del-reason',
      label: 'Reason for delay',
      type: 'textarea',
      placeholder: 'Explain the delay clearly so the customer stays informed.',
      onInput: (v) => (reason = v),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Save delay notice',
      async () => {
        if (reason.trim().length < 5) {
          banner(msgBox, 'Please provide a brief delay reason.', 'error');
          return;
        }
        try {
          await transitionBookingStatus(b, 'delayed', user, `Delayed (ETA ${etaDate}): ${reason.trim()}`, {
            etaDate,
            delayReason: reason.trim(),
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

function openQualityCheckModal(b: BookingRecord, user: UserProfileRecord, reload: () => Promise<void>) {
  showModal(`Quality inspection · ${b.id}`, (body, close) => {
    const selected = new Set<string>(b.qualityChecks?.length ? b.qualityChecks : DEFAULT_QC_ITEMS);
    let note = '';

    el('p', 'Verify each post-repair safety and functional check before moving to quality inspection.', body, 'muted');
    const wrap = el('div', '', body, 'stack');
    DEFAULT_QC_ITEMS.forEach((item) => {
      const row = el('label', '', wrap, 'check-row');
      const cb = el('input', '', row);
      cb.type = 'checkbox';
      cb.checked = selected.has(item);
      cb.onchange = () => {
        if (cb.checked) selected.add(item);
        else selected.delete(item);
      };
      el('span', item, row);
    });

    labeledInput(body, {
      id: 'qc-note',
      label: 'Inspection note (optional)',
      placeholder: 'All calibration tests passed.',
      onInput: (v) => (note = v),
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    actionBtn(
      'Save QC checks',
      async () => {
        if (selected.size === 0) {
          banner(msgBox, 'Check at least one quality verification item.', 'error');
          return;
        }
        try {
          await transitionBookingStatus(
            b,
            'quality_check',
            user,
            note.trim() || `Passed ${selected.size} quality inspection checks.`,
            { qualityChecks: Array.from(selected) },
          );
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

function openItemizedQuoteModal(
  b: BookingRecord,
  user: UserProfileRecord,
  previousQuote: QuotationRecord | null,
  reload: () => Promise<void>,
) {
  const nextRev = (previousQuote?.revision ?? 0) + 1;
  showModal(
    previousQuote ? `Revise quotation v${previousQuote.revision || 1} → v${nextRev}` : `Itemized quotation · ${b.id}`,
    (body, close) => {
      if (previousQuote) {
        banner(
          body,
          `Issuing revision v${nextRev} will supersede quote v${previousQuote.revision || 1} and require renewed customer approval before repair proceeds.`,
          'info',
        );
      }

      const parts: SparePartItem[] = previousQuote?.spareParts?.length
        ? previousQuote.spareParts.map((p) => ({ ...p }))
        : b.spareParts?.length
          ? b.spareParts.map((p) => ({ ...p }))
          : [{ name: `${b.brand} component`, quantity: 1, unitCost: b.estimate.partsMin, available: true }];

      let diagnosisSummary = previousQuote?.diagnosisSummary || b.diagnosisNotes || '';
      let diagnosisFee = String(previousQuote?.diagnosisFee ?? 0);
      let labourCost = String(previousQuote?.labourCost ?? b.estimate.labour);
      let pickupFee = String(previousQuote?.pickupFee ?? b.estimate.pickupFee);
      let otherCharges = String(previousQuote?.otherCharges ?? 0);
      let estimatedCompletionDate = previousQuote?.estimatedCompletionDate || new Date().toLocaleDateString('en-CA');
      let warrantyDays = String(previousQuote?.warrantyDays ?? 90);
      let warrantyTerms = previousQuote?.warrantyTerms || 'Covers replaced components and labour against manufacturing defects under normal use.';
      let notes = previousQuote?.notes || '';

      labeledInput(body, {
        id: 'qt-diag-sum',
        label: 'Diagnosis summary',
        type: 'textarea',
        value: diagnosisSummary,
        placeholder: 'Root cause and recommended repair approach',
        onInput: (v) => (diagnosisSummary = v),
      });

      el('label', 'Spare parts / components', body, 'field-lbl');
      const partsWrap = el('div', '', body, 'stack');
      const totalBox = el('div', '', body, 'est-breakdown');

      const updateTotalsPreview = () => {
        const partsCost = sumSparePartsCost(parts);
        const totals = computeQuotationTotals({
          diagnosisFee: Number(diagnosisFee) || 0,
          partsCost,
          labourCost: Number(labourCost) || 0,
          pickupFee: Number(pickupFee) || 0,
          otherCharges: Number(otherCharges) || 0,
          taxRatePct: 18,
        });
        totalBox.textContent = '';
        kvRow(totalBox, 'Components subtotal', formatINR(partsCost));
        kvRow(totalBox, 'Pre-tax subtotal', formatINR(totals.subtotal));
        kvRow(totalBox, 'GST / tax (18%)', formatINR(totals.taxAmount));
        kvRow(totalBox, 'Total quote', formatINR(totals.totalCost));
      };

      const drawParts = () => {
        partsWrap.textContent = '';
        parts.forEach((part, idx) => {
          const r = el('div', '', partsWrap, 'part-row');
          const nameIn = el('input', '', r);
          nameIn.placeholder = 'Part name';
          nameIn.value = part.name;
          nameIn.oninput = () => {
            part.name = nameIn.value;
          };

          const qtyIn = el('input', '', r);
          qtyIn.type = 'number';
          qtyIn.min = '1';
          qtyIn.value = String(part.quantity);
          qtyIn.oninput = () => {
            part.quantity = Math.max(1, Number(qtyIn.value) || 1);
            updateTotalsPreview();
          };

          const costIn = el('input', '', r);
          costIn.type = 'number';
          costIn.min = '0';
          costIn.placeholder = 'Unit INR';
          costIn.value = String(part.unitCost);
          costIn.oninput = () => {
            part.unitCost = Math.max(0, Number(costIn.value) || 0);
            updateTotalsPreview();
          };

          const avLabel = el('label', '', r, 'part-avail');
          const cb = el('input', '', avLabel);
          cb.type = 'checkbox';
          cb.checked = part.available;
          cb.onchange = () => (part.available = cb.checked);
          el('span', 'Stock', avLabel);

          if (parts.length > 1) {
            actionBtn('×', () => {
              parts.splice(idx, 1);
              drawParts();
              updateTotalsPreview();
            }, r, 'icon-btn');
          }
        });
      };
      drawParts();
      actionBtn('+ Add part line item', () => {
        if (parts.length < 10) {
          parts.push({ name: '', quantity: 1, unitCost: 0, available: true });
          drawParts();
          updateTotalsPreview();
        }
      }, body);

      const numGrid = el('div', '', body, 'kv-grid');
      labeledInput(numGrid, { id: 'qt-diag-fee', label: 'Diagnosis fee (INR)', type: 'number', value: diagnosisFee, onInput: (v) => { diagnosisFee = v; updateTotalsPreview(); } });
      labeledInput(numGrid, { id: 'qt-labour', label: 'Labour cost (INR)', type: 'number', value: labourCost, onInput: (v) => { labourCost = v; updateTotalsPreview(); } });
      labeledInput(numGrid, { id: 'qt-pickup', label: 'Pickup fee (INR)', type: 'number', value: pickupFee, onInput: (v) => { pickupFee = v; updateTotalsPreview(); } });
      labeledInput(numGrid, { id: 'qt-other', label: 'Other charges (INR)', type: 'number', value: otherCharges, onInput: (v) => { otherCharges = v; updateTotalsPreview(); } });
      labeledInput(numGrid, { id: 'qt-eta', label: 'Estimated completion', type: 'date', value: estimatedCompletionDate, onInput: (v) => (estimatedCompletionDate = v) });
      labeledInput(numGrid, { id: 'qt-war-days', label: 'Warranty days', type: 'number', value: warrantyDays, onInput: (v) => (warrantyDays = v) });

      labeledInput(body, { id: 'qt-war-terms', label: 'Warranty terms', type: 'textarea', value: warrantyTerms, onInput: (v) => (warrantyTerms = v) });
      labeledInput(body, { id: 'qt-notes', label: 'Additional notes for customer', type: 'textarea', value: notes, onInput: (v) => (notes = v) });

      // Side-by-side spare-part options for customer selection
      el('label', 'Optional: offer compatible spare-part options for side-by-side comparison (max 6)', body, 'field-lbl');
      const selectedPartOptions = new Map<string, QuotePartOption>();
      (previousQuote?.partOptions || []).forEach((opt) => selectedPartOptions.set(opt.optionId, opt));
      const optBox = el('div', '', body, 'part-opt-check-list');
      el('small', 'Loading spare-part catalogue…', optBox, 'muted');
      void loadSparePartsCatalog().then((res) => {
        optBox.textContent = '';
        const matched = filterCompatibleParts(res.items, {
          deviceSlug: b.deviceCategorySlug,
          faultSlug: b.faultSlug,
        });
        const listToShow: PartCatalogItem[] = matched.length > 0 ? matched : res.items.slice(0, 8);
        if (listToShow.length === 0) {
          el('small', 'No catalogue entries available.', optBox, 'muted');
          return;
        }
        listToShow.forEach((part) => {
          const row = el('label', '', optBox, 'check-row');
          const cb = el('input', '', row);
          cb.type = 'checkbox';
          cb.checked = selectedPartOptions.has(part.id);
          cb.onchange = () => {
            if (cb.checked) {
              if (selectedPartOptions.size >= 6) {
                cb.checked = false;
                return;
              }
              selectedPartOptions.set(part.id, partToQuoteOption(part));
            } else {
              selectedPartOptions.delete(part.id);
            }
          };
          const prov = deriveProvenanceStatus(part);
          el(
            'span',
            `${part.name} · ${PART_CLASSIFICATION_META[part.classification].shortLabel} · ${formatINR(part.priceInr)} · ${PROVENANCE_META[prov].label}`,
            row,
          );
        });
      });

      updateTotalsPreview();

      const msgBox = el('div', '', body);
      const bar = el('div', '', body, 'bar');
      actionBtn('Cancel', close, bar);
      const sendBtn = actionBtn(
        previousQuote ? `Send revised quote v${nextRev}` : 'Send quotation',
        async () => {
          msgBox.textContent = '';
          const cleanParts = parts.filter((p) => p.name.trim().length > 0);
          const partsCost = sumSparePartsCost(cleanParts);
          const dFee = Math.max(0, Number(diagnosisFee) || 0);
          const lFee = Math.max(0, Number(labourCost) || 0);
          const pFee = Math.max(0, Number(pickupFee) || 0);
          const oFee = Math.max(0, Number(otherCharges) || 0);
          const totals = computeQuotationTotals({
            diagnosisFee: dFee,
            partsCost,
            labourCost: lFee,
            pickupFee: pFee,
            otherCharges: oFee,
            taxRatePct: 18,
          });
          const wd = Math.round(Number(warrantyDays) || 0);
          const check = validateQuotationInput({
            partsCost,
            labourCost: lFee,
            pickupFee: pFee,
            taxAmount: totals.taxAmount,
            warrantyDays: wd,
          });
          if (!check.valid) {
            banner(msgBox, Object.values(check.errors)[0], 'error');
            return;
          }
          sendBtn.disabled = true;
          try {
            await issueItemizedQuotation(
              b,
              {
                diagnosisSummary: diagnosisSummary.trim(),
                diagnosisFee: dFee,
                partsCost,
                labourCost: lFee,
                pickupFee: pFee,
                otherCharges: oFee,
                taxAmount: totals.taxAmount,
                totalCost: totals.totalCost,
                estimatedCompletionDate,
                warrantyDays: wd,
                warrantyTerms: warrantyTerms.trim(),
                spareParts: cleanParts,
                partOptions: Array.from(selectedPartOptions.values()),
                notes: notes.trim(),
              },
              user,
              previousQuote,
            );
            close();
            await reload();
          } catch (err) {
            banner(msgBox, formatUserFacingError(err), 'error');
            sendBtn.disabled = false;
          }
        },
        bar,
        'main',
      );
    },
  );
}

function openCompleteModal(
  b: BookingRecord,
  user: UserProfileRecord,
  ownTech: TechnicianRecord | null,
  latestQuote: QuotationRecord | null,
  reload: () => Promise<void>,
) {
  showModal(`Complete repair & issue passport · ${b.id}`, (body, close) => {
    let diagnosis = b.diagnosisNotes || latestQuote?.diagnosisSummary || '';
    let workPerformed = '';
    const seededParts = (b.spareParts || latestQuote?.spareParts || [])
      .map((p) => p.name.trim())
      .filter(Boolean);
    const chosenOpt = latestQuote?.partOptions?.find((o) => o.optionId === latestQuote.selectedPartOptionId);
    const authRows: AuthenticityRecord[] = chosenOpt
      ? [
          {
            partName: chosenOpt.name,
            grade: classToLegacyGrade(chosenOpt.classification),
            classification: chosenOpt.classification,
            manufacturer: chosenOpt.manufacturer,
            supplier: chosenOpt.supplier,
            mfrPartRef: chosenOpt.mfrPartRef || '',
            supplierInvoiceRef: chosenOpt.supplierInvoiceRef || '',
            batchCode: chosenOpt.batchNumber || '',
            docSha256Hex: chosenOpt.docSha256Hex || '',
            qrLabelOnly: Boolean(chosenOpt.qrLabelOnly),
            verified: false,
            partId: chosenOpt.partId,
          },
        ]
      : seededParts.length
        ? seededParts.map((name) => ({
            partName: name,
            grade: 'oem' as PartAuthenticity,
            classification: 'oem_supplied',
            manufacturer: '',
            supplier: '',
            mfrPartRef: '',
            supplierInvoiceRef: '',
            batchCode: '',
            docFileName: '',
            docSha256Hex: '',
            qrLabelOnly: false,
            verified: false,
          }))
        : [];
    let maintenanceNotes = '';
    let finalCost = String(latestQuote?.status === 'approved' ? latestQuote.totalCost : b.estimate.totalMin);
    let warrantyDays = String(latestQuote?.warrantyDays ?? 90);
    let warrantyCoverage = latestQuote?.warrantyTerms || 'Covers replaced parts and workmanship defects under normal use.';

    if (latestQuote?.selectedPartSnapshot) {
      banner(body, `Customer selected component: ${latestQuote.selectedPartSnapshot}`, 'ok');
    }

    labeledInput(body, { id: 'rec-diag', label: 'Final diagnosis', type: 'textarea', value: diagnosis, onInput: (v) => (diagnosis = v) });
    labeledInput(body, { id: 'rec-work', label: 'Work performed', type: 'textarea', onInput: (v) => (workPerformed = v) });

    el('label', 'Replaced components & provenance documentation', body, 'field-lbl');
    el(
      'small',
      'Technicians record component details & supporting documentation (never self-marked Verified). Independent Verified status requires administrator attestation. A QR sticker alone is never proof of authenticity.',
      body,
      'muted small-note',
    );
    const authWrap = el('div', '', body, 'stack');
    const drawAuthRows = () => {
      authWrap.textContent = '';
      if (authRows.length === 0) {
        el('p', 'No components listed. Add a component if physical parts were replaced.', authWrap, 'muted small-note');
      }
      authRows.forEach((row, idx) => {
        const card = el('div', '', authWrap, 'auth-row-card');
        const head = el('div', '', card, 'card-head');
        const statusSlot = el('div', '', head, 'badge-row');
        const updateTier = () => {
          const derived = deriveProvenanceStatus({
            mfrPartRef: row.mfrPartRef,
            supplierInvoiceRef: row.supplierInvoiceRef,
            batchNumber: row.batchCode,
            docSha256Hex: row.docSha256Hex,
            qrLabelOnly: row.qrLabelOnly,
            attestedVerified: false,
          });
          row.provenanceStatus = derived;
          row.verified = false;
          statusSlot.textContent = '';
          badge(statusSlot, PROVENANCE_META[derived].label, PROVENANCE_META[derived].tone);
          if (row.qrLabelOnly) badge(statusSlot, 'QR only ≠ proof', 'warn');
        };
        el('strong', `Component #${idx + 1}`, head);
        actionBtn('Remove', () => {
          authRows.splice(idx, 1);
          drawAuthRows();
        }, head, 'danger-btn');

        const grid = el('div', '', card, 'kv-grid');
        const nameIn = el('input', '', grid);
        nameIn.placeholder = 'Part name';
        nameIn.value = row.partName;
        nameIn.oninput = () => (row.partName = nameIn.value);

        const classSel = el('select', '', grid);
        PART_CLASSIFICATIONS.forEach((c) => {
          const opt = el('option', PART_CLASSIFICATION_META[c].label, classSel);
          opt.value = c;
          if ((row.classification || 'oem_supplied') === c) opt.selected = true;
        });
        classSel.onchange = () => {
          row.classification = classSel.value as PartClassification;
          row.grade = classToLegacyGrade(row.classification);
        };

        const mfrIn = el('input', '', grid);
        mfrIn.placeholder = 'Manufacturer';
        mfrIn.value = row.manufacturer || '';
        mfrIn.oninput = () => (row.manufacturer = mfrIn.value);

        const supIn = el('input', '', grid);
        supIn.placeholder = 'Supplier';
        supIn.value = row.supplier || '';
        supIn.oninput = () => (row.supplier = supIn.value);

        const mfrRefIn = el('input', '', grid);
        mfrRefIn.placeholder = 'Manufacturer part ref';
        mfrRefIn.value = row.mfrPartRef || '';
        mfrRefIn.oninput = () => {
          row.mfrPartRef = mfrRefIn.value;
          updateTier();
        };

        const invIn = el('input', '', grid);
        invIn.placeholder = 'Supplier invoice ref';
        invIn.value = row.supplierInvoiceRef || '';
        invIn.oninput = () => {
          row.supplierInvoiceRef = invIn.value;
          updateTier();
        };

        const batchIn = el('input', '', grid);
        batchIn.placeholder = 'Batch / lot #';
        batchIn.value = row.batchCode || '';
        batchIn.oninput = () => {
          row.batchCode = batchIn.value;
          updateTier();
        };

        const docIn = el('input', '', grid);
        docIn.type = 'file';
        docIn.title = 'Attach invoice/doc (stores SHA-256 hash only)';
        docIn.onchange = async () => {
          const f = docIn.files?.[0];
          if (!f) return;
          try {
            row.docFileName = f.name;
            row.docSha256Hex = await sha256FileHex(f);
            updateTier();
          } catch {
            // ignore hash failure
          }
        };

        const qrLbl = el('label', '', card, 'check-row');
        const qrCb = el('input', '', qrLbl);
        qrCb.type = 'checkbox';
        qrCb.checked = Boolean(row.qrLabelOnly);
        qrCb.onchange = () => {
          row.qrLabelOnly = qrCb.checked;
          updateTier();
        };
        el('span', 'QR sticker only (no invoice/manufacturer documentation on file)', qrLbl);

        updateTier();
      });
    };
    drawAuthRows();
    actionBtn('+ Add replaced component', () => {
      if (authRows.length < 10) {
        authRows.push({
          partName: '',
          grade: 'oem',
          classification: 'oem_supplied',
          manufacturer: '',
          supplier: '',
          mfrPartRef: '',
          supplierInvoiceRef: '',
          batchCode: '',
          docFileName: '',
          docSha256Hex: '',
          qrLabelOnly: false,
          verified: false,
        });
        drawAuthRows();
      }
    }, body);

    labeledInput(body, {
      id: 'rec-maint',
      label: 'Maintenance recommendations (shown on Digital Repair Passport)',
      type: 'textarea',
      placeholder: 'e.g., Avoid fast charging overnight for 48 hours; inspect seal annually.',
      onInput: (v) => (maintenanceNotes = v),
    });
    labeledInput(body, { id: 'rec-cost', label: 'Final cost (INR)', type: 'number', value: finalCost, onInput: (v) => (finalCost = v) });
    labeledInput(body, { id: 'rec-wdays', label: 'Warranty duration (days)', type: 'number', value: warrantyDays, onInput: (v) => (warrantyDays = v) });
    labeledInput(body, { id: 'rec-wcov', label: 'Warranty coverage', type: 'textarea', value: warrantyCoverage, onInput: (v) => (warrantyCoverage = v) });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    const submitBtn = actionBtn(
      'Save record, warranty & passport',
      async () => {
        msgBox.textContent = '';
        if (diagnosis.trim().length < 3 || workPerformed.trim().length < 3) {
          banner(msgBox, 'Diagnosis and work performed are required.', 'error');
          return;
        }
        submitBtn.disabled = true;
        try {
          const cleanAuth = authRows.filter((a) => a.partName.trim().length > 0);
          const res = await createRepairRecordAndWarranty({
            booking: b,
            technicianUid: user.uid,
            technicianName: user.displayName,
            verifiedTechBadge: Boolean(ownTech && isApprovedVerifiedTechnician(ownTech)),
            diagnosis,
            workPerformed,
            partsReplaced: cleanAuth.map((a) => a.partName.trim()),
            partsAuthenticity: cleanAuth,
            qualityChecks: b.qualityChecks || [],
            maintenanceNotes: maintenanceNotes.trim(),
            finalCost: Number(finalCost) || 0,
            warrantyDays: Number(warrantyDays) || 90,
            warrantyCoverage,
          });
          await appendBookingEvent(
            b.id,
            user,
            'completed',
            b.status,
            'completed',
            `Repair completed. Record ${res.recordId}, passport ${res.passportId} (verify ${res.verifyCode}), and ${warrantyDays}-day warranty ${res.warrantyId} issued.`,
          );
          await createNotification(
            b.ownerId,
            b.id,
            'Repair completed & Digital Repair Passport issued',
            `Your ${b.brand} ${b.model} repair is complete. Passport ${res.passportId} and verification code ${res.verifyCode} are ready with a ${warrantyDays}-day warranty.`,
            'success',
          );
          body.textContent = '';
          banner(
            body,
            `Repair completed and Digital Repair Passport issued!\nPassport ID: ${res.passportId} · Verify code: ${res.verifyCode} · Warranty ID: ${res.warrantyId}`,
            'ok',
          );
          el('p', `Integrity SHA-256: ${res.recordHash}`, body, 'mono muted');
          const doneBar = el('div', '', body, 'bar');
          actionBtn('Done', async () => {
            close();
            await reload();
          }, doneBar, 'main');
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
          submitBtn.disabled = false;
        }
      },
      bar,
      'main',
    );
  });
}
