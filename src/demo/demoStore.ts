import {
  SAMPLE_SPARE_PARTS,
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  computeOptionQuoteTotal,
  partToQuoteOption,
  type PartCatalogItem,
  type QuotePartOption,
} from '../utils/parts';
import type { RepairStatus, SparePartItem } from '../utils/lifecycle';
import type { AuthenticityRecord, CustodyStage, LogisticsStatus, WarrantyStatus } from '../utils/logistics';

export type DemoRole = 'customer' | 'technician' | 'admin';

export interface DemoPersona {
  uid: string;
  role: DemoRole;
  displayName: string;
  subtitle: string;
  email: string;
  area: string;
}

export interface DemoDevice {
  id: string;
  passportId: string;
  categoryIndex: number;
  categorySlug: string;
  brand: string;
  model: string;
  purchaseYear: number;
  serialNote: string;
  notes: string;
}

export interface DemoEvent {
  id: string;
  bookingId: string;
  actorName: string;
  actorRole: DemoRole;
  eventType: string;
  fromStatus: string;
  toStatus: string;
  note: string;
  timestamp: string;
}

export interface DemoCustodyEntry {
  id: string;
  bookingId: string;
  stage: CustodyStage;
  conditionNotes: string;
  accessories: string[];
  locationNote: string;
  actorName: string;
  actorRole: DemoRole;
  otpVerified: boolean;
  customerAcknowledged: boolean;
  timestamp: string;
}

export interface DemoNotification {
  id: string;
  recipientRole: DemoRole;
  bookingId: string;
  title: string;
  message: string;
  type: 'info' | 'action' | 'warning' | 'success';
  read: boolean;
  timestamp: string;
}

export interface DemoBooking {
  id: string;
  ownerName: string;
  deviceId: string;
  deviceCategorySlug: string;
  brand: string;
  model: string;
  area: string;
  faultSlug: string;
  faultDescription: string;
  servicePreference: 'pickup' | 'drop_off' | 'onsite';
  urgency: 'standard' | 'express';
  address: string;
  pickupDate: string;
  timeSlot: 'morning' | 'afternoon' | 'evening';
  technicianId: string;
  technicianName: string;
  technicianVerified: boolean;
  estimateMin: number;
  estimateMax: number;
  durationMinHours: number;
  durationMaxHours: number;
  status: RepairStatus;
  statusNote: string;
  logisticsStatus: LogisticsStatus;
  diagnosisNotes: string;
  spareParts: SparePartItem[];
  qualityChecks: string[];
  disputeReason: string;
  disputeResolution: string;
  activeOtpCode: string;
  activeOtpLabel: string;
}

export interface DemoQuote {
  id: string;
  bookingId: string;
  revision: number;
  status: 'sent' | 'approved' | 'rejected' | 'clarification_requested' | 'superseded';
  diagnosisSummary: string;
  diagnosisFee: number;
  partsCost: number;
  labourCost: number;
  pickupFee: number;
  otherCharges: number;
  taxAmount: number;
  totalCost: number;
  estimatedCompletionDate: string;
  warrantyDays: number;
  warrantyTerms: string;
  partOptions: QuotePartOption[];
  selectedPartOptionId: string;
  selectedPartSnapshot: string;
  customerNote: string;
}

export interface DemoRepairRecord {
  id: string;
  bookingId: string;
  deviceId: string;
  deviceSummary: string;
  passportId: string;
  verifyCode: string;
  completedDate: string;
  technicianName: string;
  verifiedTechBadge: boolean;
  diagnosis: string;
  workPerformed: string;
  partsAuthenticity: AuthenticityRecord[];
  qualityChecks: string[];
  maintenanceNotes: string;
  finalCost: number;
  warrantyId: string;
  recordHash: string;
}

export interface DemoWarranty {
  id: string;
  bookingId: string;
  recordId: string;
  deviceId: string;
  deviceSummary: string;
  passportId: string;
  verifyCode: string;
  coverage: string;
  durationDays: number;
  startDate: string;
  expiryDate: string;
  status: WarrantyStatus;
  claimReason: string;
  claimResolution: string;
}

export interface DemoTechApplicant {
  id: string;
  displayName: string;
  workshopName: string;
  area: string;
  experienceYears: number;
  priceMultiplier: number;
  specialties: string[];
  bio: string;
  credentials: Array<{ docType: string; fileName: string; sha256Short: string; status: 'submitted' | 'verified' | 'rejected' }>;
  verificationStatus: 'pending' | 'under_review' | 'approved' | 'rejected';
  reviewerNotes: string;
}

export interface DemoPublicPassport {
  verifyCode: string;
  passportId: string;
  deviceCategory: string;
  brand: string;
  model: string;
  maskedSerial: string;
  repairCount: number;
  lastServiceDate: string;
  verifiedTechName: string;
  verifiedTechBadge: boolean;
  warrantyActive: boolean;
  warrantyExpiryDate: string;
  partsSummary: string[];
  qcPassedCount: number;
  recordHash: string;
  issuedDate: string;
  isDemo: true;
}

