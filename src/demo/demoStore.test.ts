import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDemoBookingLifecycle,
  approveDemoQuoteWithOption,
  assignDemoTechnician,
  createInitialDemoState,
  resolveDemoDispute,
  resolveDemoWarrantyClaim,
  reviewDemoApplicant,
} from './demoStore.ts';

test('approving demo quote with a selected part updates booking, quote snapshot, timeline, and tech notification', () => {
  const s0 = createInitialDemoState();
  const quote = s0.quotes[0];
  const oemOpt = quote.partOptions.find((o) => o.classification === 'oem_supplied');
  assert.ok(oemOpt, 'Expected OEM part option on Galaxy S24 quote');

  const s1 = approveDemoQuoteWithOption(s0, quote.id, oemOpt.optionId);
  const updatedBooking = s1.bookings.find((b) => b.id === 'FX-DEMO-2041')!;
  const updatedQuote = s1.quotes.find((q) => q.id === quote.id)!;

  assert.equal(updatedBooking.status, 'approved');
  assert.equal(updatedQuote.status, 'approved');
  assert.equal(updatedQuote.selectedPartOptionId, oemOpt.optionId);
  assert.ok(updatedQuote.selectedPartSnapshot.includes('OEM'));
  assert.ok(s1.events.some((e) => e.bookingId === 'FX-DEMO-2041' && e.eventType === 'quote_approved'));
  assert.ok(s1.notifications.some((n) => n.recipientRole === 'technician' && n.bookingId === 'FX-DEMO-2041'));
});

test('advancing demo booking through completion auto-issues Digital Repair Passport and Warranty', () => {
  let s = createInitialDemoState();
  const opt = s.quotes[0].partOptions[0];
  s = approveDemoQuoteWithOption(s, s.quotes[0].id, opt.optionId);
  s = advanceDemoBookingLifecycle(s, 'FX-DEMO-2041', 'in_repair', 'technician', 'Started OLED replacement.');
  s = advanceDemoBookingLifecycle(s, 'FX-DEMO-2041', 'quality_check', 'technician', 'Passed QC.');
  s = advanceDemoBookingLifecycle(s, 'FX-DEMO-2041', 'completed', 'technician', 'Returned with passport.');

  const b = s.bookings.find((x) => x.id === 'FX-DEMO-2041')!;
  const rec = s.records.find((r) => r.bookingId === 'FX-DEMO-2041');
  const war = s.warranties.find((w) => w.bookingId === 'FX-DEMO-2041');

  assert.equal(b.status, 'completed');
  assert.ok(rec, 'Expected newly generated repair record');
  assert.ok(war, 'Expected newly generated warranty');
  assert.equal(rec!.passportId, 'FXP-S24-DEMO');
  assert.equal(rec!.partsAuthenticity[0].classification, opt.classification);
});

test('admin approval unlocks verified technician assignment; dispute and warranty resolution sync state', () => {
  let s = createInitialDemoState();
  s = reviewDemoApplicant(s, 'app_demo_meera', 'approved', 'Credentials verified.');
  const meeraTech = s.approvedTechs.find((t) => t.name === 'Meera Nair');
  assert.ok(meeraTech && meeraTech.verified);

  s = assignDemoTechnician(s, 'FX-DEMO-2048', meeraTech!.id);
  assert.equal(s.bookings.find((b) => b.id === 'FX-DEMO-2048')!.status, 'assigned');

  s = resolveDemoDispute(s, 'FX-DEMO-2029', 'ready_delivery', 'Fee waived and expedited.');
  assert.equal(s.bookings.find((b) => b.id === 'FX-DEMO-2029')!.status, 'ready_delivery');

  s = resolveDemoWarrantyClaim(s, 'FXW-DEMO-102', 'approved', 'Scheduled thermal paste check.');
  assert.equal(s.warranties.find((w) => w.id === 'FXW-DEMO-102')!.status, 'approved');
});
