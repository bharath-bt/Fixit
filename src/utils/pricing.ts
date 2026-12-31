export const DEVICE_SLUGS = [
  'phone',
  'laptop',
  'tablet',
  'washing_machine',
  'refrigerator',
  'tv',
  'ac',
  'microwave',
] as const;

export type DeviceSlug = (typeof DEVICE_SLUGS)[number];

export type ServicePreference = 'pickup' | 'drop_off' | 'onsite';
export type UrgencyLevel = 'standard' | 'express';

export interface PricingRuleInput {
  id: string;
  deviceSlug: string;
  faultSlug: string;
  partsMinInr: number;
  partsMaxInr: number;
  labourBaseInr: number;
  pickupFeeInr: number;
  durationMinHours: number;
  durationMaxHours: number;
  uncertaintyPct: number;
  warrantyDays: number;
  notes: string;
  isDemo: boolean;
}

export interface EstimateOptions {
  technicianMultiplier?: number;
  servicePreference: ServicePreference;
  urgency: UrgencyLevel;
}

export interface ComputedEstimate {
  partsMin: number;
  partsMax: number;
  labour: number;
  pickupFee: number;
  urgencyFee: number;
  totalMin: number;
  totalMax: number;
  durationMinHours: number;
  durationMaxHours: number;
  uncertaintyPct: number;
  warrantyDays: number;
  ruleId: string;
  isDemoEstimate: boolean;
}

export const SERVICE_PREFERENCE_FEES: Record<ServicePreference, number> = {
  drop_off: 0,
  pickup: 150,
  onsite: 250,
};

export const EXPRESS_SURCHARGE_RATE = 0.25;
export const EXPRESS_MIN_SURCHARGE = 250;

export function roundToNearest(value: number, step: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value / step) * step;
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return '₹' + safe.toLocaleString('en-IN');
}

export function findPricingRule(
  rules: PricingRuleInput[],
  deviceSlug: string,
  faultSlug: string,
): PricingRuleInput | null {
  const exact = rules.find(
    (r) => r.deviceSlug === deviceSlug && r.faultSlug === faultSlug,
  );
  if (exact) return exact;
  const deviceFallback = rules.find(
    (r) => r.deviceSlug === deviceSlug && r.faultSlug === 'default',
  );
  if (deviceFallback) return deviceFallback;
  const globalFallback = rules.find(
    (r) => r.deviceSlug === 'default' && r.faultSlug === 'default',
  );
  return globalFallback ?? null;
}

export function computeEstimate(
  rule: PricingRuleInput,
  options: EstimateOptions,
): ComputedEstimate {
  const mult = Number.isFinite(options.technicianMultiplier)
    ? Math.min(3.0, Math.max(0.5, options.technicianMultiplier as number))
    : 1.0;

  const partsMin = roundToNearest(rule.partsMinInr * mult, 50);
  const partsMax = Math.max(
    partsMin,
    roundToNearest(rule.partsMaxInr * mult, 50),
  );
  const labour = roundToNearest(rule.labourBaseInr * mult, 10);

  let pickupFee = 0;
  if (options.servicePreference === 'pickup') {
    pickupFee = Math.max(0, Math.round(rule.pickupFeeInr));
  } else if (options.servicePreference === 'onsite') {
    pickupFee = Math.max(
      Math.round(rule.pickupFeeInr),
      SERVICE_PREFERENCE_FEES.onsite,
    );
  }

  const baseForUrgency = partsMin + labour;
  const urgencyFee =
    options.urgency === 'express'
      ? Math.max(
          EXPRESS_MIN_SURCHARGE,
          roundToNearest(baseForUrgency * EXPRESS_SURCHARGE_RATE, 50),
        )
      : 0;

  const totalMin = partsMin + labour + pickupFee + urgencyFee;
  const uncertaintyMultiplier = 1 + Math.max(0, Math.min(80, rule.uncertaintyPct)) / 100;
  const rawMax = Math.max(
    partsMax + labour + pickupFee + urgencyFee,
    roundToNearest((partsMin + labour) * uncertaintyMultiplier, 50) +
      pickupFee +
      urgencyFee,
  );

  const durationScale = options.urgency === 'express' ? 0.6 : 1.0;
  const durationMinHours = Math.max(
    1,
    Math.round(rule.durationMinHours * durationScale * 2) / 2,
  );
  const durationMaxHours = Math.max(
    durationMinHours,
    Math.round(rule.durationMaxHours * durationScale * 2) / 2,
  );

  return {
    partsMin,
    partsMax,
    labour,
    pickupFee,
    urgencyFee,
    totalMin,
    totalMax: rawMax,
    durationMinHours,
    durationMaxHours,
    uncertaintyPct: Math.max(0, Math.min(80, Math.round(rule.uncertaintyPct))),
    warrantyDays: Math.max(0, Math.round(rule.warrantyDays)),
    ruleId: rule.id,
    isDemoEstimate: Boolean(rule.isDemo),
  };
}

export function generateBookingId(now: Date = new Date(), randomHex?: string): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = (
    randomHex ??
    Array.from({ length: 6 }, () =>
      'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)],
    ).join('')
  )
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
    .padEnd(6, 'X');
  return `FX-${y}${m}${d}-${suffix}`;
}

