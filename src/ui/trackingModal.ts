import { STATUS_META, PRIMARY_LIFECYCLE_ORDER, getLifecycleStepIndex, type RepairStatus } from '../utils/lifecycle';
import { formatINR } from '../utils/pricing';
import {
  listBookingEvents,
  listQuotationsForBooking,
  type BookingEventRecord,
  type BookingRecord,
  type QuotationRecord,
  type UserProfileRecord,
} from '../services/db';
import { formatUserFacingError } from '../services/firestoreErrors';
import { actionBtn, badge, banner, el, kvRow, loadingState, showModal } from './dom';

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return String(ts);
}

export function renderProgressTrack(parent: HTMLElement, status: RepairStatus): HTMLElement {
  const wrap = el('div', '', parent, 'lifecycle-track');
  const idx = getLifecycleStepIndex(status);
  const isException = idx === -1;

  if (isException) {
    const meta = STATUS_META[status];
    banner(wrap, `${meta?.label || status}: ${meta?.description || ''}`, status === 'cancelled' || status === 'disputed' ? 'error' : 'info');
  }

  const bar = el('div', '', wrap, 'track-steps');
  PRIMARY_LIFECYCLE_ORDER.forEach((st, i) => {
    const step = el('div', '', bar, idx >= 0 ? (i < idx ? 'track-done' : i === idx ? 'track-now' : 'track-todo') : 'track-todo');
    el('span', String(i + 1), step, 'track-dot');
    el('small', STATUS_META[st].label, step);
  });
  return wrap;
}

export function openTrackingModal(booking: BookingRecord, viewer: UserProfileRecord): void {
  showModal(`Repair tracking · ${booking.id}`, (body, close) => {
    const meta = STATUS_META[booking.status] || { label: booking.status, description: '', tone: 'neutral' };
    const top = el('div', '', body, 'card-head');
    el('strong', `${booking.brand} ${booking.model} · ${booking.area}`, top);
    badge(top, meta.label, meta.tone);

    renderProgressTrack(body, booking.status);

    const info = el('div', '', body, 'kv-grid');
    kvRow(info, 'Technician', booking.technicianName);
    kvRow(info, 'Schedule', `${booking.pickupDate} (${booking.timeSlot})`);
    kvRow(info, 'Service', `${booking.servicePreference.replace('_', ' ')} · ${booking.urgency}`);
    if (booking.etaDate) kvRow(info, 'Updated ETA', booking.etaDate);
    if (booking.delayReason) kvRow(info, 'Delay reason', booking.delayReason);
    if (booking.diagnosisNotes) kvRow(info, 'Diagnosis', booking.diagnosisNotes);
    if (booking.disputeReason) kvRow(info, 'Dispute reason', booking.disputeReason);
    if (booking.disputeResolution) kvRow(info, 'Admin resolution', booking.disputeResolution);

    if (booking.spareParts?.length) {
      el('h3', 'Spare-part requirements', body);
      const partsBox = el('div', '', body, 'est-breakdown');
      booking.spareParts.forEach((p) => {
        kvRow(partsBox, `${p.name} ×${p.quantity}`, `${formatINR(p.unitCost)} · ${p.available ? 'In stock' : 'Unavailable / ordered'}`);
      });
    }

    if (booking.qualityChecks?.length) {
      el('h3', 'Quality inspection checklist', body);
      const ul = el('ul', '', body, 'check-list');
      booking.qualityChecks.forEach((c) => el('li', `✓ ${c}`, ul));
    }

    el('h3', 'Quotations history', body);
    const quoteBox = el('div', '', body);
    loadingState(quoteBox, 'Loading quotations…');

    el('h3', 'Activity timeline', body);
    const timelineBox = el('div', '', body);
    loadingState(timelineBox, 'Loading synchronized timeline…');

    void (async () => {
      try {
        const [events, quotes] = await Promise.all([
          listBookingEvents(booking.id),
          listQuotationsForBooking(booking.id, viewer.uid, viewer.role),
        ]);

        quoteBox.textContent = '';
        if (quotes.length === 0) {
          el('p', 'No formal quotations issued yet.', quoteBox, 'muted');
        } else {
          quotes.forEach((q: QuotationRecord) => {
            const c = el('div', '', quoteBox, 'box');
            const qh = el('div', '', c, 'card-head');
            el('strong', `Revision v${q.revision || 1} · ${formatINR(q.totalCost)}`, qh);
            badge(qh, q.status.replace('_', ' '), q.status === 'approved' ? 'ok' : q.status === 'rejected' ? 'warn' : 'accent');
            if (q.diagnosisSummary) el('p', q.diagnosisSummary, c, 'small-note');
            if (q.customerNote) el('p', `Customer note: ${q.customerNote}`, c, 'small-note');
            if (q.estimatedCompletionDate) el('small', `Est. completion: ${q.estimatedCompletionDate}`, c, 'muted');
          });
        }

        timelineBox.textContent = '';
        if (events.length === 0) {
          el('p', 'No logged timeline events yet.', timelineBox, 'muted');
        } else {
          const ul = el('ol', '', timelineBox, 'timeline-list');
          events.forEach((ev: BookingEventRecord) => {
            const li = el('li', '', ul, 'timeline-item');
            const head = el('div', '', li, 'card-head');
            el('strong', `${ev.eventType.replace('_', ' ')}${ev.toStatus ? ` → ${STATUS_META[ev.toStatus as RepairStatus]?.label || ev.toStatus}` : ''}`, head);
            el('small', formatTimestamp(ev.createdAt), head, 'muted mono');
            el('p', ev.note, li, 'small-note');
            el('small', `By ${ev.actorName} (${ev.actorRole})`, li, 'muted');
          });
        }
      } catch (err) {
        quoteBox.textContent = '';
        timelineBox.textContent = '';
        banner(timelineBox, formatUserFacingError(err), 'error');
      }
    })();

    const bar = el('div', '', body, 'bar');
    actionBtn('Close', close, bar, 'main');
  });
}
