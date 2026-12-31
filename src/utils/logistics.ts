export const LOGISTICS_STATUSES = [
  'unscheduled',
  'scheduled',
  'en_route_pickup',
  'collected',
  'in_transit_workshop',
  'at_workshop',
  'out_for_delivery',
  'delivered',
  'centre_awaiting_dropoff',
  'centre_received',
  'centre_ready_pickup',
] as const;

export type LogisticsStatus = (typeof LOGISTICS_STATUSES)[number];

export const LOGISTICS_META: Record<
  LogisticsStatus,
  { label: string; description: string; tone: 'neutral' | 'accent' | 'ok' | 'warn' }
> = {
  unscheduled: {
    label: 'Unscheduled',
    description: 'Handover slot has not been scheduled yet.',
    tone: 'neutral',
  },
  scheduled: {
    label: 'Pickup scheduled',
    description: 'Doorstep collection window confirmed.',
    tone: 'accent',
  },
  en_route_pickup: {
    label: 'En route for collection',
    description: 'Technician or courier dispatched to collection address.',
    tone: 'accent',
  },
  collected: {
    label: 'Collected',
    description: 'Device handed over with digital chain-of-custody record.',
    tone: 'ok',
  },
  in_transit_workshop: {
    label: 'In transit to workshop',
    description: 'Moving to the service bench (manual checkpoint, no live GPS).',
    tone: 'accent',
  },
  at_workshop: {
    label: 'Received at workshop',
    description: 'Checked in at the technician service centre.',
    tone: 'accent',
  },
  out_for_delivery: {
    label: 'Out for return delivery',
    description: 'Device dispatched for doorstep return handover.',
    tone: 'accent',
  },
  delivered: {
    label: 'Returned & delivered',
    description: 'Return handover completed and acknowledged.',
    tone: 'ok',
  },
  centre_awaiting_dropoff: {
    label: 'Awaiting centre drop-off',
    description: 'Bring your device to the scheduled service centre.',
    tone: 'neutral',
  },
  centre_received: {
    label: 'Dropped off at centre',
    description: 'Service centre intake recorded in chain of custody.',
    tone: 'ok',
  },
  centre_ready_pickup: {
    label: 'Ready for centre pickup',
    description: 'Bring your handover code to collect from the service centre.',
    tone: 'ok',
  },
};

export const CUSTODY_STAGES = [
  'pickup_collection',
  'transit_to_workshop',
  'workshop_intake',
  'transit_to_customer',
  'return_delivery',
  'centre_dropoff',
  'centre_pickup',
] as const;

export type CustodyStage = (typeof CUSTODY_STAGES)[number];

export const CUSTODY_STAGE_LABELS: Record<CustodyStage, string> = {
  pickup_collection: 'Doorstep collection',
  transit_to_workshop: 'Transit to workshop',
  workshop_intake: 'Workshop intake',
  transit_to_customer: 'Transit to customer',
  return_delivery: 'Return delivery handover',
  centre_dropoff: 'Service-centre drop-off',
  centre_pickup: 'Service-centre pickup',
};

export const COMMON_ACCESSORIES = [
  'Charger / adapter',
  'Power cable',
  'Protective case',
  'Carry bag / sleeve',
  'SIM tray / card',
  'Remote control',
  'Stylus / pencil',
  'Original box',
] as const;

export type HandoverPurpose = 'collection' | 'return_delivery';

export const HANDOVER_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const HANDOVER_MAX_ATTEMPTS = 5;

export function generateRandomHex(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateHandoverCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = arr[0] % 1_000_000;
  return String(num).padStart(6, '0');
}

