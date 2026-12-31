import { D } from '../data.js';
import { formatINR } from '../utils/pricing';
import {
  AUTHENTICITY_LABELS,
  WARRANTY_STATUS_META,
  daysRemaining,
  generatePassportId,
  getEffectiveWarrantyStatus,
  getMaintenanceRecommendations,
  maskSerialNote,
} from '../utils/logistics';
import {
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  deriveProvenanceStatus,
  type PartClassification,
} from '../utils/parts';
import {
  addRepairRecordRevision,
  getDeviceById,
  listCustomerWarranties,
  listRepairRecordRevisions,
  listRepairRecordsForDevice,
  publishPublicPassportSnapshot,
  type DeviceProfileRecord,
  type RepairRecordDoc,
  type RepairRecordRevision,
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
  loadingState,
  showModal,
} from '../ui/dom';
import { generateQrDataUrl, generateQrSvg } from '../ui/qr';
import { formatTimestamp } from '../ui/trackingModal';

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildVerifyUrl(verifyCode: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#verify/${encodeURIComponent(verifyCode)}`;
}

function downloadStandaloneCertificate(params: {
  device: DeviceProfileRecord;
  passportId: string;
  record: RepairRecordDoc;
  warranty?: WarrantyRecord | null;
  qrSvg: string;
  verifyUrl: string;
}) {
  const { device, passportId, record, warranty, qrSvg, verifyUrl } = params;
  const partsRows = (
    record.partsAuthenticity?.length
      ? record.partsAuthenticity.map((p) => {
          const status =
            p.provenanceStatus ||
            deriveProvenanceStatus({
              mfrPartRef: p.mfrPartRef,
              supplierInvoiceRef: p.supplierInvoiceRef,
              batchNumber: p.batchCode,
              docSha256Hex: p.docSha256Hex,
              qrLabelOnly: p.qrLabelOnly,
              attestedVerified: p.verified,
            });
          const classLabel = p.classification
            ? PART_CLASSIFICATION_META[p.classification as PartClassification]?.label || p.classification
            : AUTHENTICITY_LABELS[p.grade] || p.grade;
          const refs = [
            p.mfrPartRef ? `Mfr: ${p.mfrPartRef}` : '',
            p.supplierInvoiceRef ? `Inv: ${p.supplierInvoiceRef}` : '',
            p.batchCode ? `Batch: ${p.batchCode}` : '',
            p.docSha256Hex ? `SHA-256: ${p.docSha256Hex.slice(0, 12)}…` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const mfrSup = [p.manufacturer, p.supplier].filter(Boolean).join(' / ') || '—';
          const statusTxt = `${PROVENANCE_META[status].label}${p.qrLabelOnly ? ' (QR sticker only — not proof)' : ''}`;
          return `<tr><td>${escapeHtml(p.partName)}</td><td>${escapeHtml(classLabel)}</td><td>${escapeHtml(mfrSup)}</td><td>${escapeHtml(refs || '—')}</td><td>${escapeHtml(statusTxt)}</td></tr>`;
        })
      : record.partsReplaced.map(
          (p) => `<tr><td>${escapeHtml(p)}</td><td>Standard Replacement</td><td>—</td><td>—</td><td>Unverified</td></tr>`,
        )
  ).join('');

  const qcItems = (record.qualityChecks || [])
    .map((q) => `<li>&#10003; ${escapeHtml(q)}</li>`)
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>FixIt Repair Certificate — ${escapeHtml(passportId)}</title>
<style>
  body{font-family:Inter,system-ui,-apple-system,sans-serif;background:#fafaf9;color:#111112;margin:0;padding:32px;line-height:1.55}
  .cert{max-width:780px;margin:0 auto;background:#fff;border:2px solid #111112;border-radius:14px;overflow:hidden}
  .head{background:#0b0b0c;color:#f4f4f2;padding:28px 32px;display:flex;justify-content:space-between;align-items:flex-start;gap:20px}
  .eyebrow{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#a1a1aa}
  h1{margin:6px 0 4px;font-size:26px;letter-spacing:-.03em}
  .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  .body{padding:28px 32px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin:16px 0}
  .kv{border-bottom:1px dashed #e4e4e1;padding:6px 0;display:flex;justify-content:space-between;gap:10px;font-size:13.5px}
  .kv span{color:#66666a}
  h2{font-size:14px;text-transform:uppercase;letter-spacing:.08em;margin:24px 0 8px;color:#3f3f46}
  table{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}
  th,td{padding:8px 10px;border:1px solid #e4e4e1;text-align:left}
  th{background:#f0f0ed}
  .qr-box{background:#fff;padding:8px;border-radius:8px;text-align:center;min-width:136px}
  .qr-box small{display:block;color:#111112;font-size:10px;margin-top:4px}
  ul{padding-left:18px;margin:6px 0;font-size:13.5px}
  .foot{border-top:1px solid #e4e4e1;padding:16px 32px;background:#fafaf9;font-size:12px;color:#66666a;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  @media print{body{padding:0;background:#fff}.cert{border-radius:0}}
</style>
</head>
<body>
<div class="cert">
  <div class="head">
    <div>
      <div class="eyebrow">FixIt · Digital Repair Certificate</div>
      <h1>${escapeHtml(device.brand)} ${escapeHtml(device.model)}</h1>
      <div class="mono">Passport ID: ${escapeHtml(passportId)} · Record: ${escapeHtml(record.id)}</div>
      <div class="mono" style="color:#a1a1aa;margin-top:4px">Serial (masked): ${escapeHtml(maskSerialNote(device.serialNote))}</div>
    </div>
    <div class="qr-box">${qrSvg}<small>Scan to verify</small></div>
  </div>
  <div class="body">
    <div class="grid">
      <div class="kv"><span>Service date</span><strong>${escapeHtml(record.completedDate)}</strong></div>
      <div class="kv"><span>Booking ID</span><strong class="mono">${escapeHtml(record.bookingId)}</strong></div>
      <div class="kv"><span>Technician</span><strong>${escapeHtml(record.technicianName)}${record.verifiedTechBadge ? ' ✓' : ''}</strong></div>
      <div class="kv"><span>Final cost</span><strong>${escapeHtml(formatINR(record.finalCost))}</strong></div>
      <div class="kv"><span>Warranty coverage</span><strong>${escapeHtml(warranty ? `${warranty.startDate} to ${warranty.expiryDate}` : 'None recorded')}</strong></div>
      <div class="kv"><span>Demo / sample record</span><strong>${record.isDemo ? 'Yes (sample)' : 'No (verified)'}</strong></div>
    </div>
    <h2>Diagnosis & Work Performed</h2>
    <p><strong>Diagnosis:</strong> ${escapeHtml(record.diagnosis)}</p>
    <p><strong>Work performed:</strong> ${escapeHtml(record.workPerformed)}</p>
    <h2>Replaced Components & Authenticity</h2>
    <table><thead><tr><th>Component</th><th>Classification</th><th>Manufacturer / Supplier</th><th>Ref / Invoice / Batch</th><th>Provenance</th></tr></thead><tbody>${partsRows || '<tr><td colspan="5">No components replaced</td></tr>'}</tbody></table>
    ${qcItems ? `<h2>Quality Inspection Results</h2><ul>${qcItems}</ul>` : ''}
    ${warranty ? `<h2>Warranty Terms</h2><p>${escapeHtml(warranty.coverage)}</p>` : ''}
    ${record.maintenanceNotes ? `<h2>Maintenance Recommendations</h2><p>${escapeHtml(record.maintenanceNotes)}</p>` : ''}
    <h2>Verification & Integrity Fingerprint</h2>
    <p class="mono">SHA-256: ${escapeHtml(record.recordHash || 'Not computed for legacy record')}</p>
    <p class="mono">Verify URL: ${escapeHtml(verifyUrl)}</p>
  </div>
  <div class="foot">
    <span>Privacy-safe certificate: owner name, phone, email, and address are excluded.</span>
    <span>Issued by FixIt — Repair. Restore. Rely.</span>
  </div>
</div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `FixIt-Certificate-${passportId}-${record.completedDate}.html`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 200);
}

export function renderPassportView(ctx: {
  container: HTMLElement;
  lang: number;
  deviceId: string;
  userProfile: UserProfileRecord;
  onNavigate: (hash: string) => void;
}): void {
  const { container, lang, deviceId, userProfile } = ctx;
  container.textContent = '';

  const navBar = el('div', '', container, 'card-head');
  actionBtn('← Back to dashboard', () => ctx.onNavigate('dashboard'), navBar);
  loadingState(container, 'Loading Digital Repair Passport…');

  async function loadPassport() {
    try {
      const device = await getDeviceById(deviceId);
      if (!device) {
        container.textContent = '';
        banner(container, 'Device profile not found or you do not have permission to view this passport.', 'error');
        actionBtn('Back to dashboard', () => ctx.onNavigate('dashboard'), container);
        return;
      }

      const [records, allWarranties] = await Promise.all([
        listRepairRecordsForDevice(device.ownerId, device.id, device.brand, device.model),
        listCustomerWarranties(device.ownerId),
      ]);

      const recordIds = new Set(records.map((r) => r.id));
      const deviceWarranties = allWarranties.filter(
        (w) => (w.deviceId && w.deviceId === device.id) || recordIds.has(w.recordId),
      );
      const today = new Date().toLocaleDateString('en-CA');
      const activeWarranties = deviceWarranties.filter(
        (w) => getEffectiveWarrantyStatus(w.status, w.expiryDate, today) === 'active',
      );
      const passportId = device.passportId || generatePassportId(device.id);
      const latestRecord = records[0] || null;
      const verifyCode = latestRecord?.verifyCode || '';
      const catNames = D[device.categoryIndex]?.[1] as string[] | undefined;
      const categoryLabel = catNames?.[lang] || catNames?.[0] || device.categorySlug;
      const totalSpent = records.reduce((s, r) => s + (Number(r.finalCost) || 0), 0);
      const totalQc = records.reduce((s, r) => s + (r.qualityChecks?.length || 0), 0);

      container.textContent = '';

      // Top action strip
      const topActions = el('div', '', container, 'passport-topbar');
      actionBtn('← Dashboard', () => ctx.onNavigate('dashboard'), topActions);
      const rightActs = el('div', '', topActions, 'head-actions');
      actionBtn('Print passport', () => window.print(), rightActs);
      if (verifyCode) {
        actionBtn('Open public verify page', () => ctx.onNavigate(`verify/${verifyCode}`), rightActs, 'main');
      }

      // === FLAGSHIP HERO PASSPORT CARD ===
      const card = el('article', '', container, 'passport-hero');
      const left = el('div', '', card, 'passport-id-col');
      el('div', 'FIXIT · DIGITAL REPAIR PASSPORT', left, 'passport-eyebrow');
      el('h1', `${device.brand} ${device.model}`, left);
      el('p', `${categoryLabel} · Purchased ${device.purchaseYear}`, left, 'passport-sub');

      const idGrid = el('div', '', left, 'passport-meta-grid');
      const pCell = (lbl: string, val: string, mono = false) => {
        const c = el('div', '', idGrid, 'passport-meta-cell');
        el('span', lbl, c);
        el('strong', val, c, mono ? 'mono' : '');
      };
      pCell('Passport ID', passportId, true);
      pCell('Serial (masked)', maskSerialNote(device.serialNote), true);
      pCell('Warranty status', activeWarranties.length > 0 ? `Active (${activeWarranties.length})` : 'No active warranty');
      pCell('Verified records', `${records.length} service${records.length === 1 ? '' : 's'}`);

      const right = el('div', '', card, 'passport-qr-col');
      const qrBox = el('div', '', right, 'passport-qr-frame');
      if (verifyCode) {
        const verifyUrl = buildVerifyUrl(verifyCode);
        const qrData = await generateQrDataUrl(verifyUrl, 168);
        const img = el('img', '', qrBox);
        img.src = qrData;
        img.alt = `QR verification code for ${passportId}`;
        el('small', verifyCode, qrBox, 'mono');
        el('span', 'Privacy-safe QR · zero owner PII', right, 'passport-qr-caption');
      } else if (userProfile.role === 'technician' || userProfile.role === 'admin') {
        el('p', 'No public verification link yet.', qrBox, 'muted small-note');
        const pubBtn = actionBtn(
          'Publish QR passport',
          async () => {
            pubBtn.disabled = true;
            try {
              const pub = await publishPublicPassportSnapshot(device, records, deviceWarranties);
              ctx.onNavigate(`verify/${pub.verifyCode}`);
            } catch (err) {
              pubBtn.disabled = false;
              banner(container, formatUserFacingError(err), 'error');
            }
          },
          right,
          'hero-ghost',
        );
      } else {
        el('p', 'QR link publishes automatically when a verified technician completes a repair.', qrBox, 'muted small-note');
      }

      // KPI Strip
      const kpiStrip = el('div', '', container, 'kpi-row passport-kpis');
      const kpi = (lbl: string, val: string) => {
        const b = el('div', '', kpiStrip, 'kpi-card');
        el('span', lbl, b, 'muted');
        el('strong', val, b);
      };
      kpi('Repair events', String(records.length));
      kpi('Total service spend', formatINR(totalSpent));
      kpi('QC checks passed', String(totalQc));
      kpi(
        'Next warranty expiry',
        activeWarranties[0] ? `${activeWarranties[0].expiryDate} (${Math.max(0, daysRemaining(activeWarranties[0].expiryDate))}d left)` : '—',
      );

      // === Repair History & Immutable Certificates ===
      el('h2', 'Verified repair history', container, 'passport-section-title');
      if (records.length === 0) {
        emptyState(
          container,
          'No repairs recorded on this passport yet',
          'When a technician completes a repair for this device, its immutable certificate, component authenticity records, QC checks, and warranty appear here automatically.',
        );
      } else {
        const list = el('div', '', container, 'stack');
        for (const rec of records) {
          const war = deviceWarranties.find((w) => w.recordId === rec.id) || null;
          const rCard = el('article', '', list, 'box passport-record');

          const rh = el('div', '', rCard, 'card-head');
          const rLeft = el('div', '', rh);
          el('h3', `${rec.completedDate} · ${formatINR(rec.finalCost)}`, rLeft, 'card-title');
          el('small', `Record ${rec.id} · Booking ${rec.bookingId}`, rLeft, 'mono muted');
          const badges = el('div', '', rh, 'badge-row');
          badge(badges, rec.verifiedTechBadge ? 'Verified technician' : 'Recorded', rec.verifiedTechBadge ? 'ok' : 'neutral');
          if (rec.isDemo) badge(badges, 'Sample', 'neutral');
          if (rec.revisionCount && rec.revisionCount > 0) badge(badges, `Revised (${rec.revisionCount})`, 'accent');
          else badge(badges, 'Immutable original', 'neutral');

          const grid = el('div', '', rCard, 'kv-grid');
          kvRow(grid, 'Technician', rec.technicianName);
          kvRow(grid, 'Diagnosed fault', rec.diagnosis);
          kvRow(grid, 'Work performed', rec.workPerformed);
          if (war) {
            const eff = getEffectiveWarrantyStatus(war.status, war.expiryDate, today);
            kvRow(grid, 'Warranty', `${WARRANTY_STATUS_META[eff].label} (${war.startDate} → ${war.expiryDate})`);
          }
          if (rec.recordHash) {
            kvRow(grid, 'Integrity SHA-256', `${rec.recordHash.slice(0, 20)}…`);
          }

          // Replaced components & authenticity
          el('h3', 'Replaced components & authenticity', rCard);
          if (rec.partsAuthenticity?.length) {
            const hasQrOnly = rec.partsAuthenticity.some((p) => p.qrLabelOnly);
            if (hasQrOnly) {
              banner(
                rCard,
                'Notice: One or more installed parts carry a QR sticker only without invoice/manufacturer documentation and are marked Unverified.',
                'info',
              );
            }
            const tWrap = el('div', '', rCard, 'table-wrap');
            const tbl = el('table', '', tWrap, 'data-table');
            const hr = el('tr', '', el('thead', '', tbl));
            ['Component', 'Classification', 'Manufacturer / Supplier', 'Refs / Doc Hash', 'Provenance'].forEach((h) => el('th', h, hr));
            const tb = el('tbody', '', tbl);
            rec.partsAuthenticity.forEach((p) => {
              const pStatus =
                p.provenanceStatus ||
                deriveProvenanceStatus({
                  mfrPartRef: p.mfrPartRef,
                  supplierInvoiceRef: p.supplierInvoiceRef,
                  batchNumber: p.batchCode,
                  docSha256Hex: p.docSha256Hex,
                  qrLabelOnly: p.qrLabelOnly,
                  attestedVerified: p.verified,
                });
              const pClassMeta = p.classification
                ? PART_CLASSIFICATION_META[p.classification as PartClassification]
                : null;
              const pProvMeta = PROVENANCE_META[pStatus];
              const tr = el('tr', '', tb);
              el('td', p.partName, tr);
              const tdC = el('td', '', tr);
              badge(
                tdC,
                pClassMeta ? pClassMeta.shortLabel : AUTHENTICITY_LABELS[p.grade] || p.grade,
                pClassMeta ? pClassMeta.tone : 'neutral',
              );
              const mfrSup = [p.manufacturer, p.supplier].filter(Boolean).join(' · ') || '—';
              el('td', mfrSup, tr);
              const refs = [
                p.mfrPartRef ? `Mfr: ${p.mfrPartRef}` : '',
                p.supplierInvoiceRef ? `Inv: ${p.supplierInvoiceRef}` : '',
                p.batchCode ? `Batch: ${p.batchCode}` : '',
                p.docSha256Hex ? `SHA: ${p.docSha256Hex.slice(0, 10)}…` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              el('td', refs || '—', tr, 'mono');
              const tdV = el('td', '', tr);
              badge(tdV, pProvMeta.label, pProvMeta.tone);
              if (p.qrLabelOnly) {
                el('small', 'QR only ≠ proof', tdV, 'muted');
              }
            });
          } else if (rec.partsReplaced.length) {
            el('p', rec.partsReplaced.join(' · '), rCard, 'muted');
          } else {
            el('p', 'No physical components replaced.', rCard, 'muted');
          }

          if (rec.qualityChecks?.length) {
            el('h3', 'Quality inspection passed', rCard);
            const ul = el('ul', '', rCard, 'check-list');
            rec.qualityChecks.forEach((c) => el('li', `✓ ${c}`, ul));
          }

          if (rec.maintenanceNotes) {
            banner(rCard, `Technician care note: ${rec.maintenanceNotes}`, 'info');
          }

          // Actions row
          const rActs = el('div', '', rCard, 'card-actions');
          if (rec.verifyCode) {
            actionBtn(
              'Download certificate (.html)',
              async () => {
                const vUrl = buildVerifyUrl(rec.verifyCode!);
                const qrSvg = await generateQrSvg(vUrl, 130);
                downloadStandaloneCertificate({
                  device,
                  passportId,
                  record: rec,
                  warranty: war,
                  qrSvg,
                  verifyUrl: vUrl,
                });
              },
              rActs,
              'main',
            );
            actionBtn('Verify QR page', () => ctx.onNavigate(`verify/${rec.verifyCode}`), rActs);
          }
          actionBtn('View audit revisions', () => openRevisionsModal(rec, userProfile, loadPassport), rActs);
        }
      }

      // === Active Warranties on this device ===
      if (deviceWarranties.length > 0) {
        el('h2', 'Warranty ledger', container, 'passport-section-title');
        const wGrid = el('div', '', container, 'grid');
        deviceWarranties.forEach((w) => {
          const eff = getEffectiveWarrantyStatus(w.status, w.expiryDate, today);
          const wc = el('article', '', wGrid, 'box');
          const wh = el('div', '', wc, 'card-head');
          el('strong', `Booking ${w.bookingId}`, wh, 'mono');
          badge(wh, WARRANTY_STATUS_META[eff].label, WARRANTY_STATUS_META[eff].tone);
          el('p', w.coverage, wc);
          kvRow(wc, 'Window', `${w.startDate} to ${w.expiryDate}`);
          if (eff === 'active') {
            kvRow(wc, 'Remaining', `${Math.max(0, daysRemaining(w.expiryDate, today))} days`);
          }
          if (w.claimResolution) {
            banner(wc, `Resolution: ${w.claimResolution}`, eff === 'rejected' ? 'error' : 'ok');
          }
        });
      }

      // === Maintenance Recommendations ===
      el('h2', 'Maintenance recommendations', container, 'passport-section-title');
      const mCard = el('article', '', container, 'box');
      const tips = getMaintenanceRecommendations(device.categorySlug, latestRecord?.maintenanceNotes);
      const ul = el('ul', '', mCard, 'passport-tips');
      tips.forEach((tip) => el('li', tip, ul));
    } catch (err) {
      container.textContent = '';
      banner(container, formatUserFacingError(err), 'error');
    }
  }

  void loadPassport();
}

function openRevisionsModal(
  rec: RepairRecordDoc,
  actor: UserProfileRecord,
  reload: () => Promise<void>,
) {
  showModal(`Audit revision history · ${rec.id}`, (body, close) => {
    el(
      'p',
      'Completed repair records are protected against silent edits. Any post-completion clarification or maintenance addendum is appended permanently to this audit trail.',
      body,
      'muted small-note',
    );
    const revWrap = el('div', '', body);
    loadingState(revWrap, 'Loading audit trail…');

    const load = async () => {
      try {
        const revs = await listRepairRecordRevisions(rec.id);
        revWrap.textContent = '';
        if (revs.length === 0) {
          el('p', 'No amendments recorded. Original certificate remains unmodified.', revWrap, 'muted');
        } else {
          const ol = el('ol', '', revWrap, 'timeline-list');
          revs.forEach((r: RepairRecordRevision) => {
            const li = el('li', '', ol, 'timeline-item');
            const h = el('div', '', li, 'card-head');
            el('strong', `Revision v${r.revisionNumber} — ${r.reason}`, h);
            el('small', formatTimestamp(r.createdAt), h, 'muted mono');
            el('p', r.changesSummary, li);
            if (r.maintenanceNotes) el('small', `Care note: ${r.maintenanceNotes}`, li, 'muted');
            el('small', `By ${r.editorName} (${r.editorRole})`, li, 'muted');
          });
        }
      } catch (err) {
        revWrap.textContent = '';
        banner(revWrap, formatUserFacingError(err), 'error');
      }
    };
    void load();

    if (actor.role === 'admin' || (actor.role === 'technician' && actor.uid === rec.technicianUid)) {
      const form = el('div', '', body, 'box form-card');
      el('h3', 'Append documented amendment', form, 'card-title');
      let reason = '';
      let summary = '';
      let maint = '';
      labeledInput(form, { id: 'rev-reason', label: 'Reason for amendment', placeholder: 'e.g., Added OEM batch code confirmation', onInput: (v) => (reason = v) });
      labeledInput(form, { id: 'rev-sum', label: 'Amendment details', type: 'textarea', onInput: (v) => (summary = v) });
      labeledInput(form, { id: 'rev-maint', label: 'Updated maintenance note (optional)', onInput: (v) => (maint = v) });
      const msg = el('div', '', form);
      actionBtn(
        'Append audit revision',
        async () => {
          if (reason.trim().length < 5 || summary.trim().length < 5) {
            banner(msg, 'Reason and amendment details are required.', 'error');
            return;
          }
          try {
            await addRepairRecordRevision(rec, actor, {
              reason: reason.trim(),
              changesSummary: summary.trim(),
              maintenanceNotes: maint.trim(),
            });
            await load();
            await reload();
          } catch (err) {
            banner(msg, formatUserFacingError(err), 'error');
          }
        },
        form,
        'main',
      );
    }

    const bar = el('div', '', body, 'bar');
    actionBtn('Close', close, bar);
  });
}
