import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition, isTerminalStatus } from './lifecycle.ts';
import { computeEstimate, SAMPLE_PRICING_RULES } from './pricing.ts';
import { isValidDateStr, isValidId, sanitizeText, validateBookingDraft, validateQuotationInput } from './validation.ts';
import { deriveProvenanceStatus } from './parts.ts';
import { evaluateRepairVsReplace } from './decisionEngine.ts';

// Mirror regex from src/ui/dom.ts (kept pure here so node:test runs without DOM imports)
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const isSafeImageDataUrl = (url: string) => SAFE_IMAGE_DATA_URL_RE.test(url.trim());

test('image preview URL safeguard rejects SVG, HTML, javascript, and malformed URLs', () => {
  assert.equal(isSafeImageDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeImageDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageDataUrl('data:image/webp;base64,UklGRh4AAABX'), true);
  assert.equal(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'), false);
  assert.equal(isSafeImageDataUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='), false);
  assert.equal(isSafeImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageDataUrl('https://evil.example/tracker.png'), false);
  assert.equal(isSafeImageDataUrl(''), false);
});

test('role-gated lifecycle rejects privilege escalation, skipping steps, and terminal mutation', () => {
  // Technician cannot jump straight to completed or approve quotes or cancel
  assert.equal(canTransition('assigned', 'completed', 'technician'), false);
  assert.equal(canTransition('in_diagnosis', 'approved', 'technician'), false);
  assert.equal(canTransition('quoted', 'in_repair', 'technician'), false);
  assert.equal(canTransition('in_repair', 'cancelled', 'technician'), false);
  assert.equal(canTransition('disputed', 'in_repair', 'technician'), false);

  // Customer cannot self-advance repair lifecycle or cancel mid-repair
  assert.equal(canTransition('pending', 'assigned', 'customer'), false);
  assert.equal(canTransition('quoted', 'completed', 'customer'), false);
  assert.equal(canTransition('in_repair', 'cancelled', 'customer'), false);
  assert.equal(canTransition('collected', 'cancelled', 'customer'), false);

  // Terminal states locked for non-admins
  assert.equal(isTerminalStatus('completed'), true);
  assert.equal(isTerminalStatus('cancelled'), true);
  assert.equal(canTransition('completed', 'in_repair', 'technician'), false);
  assert.equal(canTransition('cancelled', 'pending', 'customer'), false);

  // Legitimate transitions pass
  assert.equal(canTransition('assigned', 'collected', 'technician'), true);
  assert.equal(canTransition('quoted', 'approved', 'customer'), true);
  assert.equal(canTransition('ready_delivery', 'completed', 'customer'), true);
  assert.equal(canTransition('disputed', 'in_repair', 'admin'), true);
});

test('pricing computation safely clamps extreme, negative, NaN, and Infinity multipliers', () => {
  const rule = SAMPLE_PRICING_RULES[0];
  const low = computeEstimate(rule, { technicianMultiplier: -999, servicePreference: 'pickup', urgency: 'standard' });
  const floor = computeEstimate(rule, { technicianMultiplier: 0.5, servicePreference: 'pickup', urgency: 'standard' });
  assert.deepEqual(low, floor);

  const high = computeEstimate(rule, { technicianMultiplier: 999999, servicePreference: 'drop_off', urgency: 'express' });
  const ceil = computeEstimate(rule, { technicianMultiplier: 3.0, servicePreference: 'drop_off', urgency: 'express' });
  assert.deepEqual(high, ceil);
  assert.equal(high.pickupFee, 0);

  const bad = computeEstimate(rule, { technicianMultiplier: Number.NaN, servicePreference: 'onsite', urgency: 'standard' });
  const def = computeEstimate(rule, { technicianMultiplier: 1.0, servicePreference: 'onsite', urgency: 'standard' });
  assert.deepEqual(bad, def);
  assert.ok(Number.isFinite(bad.totalMin) && bad.totalMax >= bad.totalMin);
});

test('validation rejects ID traversal, impossible dates, oversized payloads, and negative quote values', () => {
  assert.equal(isValidId('../../etc/passwd'), false);
  assert.equal(isValidId('booking/123'), false);
  assert.equal(isValidId('id with spaces'), false);
  assert.equal(isValidId('FX-20261231-ABC123'), true);

  assert.equal(isValidDateStr('2026-13-45'), false);
  assert.equal(isValidDateStr('2026-02-30'), false);
  assert.equal(isValidDateStr('2026-12-31'), true);

  assert.equal(sanitizeText('  hello\u0000world  ', 50), 'helloworld');

  const badDraft = validateBookingDraft({
    deviceCategoryIndex: 99,
    brand: 'A',
    model: '',
    area: '',
    faultSlug: 'oth',
    faultDescription: 'hi',
    servicePreference: 'helicopter',
    urgency: 'instant',
    address: '12',
    pickupDate: '2020-01-01',
    timeSlot: 'midnight',
    technicianId: '../bad',
    minDate: '2026-12-31',
  });
  assert.equal(badDraft.valid, false);
  assert.ok(Object.keys(badDraft.errors).length >= 5);

  const badQuote = validateQuotationInput({
    partsCost: -100,
    labourCost: -10,
    pickupFee: 0,
    taxAmount: -5,
    warrantyDays: 9999,
  });
  assert.equal(badQuote.valid, false);
});

test('QR-only part provenance never reports verified, and multiple safety hazards trigger inspect_first_safety', () => {
  assert.equal(
    deriveProvenanceStatus({
      mfrPartRef: 'REF-1',
      supplierInvoiceRef: 'INV-1',
      batchNumber: 'B-1',
      docSha256Hex: 'a'.repeat(64),
      qrLabelOnly: true,
      attestedVerified: true,
    }),
    'unverified',
  );

  const res = evaluateRepairVsReplace({
    deviceCategorySlug: 'laptop',
    brand: 'Dell',
    model: 'Inspiron',
    deviceAgeYears: 1,
    condition: 'excellent',
    estimatedRepairCostInr: 100,
    replacementCostInr: 90000,
    previousRepairsCount: 0,
    previousRepairSpendInr: 0,
    hasRecurringFault: false,
    partAvailability: 'in_stock',
    warrantyCoverageActive: true,
    selectedPartClassification: 'genuine_manufacturer',
    safetyFlags: {
      smokeOrBurningSmell: true,
      sparksOrElectricShock: true,
    },
  });
  assert.equal(res.verdict, 'inspect_first_safety');
  assert.equal(res.safetyHold, true);
  assert.ok(res.activeSafetyFlags.length === 2);
});
