export const REPAIR_STATUSES = [
  'pending',
  'assigned',
  'collected',
  'in_diagnosis',
  'quoted',
  'approved',
  'in_repair',
  'quality_check',
  'ready_delivery',
  'completed',
  'delayed',
  'awaiting_parts',
  'quote_rejected',
  'disputed',
  'cancelled',
  // Legacy compatibility status from initial release
  'confirmed',
] as const;

export type RepairStatus = (typeof REPAIR_STATUSES)[number];

export const PRIMARY_LIFECYCLE_ORDER: RepairStatus[] = [
  'pending',
  'assigned',
  'collected',
  'in_diagnosis',
  'quoted',
  'approved',
  'in_repair',
  'quality_check',
  'ready_delivery',
  'completed',
];

export const EXCEPTION_STATUSES: RepairStatus[] = [
  'delayed',
  'awaiting_parts',
  'quote_rejected',
  'disputed',
  'cancelled',
];

export const TERMINAL_STATUSES: RepairStatus[] = ['completed', 'cancelled'];

export const STATUS_META: Record<
  RepairStatus,
  { label: string; description: string; tone: 'neutral' | 'accent' | 'ok' | 'warn' }
> = {
  pending: {
    label: 'Booking received',
    description: 'Waiting for technician assignment.',
    tone: 'neutral',
  },
  confirmed: {
    label: 'Confirmed',
    description: 'Booking confirmed and queued.',
    tone: 'accent',
  },
  assigned: {
    label: 'Technician assigned',
    description: 'An approved technician has been assigned.',
    tone: 'accent',
  },
  collected: {
    label: 'Device collected',
    description: 'Device picked up or received at the workshop.',
    tone: 'accent',
  },
  in_diagnosis: {
    label: 'Diagnosis',
    description: 'Technician is inspecting the fault.',
    tone: 'accent',
  },
  quoted: {
    label: 'Quotation sent',
    description: 'Itemized quote awaiting customer decision.',
    tone: 'accent',
  },
  approved: {
    label: 'Customer approved',
    description: 'Quote approved; cleared for repair.',
    tone: 'ok',
  },
  in_repair: {
    label: 'Repair in progress',
    description: 'Active repair work underway.',
    tone: 'accent',
  },
  quality_check: {
    label: 'Quality inspection',
    description: 'Post-repair testing and safety checks.',
    tone: 'accent',
  },
  ready_delivery: {
    label: 'Ready for delivery',
    description: 'Passed inspection; ready for drop-off or pickup.',
    tone: 'ok',
  },
  completed: {
    label: 'Completed',
    description: 'Delivered with repair record and warranty.',
    tone: 'ok',
  },
  delayed: {
    label: 'Delayed',
    description: 'Schedule delayed; technician provided an updated ETA.',
    tone: 'warn',
  },
  awaiting_parts: {
    label: 'Awaiting spare parts',
    description: 'Paused until required components arrive.',
    tone: 'warn',
  },
  quote_rejected: {
    label: 'Quotation rejected',
    description: 'Customer declined the quote; awaiting revision or return.',
    tone: 'warn',
  },
  disputed: {
    label: 'Disputed',
    description: 'Escalated for administrator review and resolution.',
    tone: 'warn',
  },
  cancelled: {
    label: 'Cancelled',
    description: 'Booking closed without completing repair.',
    tone: 'warn',
  },
};

// Strict role-aware lifecycle transition matrix
export const TECHNICIAN_TRANSITIONS: Record<RepairStatus, RepairStatus[]> = {
  pending: [],
  confirmed: ['collected', 'delayed', 'in_diagnosis'],
  assigned: ['collected', 'delayed'],
  collected: ['in_diagnosis', 'delayed'],
  in_diagnosis: ['quoted', 'awaiting_parts', 'delayed'],
  quoted: ['delayed'], // Moving out of quoted requires customer approval/rejection
  approved: ['in_repair', 'awaiting_parts', 'delayed'],
  in_repair: ['quality_check', 'awaiting_parts', 'delayed', 'quoted'],
  quality_check: ['ready_delivery', 'in_repair', 'delayed'],
  ready_delivery: ['completed', 'delayed'],
  delayed: ['collected', 'in_diagnosis', 'in_repair', 'quality_check', 'ready_delivery', 'awaiting_parts'],
  awaiting_parts: ['in_repair', 'quoted', 'delayed'],
  quote_rejected: ['quoted', 'ready_delivery'],
  disputed: [], // Admin-only resolution
  completed: [],
  cancelled: [],
};

