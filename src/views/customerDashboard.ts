import { D } from '../data.js';
import { tr } from '../i18n';
import { DEVICE_SLUGS, formatDurationRange, formatINR } from '../utils/pricing';
import { STATUS_META, canTransition } from '../utils/lifecycle';
import { validateDeviceInput } from '../utils/validation';
import {
  claimWarranty,
  createDevice,
  deleteDevice,
  listCustomerBookings,
  listCustomerQuotations,
  listCustomerRepairRecords,
  listCustomerWarranties,
  listUserDevices,
  rescheduleBooking,
  respondToQuotationV2,
  transitionBookingStatus,
  updateOwnProfile,
  type BookingRecord,
  type DeviceProfileRecord,
  type QuotationRecord,
  type RepairRecordDoc,
  type UserProfileRecord,
  type WarrantyRecord,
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
  AUTHENTICITY_LABELS,
  LOGISTICS_META,
  WARRANTY_STATUS_META,
  buildDefaultLogisticsStatus,
  daysRemaining,
  generatePassportId,
  getEffectiveWarrantyStatus,
} from '../utils/logistics';
import {
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  computeOptionQuoteTotal,
  type QuotePartOption,
} from '../utils/parts';
import { renderPartComparisonGrid } from '../ui/partComparison';
import { openDecisionModal } from '../ui/decisionPanel';

type DashTab = 'bookings' | 'devices' | 'quotes' | 'warranties' | 'notifications' | 'profile';

export interface DashboardContext {
  container: HTMLElement;
  lang: number;
  userProfile: UserProfileRecord;
  onStartBooking: (prefillDevice?: DeviceProfileRecord) => void;
  onProfileUpdated: (profile: UserProfileRecord) => void;
  onNavigate: (hash: string) => void;
}

let activeTab: DashTab = 'bookings';

export function renderCustomerDashboard(ctx: DashboardContext): void {
  const { container, lang, userProfile } = ctx;
  container.textContent = '';

  const head = el('div', '', container, 'page-head');
  const titleWrap = el('div', '', head);
  el('h2', `Welcome, ${userProfile.displayName}`, titleWrap);
  el('p', `${userProfile.email} · Role: ${userProfile.role}`, titleWrap, 'muted');

  const actions = el('div', '', head, 'head-actions');
  if (userProfile.role === 'technician' || userProfile.role === 'admin') {
    actionBtn(tr('navTech', lang), () => ctx.onNavigate('technician'), actions);
  } else {
    actionBtn(tr('navApplyTech', lang), () => ctx.onNavigate('apply-tech'), actions);
  }
  if (userProfile.role === 'admin') {
    actionBtn(tr('navAdmin', lang), () => ctx.onNavigate('admin'), actions);
  }
  actionBtn('+ New repair', () => ctx.onStartBooking(), actions, 'main');

  const tabs = el('div', '', container, 'tabs');
  tabs.setAttribute('role', 'tablist');
  const tabDefs: Array<{ id: DashTab; label: string }> = [
    { id: 'bookings', label: tr('myBookings', lang) },
    { id: 'devices', label: tr('savedDevices', lang) },
    { id: 'quotes', label: tr('myRecords', lang) },
    { id: 'warranties', label: tr('myWarranties', lang) },
    { id: 'notifications', label: tr('notificationsTab', lang) },
    { id: 'profile', label: 'Profile' },
  ];

  const panel = el('div', '', container, 'tab-panel');
  panel.setAttribute('role', 'tabpanel');

  const redrawTabs = () => {
    tabs.textContent = '';
    tabDefs.forEach((td) => {
      const b = actionBtn(
        td.label,
        () => {
          activeTab = td.id;
          redrawTabs();
          void loadPanel();
        },
        tabs,
        activeTab === td.id ? 'tab-on' : '',
      );
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(activeTab === td.id));
    });
  };

  async function loadPanel() {
    panel.textContent = '';
    if (activeTab === 'profile') {
      renderProfileTab(panel, ctx);
      return;
    }
    if (activeTab === 'notifications') {
      await renderNotificationsPanel(panel, userProfile.uid);
      return;
    }

    loadingState(panel, 'Loading your records from Firestore…');
    try {
      if (activeTab === 'bookings') {
        const items = await listCustomerBookings(userProfile.uid);
        items.sort((a, b) => b.id.localeCompare(a.id));
        panel.textContent = '';
        renderBookingsList(panel, items, ctx, loadPanel);
      } else if (activeTab === 'devices') {
        const items = await listUserDevices(userProfile.uid);
        panel.textContent = '';
        renderDevicesList(panel, items, ctx, loadPanel);
      } else if (activeTab === 'quotes') {
        const [quotes, records, bookings] = await Promise.all([
          listCustomerQuotations(userProfile.uid),
          listCustomerRepairRecords(userProfile.uid),
          listCustomerBookings(userProfile.uid),
        ]);
        quotes.sort((a, b) => b.id.localeCompare(a.id));
        panel.textContent = '';
        renderQuotesAndRecords(panel, quotes, records, bookings, userProfile, ctx.onNavigate, loadPanel);
      } else if (activeTab === 'warranties') {
        const items = await listCustomerWarranties(userProfile.uid);
        panel.textContent = '';
        renderWarrantiesList(panel, items, ctx.onNavigate, loadPanel);
      }
    } catch (error) {
      panel.textContent = '';
      banner(panel, formatUserFacingError(error), 'error');
    }
  }

  redrawTabs();
  void loadPanel();
}

