import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_PRICING_RULES,
  addDaysToDateStr,
  computeEstimate,
  findPricingRule,
  formatDurationRange,
  generateBookingId,
} from './pricing';

test('findPricingRule matches exact device+fault before fallbacks', () => {
  const exact = findPricingRule(SAMPLE_PRICING_RULES, 'phone', 'scr');
  assert.equal(exact?.id, 'phone_scr');

  const deviceFallback = findPricingRule(SAMPLE_PRICING_RULES, 'phone', 'cam');
  assert.equal(deviceFallback?.id, 'phone_default');

  const globalFallback = findPricingRule(SAMPLE_PRICING_RULES, 'ac', 'cool');
  assert.equal(globalFallback?.id, 'default_default');
});

test('computeEstimate scales parts/labour and applies service preference & express surcharge', () => {
  const rule = findPricingRule(SAMPLE_PRICING_RULES, 'phone', 'scr')!;
  const standardDropoff = computeEstimate(rule, {
    technicianMultiplier: 1.0,
    servicePreference: 'drop_off',
    urgency: 'standard',
  });
  assert.equal(standardDropoff.pickupFee, 0);
  assert.equal(standardDropoff.urgencyFee, 0);
  assert.equal(standardDropoff.partsMin, 1800);
  assert.equal(standardDropoff.labour, 500);
  assert.equal(standardDropoff.totalMin, 2300);
  assert.ok(standardDropoff.totalMax >= standardDropoff.partsMax + standardDropoff.labour);

  const expressPickup = computeEstimate(rule, {
    technicianMultiplier: 1.1,
    servicePreference: 'pickup',
    urgency: 'express',
  });
  assert.equal(expressPickup.pickupFee, 150);
  assert.ok(expressPickup.urgencyFee >= 250);
  assert.ok(expressPickup.totalMin > standardDropoff.totalMin);
  assert.ok(expressPickup.durationMaxHours <= standardDropoff.durationMaxHours);
});

test('generateBookingId produces valid unique-formatted FX IDs', () => {
  const id = generateBookingId(new Date('2026-12-30T10:00:00Z'), 'a1b2c3');
  assert.equal(id, 'FX-20261230-A1B2C3');
  assert.match(id, /^[a-zA-Z0-9_-]{1,128}$/);
});

test('addDaysToDateStr and formatDurationRange handle boundaries cleanly', () => {
  assert.equal(addDaysToDateStr('2026-12-30', 90), '2027-03-30');
  assert.equal(formatDurationRange(2, 6), '2–6 hrs');
  assert.equal(formatDurationRange(24, 72), '1–3 days');
});