export const CUSTOMER_TRANSITIONS: Record<RepairStatus, RepairStatus[]> = {
  pending: ['cancelled', 'disputed'],
  confirmed: ['cancelled', 'disputed'],
  assigned: ['cancelled', 'disputed'],
  collected: ['disputed'],
  in_diagnosis: ['disputed'],
  quoted: ['approved', 'quote_rejected', 'disputed', 'cancelled'],
  approved: ['disputed', 'cancelled'],
  in_repair: ['disputed'],
  quality_check: ['disputed'],
  ready_delivery: ['completed', 'disputed'],
  delayed: ['cancelled', 'disputed'],
  awaiting_parts: ['cancelled', 'disputed'],
  quote_rejected: ['cancelled', 'disputed'],
  disputed: [],
  completed: [],
  cancelled: [],
};

export function isTerminalStatus(status: string): boolean {
  return TERMINAL_STATUSES.includes(status as RepairStatus);
}

export function canTransition(
  from: RepairStatus,
  to: RepairStatus,
  role: 'customer' | 'technician' | 'admin',
): boolean {
  if (from === to) return false;
  if (role === 'admin') {
    return REPAIR_STATUSES.includes(to);
  }
  if (isTerminalStatus(from)) return false;
  if (role === 'technician') {
    return (TECHNICIAN_TRANSITIONS[from] ?? []).includes(to);
  }
  return (CUSTOMER_TRANSITIONS[from] ?? []).includes(to);
}

export function getAllowedNextStatuses(
  from: RepairStatus,
  role: 'customer' | 'technician' | 'admin',
): RepairStatus[] {
  if (role === 'admin') {
    if (from === 'disputed') {
      return ['in_repair', 'ready_delivery', 'completed', 'cancelled'];
    }
    return REPAIR_STATUSES.filter((s) => s !== from && s !== 'confirmed');
  }
  if (role === 'technician') {
    return TECHNICIAN_TRANSITIONS[from] ?? [];
  }
  return CUSTOMER_TRANSITIONS[from] ?? [];
}

export function getLifecycleStepIndex(status: RepairStatus): number {
  const normalized = status === 'confirmed' ? 'assigned' : status;
  return PRIMARY_LIFECYCLE_ORDER.indexOf(normalized);
}

export interface SparePartItem {
  name: string;
  quantity: number;
  unitCost: number;
  available: boolean;
}

export interface QuoteTotalsInput {
  diagnosisFee: number;
  partsCost: number;
  labourCost: number;
  pickupFee: number;
  otherCharges: number;
  taxRatePct?: number;
  manualTaxAmount?: number;
}

export function computeQuotationTotals(input: QuoteTotalsInput): {
  subtotal: number;
  taxAmount: number;
  totalCost: number;
} {
  const diag = Math.max(0, Number(input.diagnosisFee) || 0);
  const parts = Math.max(0, Number(input.partsCost) || 0);
  const labour = Math.max(0, Number(input.labourCost) || 0);
  const pickup = Math.max(0, Number(input.pickupFee) || 0);
  const other = Math.max(0, Number(input.otherCharges) || 0);
  const subtotal = Math.round(diag + parts + labour + pickup + other);
  const taxAmount =
    input.manualTaxAmount !== undefined
      ? Math.max(0, Math.round(Number(input.manualTaxAmount) || 0))
      : Math.round((subtotal * Math.max(0, Number(input.taxRatePct ?? 18))) / 100);
  return {
    subtotal,
    taxAmount,
    totalCost: subtotal + taxAmount,
  };
}

export function sumSparePartsCost(parts: SparePartItem[]): number {
  return parts.reduce((sum, p) => {
    const qty = Math.max(1, Math.round(Number(p.quantity) || 1));
    const unit = Math.max(0, Number(p.unitCost) || 0);
    return sum + qty * unit;
  }, 0);
}

export function isApprovedVerifiedTechnician(tech: {
  verified?: boolean;
  isDemo?: boolean;
  approvalStatus?: string;
}): boolean {
  if (tech.isDemo) return false;
  if (tech.approvalStatus) {
    return tech.approvalStatus === 'approved' && Boolean(tech.verified);
  }
  return Boolean(tech.verified);
}

export async function sha256HexFromBuffer(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
