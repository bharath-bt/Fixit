export const PART_CLASSIFICATIONS = [
  'genuine_manufacturer',
  'oem_supplied',
  'aftermarket',
  'refurbished',
  'unverified',
] as const;

export type PartClassification = (typeof PART_CLASSIFICATIONS)[number];

export const PART_CLASSIFICATION_META: Record<
  PartClassification,
  { label: string; shortLabel: string; description: string; tone: 'ok' | 'accent' | 'neutral' | 'warn' }
> = {
  genuine_manufacturer: {
    label: 'Genuine manufacturer',
    shortLabel: 'Genuine',
    description: 'Brand-original component supplied through authorized manufacturer channels.',
    tone: 'ok',
  },
  oem_supplied: {
    label: 'OEM-supplied',
    shortLabel: 'OEM',
    description: 'Produced by an original-equipment factory matching brand specifications, without retail brand packaging.',
    tone: 'accent',
  },
  aftermarket: {
    label: 'Aftermarket',
    shortLabel: 'Aftermarket',
    description: 'Third-party compatible replacement; quality, fit, and longevity vary by supplier.',
    tone: 'neutral',
  },
  refurbished: {
    label: 'Refurbished / pulled',
    shortLabel: 'Refurbished',
    description: 'Tested previously used or factory-reconditioned component recovered from working hardware.',
    tone: 'neutral',
  },
  unverified: {
    label: 'Unverified component',
    shortLabel: 'Unverified',
    description: 'Origin and manufacturing grade cannot be confirmed from available records.',
    tone: 'warn',
  },
};

export const PROVENANCE_STATUSES = [
  'verified',
  'documented',
  'pending',
  'unverified',
] as const;

export type ProvenanceStatus = (typeof PROVENANCE_STATUSES)[number];

export const PROVENANCE_META: Record<
  ProvenanceStatus,
  { label: string; description: string; tone: 'ok' | 'accent' | 'neutral' | 'warn' }
> = {
  verified: {
    label: 'Verified',
    description: 'Independent administrator attestation completed against supplier/manufacturer documentation.',
    tone: 'ok',
  },
  documented: {
    label: 'Documented',
    description: 'Manufacturer reference, batch, or invoice documentation is on file; pending independent attestation.',
    tone: 'accent',
  },
  pending: {
    label: 'Pending review',
    description: 'Submitted provenance details or documentation awaiting review.',
    tone: 'neutral',
  },
  unverified: {
    label: 'Unverified',
    description: 'Insufficient supporting records. A QR sticker alone is never treated as proof of authenticity.',
    tone: 'warn',
  },
};

export const PART_AVAILABILITIES = [
  'in_stock',
  'low_stock',
  'backordered',
  'out_of_stock',
] as const;

export type PartAvailability = (typeof PART_AVAILABILITIES)[number];

export const PART_AVAILABILITY_META: Record<
  PartAvailability,
  { label: string; tone: 'ok' | 'accent' | 'warn' | 'neutral' }
> = {
  in_stock: { label: 'In stock', tone: 'ok' },
  low_stock: { label: 'Low stock', tone: 'accent' },
  backordered: { label: 'Backordered', tone: 'warn' },
  out_of_stock: { label: 'Out of stock', tone: 'warn' },
};

export interface ProvenanceInput {
  mfrPartRef?: string;
  supplierInvoiceRef?: string;
  batchNumber?: string;
  docSha256Hex?: string;
  qrLabelOnly?: boolean;
  attestedVerified?: boolean;
}

/**
 * Strictly derives a component's provenance trust tier from verifiable evidence.
 * QR codes alone NEVER upgrade a part to 'documented' or 'verified'.
 */
export function deriveProvenanceStatus(input: ProvenanceInput): ProvenanceStatus {
  const hasMfrRef = Boolean(input.mfrPartRef && input.mfrPartRef.trim().length >= 3);
  const hasInvoice = Boolean(input.supplierInvoiceRef && input.supplierInvoiceRef.trim().length >= 3);
  const hasBatch = Boolean(input.batchNumber && input.batchNumber.trim().length >= 3);
  const hasDocHash = Boolean(input.docSha256Hex && input.docSha256Hex.trim().length >= 16);

  const evidenceCount =
    (hasMfrRef ? 1 : 0) +
    (hasInvoice ? 1 : 0) +
    (hasBatch ? 1 : 0) +
    (hasDocHash ? 1 : 0);

  if (input.qrLabelOnly) {
    return 'unverified';
  }

  // Admin/independent verification requires both documentary backing AND explicit attestation
  if (input.attestedVerified && (hasInvoice || hasDocHash) && (hasMfrRef || hasBatch)) {
    return 'verified';
  }

  if (evidenceCount >= 2 || (hasInvoice && hasDocHash)) {
    return 'documented';
  }

  if (evidenceCount === 1) {
    return 'pending';
  }

  return 'unverified';
}

