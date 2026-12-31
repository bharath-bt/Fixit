import { getPublicPassport } from '../services/db';
import { findDemoPublicPassport } from '../demo/demoStore';
import { actionBtn, badge, banner, el, kvRow, loadingState } from '../ui/dom';

export function renderVerifyPassportView(ctx: {
  container: HTMLElement;
  verifyCode: string;
  onNavigate: (hash: string) => void;
}): void {
  const { container, verifyCode } = ctx;
  container.textContent = '';

  const wrap = el('div', '', container, 'verify-shell');
  loadingState(wrap, `Verifying passport record ${verifyCode}…`);

  void (async () => {
    const trimmed = verifyCode.trim();
    const pub = (await getPublicPassport(trimmed)) || findDemoPublicPassport(trimmed);
    wrap.textContent = '';

    if (!pub) {
      const card = el('article', '', wrap, 'verify-card verify-invalid');
      el('div', 'VERIFICATION FAILED', card, 'passport-eyebrow');
      el('h2', 'Record not found', card);
      el(
        'p',
        `No FixIt Digital Repair Passport matches verification code "${verifyCode}". Check the QR code or verify the code was not mistyped.`,
        card,
        'muted',
      );
      const acts = el('div', '', card, 'card-actions');
      actionBtn('Return to FixIt', () => ctx.onNavigate('home'), acts, 'main');
      return;
    }

    const card = el('article', '', wrap, 'verify-card');
    const seal = el('div', '', card, 'verify-seal');
    el('span', '✓', seal, 'verify-check');
    const sealText = el('div', '', seal);
    el('div', pub.isDemo ? 'SAMPLE PASSPORT RECORD' : 'AUTHENTIC FIXIT PASSPORT', sealText, 'passport-eyebrow');
    el('h1', `${pub.brand} ${pub.model}`, sealText);
    el('small', `Passport ID: ${pub.passportId} · Code: ${pub.verifyCode}`, sealText, 'mono');

    if (pub.isDemo) {
      banner(card, 'Demonstration record: this verification entry represents sample prototype data.', 'info');
    }

    const statusStrip = el('div', '', card, 'badge-row verify-badges');
    badge(statusStrip, pub.warrantyActive ? 'Warranty active' : 'Warranty expired / none', pub.warrantyActive ? 'ok' : 'neutral');
    badge(statusStrip, pub.verifiedTechBadge ? 'Approved verified technician' : 'Standard service record', pub.verifiedTechBadge ? 'ok' : 'neutral');
    badge(statusStrip, `${pub.qcPassedCount} QC checks recorded`, 'accent');

    const g = el('div', '', card, 'kv-grid');
    kvRow(g, 'Device category', pub.deviceCategory.replace('_', ' '));
    kvRow(g, 'Serial (masked)', pub.maskedSerial);
    kvRow(g, 'Completed repairs', String(pub.repairCount));
    kvRow(g, 'Last service date', pub.lastServiceDate || '—');
    kvRow(g, 'Serviced by', pub.verifiedTechName || '—');
    kvRow(g, 'Warranty expiry', pub.warrantyExpiryDate || '—');
    kvRow(g, 'Issued date', pub.issuedDate);

    if (pub.partsSummary?.length) {
      el('h3', 'Recorded component summary', card);
      const ul = el('ul', '', card, 'check-list');
      pub.partsSummary.forEach((p) => el('li', p, ul));
    }

    el('div', `Integrity SHA-256: ${pub.recordHash}`, card, 'verify-hash mono');
    el(
      'p',
      'Privacy notice: This public verification page intentionally excludes owner name, phone number, email address, street address, and full serial numbers.',
      card,
      'muted small-note',
    );

    const acts = el('div', '', card, 'card-actions');
    actionBtn('Visit FixIt', () => ctx.onNavigate('home'), acts, 'main');
  })();
}
