import type { PartAvailability, PartClassification } from './parts.ts';

export type DeviceCondition = 'excellent' | 'good' | 'fair' | 'poor';

export type DecisionVerdict =
  | 'inspect_first_safety'
  | 'repair'
  | 'borderline'
  | 'replace'
  | 'insufficient_cost_data';

export interface SafetyFlags {
  swollenBattery?: boolean;
  smokeOrBurningSmell?: boolean;
  sparksOrElectricShock?: boolean;
  liquidNearMains?: boolean;
  overheatingToTouch?: boolean;
}

export interface RepairDecisionInput {
  deviceCategorySlug: string;
  brand?: string;
  model?: string;
  deviceAgeYears: number;
  condition: DeviceCondition;
  estimatedRepairCostInr: number;
  /** Must come from user input or known retail quote — never fabricated */
  replacementCostInr: number | null;
  previousRepairsCount: number;
  previousRepairSpendInr: number;
  hasRecurringFault: boolean;
  partAvailability: PartAvailability | 'unknown';
  warrantyCoverageActive: boolean;
  selectedPartClassification?: PartClassification | '';
  safetyFlags?: SafetyFlags;
}

export interface DecisionFactor {
  label: string;
  signal: 'repair' | 'replace' | 'neutral' | 'safety';
  detail: string;
}

export interface RepairDecisionResult {
  verdict: DecisionVerdict;
  verdictLabel: string;
  confidence: 'low' | 'medium' | 'high';
  scoreRepairVsReplace: number; // -100 (strong replace) to +100 (strong repair)
  safetyHold: boolean;
  activeSafetyFlags: string[];
  metrics: {
    repairCostInr: number;
    replacementCostInr: number | null;
    upfrontSavingsInr: number | null;
    repairToReplacementPct: number | null;
    cumulativeRepairSpendInr: number;
    cumulativeToReplacementPct: number | null;
    estimatedRemainingLifeMinYears: number;
    estimatedRemainingLifeMaxYears: number;
    costPerYearRepairInr: number | null;
    costPerYearReplaceInr: number | null;
  };
  sustainabilityNote: {
    isApproximateRange: true;
    embodiedCarbonBandKg: string;
    eWasteNote: string;
    caveat: string;
  };
  factors: DecisionFactor[];
  assumptions: string[];
  uncertainties: string[];
}

/** Typical service-life planning bands (general reference estimates, NOT guarantees). */
const TYPICAL_LIFE_YEARS: Record<string, { min: number; max: number; carbonBand: string; wasteNote: string }> = {
  phone: {
    min: 3.5,
    max: 5.5,
    carbonBand: 'Approx. 45–85 kg CO₂e typical embodied manufacturing range (varies by model & region)',
    wasteNote: 'Avoiding premature phone replacement keeps lithium-ion cells, display glass, and rare-earth magnets in service longer.',
  },
  laptop: {
    min: 5,
    max: 8,
    carbonBand: 'Approx. 160–320 kg CO₂e typical embodied manufacturing range (varies by chassis, RAM & screen size)',
    wasteNote: 'Laptop repair typically preserves circuit boards, aluminium/magnesium enclosures, and displays.',
  },
  tablet: {
    min: 4,
    max: 6.5,
    carbonBand: 'Approx. 80–150 kg CO₂e typical embodied manufacturing range',
    wasteNote: 'Extending tablet lifespan defers sealed battery and laminated display waste.',
  },
  tv: {
    min: 7,
    max: 11,
    carbonBand: 'Approx. 180–450 kg CO₂e typical embodied manufacturing range (scales strongly with panel size)',
    wasteNote: 'Large-panel displays are among the bulkiest household e-waste streams; targeted board/backlight repair avoids full disposal.',
  },
  washer: {
    min: 8,
    max: 13,
    carbonBand: 'Approx. 200–400 kg CO₂e typical embodied manufacturing range',
    wasteNote: 'Major appliances contain high steel, copper, and plastic mass; repairing motors or pumps usually reduces material waste.',
  },
  ac: {
    min: 8,
    max: 12,
    carbonBand: 'Approx. 250–500 kg CO₂e typical embodied manufacturing range (excludes refrigerant leak impact)',
    wasteNote: 'Professional servicing prevents improper disposal of refrigerants and heavy compressor assemblies.',
  },
  fridge: {
    min: 9,
    max: 14,
    carbonBand: 'Approx. 250–550 kg CO₂e typical embodied manufacturing range (excludes insulation/refrigerant impact)',
    wasteNote: 'Keeping cooling units operational delays heavy appliance recycling; always check energy efficiency if >10 years old.',
  },
  microwave: {
    min: 6,
    max: 10,
    carbonBand: 'Approx. 60–140 kg CO₂e typical embodied manufacturing range',
    wasteNote: 'Targeted switch/turntable repair reduces small-appliance scrap; high-voltage magnetron faults require certified technicians.',
  },
  default: {
    min: 4,
    max: 7,
    carbonBand: 'Order-of-magnitude embodied emissions vary significantly by device class and weight',
    wasteNote: 'Repairing functional hardware generally reduces premature electronic waste compared to full replacement.',
  },
};