export interface DemoState {
  activeRole: DemoRole;
  activeTab: string;
  activeJourneyStep: number;
  devices: DemoDevice[];
  bookings: DemoBooking[];
  quotes: DemoQuote[];
  records: DemoRepairRecord[];
  warranties: DemoWarranty[];
  events: DemoEvent[];
  custody: DemoCustodyEntry[];
  notifications: DemoNotification[];
  applicants: DemoTechApplicant[];
  spareParts: PartCatalogItem[];
  approvedTechs: Array<{ id: string; name: string; area: string; verified: boolean; specialties: string[] }>;
}

export const DEMO_PERSONAS: Record<DemoRole, DemoPersona> = {
  customer: {
    uid: 'demo-cust-ananya',
    role: 'customer',
    displayName: 'Ananya Deshmukh',
    subtitle: 'Customer · Indiranagar, Bengaluru',
    email: 'ananya.demo@orbyx.example',
    area: 'Indiranagar',
  },
  technician: {
    uid: 'demo-tech-arjun',
    role: 'technician',
    displayName: 'Arjun Rao',
    subtitle: 'Admin-Verified Technician · Precision Micro-Repair',
    email: 'arjun.demo@orbyx.example',
    area: 'Indiranagar',
  },
  admin: {
    uid: 'demo-admin-orbyx',
    role: 'admin',
    displayName: 'Team Orbyx Ops',
    subtitle: 'Administrator · Inceptrix 3.0 Showcase',
    email: 'ops.demo@orbyx.example',
    area: 'Bengaluru HQ',
  },
};

export interface JourneyStep {
  number: number;
  title: string;
  summary: string;
  role: DemoRole;
  tab: string;
  actionHint: string;
}

export const INCEPTRIX_JOURNEY_STEPS: JourneyStep[] = [
  {
    number: 1,
    title: 'Booking & Estimation',
    summary: 'Show how FixIt captures device category, brand, model, fault details, and database-backed cost estimates in 3 languages.',
    role: 'customer',
    tab: 'bookings',
    actionHint: 'Inspect booking FX-DEMO-2041 or jump to #book to show the live trilingual estimator.',
  },
  {
    number: 2,
    title: 'Technician Verification',
    summary: 'Only administrator-approved technicians receive Verified badges and live assignments. Review Meera Nair’s hashed credentials.',
    role: 'admin',
    tab: 'verification',
    actionHint: 'Click Approve & verify on Meera Nair to unlock her verified status live.',
  },
  {
    number: 3,
    title: 'Pickup & OTP Custody',
    summary: 'Manual checkpoint tracking (no fake GPS) with accessory logs, device condition notes, and expiring 6-digit handover codes.',
    role: 'customer',
    tab: 'bookings',
    actionHint: 'Open Logistics & custody on FX-DEMO-2041 to view the OTP-verified handover record.',
  },
  {
    number: 4,
    title: 'Spare-Part Intelligence & Quote',
    summary: 'Customers compare Genuine, OEM, Refurbished, and Unverified (QR-only warning) options side by side before approving.',
    role: 'customer',
    tab: 'quotes',
    actionHint: 'Select an option on Quote v1 (FX-DEMO-2041) and click Approve quote.',
  },
  {
    number: 5,
    title: 'Controlled Repair Lifecycle',
    summary: 'Every role shares the exact same state. Switch to Arjun Rao to move FX-DEMO-2041 through repair, QC, and completion.',
    role: 'technician',
    tab: 'jobs',
    actionHint: 'Advance FX-DEMO-2041 through Repair → QC → Complete to auto-issue a passport.',
  },
  {
    number: 6,
    title: 'Digital Repair Passport & QR',
    summary: 'Privacy-safe QR verification and downloadable offline certificates with component provenance and SHA-256 integrity hashes.',
    role: 'customer',
    tab: 'passports',
    actionHint: 'Download the Dell Inspiron certificate (.html) or open #verify/FXV-DEMO-INSP.',
  },
  {
    number: 7,
    title: 'AI Repair vs. Replace',
    summary: 'Deterministic cost/life math paired with safety-hold overrides (try ticking Swollen battery) and transparent assumptions.',
    role: 'customer',
    tab: 'quotes',
    actionHint: 'Open Repair vs. Replace check on Galaxy S24 and test a safety hazard toggle.',
  },
];

const SESSION_KEY = 'fixit-inceptrix-demo-v1';

function isoDaysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('en-CA');
}

