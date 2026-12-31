import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  computeQuotationTotals,
  getAllowedNextStatuses,
  getLifecycleStepIndex,
  isApprovedVerifiedTechnician,
  sumSparePartsCost,
} from './lifecycle';

test('controlled repair lifecycle enforces role-gated transitions and terminal locks', () => {
  assert.equal(canTransition('pending', 'assigned', 'admin'), true);
  assert.equal(canTransition('pending', 'completed', 'technician'), false);
  assert.equal(canTransition('assigned', 'collected', 'technician'), true);
  assert.equal(canTransition('collected', 'in_diagnosis', 'technician'), true);
  assert.equal(canTransition('in_diagnosis', 'quoted', 'technician'), true);
  // Only customer/admin can approve a quote — technician cannot self-approve
  assert.equal(canTransition('quoted', 'approved', 'technician'), false);
  assert.equal(canTransition('quoted', 'approved', 'customer'), true);
  assert.equal(canTransition('quoted', 'quote_rejected', 'customer'), true);
  // Alternative states
  assert.equal(canTransition('in_diagnosis', 'awaiting_parts', 'technician'), true);
  assert.equal(canTransition('in_repair', 'delayed', 'technician'), true);
  assert.equal(canTransition('in_repair', 'disputed', 'customer'), true);
  // Terminal state lock for non-admins
  assert.equal(canTransition('completed', 'in_repair', 'technician'), false);
  assert.equal(canTransition('cancelled', 'pending', 'customer'), false);
  // Admin can resolve disputes
  assert.equal(canTransition('disputed', 'in_repair', 'admin'), true);
  assert.deepEqual(getAllowedNextStatuses('disputed', 'admin'), [
    'in_repair',
    'ready_delivery',
    'completed',
    'cancelled',
  ]);
  assert.equal(getLifecycleStepIndex('quality_check'), 7);
});

test('computeQuotationTotals and sumSparePartsCost calculate itemized quotes accurately', () => {
  const partsCost = sumSparePartsCost([
    { name: 'OLED panel', quantity: 1, unitCost: 3500, available: true },
    { name: 'Adhesive seal', quantity: 2, unitCost: 150, available: true },
  ]);
  assert.equal(partsCost, 3800);
  const totals = computeQuotationTotals({
    diagnosisFee: 200,
    partsCost,
    labourCost: 600,
    pickupFee: 150,
    otherCharges: 50,
    taxRatePct: 18,
  });
  assert.equal(totals.subtotal, 4800);
  assert.equal(totals.taxAmount, 864);
  assert.equal(totals.totalCost, 5664);
});

test('isApprovedVerifiedTechnician rejects sample and unapproved profiles', () => {
  assert.equal(isApprovedVerifiedTechnician({ verified: true, isDemo: true }), false);
  assert.equal(isApprovedVerifiedTechnician({ verified: false, isDemo: false, approvalStatus: 'pending' }), false);
  assert.equal(isApprovedVerifiedTechnician({ verified: true, isDemo: false, approvalStatus: 'suspended' }), false);
  assert.equal(isApprovedVerifiedTechnician({ verified: true, isDemo: false, approvalStatus: 'approved' }), true);
});
