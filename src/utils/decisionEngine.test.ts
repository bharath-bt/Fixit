import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRepairVsReplace } from './decisionEngine';

test('safety concerns always trigger inspect_first_safety regardless of repair savings', () => {
  const res = evaluateRepairVsReplace({
    deviceCategorySlug: 'phone',
    deviceAgeYears: 1,
    condition: 'excellent',
    estimatedRepairCostInr: 1200,
    replacementCostInr: 65000,
    previousRepairsCount: 0,
    previousRepairSpendInr: 0,
    hasRecurringFault: false,
    partAvailability: 'in_stock',
    warrantyCoverageActive: true,
    safetyFlags: { swollenBattery: true },
  });
  assert.equal(res.verdict, 'inspect_first_safety');
  assert.equal(res.safetyHold, true);
  assert.ok(res.activeSafetyFlags.includes('Swollen or bulging battery'));
});

test('missing replacement price returns insufficient_cost_data without fabricating prices', () => {
  const res = evaluateRepairVsReplace({
    deviceCategorySlug: 'laptop',
    deviceAgeYears: 2,
    condition: 'good',
    estimatedRepairCostInr: 4500,
    replacementCostInr: null,
    previousRepairsCount: 0,
    previousRepairSpendInr: 0,
    hasRecurringFault: false,
    partAvailability: 'in_stock',
    warrantyCoverageActive: false,
  });
  assert.equal(res.verdict, 'insufficient_cost_data');
  assert.equal(res.metrics.replacementCostInr, null);
  assert.equal(res.metrics.upfrontSavingsInr, null);
});

test('economical low-cost repair vs high-cost recurring repair verdicts behave accurately', () => {
  const favorRepair = evaluateRepairVsReplace({
    deviceCategorySlug: 'phone',
    deviceAgeYears: 1.5,
    condition: 'good',
    estimatedRepairCostInr: 4000,
    replacementCostInr: 45000,
    previousRepairsCount: 0,
    previousRepairSpendInr: 0,
    hasRecurringFault: false,
    partAvailability: 'in_stock',
    warrantyCoverageActive: false,
    selectedPartClassification: 'oem_supplied',
  });
  assert.equal(favorRepair.verdict, 'repair');
  assert.equal(favorRepair.metrics.upfrontSavingsInr, 41000);
  assert.equal(favorRepair.sustainabilityNote.isApproximateRange, true);

  const favorReplace = evaluateRepairVsReplace({
    deviceCategorySlug: 'phone',
    deviceAgeYears: 5,
    condition: 'poor',
    estimatedRepairCostInr: 14000,
    replacementCostInr: 18000,
    previousRepairsCount: 3,
    previousRepairSpendInr: 9000,
    hasRecurringFault: true,
    partAvailability: 'out_of_stock',
    warrantyCoverageActive: false,
  });
  assert.equal(favorReplace.verdict, 'replace');
  assert.ok(favorReplace.metrics.cumulativeRepairSpendInr === 23000);
});