function makeSeedTime(hoursAgo: number): string {
  const d = new Date(Date.now() - hoursAgo * 3600_000);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function createInitialDemoState(): DemoState {
  const s24Options: QuotePartOption[] = [
    partToQuoteOption(SAMPLE_SPARE_PARTS[0]), // Genuine AMOLED
    partToQuoteOption(SAMPLE_SPARE_PARTS[1]), // OEM OLED
    partToQuoteOption(SAMPLE_SPARE_PARTS[3]), // Refurbished
    partToQuoteOption(SAMPLE_SPARE_PARTS[4]), // Unverified QR-only
  ];

  const inspironBatteryPart: AuthenticityRecord = {
    partName: '3-Cell Laptop Battery Module (OEM)',
    grade: 'oem',
    classification: 'oem_supplied',
    manufacturer: 'OEM Pack Assembler (Sample)',
    supplier: 'Metro Laptop Spares (Sample)',
    mfrPartRef: 'DEMO-LBP-44',
    supplierInvoiceRef: 'DEMO-INV-2026-0701',
    batchCode: 'DEMO-LB-2603',
    docFileName: 'invoice-metro-0701.pdf',
    docSha256Hex: '9d2e7c44a1f833b19c0a8e6705d19d2e7c44a1f833b19c0a8e6705d1f3a8b204',
    provenanceStatus: 'verified',
    qrLabelOnly: false,
    verified: true,
  };

  return {
    activeRole: 'customer',
    activeTab: 'bookings',
    activeJourneyStep: 1,
    devices: [
      {
        id: 'demo-dev-s24',
        passportId: 'FXP-S24-DEMO',
        categoryIndex: 0,
        categorySlug: 'phone',
        brand: 'Samsung',
        model: 'Galaxy S24',
        purchaseYear: 2024,
        serialNote: 'Ends 4821',
        notes: 'Primary phone; tempered glass installed.',
      },
      {
        id: 'demo-dev-insp',
        passportId: 'FXP-INSP-DEMO',
        categoryIndex: 1,
        categorySlug: 'laptop',
        brand: 'Dell',
        model: 'Inspiron 15 5520',
        purchaseYear: 2022,
        serialNote: 'Ends 9034',
        notes: 'Used for coursework and CAD modelling.',
      },
    ],
    approvedTechs: [
      {
        id: 'demo-tech-arjun',
        name: 'Arjun Rao',
        area: 'Indiranagar',
        verified: true,
        specialties: ['phone', 'laptop', 'tablet'],
      },
    ],
    bookings: [
      {
        id: 'FX-DEMO-2041',
        ownerName: 'Ananya Deshmukh',
        deviceId: 'demo-dev-s24',
        deviceCategorySlug: 'phone',
        brand: 'Samsung',
        model: 'Galaxy S24',
        area: 'Indiranagar',
        faultSlug: 'scr',
        faultDescription: 'Display cracked after drop; green vertical flicker along left edge. Touch still responds.',
        servicePreference: 'pickup',
        urgency: 'standard',
        address: '42 12th Main, HAL 2nd Stage, Indiranagar',
        pickupDate: isoDaysFromNow(0),
        timeSlot: 'morning',
        technicianId: 'demo-tech-arjun',
        technicianName: 'Arjun Rao',
        technicianVerified: true,
        estimateMin: 2700,
        estimateMax: 5650,
        durationMinHours: 2,
        durationMaxHours: 6,
        status: 'quoted',
        statusNote: 'Itemized quotation v1 sent — choose a spare-part grade to approve.',
        logisticsStatus: 'at_workshop',
        diagnosisNotes: 'OLED matrix cracked beneath outer glass; frame alignment intact, motherboard and charging port passed bench check.',
        spareParts: [{ name: 'Display assembly (4 options offered)', quantity: 1, unitCost: 3650, available: true }],
        qualityChecks: [],
        disputeReason: '',
        disputeResolution: '',
        activeOtpCode: '482917',
        activeOtpLabel: 'Return delivery OTP preview (demo)',
      },
      {
        id: 'FX-DEMO-2034',
        ownerName: 'Ananya Deshmukh',
        deviceId: 'demo-dev-insp',
        deviceCategorySlug: 'laptop',
        brand: 'Dell',
        model: 'Inspiron 15 5520',
        area: 'Indiranagar',
        faultSlug: 'bat',
        faultDescription: 'Battery drains from 100% to 20% within 45 minutes; slight trackpad lift.',
        servicePreference: 'drop_off',
        urgency: 'standard',
        address: 'Precision Micro-Repair Desk, Indiranagar',
        pickupDate: isoDaysFromNow(-38),
        timeSlot: 'afternoon',
        technicianId: 'demo-tech-arjun',
        technicianName: 'Arjun Rao',
        technicianVerified: true,
        estimateMin: 3100,
        estimateMax: 4600,
        durationMinHours: 4,
        durationMaxHours: 8,
        status: 'completed',
        statusNote: 'Completed with Digital Repair Passport FXP-INSP-DEMO and 180-day warranty.',
        logisticsStatus: 'delivered',
        diagnosisNotes: 'Cell #2 exhibited early voltage sag and mild swelling; safe extraction completed and thermal strip replaced.',
        spareParts: [{ name: '3-Cell Laptop Battery Module (OEM)', quantity: 1, unitCost: 3200, available: true }],
        qualityChecks: [
          'Power & charging stability tested',
          'Thermal / safety stress test passed',
          'Battery calibration cycle verified (0–100%)',
          'Trackpad alignment restored',
          'Exterior cleaned & fasteners secured',
        ],
        disputeReason: '',
        disputeResolution: '',
        activeOtpCode: '',
        activeOtpLabel: '',
      },
      {
        id: 'FX-DEMO-2048',
        ownerName: 'Rohan Kulkarni (Demo)',
        deviceId: '',
        deviceCategorySlug: 'tablet',
        brand: 'Apple',
        model: 'iPad Air 5',
        area: 'Koramangala',
        faultSlug: 'chg',
        faultDescription: 'USB-C port charges only when cable is angled upward.',
        servicePreference: 'pickup',
        urgency: 'express',
        address: '18 4th Block, Koramangala',
        pickupDate: isoDaysFromNow(1),
        timeSlot: 'evening',
        technicianId: '',
        technicianName: 'Unassigned',
        technicianVerified: false,
        estimateMin: 1850,
        estimateMax: 3100,
        durationMinHours: 3,
        durationMaxHours: 6,
        status: 'pending',
        statusNote: 'Awaiting administrator assignment to a verified technician.',
        logisticsStatus: 'scheduled',
        diagnosisNotes: '',
        spareParts: [],
        qualityChecks: [],
        disputeReason: '',
        disputeResolution: '',
        activeOtpCode: '',
        activeOtpLabel: '',
      },
      {
        id: 'FX-DEMO-2029',
        ownerName: 'Vikram Menon (Demo)',
        deviceId: '',
        deviceCategorySlug: 'washer',
        brand: 'LG',
        model: 'Front Load 7kg',
        area: 'Jayanagar',
        faultSlug: 'mtr',
        faultDescription: 'Loud grinding noise during final spin cycle.',
        servicePreference: 'onsite',
        urgency: 'standard',
        address: '91 9th Main, Jayanagar 3rd Block',
        pickupDate: isoDaysFromNow(-4),
        timeSlot: 'afternoon',
        technicianId: 'demo-tech-arjun',
        technicianName: 'Arjun Rao',
        technicianVerified: true,
        estimateMin: 2400,
        estimateMax: 4200,
        durationMinHours: 3,
        durationMaxHours: 6,
        status: 'disputed',
        statusNote: 'Dispute opened by customer pending admin review.',
        logisticsStatus: 'at_workshop',
        diagnosisNotes: 'Drain pump impeller cracked by foreign coin; drum bearings healthy.',
        spareParts: [{ name: 'Drain pump assembly', quantity: 1, unitCost: 1650, available: true }],
        qualityChecks: [],
        disputeReason: 'Customer questioned why the visit delay extended past 24 hours without revised ETA confirmation.',
        disputeResolution: '',
        activeOtpCode: '',
        activeOtpLabel: '',
      },
    ],
    quotes: [
      {
        id: 'qt_demo_s24_v1',
        bookingId: 'FX-DEMO-2041',
        revision: 1,
        status: 'sent',
        diagnosisSummary: 'OLED panel fractured; frame and board healthy. Compare four spare-part options below (including an unverified QR-only listing for transparency).',
        diagnosisFee: 0,
        partsCost: 3650,
        labourCost: 550,
        pickupFee: 150,
        otherCharges: 0,
        taxAmount: 783,
        totalCost: 5133,
        estimatedCompletionDate: isoDaysFromNow(1),
        warrantyDays: 120,
        warrantyTerms: 'Warranty duration follows the selected component option (15–180 days) plus 90-day labour coverage.',
        partOptions: s24Options,
        selectedPartOptionId: '',
        selectedPartSnapshot: '',
        customerNote: '',
      },
    ],
    records: [
      {
        id: 'rec_demo_insp_01',
        bookingId: 'FX-DEMO-2034',
        deviceId: 'demo-dev-insp',
        deviceSummary: 'Dell Inspiron 15 5520',
        passportId: 'FXP-INSP-DEMO',
        verifyCode: 'FXV-DEMO-INSP',
        completedDate: isoDaysFromNow(-38),
        technicianName: 'Arjun Rao',
        verifiedTechBadge: true,
        diagnosis: 'Degraded Li-ion cell #2 with minor swelling pushing against trackpad assembly.',
        workPerformed: 'Safely removed swollen pack, inspected bottom chassis, installed OEM 3-cell replacement pack, calibrated charge controller, and verified thermal sensors.',
        partsAuthenticity: [inspironBatteryPart],
        qualityChecks: [
          'Power & charging stability tested',
          'Thermal / safety stress test passed',
          'Battery calibration cycle verified (0–100%)',
          'Trackpad alignment restored',
          'Exterior cleaned & fasteners secured',
        ],
        maintenanceNotes: 'Avoid leaving plugged in at 100% under heavy heat; inspect chassis annually for swelling.',
        finalCost: 4484,
        warrantyId: 'FXW-DEMO-102',
        recordHash: 'b4e92f11a68c74de32109fa5b4e92f11a68c74de32109fa5b4e92f11c720d8e4',
      },
    ],
    warranties: [
      {
        id: 'FXW-DEMO-102',
        bookingId: 'FX-DEMO-2034',
        recordId: 'rec_demo_insp_01',
        deviceId: 'demo-dev-insp',
        deviceSummary: 'Dell Inspiron 15 5520',
        passportId: 'FXP-INSP-DEMO',
        verifyCode: 'FXV-DEMO-INSP',
        coverage: 'Covers OEM 3-cell battery pack and installation workmanship against premature capacity drop or manufacturing defects.',
        durationDays: 180,
        startDate: isoDaysFromNow(-38),
        expiryDate: isoDaysFromNow(142),
        status: 'claimed',
        claimReason: 'Noticed brief fan spike when charging above 80% during video calls (demo claim for admin review).',
        claimResolution: '',
      },
    ],
    custody: [
      {
        id: 'cus_demo_1',
        bookingId: 'FX-DEMO-2041',
        stage: 'pickup_collection',
        conditionNotes: 'Powers on, display cracked left edge with green flicker. Minor scuff on bottom-right corner.',
        accessories: ['SIM tray', 'Clear case'],
        locationNote: 'Doorstep — Indiranagar',
        actorName: 'Arjun Rao',
        actorRole: 'technician',
        otpVerified: true,
        customerAcknowledged: true,
        timestamp: makeSeedTime(18),
      },
      {
        id: 'cus_demo_2',
        bookingId: 'FX-DEMO-2041',
        stage: 'workshop_intake',
        conditionNotes: 'Checked onto ESD bench #3. Liquid indicator clean.',
        accessories: ['SIM tray', 'Clear case'],
        locationNote: 'Precision Micro-Repair Workshop',
        actorName: 'Arjun Rao',
        actorRole: 'technician',
        otpVerified: false,
        customerAcknowledged: true,
        timestamp: makeSeedTime(14),
      },
    ],
    events: [
      {
        id: 'ev_demo_1',
        bookingId: 'FX-DEMO-2041',
        actorName: 'Ananya Deshmukh',
        actorRole: 'customer',
        eventType: 'created',
        fromStatus: '',
        toStatus: 'pending',
        note: 'Repair booking created for Samsung Galaxy S24 (Broken screen).',
        timestamp: makeSeedTime(24),
      },
      {
        id: 'ev_demo_2',
        bookingId: 'FX-DEMO-2041',
        actorName: 'Team Orbyx Ops',
        actorRole: 'admin',
        eventType: 'assigned',
        fromStatus: 'pending',
        toStatus: 'assigned',
        note: 'Assigned to admin-verified technician Arjun Rao.',
        timestamp: makeSeedTime(21),
      },
      {
        id: 'ev_demo_3',
        bookingId: 'FX-DEMO-2041',
        actorName: 'Arjun Rao',
        actorRole: 'technician',
        eventType: 'custody_logged',
        fromStatus: 'assigned',
        toStatus: 'collected',
        note: 'Collected doorstep with verified 6-digit single-use handover code.',
        timestamp: makeSeedTime(18),
      },
      {
        id: 'ev_demo_4',
        bookingId: 'FX-DEMO-2041',
        actorName: 'Arjun Rao',
        actorRole: 'technician',
        eventType: 'quote_sent',
        fromStatus: 'in_diagnosis',
        toStatus: 'quoted',
        note: 'Issued itemized quote v1 with 4 side-by-side spare-part options.',
        timestamp: makeSeedTime(4),
      },
    ],
    notifications: [
      {
        id: 'nt_demo_c1',
        recipientRole: 'customer',
        bookingId: 'FX-DEMO-2041',
        title: 'Quotation v1 ready — compare 4 part options',
        message: 'Choose Genuine, OEM, Refurbished, or inspect the Unverified QR-only warning before approving.',
        type: 'action',
        read: false,
        timestamp: makeSeedTime(4),
      },
      {
        id: 'nt_demo_t1',
        recipientRole: 'technician',
        bookingId: 'FX-DEMO-2029',
        title: 'Dispute opened on FX-DEMO-2029',
        message: 'Customer requested admin review of visit scheduling delay.',
        type: 'warning',
        read: false,
        timestamp: makeSeedTime(10),
      },
      {
        id: 'nt_demo_a1',
        recipientRole: 'admin',
        bookingId: '',
        title: 'Technician application awaiting verification',
        message: 'Meera Nair uploaded 2 SHA-256-hashed credentials for review.',
        type: 'action',
        read: false,
        timestamp: makeSeedTime(6),
      },
    ],
    applicants: [
      {
        id: 'app_demo_meera',
        displayName: 'Meera Nair',
        workshopName: 'CircuitCraft Service Lab',
        area: 'Koramangala',
        experienceYears: 6,
        priceMultiplier: 1.05,
        specialties: ['phone', 'laptop', 'tablet'],
        bio: 'Micro-soldering specialist focusing on USB-C power ICs, OLED refurbishing, and battery safety diagnostics.',
        credentials: [
          { docType: 'Trade certificate', fileName: 'nsdc-electronics-repair-cert.pdf', sha256Short: '7f1c3a8d44e2…', status: 'submitted' },
          { docType: 'Workshop license', fileName: 'bbmp-trade-license-redacted.jpg', sha256Short: '3e8b9201af6c…', status: 'submitted' },
        ],
        verificationStatus: 'under_review',
        reviewerNotes: '',
      },
    ],
    spareParts: SAMPLE_SPARE_PARTS.map((p) => ({ ...p })),
  };
}

function nowTime(): string {
  return new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function approveDemoQuoteWithOption(
  state: DemoState,
  quoteId: string,
  optionId?: string,
): DemoState {
  const quote = state.quotes.find((q) => q.id === quoteId);
  if (!quote) return state;
  const booking = state.bookings.find((b) => b.id === quote.bookingId);
  if (!booking) return state;

  const chosen = optionId ? quote.partOptions.find((o) => o.optionId === optionId) : undefined;
  const fees = {
    diagnosisFee: quote.diagnosisFee,
    labourCost: quote.labourCost,
    pickupFee: quote.pickupFee,
    otherCharges: quote.otherCharges,
    taxRatePct: 18,
  };
  const totals = chosen ? computeOptionQuoteTotal(chosen, fees) : null;
  const snapshot = chosen
    ? `${chosen.name} · ${PART_CLASSIFICATION_META[chosen.classification].shortLabel} · ${PROVENANCE_META[chosen.provenanceStatus].label} (${chosen.warrantyDays}d warranty)`
    : '';

  return {
    ...state,
    quotes: state.quotes.map((q) =>
      q.id === quoteId
        ? {
            ...q,
            status: 'approved',
            selectedPartOptionId: chosen?.optionId || '',
            selectedPartSnapshot: snapshot,
            partsCost: totals ? totals.partsCost : q.partsCost,
            taxAmount: totals ? totals.taxAmount : q.taxAmount,
            totalCost: totals ? totals.totalCost : q.totalCost,
            warrantyDays: chosen ? chosen.warrantyDays : q.warrantyDays,
            customerNote: chosen
              ? `Approved with ${chosen.name} (${PART_CLASSIFICATION_META[chosen.classification].shortLabel}).`
              : 'Approved itemized quotation.',
          }
        : q,
    ),
    bookings: state.bookings.map((b) =>
      b.id === booking.id
        ? {
            ...b,
            status: 'approved',
            statusNote: chosen
              ? `Quote v${quote.revision} approved with ${chosen.name}. Ready for bench repair.`
              : `Quote v${quote.revision} approved by customer.`,
          }
        : b,
    ),
    events: [
      ...state.events,
      {
        id: `ev_demo_${Date.now()}`,
        bookingId: booking.id,
        actorName: DEMO_PERSONAS.customer.displayName,
        actorRole: 'customer',
        eventType: 'quote_approved',
        fromStatus: booking.status,
        toStatus: 'approved',
        note: snapshot ? `Approved quote v${quote.revision} selecting ${snapshot}.` : `Approved quote v${quote.revision}.`,
        timestamp: nowTime(),
      },
    ],
    notifications: [
      {
        id: `nt_demo_${Date.now()}`,
        recipientRole: 'technician',
        bookingId: booking.id,
        title: `Quote approved · ${booking.id}`,
        message: snapshot ? `Customer selected ${snapshot}. Proceed to repair.` : 'Customer approved quote. Proceed to repair.',
        type: 'success',
        read: false,
        timestamp: nowTime(),
      },
      ...state.notifications,
    ],
  };
}

export function advanceDemoBookingLifecycle(
  state: DemoState,
  bookingId: string,
  nextStatus: RepairStatus,
  actorRole: DemoRole,
  note: string,
): DemoState {
  const booking = state.bookings.find((b) => b.id === bookingId);
  if (!booking) return state;

  const nextQc =
    nextStatus === 'quality_check'
      ? [
          'Power & charging stability tested',
          'Display, touch & sensor response verified',
          'Audio, mic & connectivity checked',
          'Thermal / safety stress test passed',
          'Exterior cleaned & fasteners secured',
        ]
      : booking.qualityChecks;

  const next: DemoState = {
    ...state,
    bookings: state.bookings.map((b) =>
      b.id === bookingId
        ? {
            ...b,
            status: nextStatus,
            statusNote: note,
            qualityChecks: nextQc,
            logisticsStatus: nextStatus === 'completed' ? 'delivered' : b.logisticsStatus,
          }
        : b,
    ),
    events: [
      ...state.events,
      {
        id: `ev_demo_${Date.now()}`,
        bookingId,
        actorName: DEMO_PERSONAS[actorRole].displayName,
        actorRole,
        eventType: 'status_changed',
        fromStatus: booking.status,
        toStatus: nextStatus,
        note,
        timestamp: nowTime(),
      },
    ],
    notifications: [
      {
        id: `nt_demo_${Date.now()}`,
        recipientRole: actorRole === 'customer' ? 'technician' : 'customer',
        bookingId,
        title: `${bookingId} → ${nextStatus.replace(/_/g, ' ')}`,
        message: note,
        type: nextStatus === 'completed' ? 'success' : 'info',
        read: false,
        timestamp: nowTime(),
      },
      ...state.notifications,
    ],
  };

  if (nextStatus === 'completed' && !next.records.some((r) => r.bookingId === bookingId)) {
    const quote = next.quotes.find((q) => q.bookingId === bookingId && q.status === 'approved');
    const selectedOpt = quote?.partOptions.find((o) => o.optionId === quote.selectedPartOptionId);
    const dev = next.devices.find((d) => d.id === booking.deviceId);
    const passportId = dev?.passportId || `FXP-${booking.id.replace(/[^A-Z0-9]/g, '').slice(-6)}`;
    const verifyCode = `FXV-${booking.id.replace(/[^A-Z0-9]/g, '').slice(-6)}`;
    const warrantyId = `FXW-${booking.id.replace(/[^A-Z0-9]/g, '').slice(-6)}`;
    const recId = `rec_demo_${bookingId}`;
    const warrantyDays = selectedOpt?.warrantyDays || quote?.warrantyDays || 90;
    const today = isoDaysFromNow(0);
    const expiry = isoDaysFromNow(warrantyDays);

    const authPart: AuthenticityRecord = selectedOpt
      ? {
          partName: selectedOpt.name,
          grade:
            selectedOpt.classification === 'genuine_manufacturer' || selectedOpt.classification === 'oem_supplied'
              ? 'oem'
              : selectedOpt.classification === 'refurbished'
                ? 'certified_refurb'
                : selectedOpt.classification === 'aftermarket'
                  ? 'aftermarket'
                  : 'unspecified',
          classification: selectedOpt.classification,
          manufacturer: selectedOpt.manufacturer,
          supplier: selectedOpt.supplier,
          mfrPartRef: selectedOpt.mfrPartRef || '',
          supplierInvoiceRef: selectedOpt.supplierInvoiceRef || '',
          batchCode: selectedOpt.batchNumber || '',
          docSha256Hex: selectedOpt.docSha256Hex || '',
          provenanceStatus: selectedOpt.provenanceStatus,
          qrLabelOnly: Boolean(selectedOpt.qrLabelOnly),
          verified: selectedOpt.provenanceStatus === 'verified',
        }
      : {
          partName: booking.spareParts[0]?.name || 'Replaced component',
          grade: 'oem',
          classification: 'oem_supplied',
          batchCode: '',
          provenanceStatus: 'documented',
          verified: false,
        };

    next.records = [
      {
        id: recId,
        bookingId,
        deviceId: booking.deviceId,
        deviceSummary: `${booking.brand} ${booking.model}`,
        passportId,
        verifyCode,
        completedDate: today,
        technicianName: booking.technicianName || 'Arjun Rao',
        verifiedTechBadge: booking.technicianVerified,
        diagnosis: booking.diagnosisNotes || 'Completed diagnostic inspection.',
        workPerformed: note,
        partsAuthenticity: [authPart],
        qualityChecks: nextQc.length ? nextQc : ['Functional & safety bench verification passed'],
        maintenanceNotes: 'Keep moisture seals away from steam; verify charging cable condition periodically.',
        finalCost: quote?.totalCost || booking.estimateMin,
        warrantyId,
        recordHash: 'c8f10a3b94e6712d55a0c8f10a3b94e6712d55a0c8f10a3b94e6712d55a0e921',
      },
      ...next.records,
    ];
    next.warranties = [
      {
        id: warrantyId,
        bookingId,
        recordId: recId,
        deviceId: booking.deviceId,
        deviceSummary: `${booking.brand} ${booking.model}`,
        passportId,
        verifyCode,
        coverage: quote?.warrantyTerms || 'Covers installed component and workmanship defects under normal use.',
        durationDays: warrantyDays,
        startDate: today,
        expiryDate: expiry,
        status: 'active',
        claimReason: '',
        claimResolution: '',
      },
      ...next.warranties,
    ];
  }

  return next;
}

export function reviewDemoApplicant(
  state: DemoState,
  applicantId: string,
  decision: 'approved' | 'rejected',
  reviewerNotes: string,
): DemoState {
  const app = state.applicants.find((a) => a.id === applicantId);
  if (!app) return state;

  const updatedTechs =
    decision === 'approved' && !state.approvedTechs.some((t) => t.id === `demo-tech-${app.id}`)
      ? [
          ...state.approvedTechs,
          {
            id: `demo-tech-${app.id}`,
            name: app.displayName,
            area: app.area,
            verified: true,
            specialties: app.specialties,
          },
        ]
      : state.approvedTechs;

  return {
    ...state,
    approvedTechs: updatedTechs,
    applicants: state.applicants.map((a) =>
      a.id === applicantId
        ? {
            ...a,
            verificationStatus: decision,
            reviewerNotes,
            credentials: a.credentials.map((c) => ({
              ...c,
              status: decision === 'approved' ? 'verified' : 'rejected',
            })),
          }
        : a,
    ),
    notifications: [
      {
        id: `nt_demo_${Date.now()}`,
        recipientRole: 'admin',
        bookingId: '',
        title: `${app.displayName} ${decision}`,
        message: decision === 'approved'
          ? `${app.displayName} now carries a Verified badge and can receive booking assignments.`
          : `Application rejected: ${reviewerNotes}`,
        type: decision === 'approved' ? 'success' : 'warning',
        read: false,
        timestamp: nowTime(),
      },
      ...state.notifications,
    ],
  };
}

export function assignDemoTechnician(
  state: DemoState,
  bookingId: string,
  techId: string,
): DemoState {
  const tech = state.approvedTechs.find((t) => t.id === techId && t.verified);
  if (!tech) return state;
  return {
    ...state,
    bookings: state.bookings.map((b) =>
      b.id === bookingId
        ? {
            ...b,
            technicianId: tech.id,
            technicianName: tech.name,
            technicianVerified: true,
            status: b.status === 'pending' ? 'assigned' : b.status,
            statusNote: `Assigned to verified technician ${tech.name}.`,
          }
        : b,
    ),
    events: [
      ...state.events,
      {
        id: `ev_demo_${Date.now()}`,
        bookingId,
        actorName: DEMO_PERSONAS.admin.displayName,
        actorRole: 'admin',
        eventType: 'assigned',
        fromStatus: 'pending',
        toStatus: 'assigned',
        note: `Assigned to verified technician ${tech.name}.`,
        timestamp: nowTime(),
      },
    ],
  };
}

export function resolveDemoDispute(
  state: DemoState,
  bookingId: string,
  outcome: 'in_repair' | 'ready_delivery' | 'completed' | 'cancelled',
  resolutionNote: string,
): DemoState {
  return {
    ...state,
    bookings: state.bookings.map((b) =>
      b.id === bookingId
        ? {
            ...b,
            status: outcome,
            disputeResolution: resolutionNote,
            statusNote: `Dispute resolved by admin: ${resolutionNote}`,
          }
        : b,
    ),
    events: [
      ...state.events,
      {
        id: `ev_demo_${Date.now()}`,
        bookingId,
        actorName: DEMO_PERSONAS.admin.displayName,
        actorRole: 'admin',
        eventType: 'dispute_resolved',
        fromStatus: 'disputed',
        toStatus: outcome,
        note: resolutionNote,
        timestamp: nowTime(),
      },
    ],
  };
}

export function resolveDemoWarrantyClaim(
  state: DemoState,
  warrantyId: string,
  status: 'approved' | 'rejected' | 'resolved',
  resolutionNote: string,
): DemoState {
  return {
    ...state,
    warranties: state.warranties.map((w) =>
      w.id === warrantyId ? { ...w, status, claimResolution: resolutionNote } : w,
    ),
  };
}

export function loadDemoState(): DemoState {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      return JSON.parse(raw) as DemoState;
    }
  } catch {
    // ignore storage failures
  }
  return createInitialDemoState();
}