export async function sha256Text(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashHandoverCode(
  saltHex: string,
  bookingId: string,
  purpose: HandoverPurpose,
  code: string,
): Promise<string> {
  const normalized = code.replace(/\D/g, '');
  return sha256Text(`${saltHex}:${bookingId}:${purpose}:${normalized}`);
}

export interface HandoverVerifyInput {
  enteredCode: string;
  saltHex: string;
  expectedHash: string;
  bookingId: string;
  purpose: HandoverPurpose;
  expiresAtMs: number;
  used: boolean;
  attempts: number;
  nowMs?: number;
}

export async function verifyHandoverCode(
  input: HandoverVerifyInput,
): Promise<{ ok: boolean; reason?: 'used' | 'expired' | 'locked' | 'invalid_format' | 'mismatch' }> {
  if (input.used) return { ok: false, reason: 'used' };
  if (input.attempts >= HANDOVER_MAX_ATTEMPTS) return { ok: false, reason: 'locked' };
  const now = input.nowMs ?? Date.now();
  if (now > input.expiresAtMs) return { ok: false, reason: 'expired' };
  const cleaned = input.enteredCode.replace(/\D/g, '');
  if (cleaned.length !== 6) return { ok: false, reason: 'invalid_format' };
  const computed = await hashHandoverCode(input.saltHex, input.bookingId, input.purpose, cleaned);
  // Constant-time string comparison
  if (computed.length !== input.expectedHash.length) return { ok: false, reason: 'mismatch' };
  let diff = 0;
  for (let i = 0; i < computed.length; i += 1) {
    diff |= computed.charCodeAt(i) ^ input.expectedHash.charCodeAt(i);
  }
  return diff === 0 ? { ok: true } : { ok: false, reason: 'mismatch' };
}

export const WARRANTY_STATUSES = [
  'active',
  'expired',
  'claimed',
  'under_review',
  'approved',
  'rejected',
  'resolved',
] as const;

export type WarrantyStatus = (typeof WARRANTY_STATUSES)[number];

export const WARRANTY_STATUS_META: Record<
  WarrantyStatus,
  { label: string; tone: 'ok' | 'warn' | 'accent' | 'neutral' }
> = {
  active: { label: 'Active coverage', tone: 'ok' },
  expired: { label: 'Expired', tone: 'neutral' },
  claimed: { label: 'Claim submitted', tone: 'accent' },
  under_review: { label: 'Claim under review', tone: 'accent' },
  approved: { label: 'Claim approved', tone: 'ok' },
  rejected: { label: 'Claim rejected', tone: 'warn' },
  resolved: { label: 'Claim resolved', tone: 'ok' },
};

export function getEffectiveWarrantyStatus(
  status: WarrantyStatus,
  expiryDate: string,
  todayDateStr?: string,
): WarrantyStatus {
  if (status !== 'active') return status;
  const today = todayDateStr || new Date().toLocaleDateString('en-CA');
  return expiryDate && expiryDate < today ? 'expired' : 'active';
}

export function daysRemaining(expiryDate: string, todayDateStr?: string): number {
  const today = todayDateStr || new Date().toLocaleDateString('en-CA');
  const t1 = new Date(`${today}T00:00:00Z`).getTime();
  const t2 = new Date(`${expiryDate}T00:00:00Z`).getTime();
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
  return Math.round((t2 - t1) / 86_400_000);
}

export type PartAuthenticity = 'oem' | 'certified_refurb' | 'aftermarket' | 'unspecified';

export interface AuthenticityRecord {
  partName: string;
  grade: PartAuthenticity;
  batchCode: string;
  verified: boolean;
  partId?: string;
  manufacturer?: string;
  supplier?: string;
  classification?: import('./parts').PartClassification;
  provenanceStatus?: import('./parts').ProvenanceStatus;
  mfrPartRef?: string;
  supplierInvoiceRef?: string;
  docFileName?: string;
  docSha256Hex?: string;
  qrLabelOnly?: boolean;
}

export const AUTHENTICITY_LABELS: Record<PartAuthenticity, string> = {
  oem: 'OEM Genuine',
  certified_refurb: 'Certified Refurbished',
  aftermarket: 'Aftermarket Grade A',
  unspecified: 'Standard Replacement',
};

export function generatePassportId(deviceId: string): string {
  const clean = deviceId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const tail = (clean.slice(-8) || '00000000').padStart(8, '0');
  return `PP-${tail.slice(0, 4)}-${tail.slice(4, 8)}`;
}

export function generateVerifyCode(seed?: string): string {
  const base = seed
    ? seed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(-6)
    : generateRandomHex(3).toUpperCase();
  const rand = generateRandomHex(4).toUpperCase();
  return `FXV-${base}-${rand}`;
}

export function maskSerialNote(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Not recorded';
  if (clean.length <= 4) return `••••${clean}`;
  return `••••${clean.slice(-4)}`;
}

export function buildDefaultLogisticsStatus(
  servicePreference: 'pickup' | 'drop_off' | 'onsite',
): LogisticsStatus {
  if (servicePreference === 'drop_off') return 'centre_awaiting_dropoff';
  return 'scheduled';
}

export function getAllowedLogisticsNext(
  current: LogisticsStatus,
  servicePreference: 'pickup' | 'drop_off' | 'onsite',
): LogisticsStatus[] {
  if (servicePreference === 'drop_off') {
    const map: Partial<Record<LogisticsStatus, LogisticsStatus[]>> = {
      unscheduled: ['centre_awaiting_dropoff'],
      centre_awaiting_dropoff: ['centre_received'],
      centre_received: ['at_workshop', 'centre_ready_pickup'],
      at_workshop: ['centre_ready_pickup'],
      centre_ready_pickup: ['delivered'],
    };
    return map[current] ?? [];
  }
  const map: Partial<Record<LogisticsStatus, LogisticsStatus[]>> = {
    unscheduled: ['scheduled'],
    scheduled: ['en_route_pickup', 'collected'],
    en_route_pickup: ['collected'],
    collected: ['in_transit_workshop', 'at_workshop'],
    in_transit_workshop: ['at_workshop'],
    at_workshop: ['out_for_delivery'],
    out_for_delivery: ['delivered'],
  };
  return map[current] ?? [];
}

const MAINTENANCE_BY_CATEGORY: Record<string, string[]> = {
  phone: [
    'Use a surge-protected charger and keep battery charge between 20% and 80% for longevity.',
    'Avoid moisture exposure around charging ports and speaker grilles.',
    'Install a tempered glass guard and shock-absorbing frame after display replacement.',
  ],
  laptop: [
    'Keep cooling vents unobstructed and clean dust every 6–9 months.',
    'Avoid deep discharges; unplug occasionally when operating on AC power.',
    'Carry in a padded sleeve and avoid pressure on the display lid.',
  ],
  tablet: [
    'Avoid bending pressure during charging and clean the screen with microfiber only.',
    'Keep OS updates current to preserve battery calibration and touch accuracy.',
  ],
  washing_machine: [
    'Run a hot tub-clean cycle monthly and wipe the door gasket dry after washes.',
    'Avoid overloading drums and keep inlet filter screens clear of sediment.',
  ],
  refrigerator: [
    'Maintain 5–8 cm ventilation clearance behind coils and defrost if frost builds up.',
    'Inspect door gasket seals every 6 months to prevent compressor overwork.',
  ],
  tv: [
    'Use a voltage stabilizer or surge protector to safeguard the power board.',
    'Dust rear ventilation slots gently and clean panels with dry microfiber only.',
  ],
  ac: [
    'Wash mesh air filters every 30 days during heavy cooling seasons.',
    'Schedule annual coil cleaning and refrigerant pressure inspection.',
  ],
  microwave: [
    'Clean grease splatter from the waveguide cover and never operate empty.',
    'Keep side vents clear and use only microwave-safe cookware.',
  ],
};

export function getMaintenanceRecommendations(
  categorySlug: string,
  customNote?: string,
): string[] {
  const base = MAINTENANCE_BY_CATEGORY[categorySlug] ?? [
    'Use surge-protected power and schedule periodic preventive checks.',
    'Retain your Digital Repair Passport certificate for future warranty verification.',
  ];
  const trimmed = (customNote || '').trim();
  return trimmed ? [trimmed, ...base] : base;
}

export function buildRecordFingerprintInput(parts: {
  recordId: string;
  bookingId: string;
  deviceSummary: string;
  completedDate: string;
  finalCost: number;
  technicianName: string;
  partsReplaced: string[];
}): string {
  return [
    parts.recordId,
    parts.bookingId,
    parts.deviceSummary.trim(),
    parts.completedDate,
    String(Math.round(parts.finalCost)),
    parts.technicianName.trim(),
    parts.partsReplaced.slice().sort().join(','),
  ].join('|');
}
