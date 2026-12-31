import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_SPARE_PARTS,
  computeOptionQuoteTotal,
  deriveProvenanceStatus,
  filterCompatibleParts,
  getPartComparisonHighlights,
} from './parts';

test('deriveProvenanceStatus never treats QR code alone as proof of authenticity', () => {
  assert.equal(deriveProvenanceStatus({ qrLabelOnly: true }), 'unverified');
  assert.equal(deriveProvenanceStatus({ qrLabelOnly: true, attestedVerified: true }), 'unverified');
  assert.equal(
    deriveProvenanceStatus({ mfrPartRef: 'MFR-123' }),
    'pending',
  );
  assert.equal(
    deriveProvenanceStatus({ mfrPartRef: 'MFR-123', supplierInvoiceRef: 'INV-900' }),
    'documented',
  );
  assert.equal(
    deriveProvenanceStatus({
      mfrPartRef: 'MFR-123',
      supplierInvoiceRef: 'INV-900',
      attestedVerified: true,
    }),
    'verified',
  );
});

test('filterCompatibleParts filters by device, fault, classification, and model query', () => {
  const phoneScreens = filterCompatibleParts(SAMPLE_SPARE_PARTS, {
    deviceSlug: 'phone',
    faultSlug: 'scr',
  });
  assert.ok(phoneScreens.length >= 4);
  assert.ok(phoneScreens[0].priceInr <= phoneScreens[phoneScreens.length - 1].priceInr);

  const genuineOnly = filterCompatibleParts(SAMPLE_SPARE_PARTS, {
    deviceSlug: 'phone',
    faultSlug: 'scr',
    classification: 'genuine_manufacturer',
  });
  assert.equal(genuineOnly.length, 1);
  assert.equal(genuineOnly[0].classification, 'genuine_manufacturer');
});

test('computeOptionQuoteTotal and getPartComparisonHighlights return accurate values', () => {
  const totals = computeOptionQuoteTotal(
    { unitCost: 3000, quantity: 1 },
    { diagnosisFee: 200, labourCost: 500, pickupFee: 150, otherCharges: 0, taxRatePct: 18 },
  );
  assert.equal(totals.partsCost, 3000);
  assert.equal(totals.subtotal, 3850);
  assert.equal(totals.taxAmount, 693);
  assert.equal(totals.totalCost, 4543);

  const highlights = getPartComparisonHighlights([
    { id: 'a', priceInr: 1500, warrantyDays: 30, provenanceStatus: 'unverified' },
    { id: 'b', priceInr: 3500, warrantyDays: 180, provenanceStatus: 'verified' },
  ]);
  assert.equal(highlights.lowestPriceId, 'a');
  assert.equal(highlights.longestWarrantyId, 'b');
  assert.equal(highlights.strongestProvenanceId, 'b');
});