export interface PartCatalogItem {
  id: string;
  name: string;
  deviceSlug: string;
  faultSlug: string;
  compatibleModels: string[];
  manufacturer: string;
  supplier: string;
  classification: PartClassification;
  priceInr: number;
  availability: PartAvailability;
  leadTimeDays: number;
  warrantyDays: number;
  mfrPartRef: string;
  supplierInvoiceRef: string;
  batchNumber: string;
  docFileName: string;
  docSha256Hex: string;
  qrLabelOnly: boolean;
  attestedVerified: boolean;
  attestedBy: string;
  notes: string;
  isDemo: boolean;
}

export interface QuotePartOption {
  optionId: string;
  partId: string;
  name: string;
  manufacturer: string;
  supplier: string;
  classification: PartClassification;
  provenanceStatus: ProvenanceStatus;
  unitCost: number;
  quantity: number;
  availability: PartAvailability;
  leadTimeDays: number;
  warrantyDays: number;
  mfrPartRef?: string;
  supplierInvoiceRef?: string;
  batchNumber?: string;
  docSha256Hex?: string;
  qrLabelOnly?: boolean;
  isDemo?: boolean;
}

export function partToQuoteOption(part: PartCatalogItem, quantity = 1): QuotePartOption {
  return {
    optionId: part.id,
    partId: part.id,
    name: part.name,
    manufacturer: part.manufacturer,
    supplier: part.supplier,
    classification: part.classification,
    provenanceStatus: deriveProvenanceStatus(part),
    unitCost: Math.max(0, Number(part.priceInr) || 0),
    quantity: Math.max(1, Math.round(quantity)),
    availability: part.availability,
    leadTimeDays: Math.max(0, Math.round(part.leadTimeDays)),
    warrantyDays: Math.max(0, Math.round(part.warrantyDays)),
    mfrPartRef: part.mfrPartRef || '',
    supplierInvoiceRef: part.supplierInvoiceRef || '',
    batchNumber: part.batchNumber || '',
    docSha256Hex: part.docSha256Hex || '',
    qrLabelOnly: Boolean(part.qrLabelOnly),
    isDemo: Boolean(part.isDemo),
  };
}

export function computeOptionQuoteTotal(
  option: Pick<QuotePartOption, 'unitCost' | 'quantity'>,
  fees: {
    diagnosisFee?: number;
    labourCost: number;
    pickupFee: number;
    otherCharges?: number;
    taxRatePct?: number;
  },
): { partsCost: number; subtotal: number; taxAmount: number; totalCost: number } {
  const partsCost = Math.round(Math.max(0, option.unitCost) * Math.max(1, option.quantity));
  const subtotal = Math.round(
    (fees.diagnosisFee || 0) +
      partsCost +
      (fees.labourCost || 0) +
      (fees.pickupFee || 0) +
      (fees.otherCharges || 0),
  );
  const rate = fees.taxRatePct ?? 18;
  const taxAmount = Math.round((subtotal * rate) / 100);
  return {
    partsCost,
    subtotal,
    taxAmount,
    totalCost: subtotal + taxAmount,
  };
}

export function filterCompatibleParts(
  catalog: PartCatalogItem[],
  opts: {
    deviceSlug?: string;
    faultSlug?: string;
    modelQuery?: string;
    classification?: PartClassification | 'all';
    provenance?: ProvenanceStatus | 'all';
  },
): PartCatalogItem[] {
  const needle = (opts.modelQuery || '').trim().toLowerCase();
  return catalog
    .filter((item) => {
      if (opts.deviceSlug && opts.deviceSlug !== 'all' && item.deviceSlug !== opts.deviceSlug) {
        return false;
      }
      if (opts.faultSlug && opts.faultSlug !== 'all' && item.faultSlug !== opts.faultSlug) {
        return false;
      }
      if (opts.classification && opts.classification !== 'all' && item.classification !== opts.classification) {
        return false;
      }
      if (opts.provenance && opts.provenance !== 'all') {
        if (deriveProvenanceStatus(item) !== opts.provenance) return false;
      }
      if (needle) {
        const hay = `${item.name} ${item.manufacturer} ${item.supplier} ${item.compatibleModels.join(' ')}`.toLowerCase();
        const universal = item.compatibleModels.some((m) => m.toLowerCase() === 'universal');
        if (!universal && !hay.includes(needle)) return false;
      }
      return true;
    })
    .sort((a, b) => a.priceInr - b.priceInr);
}

export interface ComparisonHighlights {
  lowestPriceId: string | null;
  longestWarrantyId: string | null;
  strongestProvenanceId: string | null;
}

const PROVENANCE_RANK: Record<ProvenanceStatus, number> = {
  verified: 4,
  documented: 3,
  pending: 2,
  unverified: 1,
};