export function calculateDistanceKm(
  aCoords: [number, number] | undefined,
  bCoords: [number, number] | undefined,
): number {
  if (!aCoords || !bCoords) return 0;
  return Math.hypot((aCoords[0] - bCoords[0]) * 111, (aCoords[1] - bCoords[1]) * 108);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function formatDurationRange(minHours: number, maxHours: number): string {
  if (maxHours < 24) {
    return minHours === maxHours ? `${minHours} hrs` : `${minHours}–${maxHours} hrs`;
  }
  const minDays = Math.max(1, Math.round(minHours / 24));
  const maxDays = Math.max(minDays, Math.round(maxHours / 24));
  return minDays === maxDays ? `${minDays} day${minDays > 1 ? 's' : ''}` : `${minDays}–${maxDays} days`;
}

// Clearly labeled sample baseline rules (NOT live market quotes).
// Used to seed Firestore /pricingRules by an Admin or as labeled fallback before rules are seeded.
export const SAMPLE_PRICING_RULES: PricingRuleInput[] = [
  {
    id: 'phone_scr',
    deviceSlug: 'phone',
    faultSlug: 'scr',
    partsMinInr: 1800,
    partsMaxInr: 4500,
    labourBaseInr: 500,
    pickupFeeInr: 150,
    durationMinHours: 2,
    durationMaxHours: 6,
    uncertaintyPct: 25,
    warrantyDays: 90,
    notes: 'Sample range: OLED vs LCD panel tier affects parts cost.',
    isDemo: true,
  },
  {
    id: 'phone_bat',
    deviceSlug: 'phone',
    faultSlug: 'bat',
    partsMinInr: 900,
    partsMaxInr: 2200,
    labourBaseInr: 400,
    pickupFeeInr: 150,
    durationMinHours: 1.5,
    durationMaxHours: 4,
    uncertaintyPct: 18,
    warrantyDays: 90,
    notes: 'Sample range: cell capacity and adhesive resealing included.',
    isDemo: true,
  },
  {
    id: 'phone_chg',
    deviceSlug: 'phone',
    faultSlug: 'chg',
    partsMinInr: 600,
    partsMaxInr: 1800,
    labourBaseInr: 450,
    pickupFeeInr: 150,
    durationMinHours: 2,
    durationMaxHours: 6,
    uncertaintyPct: 25,
    warrantyDays: 60,
    notes: 'Sample range: cleaning vs port board replacement.',
    isDemo: true,
  },
  {
    id: 'phone_wat',
    deviceSlug: 'phone',
    faultSlug: 'wat',
    partsMinInr: 1200,
    partsMaxInr: 5500,
    labourBaseInr: 800,
    pickupFeeInr: 150,
    durationMinHours: 24,
    durationMaxHours: 72,
    uncertaintyPct: 45,
    warrantyDays: 30,
    notes: 'Sample range: liquid damage requires ultrasonic inspection first.',
    isDemo: true,
  },
  {
    id: 'phone_default',
    deviceSlug: 'phone',
    faultSlug: 'default',
    partsMinInr: 1000,
    partsMaxInr: 2800,
    labourBaseInr: 500,
    pickupFeeInr: 150,
    durationMinHours: 4,
    durationMaxHours: 24,
    uncertaintyPct: 30,
    warrantyDays: 60,
    notes: 'Sample baseline for phone faults pending bench inspection.',
    isDemo: true,
  },
  {
    id: 'laptop_scr',
    deviceSlug: 'laptop',
    faultSlug: 'scr',
    partsMinInr: 3800,
    partsMaxInr: 8500,
    labourBaseInr: 850,
    pickupFeeInr: 200,
    durationMinHours: 6,
    durationMaxHours: 48,
    uncertaintyPct: 25,
    warrantyDays: 90,
    notes: 'Sample range: FHD IPS vs high-refresh/Retina panels.',
    isDemo: true,
  },
  {
    id: 'laptop_bat',
    deviceSlug: 'laptop',
    faultSlug: 'bat',
    partsMinInr: 2200,
    partsMaxInr: 4800,
    labourBaseInr: 600,
    pickupFeeInr: 200,
    durationMinHours: 2,
    durationMaxHours: 8,
    uncertaintyPct: 20,
    warrantyDays: 180,
    notes: 'Sample range: varies by battery cell chemistry and brand.',
    isDemo: true,
  },
  {
    id: 'laptop_default',
    deviceSlug: 'laptop',
    faultSlug: 'default',
    partsMinInr: 1800,
    partsMaxInr: 4500,
    labourBaseInr: 750,
    pickupFeeInr: 200,
    durationMinHours: 24,
    durationMaxHours: 72,
    uncertaintyPct: 30,
    warrantyDays: 60,
    notes: 'Sample baseline for laptop repairs pending diagnostics.',
    isDemo: true,
  },
  {
    id: 'tablet_default',
    deviceSlug: 'tablet',
    faultSlug: 'default',
    partsMinInr: 1600,
    partsMaxInr: 3800,
    labourBaseInr: 600,
    pickupFeeInr: 150,
    durationMinHours: 12,
    durationMaxHours: 48,
    uncertaintyPct: 28,
    warrantyDays: 60,
    notes: 'Sample baseline for tablet diagnostics and repairs.',
    isDemo: true,
  },
  {
    id: 'washing_machine_default',
    deviceSlug: 'washing_machine',
    faultSlug: 'default',
    partsMinInr: 900,
    partsMaxInr: 2800,
    labourBaseInr: 650,
    pickupFeeInr: 250,
    durationMinHours: 3,
    durationMaxHours: 24,
    uncertaintyPct: 28,
    warrantyDays: 60,
    notes: 'Sample baseline for appliance inspection and repair.',
    isDemo: true,
  },
  {
    id: 'default_default',
    deviceSlug: 'default',
    faultSlug: 'default',
    partsMinInr: 1200,
    partsMaxInr: 3200,
    labourBaseInr: 550,
    pickupFeeInr: 150,
    durationMinHours: 12,
    durationMaxHours: 48,
    uncertaintyPct: 32,
    warrantyDays: 60,
    notes: 'Sample general repair estimate; subject to technician quote.',
    isDemo: true,
  },
];