function statusBadgeKind(status: string): string {
  const meta = STATUS_META[status as keyof typeof STATUS_META];
  if (meta) return meta.tone;
  if (status === 'approved' || status === 'active') return 'ok';
  if (status === 'rejected' || status === 'expired') return 'warn';
  if (status === 'sent' || status === 'clarification_requested' || status === 'claimed') return 'accent';
  return 'neutral';
}

function renderBookingsList(
  parent: HTMLElement,
  items: BookingRecord[],
  ctx: DashboardContext,
  reload: () => Promise<void>,
) {
  const summary = el('div', '', parent, 'kpi-row');
  const activeCount = items.filter((b) => !['completed', 'cancelled'].includes(b.status)).length;
  const completedCount = items.filter((b) => b.status === 'completed').length;
  const disputeCount = items.filter((b) => b.status === 'disputed' || b.status === 'delayed' || b.status === 'awaiting_parts').length;
  const kpi = (label: string, val: number) => {
    const c = el('div', '', summary, 'kpi-card');
    el('span', label, c, 'muted');
    el('strong', String(val), c);
  };
  kpi('Total bookings', items.length);
  kpi('Active repairs', activeCount);
  kpi('Attention needed', disputeCount);
  kpi('Completed', completedCount);

  if (items.length === 0) {
    emptyState(
      parent,
      'No bookings yet',
      'Book your first device repair to get an itemized estimate, booking ID, synchronized tracking, and warranty coverage.',
      { label: 'Book a repair', onClick: () => ctx.onStartBooking() },
    );
    return;
  }

  const list = el('div', '', parent, 'stack');
  items.forEach((b) => {
    const meta = STATUS_META[b.status] || { label: b.status, description: '', tone: 'neutral' };
    const card = el('article', '', list, 'box booking-card');
    const top = el('div', '', card, 'card-head');
    const left = el('div', '', top);
    el('h3', `${b.brand} ${b.model}`, left, 'card-title');
    el('small', `Booking ID: ${b.id}`, left, 'mono muted');
    const tags = el('div', '', top, 'badge-row');
    badge(tags, meta.label, meta.tone);
    const logStatus = b.logisticsStatus || buildDefaultLogisticsStatus(b.servicePreference);
    const logMeta = LOGISTICS_META[logStatus];
    if (logMeta) {
      badge(tags, logMeta.label, logMeta.tone);
    }
    if (b.isDemo || b.estimate?.isDemoEstimate) {
      badge(tags, 'Sample estimate', 'neutral');
    }

    renderProgressTrack(card, b.status);

    const details = el('div', '', card, 'kv-grid');
    const catNames = D[b.deviceCategoryIndex]?.[1] as string[] | undefined;
    kvRow(details, 'Category', catNames?.[ctx.lang] || catNames?.[0] || b.deviceCategorySlug);
    kvRow(details, 'Fault', b.faultSlug === 'oth' ? b.faultDescription : b.faultSlug.toUpperCase());
    kvRow(details, 'Technician', b.technicianName);
    kvRow(details, 'Service', `${b.servicePreference.replace('_', ' ')} · ${b.urgency}`);
    kvRow(details, 'Schedule', `${b.pickupDate} (${b.timeSlot})`);
    kvRow(details, 'Area', b.area);
    kvRow(
      details,
      'Estimate range',
      `${formatINR(b.estimate.totalMin)} – ${formatINR(b.estimate.totalMax)}`,
    );
    kvRow(
      details,
      'Est. duration',
      formatDurationRange(b.estimate.durationMinHours, b.estimate.durationMaxHours),
    );
    if (b.etaDate) {
      kvRow(details, 'Updated ETA', b.etaDate);
    }

    if (b.aiClassification?.summary) {
      banner(
        card,
        `Gemini triage (${b.aiClassification.severity || 'medium'} severity, ${b.aiClassification.confidence || 'medium'} confidence): ${b.aiClassification.summary}`,
        'info',
      );
    }
    if (b.delayReason) {
      banner(card, `Delay notice: ${b.delayReason}`, 'info');
    }
    if (b.disputeReason) {
      banner(card, `Dispute opened: ${b.disputeReason}${b.disputeResolution ? ` — Resolution: ${b.disputeResolution}` : ''}`, 'error');
    }
    if (b.statusNote) {
      el('p', `Latest update: ${b.statusNote}`, card, 'muted small-note');
    }

    const row = el('div', '', card, 'card-actions');
    actionBtn('Track & timeline', () => openTrackingModal(b, ctx.userProfile), row, 'main');
    actionBtn('Logistics & custody', () => openLogisticsModal(b, ctx.userProfile, reload), row);
    actionBtn(
      'Repair vs. Replace?',
      () =>
        openDecisionModal({
          deviceCategorySlug: b.deviceCategorySlug,
          brand: b.brand,
          model: b.model,
          estimatedRepairCostInr: Math.round((b.estimate.totalMin + b.estimate.totalMax) / 2),
        }),
      row,
    );
    actionBtn('Compare parts', () => ctx.onNavigate(`parts?device=${encodeURIComponent(b.deviceCategorySlug)}&fault=${encodeURIComponent(b.faultSlug)}`), row);
    if (b.deviceId) {
      actionBtn('Repair passport', () => ctx.onNavigate(`passport/${b.deviceId}`), row);
    }

    if (b.status === 'pending' || b.status === 'confirmed' || b.status === 'assigned') {
      actionBtn(
        tr('reschedule', ctx.lang),
        () => openRescheduleModal(b, reload),
        row,
      );
    }
    if (canTransition(b.status, 'completed', 'customer')) {
      actionBtn(
        'Confirm delivery',
        async () => {
          try {
            await transitionBookingStatus(
              b,
              'completed',
              ctx.userProfile,
              'Customer confirmed device delivery and completion.',
            );
            await reload();
          } catch (err) {
            banner(parent, formatUserFacingError(err), 'error');
          }
        },
        row,
        'main',
      );
    }
    if (b.status === 'quoted') {
      actionBtn(
        'Review quotation',
        () => {
          activeTab = 'quotes';
          void renderCustomerDashboard(ctx);
        },
        row,
      );
    }
    if (canTransition(b.status, 'disputed', 'customer')) {
      actionBtn('Raise dispute', () => openDisputeModal(b, ctx.userProfile, reload), row);
    }
    if (canTransition(b.status, 'cancelled', 'customer')) {
      actionBtn(
        tr('cancel', ctx.lang),
        () => openCancelModal(b, ctx.userProfile, reload),
        row,
        'danger-btn',
      );
    }
  });
}

