import { formatINR } from '../utils/pricing';
import { STATUS_META } from '../utils/lifecycle';
import { LOGISTICS_META, WARRANTY_STATUS_META } from '../utils/logistics';
import { PART_CLASSIFICATION_META, PROVENANCE_META } from '../utils/parts';
import {
  DEMO_PERSONAS,
  INCEPTRIX_JOURNEY_STEPS,
  advanceDemoBookingLifecycle,
  approveDemoQuoteWithOption,
  assignDemoTechnician,
  loadDemoState,
  resetDemoState,
  resolveDemoDispute,
  resolveDemoWarrantyClaim,
  reviewDemoApplicant,
  saveDemoState,
  type DemoBooking,
  type DemoRepairRecord,
  type DemoRole,
  type DemoState,
  type DemoWarranty,
} from '../demo/demoStore';
import {
  actionBtn,
  badge,
  banner,
  el,
  emptyState,
  kvRow,
  showModal,
  showToast,
} from '../ui/dom';
import { renderPartComparisonGrid } from '../ui/partComparison';
import { openDecisionModal } from '../ui/decisionPanel';
import { renderProgressTrack } from '../ui/trackingModal';
import { generateQrDataUrl, generateQrSvg } from '../ui/qr';

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildVerifyUrl(verifyCode: string): string {
  return `${window.location.origin}${window.location.pathname}#verify/${encodeURIComponent(verifyCode)}`;
}

