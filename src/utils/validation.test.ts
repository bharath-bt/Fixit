import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidId,
  isValidDateStr,
  validateBookingDraft,
  validateDeviceInput,
  validateQuotationInput,
} from './validation';

test('isValidId rejects ID poisoning and oversized keys', () => {
  assert.equal(isValidId('FX-20261230-ABC123'), true);
  assert.equal(isValidId('bad id with spaces'), false);
  assert.equal(isValidId('bad$id!'), false);
  assert.equal(isValidId('a'.repeat(129)), false);
});

test('isValidDateStr validates YYYY-MM-DD', () => {
  assert.equal(isValidDateStr('2026-12-31'), true);
  assert.equal(isValidDateStr('31-12-2026'), false);
  assert.equal(isValidDateStr('not-a-date'), false);
});

test('validateBookingDraft catches missing required fields and past dates', () => {
  const invalid = validateBookingDraft({
    deviceCategoryIndex: 0,
    brand: 'Samsung',
    model: '',
    area: 'Indiranagar',
    faultSlug: 'oth',
    faultDescription: 'hi',
    servicePreference: 'pickup',
    urgency: 'standard',
    address: '12',
    pickupDate: '2026-01-01',
    timeSlot: 'morning',
    technicianId: 'demo_tech_a',
    minDate: '2026-12-30',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.model);
  assert.ok(invalid.errors.faultDescription);
  assert.ok(invalid.errors.address);
  assert.ok(invalid.errors.pickupDate);

  const valid = validateBookingDraft({
    deviceCategoryIndex: 0,
    brand: 'Samsung',
    model: 'Galaxy S23',
    area: 'Indiranagar',
    faultSlug: 'scr',
    faultDescription: 'Cracked corner glass',
    servicePreference: 'pickup',
    urgency: 'standard',
    address: '100 Feet Road, Indiranagar',
    pickupDate: '2026-12-31',
    timeSlot: 'morning',
    technicianId: 'demo_tech_a',
    minDate: '2026-12-30',
  });
  assert.equal(valid.valid, true);
});

test('validateDeviceInput and validateQuotationInput enforce bounds', () => {
  assert.equal(
    validateDeviceInput({
      categoryIndex: 1,
      brand: 'Dell',
      model: 'XPS 13',
      purchaseYear: 2024,
      serialNote: '',
      notes: '',
    }).valid,
    true,
  );
  assert.equal(
    validateDeviceInput({
      categoryIndex: 99,
      brand: '',
      model: '',
      purchaseYear: 1800,
    }).valid,
    false,
  );
  assert.equal(
    validateQuotationInput({
      partsCost: 1500,
      labourCost: 500,
      pickupFee: 150,
      taxAmount: 360,
      warrantyDays: 90,
    }).valid,
    true,
  );
  assert.equal(
    validateQuotationInput({
      partsCost: -10,
      labourCost: 500,
      pickupFee: 150,
      taxAmount: 0,
      warrantyDays: 5000,
    }).valid,
    false,
  );
});