export function getPartComparisonHighlights(
  items: Array<{ id: string; priceInr: number; warrantyDays: number; provenanceStatus: ProvenanceStatus }>,
): ComparisonHighlights {
  if (items.length === 0) {
    return { lowestPriceId: null, longestWarrantyId: null, strongestProvenanceId: null };
  }
  const byPrice = [...items].sort((a, b) => a.priceInr - b.priceInr);
  const byWarranty = [...items].sort((a, b) => b.warrantyDays - a.warrantyDays);
  const byProv = [...items].sort(
    (a, b) => PROVENANCE_RANK[b.provenanceStatus] - PROVENANCE_RANK[a.provenanceStatus],
  );
  return {
    lowestPriceId: byPrice[0].id,
    longestWarrantyId: byWarranty[0].warrantyDays > 0 ? byWarranty[0].id : null,
    strongestProvenanceId:
      byProv[0].provenanceStatus === 'verified' || byProv[0].provenanceStatus === 'documented'
        ? byProv[0].id
        : null,
  };
}

/**
 * Sample baseline catalogue — explicitly marked isDemo: true.
 * Never presented as live supplier inventory or verified manufacturer stock.
 */
export const SAMPLE_SPARE_PARTS: PartCatalogItem[] = [
  {
    id: 'sp_phone_scr_gen',
    name: 'AMOLED Display Assembly (Genuine Pack)',
    deviceSlug: 'phone',
    faultSlug: 'scr',
    compatibleModels: ['Galaxy S23', 'Galaxy S24', 'universal'],
    manufacturer: 'Original Device Manufacturer (Sample)',
    supplier: 'Authorized Service Dist. (Sample)',
    classification: 'genuine_manufacturer',
    priceInr: 4950,
    availability: 'in_stock',
    leadTimeDays: 0,
    warrantyDays: 180,
    mfrPartRef: 'DEMO-MFR-DISP-901',
    supplierInvoiceRef: 'DEMO-INV-2026-0412',
    batchNumber: 'DEMO-LOT-A26',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample baseline entry illustrating genuine manufacturer classification with reference metadata.',
    isDemo: true,
  },
  {
    id: 'sp_phone_scr_oem',
    name: 'OLED Display Assembly (OEM Factory)',
    deviceSlug: 'phone',
    faultSlug: 'scr',
    compatibleModels: ['Galaxy S23', 'Galaxy S24', 'universal'],
    manufacturer: 'Tier-1 Display OEM (Sample)',
    supplier: 'Bengaluru Components Hub (Sample)',
    classification: 'oem_supplied',
    priceInr: 3650,
    availability: 'in_stock',
    leadTimeDays: 1,
    warrantyDays: 120,
    mfrPartRef: 'DEMO-OEM-682',
    supplierInvoiceRef: 'DEMO-INV-2026-0488',
    batchNumber: 'DEMO-LOT-O19',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample baseline entry for OEM-supplied display matching nominal resolution and touch sampling.',
    isDemo: true,
  },
  {
    id: 'sp_phone_scr_aft',
    name: 'Compatible LCD/TFT Display Module',
    deviceSlug: 'phone',
    faultSlug: 'scr',
    compatibleModels: ['Galaxy S23', 'Galaxy S24', 'universal'],
    manufacturer: 'Third-party Display Co. (Sample)',
    supplier: 'Regional Trade Wholesaler (Sample)',
    classification: 'aftermarket',
    priceInr: 2050,
    availability: 'in_stock',
    leadTimeDays: 0,
    warrantyDays: 60,
    mfrPartRef: '',
    supplierInvoiceRef: 'DEMO-INV-2026-0510',
    batchNumber: '',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Lower-cost sample aftermarket module; brightness and colour gamut may differ from original AMOLED.',
    isDemo: true,
  },
  {
    id: 'sp_phone_scr_ref',
    name: 'Refurbished Original Glass-Replaced Screen',
    deviceSlug: 'phone',
    faultSlug: 'scr',
    compatibleModels: ['Galaxy S23', 'Galaxy S24', 'universal'],
    manufacturer: 'Reconditioned Original Panel (Sample)',
    supplier: 'Circular Tech Parts (Sample)',
    classification: 'refurbished',
    priceInr: 2850,
    availability: 'low_stock',
    leadTimeDays: 2,
    warrantyDays: 90,
    mfrPartRef: 'DEMO-RFB-310',
    supplierInvoiceRef: 'DEMO-INV-2026-0521',
    batchNumber: 'DEMO-REF-08',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample pulled original OLED panel with fresh outer cover glass; tested for dead pixels.',
    isDemo: true,
  },
  {
    id: 'sp_phone_scr_unv',
    name: 'Unbranded Replacement Screen (QR Sticker Only)',
    deviceSlug: 'phone',
    faultSlug: 'scr',
    compatibleModels: ['universal'],
    manufacturer: 'Unknown',
    supplier: 'Unverified Counter Source (Sample)',
    classification: 'unverified',
    priceInr: 1550,
    availability: 'in_stock',
    leadTimeDays: 0,
    warrantyDays: 15,
    mfrPartRef: '',
    supplierInvoiceRef: '',
    batchNumber: '',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: true,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Illustrates an unverified part: carries a QR sticker only with no invoice, batch, or manufacturer record.',
    isDemo: true,
  },
  {
    id: 'sp_phone_bat_gen',
    name: 'Lithium-Ion Battery Pack (Genuine)',
    deviceSlug: 'phone',
    faultSlug: 'bat',
    compatibleModels: ['universal'],
    manufacturer: 'Original Battery Supplier (Sample)',
    supplier: 'Authorized Service Dist. (Sample)',
    classification: 'genuine_manufacturer',
    priceInr: 1950,
    availability: 'in_stock',
    leadTimeDays: 0,
    warrantyDays: 180,
    mfrPartRef: 'DEMO-BAT-501',
    supplierInvoiceRef: 'DEMO-INV-2026-0602',
    batchNumber: 'DEMO-CELL-26B',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample genuine cell with thermal protection reference metadata.',
    isDemo: true,
  },
  {
    id: 'sp_phone_bat_oem',
    name: 'Replacement Li-Ion Cell (OEM-Supplied)',
    deviceSlug: 'phone',
    faultSlug: 'bat',
    compatibleModels: ['universal'],
    manufacturer: 'Tier-1 Cell Factory (Sample)',
    supplier: 'Bengaluru Components Hub (Sample)',
    classification: 'oem_supplied',
    priceInr: 1350,
    availability: 'in_stock',
    leadTimeDays: 1,
    warrantyDays: 90,
    mfrPartRef: 'DEMO-BAT-OEM-21',
    supplierInvoiceRef: 'DEMO-INV-2026-0611',
    batchNumber: '',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample OEM cell; verify connector seating and charge-cycle calibration after install.',
    isDemo: true,
  },
  {
    id: 'sp_laptop_bat_oem',
    name: '3-Cell Laptop Battery Module (OEM)',
    deviceSlug: 'laptop',
    faultSlug: 'bat',
    compatibleModels: ['Inspiron', 'ThinkPad', 'Pavilion', 'universal'],
    manufacturer: 'OEM Pack Assembler (Sample)',
    supplier: 'Metro Laptop Spares (Sample)',
    classification: 'oem_supplied',
    priceInr: 3200,
    availability: 'in_stock',
    leadTimeDays: 2,
    warrantyDays: 180,
    mfrPartRef: 'DEMO-LBP-44',
    supplierInvoiceRef: 'DEMO-INV-2026-0701',
    batchNumber: 'DEMO-LB-2603',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample OEM battery pack with invoice and lot reference.',
    isDemo: true,
  },
  {
    id: 'sp_laptop_scr_oem',
    name: '15.6" IPS FHD eDP Panel (OEM)',
    deviceSlug: 'laptop',
    faultSlug: 'scr',
    compatibleModels: ['Inspiron', 'Pavilion', 'universal'],
    manufacturer: 'Panel Manufacturer (Sample)',
    supplier: 'Metro Laptop Spares (Sample)',
    classification: 'oem_supplied',
    priceInr: 5800,
    availability: 'low_stock',
    leadTimeDays: 3,
    warrantyDays: 120,
    mfrPartRef: 'DEMO-EDP-156',
    supplierInvoiceRef: 'DEMO-INV-2026-0740',
    batchNumber: 'DEMO-PNL-11',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample laptop IPS panel; confirm pin count (30-pin vs 40-pin) during bench inspection.',
    isDemo: true,
  },
  {
    id: 'sp_laptop_scr_ref',
    name: '15.6" IPS Panel (Grade-A Refurbished)',
    deviceSlug: 'laptop',
    faultSlug: 'scr',
    compatibleModels: ['Inspiron', 'Pavilion', 'universal'],
    manufacturer: 'Pulled Original Panel (Sample)',
    supplier: 'Circular Tech Parts (Sample)',
    classification: 'refurbished',
    priceInr: 3900,
    availability: 'low_stock',
    leadTimeDays: 2,
    warrantyDays: 90,
    mfrPartRef: '',
    supplierInvoiceRef: 'DEMO-INV-2026-0755',
    batchNumber: 'DEMO-REF-L4',
    docFileName: '',
    docSha256Hex: '',
    qrLabelOnly: false,
    attestedVerified: false,
    attestedBy: '',
    notes: 'Sample tested refurbished panel; may exhibit minor backlight uniformity variance.',
    isDemo: true,
  },
];