function downloadDemoCertificate(rec: DemoRepairRecord, war: DemoWarranty | undefined, qrSvg: string): void {
  const verifyUrl = buildVerifyUrl(rec.verifyCode);
  const partRows = rec.partsAuthenticity
    .map((p) => {
      const cls = p.classification ? PART_CLASSIFICATION_META[p.classification].label : p.grade;
      const prov = p.provenanceStatus ? PROVENANCE_META[p.provenanceStatus].label : 'Documented';
      const refs = [
        p.mfrPartRef ? `Mfr: ${p.mfrPartRef}` : '',
        p.supplierInvoiceRef ? `Inv: ${p.supplierInvoiceRef}` : '',
        p.batchCode ? `Batch: ${p.batchCode}` : '',
        p.docSha256Hex ? `SHA-256: ${p.docSha256Hex.slice(0, 12)}…` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<tr><td>${escapeHtml(p.partName)}</td><td>${escapeHtml(cls)}</td><td>${escapeHtml([p.manufacturer, p.supplier].filter(Boolean).join(' / ') || '—')}</td><td>${escapeHtml(refs || '—')}</td><td>${escapeHtml(`${prov}${p.qrLabelOnly ? ' (QR only — not proof)' : ''}`)}</td></tr>`;
    })
    .join('');

  const qcItems = rec.qualityChecks.map((q) => `<li>&#10003; ${escapeHtml(q)}</li>`).join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>FixIt Demo Repair Certificate — ${escapeHtml(rec.passportId)}</title>
<style>
  body{font-family:Inter,system-ui,-apple-system,sans-serif;background:#fafaf9;color:#111112;margin:0;padding:32px;line-height:1.55}
  .cert{max-width:780px;margin:0 auto;background:#fff;border:2px solid #111112;border-radius:14px;overflow:hidden}
  .head{background:#0b0b0c;color:#f4f4f2;padding:28px 32px;display:flex;justify-content:space-between;align-items:flex-start;gap:20px}
  .eyebrow{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#a1a1aa}
  .demo-pill{display:inline-block;margin-top:8px;padding:3px 9px;border:1px solid #52525b;border-radius:999px;font-size:11px;color:#f4f4f2;letter-spacing:.04em}
  h1{margin:6px 0 4px;font-size:26px;letter-spacing:-.03em}
  .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  .body{padding:28px 32px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin:16px 0}
  .kv{border-bottom:1px dashed #e4e4e1;padding:6px 0;display:flex;justify-content:space-between;gap:10px;font-size:13.5px}
  .kv span{color:#66666a}
  h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;margin:22px 0 8px;color:#3f3f46}
  table{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}
  th,td{padding:8px 10px;border:1px solid #e4e4e1;text-align:left}
  th{background:#f0f0ed}
  .qr-box{background:#fff;padding:8px;border-radius:8px;text-align:center;min-width:136px}
  .qr-box small{display:block;color:#111112;font-size:10px;margin-top:4px}
  ul{padding-left:18px;margin:6px 0;font-size:13.5px}
  .foot{border-top:1px solid #e4e4e1;padding:16px 32px;background:#fafaf9;font-size:12px;color:#66666a;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
</style>
</head>
<body>
<div class="cert">
  <div class="head">
    <div>
      <div class="eyebrow">FixIt · Digital Repair Passport Certificate</div>
      <h1>${escapeHtml(rec.deviceSummary)}</h1>
      <div class="mono">Passport ID: ${escapeHtml(rec.passportId)} · Record: ${escapeHtml(rec.id)}</div>
      <div class="demo-pill">DEMONSTRATION RECORD · Fictional data · Inceptrix 3.0 by Team Orbyx</div>
    </div>
    <div class="qr-box">${qrSvg}<small class="mono">${escapeHtml(rec.verifyCode)}</small></div>
  </div>
  <div class="body">
    <div class="grid">
      <div class="kv"><span>Booking ID</span><strong>${escapeHtml(rec.bookingId)}</strong></div>
      <div class="kv"><span>Completed</span><strong>${escapeHtml(rec.completedDate)}</strong></div>
      <div class="kv"><span>Technician</span><strong>${escapeHtml(rec.technicianName)}${rec.verifiedTechBadge ? ' (Verified)' : ''}</strong></div>
      <div class="kv"><span>Final cost</span><strong>${escapeHtml(formatINR(rec.finalCost))}</strong></div>
      <div class="kv"><span>Warranty ID</span><strong>${escapeHtml(war?.id || rec.warrantyId)}</strong></div>
      <div class="kv"><span>Warranty expiry</span><strong>${escapeHtml(war?.expiryDate || '—')}</strong></div>
    </div>
    <h2>Diagnosis &amp; Work Performed</h2>
    <p>${escapeHtml(rec.diagnosis)}</p>
    <p>${escapeHtml(rec.workPerformed)}</p>
    <h2>Component Provenance</h2>
    <table>
      <thead><tr><th>Component</th><th>Classification</th><th>Mfr / Supplier</th><th>Traceability</th><th>Status</th></tr></thead>
      <tbody>${partRows}</tbody>
    </table>
    <h2>Quality Inspection</h2>
    <ul>${qcItems}</ul>
    <h2>Maintenance Notes</h2>
    <p>${escapeHtml(rec.maintenanceNotes)}</p>
    <p class="mono" style="margin-top:16px;color:#52525b">Verify URL: ${escapeHtml(verifyUrl)}<br>Integrity SHA-256: ${escapeHtml(rec.recordHash)}</p>
  </div>
  <div class="foot">
    <span>FixIt — Repair. Restore. Rely.</span>
    <span>Presented at Inceptrix 3.0 by Team Orbyx · Demonstration certificate (no live owner PII)</span>
  </div>
</div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `FixIt-Demo-Certificate-${rec.passportId}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function defaultTabForRole(role: DemoRole): string {
  if (role === 'technician') return 'jobs';
  if (role === 'admin') return 'verification';
  return 'bookings';
}

const ROLE_TABS: Record<DemoRole, Array<{ id: string; label: string }>> = {
  customer: [
    { id: 'bookings', label: 'Bookings' },
    { id: 'quotes', label: 'Quotes & parts' },
    { id: 'passports', label: 'Passports & warranties' },
    { id: 'notifications', label: 'Notifications' },
  ],
  technician: [
    { id: 'jobs', label: 'Assigned jobs' },
    { id: 'notifications', label: 'Notifications' },
  ],
  admin: [
    { id: 'verification', label: 'Verification queue' },
    { id: 'bookings', label: 'Bookings & disputes' },
    { id: 'warranties', label: 'Warranty claims' },
    { id: 'parts', label: 'Spare parts' },
  ],
};

let journeyExpanded = true;

export function renderDemoWorkspace(ctx: {
  container: HTMLElement;
  onNavigate: (hash: string) => void;
}): void {
  let state: DemoState = loadDemoState();
  const selectedPartByQuote: Record<string, string> = {};

  const commit = (next: DemoState, toast?: string, toastTone: 'ok' | 'info' | 'warn' = 'info') => {
    state = next;
    saveDemoState(state);
    render();
    if (toast) showToast(toast, toastTone);
  };

  const openDemoLogisticsModal = (booking: DemoBooking) => {
    const entries = state.custody.filter((c) => c.bookingId === booking.id);
    const events = state.events.filter((e) => e.bookingId === booking.id);
    showModal(`Logistics & custody · ${booking.id}`, (body, close) => {
      const top = el('div', '', body, 'card-head');
      el('strong', `${booking.brand} ${booking.model}`, top);
      badge(top, LOGISTICS_META[booking.logisticsStatus]?.label || booking.logisticsStatus, 'accent');

      banner(
        body,
        'Manual checkpoint tracking — FixIt does not simulate live GPS when no location service is connected.',
        'info',
      );

      if (booking.activeOtpCode) {
        const otpBox = el('div', '', body, 'otp-box');
        el('small', booking.activeOtpLabel || 'Single-use handover confirmation code', otpBox, 'muted');
        el('div', booking.activeOtpCode, otpBox, 'otp-digits mono');
        el('small', 'Demonstration code only — in live mode, OTPs expire after 15 minutes and are stored hashed.', otpBox, 'muted');
      }

      const g = el('div', '', body, 'kv-grid');
      kvRow(g, 'Service mode', booking.servicePreference.replace('_', ' '));
      kvRow(g, 'Address', `${booking.address}, ${booking.area}`);
      kvRow(g, 'Scheduled', `${booking.pickupDate} (${booking.timeSlot})`);
      kvRow(g, 'Technician', `${booking.technicianName}${booking.technicianVerified ? ' (Verified)' : ''}`);

      el('h3', 'Digital chain of custody', body);
      if (entries.length === 0) {
        el('p', 'No handover checkpoints recorded yet.', body, 'muted');
      } else {
        const list = el('ol', '', body, 'timeline-list');
        entries.forEach((entry) => {
          const li = el('li', '', list, 'timeline-item');
          const head = el('div', '', li, 'card-head');
          el('strong', entry.stage.replace(/_/g, ' '), head);
          el('small', entry.timestamp, head, 'muted mono');
          el('p', entry.conditionNotes, li, 'small-note');
          el('small', `Accessories: ${entry.accessories.join(', ') || 'None'} · Location: ${entry.locationNote}`, li, 'muted');
          const br = el('div', '', li, 'badge-row');
          badge(br, entry.otpVerified ? 'OTP verified' : 'Checkpoint logged', entry.otpVerified ? 'ok' : 'neutral');
          if (entry.customerAcknowledged) badge(br, 'Customer acknowledged', 'ok');
        });
      }

      el('h3', 'Synchronized timeline', body);
      const tList = el('ol', '', body, 'timeline-list');
      events.forEach((ev) => {
        const li = el('li', '', tList, 'timeline-item');
        const head = el('div', '', li, 'card-head');
        el('strong', `${ev.eventType.replace(/_/g, ' ')} → ${ev.toStatus.replace(/_/g, ' ')}`, head);
        el('small', ev.timestamp, head, 'muted mono');
        el('p', ev.note, li, 'small-note');
        el('small', `${ev.actorName} (${ev.actorRole})`, li, 'muted');
      });

      const bar = el('div', '', body, 'bar');
      actionBtn('Close', close, bar, 'main');
    }, { wide: true });
  };

  const renderCustomerBookings = (panel: HTMLElement) => {
    const custBookings = state.bookings.filter((b) => b.ownerName === DEMO_PERSONAS.customer.displayName);
    if (custBookings.length === 0) {
      emptyState(panel, 'No demo bookings', 'Reset demo to restore seeded scenarios.');
      return;
    }

    const list = el('div', '', panel, 'stack');
    custBookings.forEach((b) => {
      const meta = STATUS_META[b.status] || { label: b.status, tone: 'neutral', description: '' };
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      const left = el('div', '', head);
      el('strong', `${b.brand} ${b.model}`, left);
      el('small', ` · ${b.id}`, left, 'mono muted');
      const right = el('div', '', head, 'badge-row');
      badge(right, meta.label, meta.tone);
      if (b.technicianVerified) badge(right, 'Verified tech', 'ok');

      renderProgressTrack(card, b.status);

      const g = el('div', '', card, 'kv-grid');
      kvRow(g, 'Issue', b.faultDescription);
      kvRow(g, 'Technician', b.technicianName);
      kvRow(g, 'Estimate range', `${formatINR(b.estimateMin)} – ${formatINR(b.estimateMax)}`);
      kvRow(g, 'Schedule', `${b.pickupDate} (${b.timeSlot}) · ${b.servicePreference.replace('_', ' ')}`);
      kvRow(g, 'Logistics checkpoint', LOGISTICS_META[b.logisticsStatus]?.label || b.logisticsStatus);
      kvRow(g, 'Latest update', b.statusNote);

      const acts = el('div', '', card, 'card-actions');
      actionBtn('Logistics & custody', () => openDemoLogisticsModal(b), acts);
      if (b.status === 'quoted') {
        actionBtn(
          'Review quote & parts',
          () => commit({ ...state, activeTab: 'quotes' }),
          acts,
          'main',
        );
      }
      if (b.status === 'completed') {
        actionBtn(
          'Open Repair Passport',
          () => commit({ ...state, activeTab: 'passports' }),
          acts,
          'main',
        );
      }
      actionBtn(
        'Repair vs. Replace?',
        () => {
          const dev = state.devices.find((d) => d.id === b.deviceId);
          const ageYears = dev?.purchaseYear ? Math.max(0, new Date().getFullYear() - dev.purchaseYear) : 2;
          openDecisionModal({
            deviceCategorySlug: b.deviceCategorySlug,
            brand: b.brand,
            model: b.model,
            deviceAgeYears: ageYears,
            estimatedRepairCostInr: Math.round((b.estimateMin + b.estimateMax) / 2),
            partAvailability: 'in_stock',
          });
        },
        acts,
      );
    });
  };

  const renderCustomerQuotes = (panel: HTMLElement) => {
    const list = el('div', '', panel, 'stack');
    state.quotes.forEach((q) => {
      const booking = state.bookings.find((b) => b.id === q.bookingId);
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      const left = el('div', '', head);
      el('strong', `Quote v${q.revision} · ${booking ? `${booking.brand} ${booking.model}` : q.bookingId}`, left);
      el('small', ` · ${q.bookingId}`, left, 'mono muted');
      badge(head, q.status.replace(/_/g, ' '), q.status === 'approved' ? 'ok' : 'accent');

      el('p', q.diagnosisSummary, card, 'small-note');

      const g = el('div', '', card, 'kv-grid');
      kvRow(g, 'Labour', formatINR(q.labourCost));
      kvRow(g, 'Pickup fee', formatINR(q.pickupFee));
      kvRow(g, 'Selected parts cost', formatINR(q.partsCost));
      kvRow(g, 'Estimated GST (18%)', formatINR(q.taxAmount));
      kvRow(g, 'Total incl. tax', formatINR(q.totalCost));
      kvRow(g, 'Warranty terms', `${q.warrantyDays} days · ${q.warrantyTerms}`);

      if (q.selectedPartSnapshot) {
        banner(card, `Approved component: ${q.selectedPartSnapshot}`, 'ok');
      }

      const activeOptId =
        q.status === 'approved'
          ? q.selectedPartOptionId
          : selectedPartByQuote[q.id] || q.partOptions[0]?.optionId || '';
      if (q.status === 'sent' && !selectedPartByQuote[q.id] && q.partOptions[0]) {
        selectedPartByQuote[q.id] = q.partOptions[0].optionId;
      }

      el('h3', 'Compare compatible spare-part options', card, 'part-section-heading');
      renderPartComparisonGrid(card, {
        items: q.partOptions,
        fees: {
          diagnosisFee: q.diagnosisFee,
          labourCost: q.labourCost,
          pickupFee: q.pickupFee,
          otherCharges: q.otherCharges,
          taxRatePct: 18,
        },
        selectedId: activeOptId,
        selectable: q.status === 'sent',
        onSelect: (opt) => {
          if ('optionId' in opt) {
            selectedPartByQuote[q.id] = opt.optionId;
            render();
            showToast(`Selected ${opt.name}`, 'info');
          }
        },
      });

      const acts = el('div', '', card, 'card-actions');
      if (q.status === 'sent') {
        const chosenOpt = q.partOptions.find((o) => o.optionId === selectedPartByQuote[q.id]);
        actionBtn(
          chosenOpt ? `Approve quote with ${chosenOpt.name}` : 'Approve quote',
          () => {
            commit(
              approveDemoQuoteWithOption(state, q.id, chosenOpt?.optionId),
              `Quote v${q.revision} approved! Switch to Arjun (Technician) to complete the repair.`,
              'ok',
            );
          },
          acts,
          'main',
        );
      }
      actionBtn(
        'Repair vs. Replace check',
        () => {
          const chosenOpt = q.partOptions.find((o) => o.optionId === activeOptId);
          openDecisionModal({
            deviceCategorySlug: booking?.deviceCategorySlug || 'phone',
            brand: booking?.brand || 'Samsung',
            model: booking?.model || 'Galaxy S24',
            deviceAgeYears: 2,
            estimatedRepairCostInr: q.totalCost,
            partAvailability: chosenOpt?.availability || 'in_stock',
            selectedPartClassification: chosenOpt?.classification || '',
          });
        },
        acts,
      );
    });
  };

  const renderCustomerPassports = (panel: HTMLElement) => {
    const list = el('div', '', panel, 'stack');
    state.records.forEach((rec) => {
      const war = state.warranties.find((w) => w.recordId === rec.id);
      const verifyUrl = buildVerifyUrl(rec.verifyCode);

      const hero = el('section', '', list, 'passport-hero');
      const left = el('div', '', hero, 'passport-hero-main');
      el('div', 'FIXIT DIGITAL REPAIR PASSPORT · DEMO RECORD', left, 'passport-eyebrow');
      el('h3', rec.deviceSummary, left, 'demo-passport-title');
      el('p', `Passport ID: ${rec.passportId} · Booking: ${rec.bookingId}`, left, 'mono passport-sub');
      const metaRow = el('div', '', left, 'badge-row');
      badge(metaRow, rec.verifiedTechBadge ? '✓ Verified Technician' : 'Standard Technician', rec.verifiedTechBadge ? 'ok' : 'neutral');
      badge(metaRow, `Completed ${rec.completedDate}`, 'neutral');
      if (war) {
        badge(
          metaRow,
          `Warranty: ${WARRANTY_STATUS_META[war.status]?.label || war.status}`,
          war.status === 'active' ? 'ok' : war.status === 'claimed' ? 'warn' : 'neutral',
        );
      }

      const heroActs = el('div', '', left, 'card-actions');
      actionBtn(
        'Download certificate (.html)',
        async () => {
          const qrSvg = await generateQrSvg(verifyUrl, 132);
          downloadDemoCertificate(rec, war, qrSvg);
          showToast(`Downloaded certificate for ${rec.passportId}`, 'ok');
        },
        heroActs,
        'hero-ghost',
      );
      actionBtn(
        'Open QR verify page',
        () => ctx.onNavigate(`verify/${encodeURIComponent(rec.verifyCode)}`),
        heroActs,
        'hero-ghost',
      );

      const qrCol = el('div', '', hero, 'passport-qr-col');
      const qrFrame = el('div', '', qrCol, 'passport-qr-frame');
      const qrImg = el('img', '', qrFrame);
      qrImg.alt = `QR code for ${rec.verifyCode}`;
      el('small', rec.verifyCode, qrFrame, 'mono');
      el('span', 'Privacy-safe public check (no owner PII)', qrCol, 'passport-qr-caption');
      void generateQrDataUrl(verifyUrl, 152).then((dataUrl) => {
        qrImg.src = dataUrl;
      });

      const detailCard = el('article', '', list, 'box passport-record');
      const g = el('div', '', detailCard, 'kv-grid');
      kvRow(g, 'Serviced by', rec.technicianName);
      kvRow(g, 'Final service cost', formatINR(rec.finalCost));
      kvRow(g, 'Record integrity SHA-256', `${rec.recordHash.slice(0, 18)}…`);
      if (war) {
        kvRow(g, 'Warranty window', `${war.startDate} → ${war.expiryDate} (${war.durationDays} days)`);
      }

      el('p', `Diagnosis: ${rec.diagnosis}`, detailCard, 'small-note');
      el('p', `Work performed: ${rec.workPerformed}`, detailCard, 'small-note');

      el('h4', 'Component authenticity & provenance', detailCard, 'part-section-heading');
      rec.partsAuthenticity.forEach((p) => {
        const prov = p.provenanceStatus ? PROVENANCE_META[p.provenanceStatus] : { label: 'Documented', tone: 'neutral' };
        const cls = p.classification ? PART_CLASSIFICATION_META[p.classification].shortLabel : p.grade;
        const row = el('div', '', detailCard, 'auth-row-card');
        const rh = el('div', '', row, 'card-head');
        el('strong', p.partName, rh);
        const br = el('div', '', rh, 'badge-row');
        badge(br, cls, 'neutral');
        badge(br, prov.label, prov.tone);
        const trace = [
          p.manufacturer ? `Mfr: ${p.manufacturer}` : '',
          p.supplier ? `Supplier: ${p.supplier}` : '',
          p.mfrPartRef ? `Ref: ${p.mfrPartRef}` : '',
          p.supplierInvoiceRef ? `Invoice: ${p.supplierInvoiceRef}` : '',
          p.batchCode ? `Batch: ${p.batchCode}` : '',
          p.docSha256Hex ? `Doc SHA-256: ${p.docSha256Hex.slice(0, 12)}…` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        el('small', trace || 'No traceability documents supplied.', row, 'muted');
        if (p.qrLabelOnly) {
          banner(row, 'QR sticker only — never accepted as standalone proof of authenticity.', 'error');
        }
      });

      if (rec.qualityChecks.length) {
        el('h4', 'Quality inspection passed', detailCard, 'part-section-heading');
        const ul = el('ul', '', detailCard, 'check-list');
        rec.qualityChecks.forEach((c) => el('li', `✓ ${c}`, ul));
      }

      if (war && war.claimReason) {
        el('h4', 'Warranty claim log', detailCard, 'part-section-heading');
        el('p', `Claim reason: ${war.claimReason}`, detailCard, 'small-note');
        if (war.claimResolution) {
          banner(detailCard, `Admin resolution: ${war.claimResolution}`, 'ok');
        } else {
          banner(detailCard, 'Pending admin review — switch to Orbyx (Admin) → Warranty claims to resolve.', 'info');
        }
      }
    });
  };

  const renderNotifications = (panel: HTMLElement, role: DemoRole) => {
    const items = state.notifications.filter((n) => n.recipientRole === role);
    if (items.length === 0) {
      emptyState(panel, 'No notifications yet', 'Actions taken across roles appear here in real time.');
      return;
    }
    const list = el('div', '', panel, 'stack');
    items.forEach((n) => {
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      el('strong', n.title, head);
      el('small', n.timestamp, head, 'muted mono');
      el('p', n.message, card, 'small-note');
    });
  };

  const renderTechJobs = (panel: HTMLElement) => {
    const assigned = state.bookings.filter((b) => b.technicianId === DEMO_PERSONAS.technician.uid);
    const list = el('div', '', panel, 'stack');
    assigned.forEach((b) => {
      const meta = STATUS_META[b.status] || { label: b.status, tone: 'neutral', description: '' };
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      const left = el('div', '', head);
      el('strong', `${b.brand} ${b.model}`, left);
      el('small', ` · ${b.id} (${b.ownerName})`, left, 'mono muted');
      badge(head, meta.label, meta.tone);

      renderProgressTrack(card, b.status);

      const g = el('div', '', card, 'kv-grid');
      kvRow(g, 'Diagnosis', b.diagnosisNotes || 'Pending');
      kvRow(g, 'Latest note', b.statusNote);

      const acts = el('div', '', card, 'card-actions');
      actionBtn('Logistics & custody', () => openDemoLogisticsModal(b), acts);

      if (b.status === 'quoted') {
        el('small', 'Waiting for customer quote approval — or switch to Ananya (Customer) → Quotes & parts.', acts, 'muted');
      } else if (b.status === 'approved') {
        actionBtn(
          'Start bench repair',
          () =>
            commit(
              advanceDemoBookingLifecycle(state, b.id, 'in_repair', 'technician', 'ESD bench repair started using customer-approved display module.'),
              `${b.id} moved to In repair.`,
              'ok',
            ),
          acts,
          'main',
        );
      } else if (b.status === 'in_repair') {
        actionBtn(
          'Run quality inspection',
          () =>
            commit(
              advanceDemoBookingLifecycle(state, b.id, 'quality_check', 'technician', 'Replacement assembly fitted; 5-point functional and safety inspection passed.'),
              `${b.id} passed QC.`,
              'ok',
            ),
          acts,
          'main',
        );
      } else if (b.status === 'quality_check') {
        actionBtn(
          'Complete & issue passport',
          () =>
            commit(
              advanceDemoBookingLifecycle(state, b.id, 'completed', 'technician', 'Delivered with OTP confirmation, Digital Repair Passport, and active component warranty.'),
              `${b.id} completed! Digital Repair Passport & warranty issued.`,
              'ok',
            ),
          acts,
          'main',
        );
      } else if (b.status === 'disputed') {
        banner(card, `Dispute open: ${b.disputeReason}. Switch to Orbyx (Admin) → Bookings & disputes to resolve.`, 'error');
      }
    });
  };

  const renderAdminVerification = (panel: HTMLElement) => {
    const list = el('div', '', panel, 'stack');
    state.applicants.forEach((app) => {
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      const left = el('div', '', head);
      el('strong', `${app.displayName} · ${app.workshopName}`, left);
      el('small', ` · ${app.area} · ${app.experienceYears} yrs exp`, left, 'muted');
      badge(
        head,
        app.verificationStatus.replace('_', ' '),
        app.verificationStatus === 'approved' ? 'ok' : app.verificationStatus === 'rejected' ? 'warn' : 'accent',
      );
      el('p', app.bio, card, 'small-note');
      el('small', `Specialties: ${app.specialties.join(', ')}`, card, 'muted');

      const credWrap = el('div', '', card, 'stack');
      app.credentials.forEach((c) => {
        const cr = el('div', '', credWrap, 'auth-row-card');
        const ch = el('div', '', cr, 'card-head');
        el('strong', `${c.docType}: ${c.fileName}`, ch);
        badge(ch, c.status, c.status === 'verified' ? 'ok' : c.status === 'rejected' ? 'warn' : 'neutral');
        el('small', `SHA-256 digest: ${c.sha256Short}`, cr, 'mono muted');
      });

      if (app.reviewerNotes) {
        el('p', `Reviewer notes: ${app.reviewerNotes}`, card, 'small-note');
      }

      if (app.verificationStatus === 'pending' || app.verificationStatus === 'under_review') {
        const acts = el('div', '', card, 'card-actions');
        actionBtn(
          'Approve & verify badge',
          () =>
            commit(
              reviewDemoApplicant(state, app.id, 'approved', 'Credentials verified during Inceptrix 3.0 admin review.'),
              `${app.displayName} approved and added to verified technicians!`,
              'ok',
            ),
          acts,
          'main',
        );
        actionBtn(
          'Reject application',
          () =>
            commit(
              reviewDemoApplicant(state, app.id, 'rejected', 'Incomplete workshop documentation.'),
              `${app.displayName} application rejected.`,
              'warn',
            ),
          acts,
          'danger-btn',
        );
      }
    });
  };

  const renderAdminBookings = (panel: HTMLElement) => {
    const list = el('div', '', panel, 'stack');
    state.bookings.forEach((b) => {
      const meta = STATUS_META[b.status] || { label: b.status, tone: 'neutral', description: '' };
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      const left = el('div', '', head);
      el('strong', `${b.brand} ${b.model}`, left);
      el('small', ` · ${b.id} (${b.ownerName})`, left, 'mono muted');
      badge(head, meta.label, meta.tone);

      const g = el('div', '', card, 'kv-grid');
      kvRow(g, 'Area', b.area);
      kvRow(g, 'Technician', `${b.technicianName}${b.technicianVerified ? ' (Verified)' : ''}`);
      kvRow(g, 'Note', b.statusNote);

      const acts = el('div', '', card, 'card-actions');
      if (b.status === 'pending' && !b.technicianId) {
        state.approvedTechs.forEach((tech) => {
          actionBtn(
            `Assign ${tech.name} ✓`,
            () =>
              commit(
                assignDemoTechnician(state, b.id, tech.id),
                `Assigned ${tech.name} to ${b.id}.`,
                'ok',
              ),
            acts,
            'main',
          );
        });
      }
      if (b.status === 'disputed') {
        banner(card, `Dispute: ${b.disputeReason}`, 'error');
        actionBtn(
          'Resolve & resume repair',
          () =>
            commit(
              resolveDemoDispute(state, b.id, 'in_repair', 'Issued revised ETA commitment and fee waiver for 24h scheduling delay.'),
              `Dispute resolved on ${b.id}.`,
              'ok',
            ),
          acts,
          'main',
        );
      }
      actionBtn('Inspect custody', () => openDemoLogisticsModal(b), acts);
    });
  };

  const renderAdminWarranties = (panel: HTMLElement) => {
    const list = el('div', '', panel, 'stack');
    state.warranties.forEach((w) => {
      const card = el('article', '', list, 'box');
      const head = el('div', '', card, 'card-head');
      el('strong', `${w.id} · ${w.deviceSummary}`, head);
      badge(head, WARRANTY_STATUS_META[w.status]?.label || w.status, w.status === 'claimed' ? 'warn' : w.status === 'active' ? 'ok' : 'neutral');
      const g = el('div', '', card, 'kv-grid');
      kvRow(g, 'Passport', w.passportId);
      kvRow(g, 'Window', `${w.startDate} → ${w.expiryDate}`);
      kvRow(g, 'Coverage', w.coverage);
      if (w.claimReason) el('p', `Claim: ${w.claimReason}`, card, 'small-note');
      if (w.claimResolution) banner(card, `Resolution: ${w.claimResolution}`, 'ok');

      if (w.status === 'claimed') {
        const acts = el('div', '', card, 'card-actions');
        actionBtn(
          'Approve warranty claim',
          () =>
            commit(
              resolveDemoWarrantyClaim(state, w.id, 'approved', 'Covered under 180-day OEM battery warranty — free thermal check & replacement scheduled.'),
              `Approved warranty claim ${w.id}.`,
              'ok',
            ),
          acts,
          'main',
        );
        actionBtn(
          'Reject claim',
          () =>
            commit(
              resolveDemoWarrantyClaim(state, w.id, 'rejected', 'Normal charging fan ramp within thermal spec.'),
              `Rejected warranty claim ${w.id}.`,
              'warn',
            ),
          acts,
        );
      }
    });
  };

  const render = () => {
    const container = ctx.container;
    container.textContent = '';

    // Persistent Demo Chrome Bar
    const chrome = el('section', '', container, 'demo-chrome');
    const chromeTop = el('div', '', chrome, 'demo-chrome-top');
    const titleBox = el('div', '', chromeTop);
    const labelRow = el('div', '', titleBox, 'badge-row');
    badge(labelRow, 'DEMO MODE · Fictional data', 'warn');
    el('small', 'Inceptrix 3.0 · Team Orbyx', labelRow, 'demo-event-label');
    el('h2', 'Interactive End-to-End Platform Showcase', titleBox, 'demo-chrome-title');
    el(
      'p',
      'Runs isolated in your browser session (zero writes to live Firestore). Switch roles freely to watch the same booking, quote, lifecycle, passport, and verification records synchronize.',
      titleBox,
      'muted small-note',
    );

    const chromeBtns = el('div', '', chromeTop, 'head-actions');
    actionBtn(
      'Reset demo',
      () => commit(resetDemoState(), 'Demo workspace reset to initial Inceptrix 3.0 state.', 'info'),
      chromeBtns,
    );
    actionBtn('Exit demo', () => ctx.onNavigate('home'), chromeBtns);

    // 3-Way Role Switcher
    const roleBar = el('div', '', chrome, 'demo-role-pills');
    roleBar.setAttribute('role', 'group');
    roleBar.setAttribute('aria-label', 'Switch demonstration role');
    (['customer', 'technician', 'admin'] as DemoRole[]).forEach((r) => {
      const p = DEMO_PERSONAS[r];
      const active = state.activeRole === r;
      const btn = actionBtn(
        `${p.displayName} · ${r === 'customer' ? 'Customer' : r === 'technician' ? 'Verified Tech' : 'Admin'}`,
        () => {
          commit({
            ...state,
            activeRole: r,
            activeTab: defaultTabForRole(r),
          });
        },
        roleBar,
        active ? 'on' : '',
      );
      btn.setAttribute('aria-pressed', String(active));
    });

    // Collapsible 7-Step Inceptrix 3.0 Presentation Journey
    const journey = el('section', '', container, 'demo-journey');
    const jHead = el('div', '', journey, 'card-head');
    const jLeft = el('div', '', jHead);
    el('small', 'PRESENTATION GUIDE · INCEPTRIX 3.0 BY TEAM ORBYX', jLeft, 'passport-eyebrow');
    const curStep =
      INCEPTRIX_JOURNEY_STEPS.find((s) => s.number === state.activeJourneyStep) || INCEPTRIX_JOURNEY_STEPS[0];
    el('strong', `Step ${curStep.number} of ${INCEPTRIX_JOURNEY_STEPS.length}: ${curStep.title}`, jLeft);
    actionBtn(
      journeyExpanded ? 'Hide guide' : 'Show guide',
      () => {
        journeyExpanded = !journeyExpanded;
        render();
      },
      jHead,
    );

    if (journeyExpanded) {
      el('p', curStep.summary, journey, 'small-note');
      el('small', `Try this: ${curStep.actionHint}`, journey, 'muted');

      const stepRow = el('div', '', journey, 'demo-step-row');
      INCEPTRIX_JOURNEY_STEPS.forEach((s) => {
        const isOn = s.number === state.activeJourneyStep;
        const sb = actionBtn(
          `${s.number}. ${s.title}`,
          () => {
            commit({
              ...state,
              activeJourneyStep: s.number,
              activeRole: s.role,
              activeTab: s.tab,
            });
          },
          stepRow,
          isOn ? 'on demo-step-btn' : 'demo-step-btn',
        );
        sb.setAttribute('aria-current', isOn ? 'step' : 'false');
      });

      const jNav = el('div', '', journey, 'card-actions');
      const prevBtn = actionBtn(
        '← Previous step',
        () => {
          const prev = INCEPTRIX_JOURNEY_STEPS[Math.max(0, curStep.number - 2)];
          commit({
            ...state,
            activeJourneyStep: prev.number,
            activeRole: prev.role,
            activeTab: prev.tab,
          });
        },
        jNav,
      );
      prevBtn.disabled = curStep.number === 1;

      const nextBtn = actionBtn(
        'Next step →',
        () => {
          const nxt = INCEPTRIX_JOURNEY_STEPS[Math.min(INCEPTRIX_JOURNEY_STEPS.length - 1, curStep.number)];
          commit({
            ...state,
            activeJourneyStep: nxt.number,
            activeRole: nxt.role,
            activeTab: nxt.tab,
          });
        },
        jNav,
        'main',
      );
      nextBtn.disabled = curStep.number === INCEPTRIX_JOURNEY_STEPS.length;
    }

    // Active Persona Header + Role Tabs
    const persona = DEMO_PERSONAS[state.activeRole];
    const pHead = el('div', '', container, 'page-head demo-persona-head');
    const pLeft = el('div', '', pHead);
    el('h3', persona.displayName, pLeft, 'card-title');
    el('small', persona.subtitle, pLeft, 'muted');

    const tabs = el('div', '', container, 'tabs');
    tabs.setAttribute('role', 'tablist');
    const tabDefs = ROLE_TABS[state.activeRole];
    if (!tabDefs.some((td) => td.id === state.activeTab)) {
      state.activeTab = tabDefs[0].id;
    }
    tabDefs.forEach((td) => {
      const b = actionBtn(
        td.label,
        () => commit({ ...state, activeTab: td.id }),
        tabs,
        state.activeTab === td.id ? 'tab-on' : '',
      );
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(state.activeTab === td.id));
    });

    const panel = el('div', '', container, 'tab-panel');
    if (state.activeRole === 'customer') {
      if (state.activeTab === 'bookings') renderCustomerBookings(panel);
      else if (state.activeTab === 'quotes') renderCustomerQuotes(panel);
      else if (state.activeTab === 'passports') renderCustomerPassports(panel);
      else renderNotifications(panel, 'customer');
    } else if (state.activeRole === 'technician') {
      if (state.activeTab === 'jobs') renderTechJobs(panel);
      else renderNotifications(panel, 'technician');
    } else {
      if (state.activeTab === 'verification') renderAdminVerification(panel);
      else if (state.activeTab === 'bookings') renderAdminBookings(panel);
      else if (state.activeTab === 'warranties') renderAdminWarranties(panel);
      else {
        banner(
          panel,
          'Read-only snapshot of the sample spare-part catalogue with provenance documentation and unverified QR-only disclosure.',
          'info',
        );
        renderPartComparisonGrid(panel, { items: state.spareParts });
      }
    }
  };

  render();
}