function openRescheduleModal(b: BookingRecord, reload: () => Promise<void>) {
  showModal(`Reschedule ${b.id}`, (body, close) => {
    const minDate = new Date().toLocaleDateString('en-CA');
    let nextDate = b.pickupDate >= minDate ? b.pickupDate : minDate;
    let nextSlot: 'morning' | 'afternoon' | 'evening' = b.timeSlot;
    let nextAddr = b.address;

    labeledInput(body, {
      id: 'resched-date',
      label: 'New pickup date',
      type: 'date',
      min: minDate,
      value: nextDate,
      onInput: (v) => {
        nextDate = v;
      },
    });
    labeledSelect(body, {
      id: 'resched-slot',
      label: 'Preferred time slot',
      value: nextSlot,
      options: [
        { value: 'morning', label: 'Morning (9–12)' },
        { value: 'afternoon', label: 'Afternoon (12–4)' },
        { value: 'evening', label: 'Evening (4–7)' },
      ],
      onChange: (v) => {
        nextSlot = v as 'morning' | 'afternoon' | 'evening';
      },
    });
    labeledInput(body, {
      id: 'resched-addr',
      label: 'Address',
      type: 'textarea',
      value: nextAddr,
      onInput: (v) => {
        nextAddr = v;
      },
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Close', close, bar);
    const save = actionBtn(
      'Save new schedule',
      async () => {
        msgBox.textContent = '';
        if (!nextDate || nextDate < minDate) {
          banner(msgBox, `Date must be on or after ${minDate}.`, 'error');
          return;
        }
        if (nextAddr.trim().length < 5) {
          banner(msgBox, 'Please provide a valid address (at least 5 characters).', 'error');
          return;
        }
        save.disabled = true;
        try {
          await rescheduleBooking(b.id, {
            pickupDate: nextDate,
            timeSlot: nextSlot,
            address: nextAddr,
            statusNote: `Rescheduled by customer to ${nextDate} (${nextSlot})`,
          });
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
          save.disabled = false;
        }
      },
      bar,
      'main',
    );
  });
}

function openCancelModal(b: BookingRecord, user: UserProfileRecord, reload: () => Promise<void>) {
  showModal(`Cancel ${b.id}`, (body, close) => {
    let reason = '';
    el('p', `Cancel repair booking for ${b.brand} ${b.model}? This cannot be undone.`, body);
    labeledInput(body, {
      id: 'cancel-reason',
      label: 'Cancellation reason (optional)',
      placeholder: 'Changed plans, resolved issue, etc.',
      onInput: (v) => {
        reason = v;
      },
    });
    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Keep booking', close, bar);
    const confirm = actionBtn(
      'Confirm cancellation',
      async () => {
        confirm.disabled = true;
        try {
          await transitionBookingStatus(
            b,
            'cancelled',
            user,
            reason.trim() || 'Cancelled by customer',
          );
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
          confirm.disabled = false;
        }
      },
      bar,
      'danger-btn',
    );
  });
}

function openDisputeModal(b: BookingRecord, user: UserProfileRecord, reload: () => Promise<void>) {
  showModal(`Raise dispute · ${b.id}`, (body, close) => {
    let reason = '';
    el(
      'p',
      'Disputes pause normal status changes and notify an administrator for independent review.',
      body,
      'muted',
    );
    labeledInput(body, {
      id: 'disp-reason',
      label: 'Describe the issue',
      type: 'textarea',
      placeholder: 'Delay without notice, unexpected charge, quality concern, etc.',
      onInput: (v) => (reason = v),
    });
    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    const submit = actionBtn(
      'Open dispute',
      async () => {
        if (reason.trim().length < 10) {
          banner(msgBox, 'Please describe the issue in at least 10 characters.', 'error');
          return;
        }
        submit.disabled = true;
        try {
          await transitionBookingStatus(b, 'disputed', user, `Dispute opened: ${reason.trim()}`, {
            disputeReason: reason.trim(),
          });
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
          submit.disabled = false;
        }
      },
      bar,
      'danger-btn',
    );
  });
}

function renderDevicesList(
  parent: HTMLElement,
  items: DeviceProfileRecord[],
  ctx: DashboardContext,
  reload: () => Promise<void>,
) {
  const bar = el('div', '', parent, 'section-head');
  el('p', 'Save your phones, laptops, and appliances for faster repeat bookings and warranty history.', bar, 'muted');
  actionBtn('+ Add device', () => openAddDeviceModal(ctx.userProfile.uid, reload), bar, 'main');

  if (items.length === 0) {
    emptyState(parent, 'No saved devices', 'Add a device profile to reuse its brand, model, and notes during booking.');
    return;
  }

  const grid = el('div', '', parent, 'grid');
  items.forEach((dev) => {
    const c = el('article', '', grid, 'box');
    const devNames = D[dev.categoryIndex]?.[1] as string[] | undefined;
    const passportId = dev.passportId || generatePassportId(dev.id);
    const top = el('div', '', c, 'card-head');
    el('small', devNames?.[ctx.lang] || devNames?.[0] || dev.categorySlug, top, 'muted');
    badge(top, passportId, 'neutral');
    el('h3', `${dev.brand} ${dev.model}`, c, 'card-title');
    el('p', `Purchased: ${dev.purchaseYear}${dev.serialNote ? ` · ${dev.serialNote}` : ''}`, c, 'muted');
    if (dev.notes) el('p', dev.notes, c, 'small-note');
    const row = el('div', '', c, 'card-actions');
    actionBtn('Repair passport', () => ctx.onNavigate(`passport/${dev.id}`), row, 'main');
    actionBtn('Book repair', () => ctx.onStartBooking(dev), row);
    actionBtn(
      'Remove',
      async () => {
        try {
          await deleteDevice(dev.id);
          await reload();
        } catch (err) {
          banner(parent, formatUserFacingError(err), 'error');
        }
      },
      row,
      'danger-btn',
    );
  });
}

function openAddDeviceModal(uid: string, reload: () => Promise<void>) {
  showModal('Add device profile', (body, close) => {
    let categoryIndex = 0;
    let brand = '';
    let model = '';
    let purchaseYear = String(new Date().getFullYear());
    let serialNote = '';
    let notes = '';

    labeledSelect(body, {
      id: 'dev-cat',
      label: 'Category',
      value: '0',
      options: D.map((d, i) => ({ value: String(i), label: (d[1] as string[])[0] })),
      onChange: (v) => {
        categoryIndex = Number(v);
      },
    });
    labeledInput(body, {
      id: 'dev-brand',
      label: 'Brand',
      placeholder: 'Samsung, Apple, Dell, LG…',
      onInput: (v) => {
        brand = v;
      },
    });
    labeledInput(body, {
      id: 'dev-model',
      label: 'Model',
      placeholder: 'Galaxy S23, Inspiron 15…',
      onInput: (v) => {
        model = v;
      },
    });
    labeledInput(body, {
      id: 'dev-year',
      label: 'Purchase year',
      type: 'number',
      min: '1990',
      max: '2035',
      value: purchaseYear,
      onInput: (v) => {
        purchaseYear = v;
      },
    });
    labeledInput(body, {
      id: 'dev-serial',
      label: 'Serial / asset note (optional)',
      placeholder: 'Last 4 digits only',
      onInput: (v) => {
        serialNote = v;
      },
    });
    labeledInput(body, {
      id: 'dev-notes',
      label: 'Notes (optional)',
      type: 'textarea',
      onInput: (v) => {
        notes = v;
      },
    });

    const msgBox = el('div', '', body);
    const bar = el('div', '', body, 'bar');
    actionBtn('Cancel', close, bar);
    const save = actionBtn(
      'Save device',
      async () => {
        msgBox.textContent = '';
        const check = validateDeviceInput({
          categoryIndex,
          brand,
          model,
          purchaseYear: Number(purchaseYear),
          serialNote,
          notes,
        });
        if (!check.valid) {
          banner(msgBox, Object.values(check.errors)[0], 'error');
          return;
        }
        save.disabled = true;
        try {
          await createDevice(uid, {
            categoryIndex,
            categorySlug: DEVICE_SLUGS[categoryIndex],
            brand,
            model,
            serialNote,
            purchaseYear: Number(purchaseYear),
            notes,
          });
          close();
          await reload();
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
          save.disabled = false;
        }
      },
      bar,
      'main',
    );
  });
}

function renderQuotesAndRecords(
  parent: HTMLElement,
  quotes: QuotationRecord[],
  records: RepairRecordDoc[],
  bookings: BookingRecord[],
  user: UserProfileRecord,
  onNavigate: (hash: string) => void,
  reload: () => Promise<void>,
) {
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  el('h3', 'Itemized quotations', parent);
  if (quotes.length === 0) {
    emptyState(parent, 'No formal quotations yet', 'After bench inspection, your technician will send an itemized quote here for approval, clarification, or decline.');
  } else {
    const qList = el('div', '', parent, 'stack');
    const selectedOptionByQuote = new Map<string, QuotePartOption>();
    quotes.forEach((q) => {
      const booking = bookingMap.get(q.bookingId);
      const c = el('article', '', qList, 'box');
      const top = el('div', '', c, 'card-head');
      const left = el('div', '', top);
      el('strong', `Quote v${q.revision || 1} · Booking ${q.bookingId}`, left, 'mono');
      if (booking) el('p', `${booking.brand} ${booking.model}`, left, 'muted small-note');
      badge(top, q.status.replace('_', ' '), statusBadgeKind(q.status));

      if (q.status === 'superseded') {
        banner(c, 'This quotation was superseded by a newer revision. Review the latest revision above.', 'info');
      }
      if (q.diagnosisSummary) {
        el('p', `Diagnosis: ${q.diagnosisSummary}`, c);
      }

      const g = el('div', '', c, 'kv-grid');
      if (q.diagnosisFee) kvRow(g, 'Diagnosis fee', formatINR(q.diagnosisFee));
      kvRow(g, 'Components / parts', formatINR(q.partsCost));
      kvRow(g, 'Labour', formatINR(q.labourCost));
      kvRow(g, 'Pickup fee', formatINR(q.pickupFee));
      if (q.otherCharges) kvRow(g, 'Other charges', formatINR(q.otherCharges));
      kvRow(g, 'Tax', formatINR(q.taxAmount));
      kvRow(g, 'Total quote', formatINR(q.totalCost));
      kvRow(g, 'Warranty', `${q.warrantyDays} days`);
      if (q.estimatedCompletionDate) kvRow(g, 'Est. completion', q.estimatedCompletionDate);

      if (q.spareParts?.length) {
        const partsBox = el('div', '', c, 'est-breakdown');
        q.spareParts.forEach((p) => {
          kvRow(partsBox, `${p.name} ×${p.quantity}`, `${formatINR(p.unitCost)} · ${p.available ? 'In stock' : 'Backordered'}`);
        });
      }
      if (q.selectedPartSnapshot) {
        banner(c, `Selected component option: ${q.selectedPartSnapshot}`, 'ok');
      }
      if (q.warrantyTerms) el('p', `Warranty terms: ${q.warrantyTerms}`, c, 'small-note');
      if (q.notes) el('p', `Technician note: ${q.notes}`, c, 'small-note');
      if (q.customerNote) el('p', `Your note: ${q.customerNote}`, c, 'small-note');

      const matchingHistory = booking
        ? records.filter(
            (r) =>
              (booking.deviceId && r.deviceId === booking.deviceId) ||
              r.deviceSummary.trim().toLowerCase() === `${booking.brand} ${booking.model}`.trim().toLowerCase(),
          )
        : [];
      const priorSpend = matchingHistory.reduce((sum, r) => sum + (Number(r.finalCost) || 0), 0);

      const canRespond = (q.status === 'sent' || q.status === 'clarification_requested') && Boolean(booking);
      const quoteFees = {
        diagnosisFee: q.diagnosisFee || 0,
        labourCost: q.labourCost || 0,
        pickupFee: q.pickupFee || 0,
        otherCharges: q.otherCharges || 0,
        taxRatePct: 18,
      };

      const hasPartOptions = Boolean(q.partOptions && q.partOptions.length > 0);
      if (hasPartOptions && !selectedOptionByQuote.has(q.id)) {
        const pre = q.partOptions!.find((opt) => opt.optionId === q.selectedPartOptionId);
        if (pre) selectedOptionByQuote.set(q.id, pre);
      }

      const optsWrap = el('div', '', c);
      const actionsWrap = el('div', '', c, 'card-actions');

      const renderInteractiveSection = () => {
        optsWrap.textContent = '';
        actionsWrap.textContent = '';

        const activeOpt = selectedOptionByQuote.get(q.id) || null;
        if (hasPartOptions && canRespond) {
          el('h4', 'Compare & select a compatible spare part', optsWrap, 'part-section-heading');
          el(
            'small',
            'Choose the grade and provenance tier you prefer. Final total updates based on the selected part.',
            optsWrap,
            'muted small-note',
          );
          renderPartComparisonGrid(optsWrap, {
            items: q.partOptions!,
            fees: quoteFees,
            selectedId: activeOpt?.optionId,
            selectable: true,
            compact: true,
            onSelect: (chosen) => {
              selectedOptionByQuote.set(q.id, chosen as QuotePartOption);
              renderInteractiveSection();
            },
          });
        } else if (hasPartOptions) {
          const det = el('details', '', optsWrap);
          el('summary', `View ${q.partOptions!.length} offered part options`, det);
          renderPartComparisonGrid(det, {
            items: q.partOptions!,
            fees: quoteFees,
            selectedId: q.selectedPartOptionId,
            compact: true,
          });
        }

        const effectiveTotal = activeOpt
          ? computeOptionQuoteTotal(activeOpt, quoteFees).totalCost
          : q.totalCost;

        if (canRespond && booking) {
          const approveBtn = actionBtn(
            activeOpt ? `Approve quote (${formatINR(effectiveTotal)})` : 'Approve quote',
            async () => {
              approveBtn.disabled = true;
              try {
                const chosenPayload = activeOpt
                  ? {
                      optionId: activeOpt.optionId,
                      snapshot: `${activeOpt.name} · ${PART_CLASSIFICATION_META[activeOpt.classification].shortLabel} · ${PROVENANCE_META[activeOpt.provenanceStatus].label} (${formatINR(activeOpt.unitCost * activeOpt.quantity)} part, ${activeOpt.warrantyDays}d warranty)`,
                    }
                  : undefined;
                await respondToQuotationV2(
                  q,
                  booking,
                  'approved',
                  activeOpt
                    ? `Customer approved quotation with part option: ${activeOpt.name} (${PART_CLASSIFICATION_META[activeOpt.classification].shortLabel}).`
                    : 'Customer approved itemized quotation.',
                  user,
                  chosenPayload,
                );
                await reload();
              } catch (err) {
                approveBtn.disabled = false;
                banner(parent, formatUserFacingError(err), 'error');
              }
            },
            actionsWrap,
            'main',
          );
          actionBtn(
            'Request clarification',
            () => openQuoteResponseModal(q, booking, 'clarification_requested', user, reload),
            actionsWrap,
          );
          actionBtn(
            'Reject quote',
            () => openQuoteResponseModal(q, booking, 'rejected', user, reload),
            actionsWrap,
            'danger-btn',
          );
        }

        if (booking) {
          actionBtn(
            'Repair vs. Replace check',
            () =>
              openDecisionModal({
                deviceCategorySlug: booking.deviceCategorySlug,
                brand: booking.brand,
                model: booking.model,
                estimatedRepairCostInr: effectiveTotal,
                previousRepairsCount: matchingHistory.length,
                previousRepairSpendInr: priorSpend,
                partAvailability: activeOpt?.availability || 'unknown',
                selectedPartClassification: activeOpt?.classification || '',
              }),
            actionsWrap,
          );
        }
      };

      renderInteractiveSection();
    });
  }

  el('h3', 'Completed repair records', parent);
  if (records.length === 0) {
    emptyState(parent, 'No repair records yet', 'Completed diagnostics, replaced parts, and final costs will appear here.');
  } else {
    const rList = el('div', '', parent, 'stack');
    records.forEach((r) => {
      const c = el('article', '', rList, 'box');
      const top = el('div', '', c, 'card-head');
      const left = el('div', '', top);
      el('strong', `${r.deviceSummary} · ${r.completedDate}`, left);
      el('p', `Booking ${r.bookingId} · ${r.technicianName}`, left, 'muted mono');
      const bRow = el('div', '', top, 'badge-row');
      if (r.verifiedTechBadge) badge(bRow, 'Verified technician', 'ok');
      if (r.passportId) badge(bRow, r.passportId, 'neutral');
      el('p', `Diagnosis: ${r.diagnosis}`, c);
      el('p', `Work performed: ${r.workPerformed}`, c);
      if (r.partsAuthenticity?.length) {
        const pLine = r.partsAuthenticity
          .map((p) => `${p.partName} (${AUTHENTICITY_LABELS[p.grade] || p.grade}${p.batchCode ? ` · ${p.batchCode}` : ''})`)
          .join(', ');
        el('p', `Parts & authenticity: ${pLine}`, c, 'muted small-note');
      } else if (r.partsReplaced.length > 0) {
        el('p', `Parts replaced: ${r.partsReplaced.join(', ')}`, c, 'muted');
      }
      if (r.recordHash) {
        el('small', `Integrity SHA-256: ${r.recordHash.slice(0, 20)}…`, c, 'mono muted');
      }
      el('strong', `Final cost: ${formatINR(r.finalCost)}`, c);
      if (r.deviceId || r.verifyCode) {
        const acts = el('div', '', c, 'card-actions');
        if (r.deviceId) {
          actionBtn('Open passport', () => onNavigate(`passport/${r.deviceId}`), acts, 'main');
        }
        if (r.verifyCode) {
          actionBtn('Open verify page', () => onNavigate(`verify/${r.verifyCode}`), acts);
        }
      }
    });
  }
}

function openQuoteResponseModal(
  q: QuotationRecord,
  booking: BookingRecord,
  decision: 'rejected' | 'clarification_requested',
  user: UserProfileRecord,
  reload: () => Promise<void>,
) {
  showModal(
    decision === 'rejected' ? `Reject quote v${q.revision || 1}` : `Request clarification · v${q.revision || 1}`,
    (body, close) => {
      let note = '';
      labeledInput(body, {
        id: 'qr-note',
        label: decision === 'rejected' ? 'Reason for rejecting' : 'Your question for the technician',
        type: 'textarea',
        placeholder:
          decision === 'rejected'
            ? 'Explain why you are declining this quote or if you want a revised option.'
            : 'Ask about part brand/grade, labour breakdown, warranty coverage, or timeline.',
        onInput: (v) => (note = v),
      });
      const msgBox = el('div', '', body);
      const bar = el('div', '', body, 'bar');
      actionBtn('Cancel', close, bar);
      const send = actionBtn(
        decision === 'rejected' ? 'Submit rejection' : 'Send question',
        async () => {
          if (note.trim().length < 5) {
            banner(msgBox, 'Please add a brief note (at least 5 characters).', 'error');
            return;
          }
          send.disabled = true;
          try {
            await respondToQuotationV2(q, booking, decision, note.trim(), user);
            close();
            await reload();
          } catch (err) {
            banner(msgBox, formatUserFacingError(err), 'error');
            send.disabled = false;
          }
        },
        bar,
        decision === 'rejected' ? 'danger-btn' : 'main',
      );
    },
  );
}

function renderWarrantiesList(
  parent: HTMLElement,
  items: WarrantyRecord[],
  onNavigate: (hash: string) => void,
  reload: () => Promise<void>,
) {
  if (items.length === 0) {
    emptyState(parent, 'No warranties issued yet', 'Active repair warranties appear automatically when a technician completes a repair.');
    return;
  }

  const today = new Date().toLocaleDateString('en-CA');
  const grid = el('div', '', parent, 'grid');
  items.forEach((w) => {
    const eff = getEffectiveWarrantyStatus(w.status, w.expiryDate, today);
    const wMeta = WARRANTY_STATUS_META[eff];
    const c = el('article', '', grid, 'box');
    const top = el('div', '', c, 'card-head');
    el('strong', w.deviceSummary, top);
    badge(top, wMeta.label, wMeta.tone);
    el('small', `Booking ${w.bookingId}${w.passportId ? ` · ${w.passportId}` : ''}`, c, 'mono muted');
    el('p', w.coverage, c);
    kvRow(c, 'Valid', `${w.startDate} to ${w.expiryDate}`);
    kvRow(c, 'Duration', `${w.durationDays} days`);
    if (eff === 'active') {
      kvRow(c, 'Remaining', `${Math.max(0, daysRemaining(w.expiryDate, today))} days`);
    }
    if (w.claimReason || w.claimNote) {
      el('p', `Claim details: ${w.claimReason || w.claimNote}`, c, 'small-note');
    }
    if (w.claimSubmittedAt) {
      el('small', `Submitted: ${new Date(w.claimSubmittedAt).toLocaleDateString('en-IN')}`, c, 'muted mono');
    }
    if (w.claimResolution) {
      banner(c, `Admin resolution: ${w.claimResolution}`, eff === 'rejected' ? 'error' : 'ok');
    }
    const row = el('div', '', c, 'card-actions');
    if (eff === 'active') {
      actionBtn(
        'Request warranty claim',
        () =>
          showModal(`Warranty claim: ${w.deviceSummary}`, (body, close) => {
            let note = '';
            labeledInput(body, {
              id: 'claim-note',
              label: 'Describe the recurring issue',
              type: 'textarea',
              onInput: (v) => {
                note = v;
              },
            });
            const msgBox = el('div', '', body);
            const bar = el('div', '', body, 'bar');
            actionBtn('Cancel', close, bar);
            actionBtn(
              'Submit claim',
              async () => {
                if (note.trim().length < 5) {
                  banner(msgBox, 'Please describe the issue (at least 5 characters).', 'error');
                  return;
                }
                try {
                  await claimWarranty(w.id, note);
                  close();
                  await reload();
                } catch (err) {
                  banner(msgBox, formatUserFacingError(err), 'error');
                }
              },
              bar,
              'main',
            );
          }),
        row,
        'main',
      );
    }
    if (w.deviceId) {
      actionBtn('Passport', () => onNavigate(`passport/${w.deviceId}`), row);
    }
    if (w.verifyCode) {
      actionBtn('Verify QR', () => onNavigate(`verify/${w.verifyCode}`), row);
    }
  });
}

function renderProfileTab(parent: HTMLElement, ctx: DashboardContext) {
  const card = el('div', '', parent, 'box form-card');
  el('h3', 'Account profile', card);
  let displayName = ctx.userProfile.displayName;
  let phone = ctx.userProfile.phone;
  let preferredLang = ctx.userProfile.preferredLang;

  labeledInput(card, {
    id: 'prof-name',
    label: 'Display name',
    value: displayName,
    onInput: (v) => {
      displayName = v;
    },
  });
  labeledInput(card, {
    id: 'prof-phone',
    label: 'Contact phone (private, visible only to you & admin)',
    value: phone,
    placeholder: '+91 98xxxxxxxx',
    onInput: (v) => {
      phone = v;
    },
  });
  labeledSelect(card, {
    id: 'prof-lang',
    label: 'Preferred language',
    value: String(preferredLang),
    options: [
      { value: '0', label: 'English' },
      { value: '1', label: 'हिन्दी' },
      { value: '2', label: 'ಕನ್ನಡ' },
    ],
    onChange: (v) => {
      preferredLang = Number(v) as 0 | 1 | 2;
    },
  });
  kvRow(card, 'Email', ctx.userProfile.email);
  kvRow(card, 'Role', ctx.userProfile.role);

  const msgBox = el('div', '', card);
  const actions = el('div', '', card, 'card-actions');
  actionBtn(
    'Save profile',
    async () => {
      msgBox.textContent = '';
      try {
        await updateOwnProfile(ctx.userProfile.uid, { displayName, phone, preferredLang });
        ctx.onProfileUpdated({
          ...ctx.userProfile,
          displayName,
          phone,
          preferredLang,
        });
        banner(msgBox, 'Profile saved.', 'ok');
      } catch (err) {
        banner(msgBox, formatUserFacingError(err), 'error');
      }
    },
    actions,
    'main',
  );
}