export function saveDemoState(state: DemoState): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(state));
  } catch {
    // ignore storage failures
  }
}

export function resetDemoState(): DemoState {
  const fresh = createInitialDemoState();
  saveDemoState(fresh);
  return fresh;
}

export function findDemoPublicPassport(verifyCode: string): DemoPublicPassport | null {
  const code = verifyCode.trim();
  const state = loadDemoState();
  const rec = state.records.find((r) => r.verifyCode === code);
  if (!rec) return null;
  const war = state.warranties.find((w) => w.recordId === rec.id);
  const parts = rec.deviceSummary.split(' ');
  const brand = parts[0] || 'Device';
  const model = parts.slice(1).join(' ') || rec.deviceSummary;
  return {
    verifyCode: rec.verifyCode,
    passportId: rec.passportId,
    deviceCategory: rec.deviceId.includes('insp') ? 'laptop' : 'phone',
    brand,
    model,
    maskedSerial: 'Demo record (masked)',
    repairCount: 1,
    lastServiceDate: rec.completedDate,
    verifiedTechName: rec.technicianName,
    verifiedTechBadge: rec.verifiedTechBadge,
    warrantyActive: Boolean(war && war.status === 'active' || war?.status === 'claimed'),
    warrantyExpiryDate: war?.expiryDate || '',
    partsSummary: rec.partsAuthenticity.map((a) => {
      const cls = a.classification ? PART_CLASSIFICATION_META[a.classification].shortLabel : a.grade;
      const prov = a.provenanceStatus ? PROVENANCE_META[a.provenanceStatus].label : 'Documented';
      return `${a.partName} (${cls} · ${prov}${a.qrLabelOnly ? ' — QR only' : ''})`;
    }),
    qcPassedCount: rec.qualityChecks.length,
    recordHash: rec.recordHash,
    issuedDate: rec.completedDate,
    isDemo: true,
  };
}