const CONDITION_MULTIPLIER: Record<DeviceCondition, number> = {
  excellent: 1.0,
  good: 0.9,
  fair: 0.72,
  poor: 0.5,
};

export function listActiveSafetyFlags(flags?: SafetyFlags): string[] {
  if (!flags) return [];
  const active: string[] = [];
  if (flags.swollenBattery) active.push('Swollen or bulging battery');
  if (flags.smokeOrBurningSmell) active.push('Smoke or burning odour');
  if (flags.sparksOrElectricShock) active.push('Sparks, arcing, or electric shock risk');
  if (flags.liquidNearMains) active.push('Liquid exposure near mains power');
  if (flags.overheatingToTouch) active.push('Extreme overheating / thermal runaway concern');
  return active;
}

export function evaluateRepairVsReplace(input: RepairDecisionInput): RepairDecisionResult {
  const lifeBand = TYPICAL_LIFE_YEARS[input.deviceCategorySlug] || TYPICAL_LIFE_YEARS.default;
  const age = Math.max(0, Math.min(30, Number(input.deviceAgeYears) || 0));
  const repairCost = Math.max(0, Math.round(Number(input.estimatedRepairCostInr) || 0));
  const replacementCost =
    input.replacementCostInr !== null && Number.isFinite(Number(input.replacementCostInr)) && Number(input.replacementCostInr) > 0
      ? Math.round(Number(input.replacementCostInr))
      : null;
  const prevCount = Math.max(0, Math.round(Number(input.previousRepairsCount) || 0));
  const prevSpend = Math.max(0, Math.round(Number(input.previousRepairSpendInr) || 0));
  const cumulativeSpend = prevSpend + repairCost;

  const condMult = CONDITION_MULTIPLIER[input.condition] ?? 0.85;
  const faultPenalty = input.hasRecurringFault ? 0.75 : 1.0;

  const remMinRaw = Math.max(0.5, (lifeBand.min - age) * condMult * faultPenalty);
  const remMaxRaw = Math.max(remMinRaw + 0.5, (lifeBand.max - age * 0.85) * condMult * faultPenalty);
  const remMin = Math.round(remMinRaw * 10) / 10;
  const remMax = Math.round(remMaxRaw * 10) / 10;
  const remMid = (remMin + remMax) / 2;

  const newMid = (lifeBand.min + lifeBand.max) / 2;
  const upfrontSavings = replacementCost !== null ? replacementCost - repairCost : null;
  const repairRatioPct =
    replacementCost !== null ? Math.round((repairCost / replacementCost) * 100) : null;
  const cumRatioPct =
    replacementCost !== null ? Math.round((cumulativeSpend / replacementCost) * 100) : null;
  const costPerYearRepair = remMid > 0 ? Math.round(repairCost / remMid) : null;
  const costPerYearReplace =
    replacementCost !== null && newMid > 0 ? Math.round(replacementCost / newMid) : null;

  const activeSafetyFlags = listActiveSafetyFlags(input.safetyFlags);
  const safetyHold = activeSafetyFlags.length > 0;

  const factors: DecisionFactor[] = [];
  let score = 0;

  if (safetyHold) {
    factors.push({
      label: 'Safety concern detected',
      signal: 'safety',
      detail: `Reported: ${activeSafetyFlags.join(', ')}. Disconnect power safely and prioritize certified professional inspection before deciding.`,
    });
  }

  // Cost ratio factor (50% rule band — classic guideline, not hard law)
  if (repairRatioPct !== null) {
    if (repairRatioPct <= 35) {
      score += 45;
      factors.push({
        label: 'Repair-to-replacement ratio',
        signal: 'repair',
        detail: `Repair is ${repairRatioPct}% of replacement cost (well below the common 50% rule-of-thumb threshold).`,
      });
    } else if (repairRatioPct <= 50) {
      score += 18;
      factors.push({
        label: 'Repair-to-replacement ratio',
        signal: 'repair',
        detail: `Repair is ${repairRatioPct}% of replacement cost — within the borderline-to-favorable band.`,
      });
    } else if (repairRatioPct <= 65) {
      score -= 18;
      factors.push({
        label: 'Repair-to-replacement ratio',
        signal: 'replace',
        detail: `Repair is ${repairRatioPct}% of replacement cost, exceeding the typical 50% threshold.`,
      });
    } else {
      score -= 48;
      factors.push({
        label: 'Repair-to-replacement ratio',
        signal: 'replace',
        detail: `Repair is ${repairRatioPct}% of replacement cost — economically close to buying a replacement.`,
      });
    }
  } else {
    factors.push({
      label: 'Replacement price missing',
      signal: 'neutral',
      detail: 'Enter a real current replacement price you obtained to calculate savings and cost ratios accurately.',
    });
  }

  // Cumulative repair history
  if (prevCount >= 3 || (cumRatioPct !== null && cumRatioPct >= 75)) {
    score -= 22;
    factors.push({
      label: 'Cumulative repair history',
      signal: 'replace',
      detail: `${prevCount} prior repair${prevCount === 1 ? '' : 's'} totaling ₹${prevSpend.toLocaleString('en-IN')} (${cumRatioPct !== null ? `${cumRatioPct}% of replacement including this repair` : 'elevated lifetime spend'}).`,
    });
  } else if (prevCount === 0) {
    score += 10;
    factors.push({
      label: 'Clean repair history',
      signal: 'repair',
      detail: 'No prior recorded repairs for this device in FixIt.',
    });
  }

  // Recurring fault
  if (input.hasRecurringFault) {
    score -= 20;
    factors.push({
      label: 'Recurring fault pattern',
      signal: 'replace',
      detail: 'Recurring symptoms indicate possible underlying board/power degradation or repeat part failure.',
    });
  }

  // Remaining useful life
  if (remMax >= 2.5) {
    score += 16;
    factors.push({
      label: 'Remaining useful life',
      signal: 'repair',
      detail: `Estimated ${remMin}–${remMax} years remaining based on typical ${input.deviceCategorySlug} service-life bands and condition.`,
    });
  } else if (remMax <= 1.2) {
    score -= 16;
    factors.push({
      label: 'Remaining useful life',
      signal: 'replace',
      detail: `Short estimated remaining span (${remMin}–${remMax} years) reduces payback for major repairs.`,
    });
  }

  // Warranty coverage
  if (input.warrantyCoverageActive) {
    score += 24;
    factors.push({
      label: 'Active warranty coverage',
      signal: 'repair',
      detail: 'Existing FixIt or manufacturer warranty may offset part or labour charges.',
    });
  }

  // Spare-part availability
  if (input.partAvailability === 'out_of_stock') {
    score -= 25;
    factors.push({
      label: 'Part availability',
      signal: 'replace',
      detail: 'Required component is currently out of stock, adding downtime uncertainty.',
    });
  } else if (input.partAvailability === 'backordered') {
    score -= 10;
    factors.push({
      label: 'Part availability',
      signal: 'neutral',
      detail: 'Component is backordered; weigh waiting time against immediate replacement needs.',
    });
  } else if (input.partAvailability === 'in_stock') {
    score += 8;
    factors.push({
      label: 'Part availability',
      signal: 'repair',
      detail: 'Compatible replacement component is currently marked in stock.',
    });
  }

  // Part classification awareness
  if (input.selectedPartClassification === 'unverified') {
    score -= 8;
    factors.push({
      label: 'Component provenance risk',
      signal: 'neutral',
      detail: 'Selected component is unverified; shorter lifespan or warranty risk reduces repair value compared to genuine/OEM parts.',
    });
  } else if (
    input.selectedPartClassification === 'genuine_manufacturer' ||
    input.selectedPartClassification === 'oem_supplied'
  ) {
    score += 6;
    factors.push({
      label: 'Component quality tier',
      signal: 'repair',
      detail: `Using a ${input.selectedPartClassification === 'genuine_manufacturer' ? 'genuine manufacturer' : 'OEM-supplied'} component supports longer post-repair reliability.`,
    });
  }

  const clampedScore = Math.max(-100, Math.min(100, score));

  let verdict: DecisionVerdict;
  let verdictLabel: string;
  if (safetyHold) {
    verdict = 'inspect_first_safety';
    verdictLabel = 'Safety Hold — Professional Inspection First';
  } else if (replacementCost === null) {
    verdict = 'insufficient_cost_data';
    verdictLabel = 'Add replacement price to complete comparison';
  } else if (clampedScore >= 20) {
    verdict = 'repair';
    verdictLabel = 'Repair likely more economical';
  } else if (clampedScore <= -20) {
    verdict = 'replace';
    verdictLabel = 'Replacement may be worth considering';
  } else {
    verdict = 'borderline';
    verdictLabel = 'Borderline — inspect before committing';
  }

  const confidence: 'low' | 'medium' | 'high' =
    safetyHold || replacementCost === null
      ? 'low'
      : Math.abs(clampedScore) >= 45 && !input.hasRecurringFault
        ? 'high'
        : Math.abs(clampedScore) >= 20
          ? 'medium'
          : 'low';

  return {
    verdict,
    verdictLabel,
    confidence,
    scoreRepairVsReplace: clampedScore,
    safetyHold,
    activeSafetyFlags,
    metrics: {
      repairCostInr: repairCost,
      replacementCostInr: replacementCost,
      upfrontSavingsInr: upfrontSavings,
      repairToReplacementPct: repairRatioPct,
      cumulativeRepairSpendInr: cumulativeSpend,
      cumulativeToReplacementPct: cumRatioPct,
      estimatedRemainingLifeMinYears: remMin,
      estimatedRemainingLifeMaxYears: remMax,
      costPerYearRepairInr: costPerYearRepair,
      costPerYearReplaceInr: costPerYearReplace,
    },
    sustainabilityNote: {
      isApproximateRange: true,
      embodiedCarbonBandKg: lifeBand.carbonBand,
      eWasteNote: lifeBand.wasteNote,
      caveat:
        'Approximate broad category reference range only — actual lifecycle emissions depend heavily on exact model, manufacturing energy mix, usage duration, and local e-waste recycling.',
    },
    factors,
    assumptions: [
      'Preliminary repair cost is an estimate and may change after physical bench diagnosis.',
      'Remaining useful life uses broad category planning bands adjusted for age, condition, and fault recurrence.',
      'Replacement cost is only used when supplied by you — FixIt does not fabricate retail market prices.',
      'The 50% repair-to-replacement ratio is a common guideline, not a guarantee of optimal outcome.',
    ],
    uncertainties: [
      'Unseen secondary damage (liquid corrosion, motherboard wear, or battery degradation) can raise final repair cost.',
      input.partAvailability === 'unknown'
        ? 'Spare-part lead time is not yet confirmed by a technician.'
        : `Part availability (${input.partAvailability.replace(/_/g, ' ')}) may change before order placement.`,
      'Software support longevity and energy efficiency differences between older appliances and new units are not directly priced.',
    ],
  };
}
