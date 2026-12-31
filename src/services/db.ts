import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, db, googleProvider, BOOTSTRAP_ADMIN_EMAIL } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  DEVICE_SLUGS,
  SAMPLE_PRICING_RULES,
  addDaysToDateStr,
  type ComputedEstimate,
  type PricingRuleInput,
  type ServicePreference,
  type UrgencyLevel,
} from '../utils/pricing';
import {
  sanitizeMultiline,
  sanitizeText,
  type BookingStatus,
} from '../utils/validation';
import {
  canTransition,
  isApprovedVerifiedTechnician,
  type RepairStatus,
  type SparePartItem,
} from '../utils/lifecycle';
import {
  HANDOVER_CODE_TTL_MS,
  HANDOVER_MAX_ATTEMPTS,
  buildRecordFingerprintInput,
  generateHandoverCode,
  generatePassportId,
  generateRandomHex,
  generateVerifyCode,
  getEffectiveWarrantyStatus,
  hashHandoverCode,
  maskSerialNote,
  sha256Text,
  verifyHandoverCode,
  type AuthenticityRecord,
  type CustodyStage,
  type HandoverPurpose,
  type LogisticsStatus,
  type WarrantyStatus,
} from '../utils/logistics';
import {
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  SAMPLE_SPARE_PARTS,
  deriveProvenanceStatus,
  type PartCatalogItem,
  type PartClassification,
  type QuotePartOption,
} from '../utils/parts';
import { Te } from '../data.js';

function formatPartSummaryLine(a: AuthenticityRecord): string {
  const status =
    a.provenanceStatus ||
    deriveProvenanceStatus({
      mfrPartRef: a.mfrPartRef,
      supplierInvoiceRef: a.supplierInvoiceRef,
      batchNumber: a.batchCode,
      docSha256Hex: a.docSha256Hex,
      qrLabelOnly: a.qrLabelOnly,
      attestedVerified: a.verified,
    });
  const classLabel = a.classification
    ? PART_CLASSIFICATION_META[a.classification as PartClassification]?.shortLabel || a.classification
    : a.grade.replace('_', ' ');
  const provLabel = PROVENANCE_META[status].label;
  return `${a.partName} (${classLabel} · ${provLabel}${a.qrLabelOnly ? ' — QR only' : ''})`;
}

export type UserRole = 'customer' | 'technician' | 'admin';

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  preferredLang: 0 | 1 | 2;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TechnicianRecord {
  id: string;
  name: string;
  code: string;
  area: string;
  experienceYears: number;
  languages: number[];
  priceMultiplier: number;
  rating: number;
  reviewIds: number[];
  availabilityStatus: 0 | 1 | 2;
  specialties: string[];
  verified: boolean;
  isDemo: boolean;
  ownerUid: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected' | 'suspended';
  bio?: string;
  workshopName?: string;
}

export type VerificationStatus = 'pending' | 'under_review' | 'approved' | 'rejected' | 'suspended';
export type CredentialDocType = 'gov_id' | 'trade_certificate' | 'shop_license' | 'brand_auth' | 'other';

export interface TechnicianApplicationRecord {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  area: string;
  workshopName: string;
  bio: string;
  experienceYears: number;
  languages: number[];
  specialties: string[];
  priceMultiplier: number;
  availabilityStatus: 0 | 1 | 2;
  certificationsSummary: string;
  verificationStatus: VerificationStatus;
  reviewerNotes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TechnicianCredentialRecord {
  id: string;
  ownerUid: string;
  docType: CredentialDocType;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256Hex: string;
  previewDataUrl: string;
  notes: string;
  status: 'submitted' | 'verified' | 'rejected';
  createdAt?: unknown;
}

export interface BookingEventRecord {
  id: string;
  bookingId: string;
  actorUid: string;
  actorRole: UserRole;
  actorName: string;
  eventType: string;
  fromStatus: string;
  toStatus: string;
  note: string;
  createdAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  bookingId: string;
  title: string;
  message: string;
  type: 'info' | 'action' | 'warning' | 'success';
  read: boolean;
  createdAt?: unknown;
}

export interface DeviceProfileRecord {
  id: string;
  ownerId: string;
  categoryIndex: number;
  categorySlug: string;
  brand: string;
  model: string;
  serialNote: string;
  purchaseYear: number;
  notes: string;
  passportId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiClassificationMeta {
  suggestedFaultSlug?: string;
  confidence?: string;
  severity?: string;
  summary?: string;
  model?: string;
  usedGemini?: boolean;
}

export interface BookingRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  deviceId: string;
  deviceCategoryIndex: number;
  deviceCategorySlug: string;
  brand: string;
  model: string;
  area: string;
  faultSlug: string;
  faultDescription: string;
  servicePreference: ServicePreference;
  urgency: UrgencyLevel;
  address: string;
  pickupDate: string;
  timeSlot: 'morning' | 'afternoon' | 'evening';
  technicianId: string;
  technicianUid: string;
  technicianName: string;
  photoAttachedName: string;
  photoSummary: string;
  aiClassification: AiClassificationMeta;
  estimate: Omit<ComputedEstimate, 'warrantyDays'>;
  status: BookingStatus;
  statusNote: string;
  isDemo: boolean;
  diagnosisNotes?: string;
  spareParts?: SparePartItem[];
  qualityChecks?: string[];
  etaDate?: string;
  delayReason?: string;
  disputeReason?: string;
  disputeResolution?: string;
  logisticsStatus?: LogisticsStatus;
  logisticsAssigneeName?: string;
  logisticsNotes?: string;
  rescheduleCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustodyEntryRecord {
  id: string;
  bookingId: string;
  stage: CustodyStage;
  conditionNotes: string;
  accessories: string[];
  photoPreviewDataUrl: string;
  photoFileName: string;
  locationNote: string;
  actorUid: string;
  actorRole: UserRole;
  actorName: string;
  otpVerified: boolean;
  customerAcknowledged: boolean;
  acknowledgedAt: string;
  createdAt?: unknown;
}

export interface HandoverCodeRecord {
  id: string;
  bookingId: string;
  purpose: HandoverPurpose;
  saltHex: string;
  codeHash: string;
  expiresAtMs: number;
  attempts: number;
  used: boolean;
  createdByUid: string;
  createdAt?: unknown;
}

export type QuoteStatus = 'sent' | 'clarification_requested' | 'approved' | 'rejected' | 'superseded';

export interface QuotationRecord {
  id: string;
  bookingId: string;
  ownerId: string;
  technicianUid: string;
  partsCost: number;
  labourCost: number;
  pickupFee: number;
  taxAmount: number;
  totalCost: number;
  warrantyDays: number;
  notes: string;
  status: QuoteStatus;
  isDemo: boolean;
  diagnosisSummary?: string;
  diagnosisFee?: number;
  otherCharges?: number;
  estimatedCompletionDate?: string;
  warrantyTerms?: string;
  spareParts?: SparePartItem[];
  partOptions?: QuotePartOption[];
  selectedPartOptionId?: string;
  selectedPartSnapshot?: string;
  revision?: number;
  previousQuoteId?: string;
  customerNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RepairRecordDoc {
  id: string;
  bookingId: string;
  ownerId: string;
  technicianUid: string;
  technicianName: string;
  deviceSummary: string;
  diagnosis: string;
  workPerformed: string;
  partsReplaced: string[];
  finalCost: number;
  completedDate: string;
  isDemo: boolean;
  deviceId?: string;
  passportId?: string;
  verifyCode?: string;
  warrantyId?: string;
  partsAuthenticity?: AuthenticityRecord[];
  qualityChecks?: string[];
  maintenanceNotes?: string;
  recordHash?: string;
  revisionCount?: number;
  verifiedTechBadge?: boolean;
  createdAt?: unknown;
}

export interface RepairRecordRevision {
  id: string;
  recordId: string;
  revisionNumber: number;
  reason: string;
  changesSummary: string;
  maintenanceNotes: string;
  editorUid: string;
  editorName: string;
  editorRole: 'technician' | 'admin';
  createdAt?: unknown;
}

export interface WarrantyRecord {
  id: string;
  bookingId: string;
  recordId: string;
  ownerId: string;
  deviceSummary: string;
  coverage: string;
  durationDays: number;
  startDate: string;
  expiryDate: string;
  status: WarrantyStatus;
  claimNote: string;
  isDemo: boolean;
  deviceId?: string;
  passportId?: string;
  verifyCode?: string;
  claimSubmittedAt?: string;
  claimReason?: string;
  claimResolution?: string;
  resolvedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicPassportRecord {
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
  isDemo: boolean;
  updatedAt?: unknown;
}

export function buildSampleTechnicians(): TechnicianRecord[] {
  return Te.map((x) => ({
    id: `demo_tech_${String(x[0]).toLowerCase()}`,
    name: `Technician ${x[0]} (Sample)`,
    code: String(x[0]),
    area: String(x[1]),
    experienceYears: Number(x[2]),
    languages: (x[3] as number[]).slice(0, 5),
    priceMultiplier: Number(x[4]),
    rating: Number(x[5]),
    reviewIds: (x[6] as number[]).slice(0, 10),
    availabilityStatus: Number(x[7]) as 0 | 1 | 2,
    specialties: [...DEVICE_SLUGS],
    verified: false,
    isDemo: true,
    ownerUid: '',
  }));
}

// ---- Auth ----
export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(
  user: User,
  preferredLang: 0 | 1 | 2,
): Promise<UserProfileRecord> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const isBootstrapAdmin =
    Boolean(user.emailVerified) && user.email === BOOTSTRAP_ADMIN_EMAIL;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfileRecord;
      return {
        ...data,
        // Ensure bootstrap admin email reflects admin capability in UI when verified
        role: isBootstrapAdmin ? 'admin' : data.role,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const profile: UserProfileRecord = {
    uid: user.uid,
    displayName: sanitizeText(user.displayName || user.email?.split('@')[0] || 'FixIt User', 120),
    email: sanitizeText(user.email || '', 200),
    phone: '',
    preferredLang,
    role: isBootstrapAdmin ? 'admin' : 'customer',
  };

  try {
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: { displayName: string; phone: string; preferredLang: 0 | 1 | 2 },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: sanitizeText(updates.displayName, 120) || 'FixIt User',
      phone: sanitizeText(updates.phone, 30),
      preferredLang: updates.preferredLang,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---- Public Catalog Reads ----
export async function loadTechniciansCatalog(): Promise<{
  items: TechnicianRecord[];
  source: 'firestore' | 'sample_fallback';
}> {
  const path = 'technicians';
  try {
    const q = query(collection(db, path), limit(30));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { items: buildSampleTechnicians(), source: 'sample_fallback' };
    }
    const items = snap.docs.map((d) => ({
      ...(d.data() as TechnicianRecord),
      id: d.id,
    }));
    return { items, source: 'firestore' };
  } catch {
    return { items: buildSampleTechnicians(), source: 'sample_fallback' };
  }
}

export async function loadPricingRulesCatalog(): Promise<{
  items: PricingRuleInput[];
  source: 'firestore' | 'sample_fallback';
}> {
  const path = 'pricingRules';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { items: SAMPLE_PRICING_RULES, source: 'sample_fallback' };
    }
    const items = snap.docs.map((d) => ({
      ...(d.data() as PricingRuleInput),
      id: d.id,
    }));
    return { items, source: 'firestore' };
  } catch {
    return { items: SAMPLE_PRICING_RULES, source: 'sample_fallback' };
  }
}

// ---- Devices ----
export async function listUserDevices(uid: string): Promise<DeviceProfileRecord[]> {
  const path = 'devices';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as DeviceProfileRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDevice(
  uid: string,
  input: Omit<DeviceProfileRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const id = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `devices/${id}`;
  try {
    await setDoc(doc(db, 'devices', id), {
      id,
      ownerId: uid,
      categoryIndex: input.categoryIndex,
      categorySlug: sanitizeText(input.categorySlug, 40),
      brand: sanitizeText(input.brand, 80),
      model: sanitizeText(input.model, 120),
      serialNote: sanitizeText(input.serialNote, 80),
      purchaseYear: Math.round(Number(input.purchaseYear) || new Date().getFullYear()),
      notes: sanitizeMultiline(input.notes, 400),
      passportId: generatePassportId(id),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDevice(deviceId: string): Promise<void> {
  const path = `devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---- Bookings ----
export async function createBooking(
  booking: Omit<BookingRecord, 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const path = `bookings/${booking.id}`;
  const cleanAi: AiClassificationMeta = {};
  if (booking.aiClassification?.suggestedFaultSlug) {
    cleanAi.suggestedFaultSlug = sanitizeText(booking.aiClassification.suggestedFaultSlug, 40);
  }
  if (booking.aiClassification?.confidence) {
    cleanAi.confidence = sanitizeText(booking.aiClassification.confidence, 20);
  }
  if (booking.aiClassification?.severity) {
    cleanAi.severity = sanitizeText(booking.aiClassification.severity, 20);
  }
  if (booking.aiClassification?.summary) {
    cleanAi.summary = sanitizeText(booking.aiClassification.summary, 400);
  }
  if (booking.aiClassification?.model) {
    cleanAi.model = sanitizeText(booking.aiClassification.model, 60);
  }
  if (typeof booking.aiClassification?.usedGemini === 'boolean') {
    cleanAi.usedGemini = booking.aiClassification.usedGemini;
  }

  try {
    await setDoc(doc(db, 'bookings', booking.id), {
      id: booking.id,
      ownerId: booking.ownerId,
      ownerName: sanitizeText(booking.ownerName, 120) || 'Customer',
      deviceId: sanitizeText(booking.deviceId, 128),
      deviceCategoryIndex: booking.deviceCategoryIndex,
      deviceCategorySlug: sanitizeText(booking.deviceCategorySlug, 40),
      brand: sanitizeText(booking.brand, 80),
      model: sanitizeText(booking.model, 120),
      area: sanitizeText(booking.area, 60),
      faultSlug: sanitizeText(booking.faultSlug, 40),
      faultDescription: sanitizeMultiline(booking.faultDescription, 1000),
      servicePreference: booking.servicePreference,
      urgency: booking.urgency,
      address: sanitizeMultiline(booking.address, 300),
      pickupDate: booking.pickupDate,
      timeSlot: booking.timeSlot,
      technicianId: booking.technicianId,
      technicianUid: sanitizeText(booking.technicianUid, 128),
      technicianName: sanitizeText(booking.technicianName, 100),
      photoAttachedName: sanitizeText(booking.photoAttachedName, 160),
      photoSummary: sanitizeText(booking.photoSummary, 500),
      aiClassification: cleanAi,
      estimate: {
        partsMin: Number(booking.estimate.partsMin) || 0,
        partsMax: Number(booking.estimate.partsMax) || 0,
        labour: Number(booking.estimate.labour) || 0,
        pickupFee: Number(booking.estimate.pickupFee) || 0,
        urgencyFee: Number(booking.estimate.urgencyFee) || 0,
        totalMin: Number(booking.estimate.totalMin) || 0,
        totalMax: Number(booking.estimate.totalMax) || 0,
        durationMinHours: Number(booking.estimate.durationMinHours) || 1,
        durationMaxHours: Number(booking.estimate.durationMaxHours) || 1,
        uncertaintyPct: Number(booking.estimate.uncertaintyPct) || 0,
        ruleId: sanitizeText(booking.estimate.ruleId, 128),
        isDemoEstimate: Boolean(booking.estimate.isDemoEstimate),
      },
      status: 'pending',
      statusNote: sanitizeText(booking.statusNote, 400),
      isDemo: Boolean(booking.isDemo),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return booking.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCustomerBookings(uid: string): Promise<BookingRecord[]> {
  const path = 'bookings';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as BookingRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listTechnicianBookings(uid: string): Promise<BookingRecord[]> {
  const path = 'bookings';
  try {
    const q = query(collection(db, path), where('technicianUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as BookingRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAllBookingsAdmin(): Promise<BookingRecord[]> {
  const path = 'bookings';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as BookingRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function rescheduleBooking(
  bookingId: string,
  updates: {
    pickupDate: string;
    timeSlot: 'morning' | 'afternoon' | 'evening';
    address: string;
    statusNote: string;
  },
): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      pickupDate: updates.pickupDate,
      timeSlot: updates.timeSlot,
      address: sanitizeMultiline(updates.address, 300),
      statusNote: sanitizeText(updates.statusNote, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelBooking(bookingId: string, reason: string): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status: 'cancelled',
      statusNote: sanitizeText(reason || 'Cancelled by customer', 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateBookingStatus(
  bookingId: string,
  status: BookingStatus,
  statusNote: string,
): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status,
      statusNote: sanitizeText(statusNote, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignTechnicianToBooking(
  bookingId: string,
  technicianId: string,
  technicianUid: string,
  technicianName: string,
): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      technicianId: sanitizeText(technicianId, 128),
      technicianUid: sanitizeText(technicianUid, 128),
      technicianName: sanitizeText(technicianName, 100),
      statusNote: `Assigned to ${sanitizeText(technicianName, 80)}`,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---- Quotations ----
export async function listCustomerQuotations(uid: string): Promise<QuotationRecord[]> {
  const path = 'quotations';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as QuotationRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listTechnicianQuotations(uid: string): Promise<QuotationRecord[]> {
  const path = 'quotations';
  try {
    const q = query(collection(db, path), where('technicianUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as QuotationRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---- Repair Records & Warranties ----
export async function listCustomerRepairRecords(uid: string): Promise<RepairRecordDoc[]> {
  const path = 'repairRecords';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as RepairRecordDoc), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listCustomerWarranties(uid: string): Promise<WarrantyRecord[]> {
  const path = 'warranties';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as WarrantyRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createRepairRecordAndWarranty(payload: {
  booking: BookingRecord;
  technicianUid: string;
  technicianName: string;
  verifiedTechBadge?: boolean;
  diagnosis: string;
  workPerformed: string;
  partsReplaced: string[];
  partsAuthenticity?: AuthenticityRecord[];
  qualityChecks?: string[];
  maintenanceNotes?: string;
  finalCost: number;
  warrantyDays: number;
  warrantyCoverage: string;
}): Promise<{ recordId: string; warrantyId: string; verifyCode: string; passportId: string; recordHash: string }> {
  const today = new Date().toLocaleDateString('en-CA');
  const recordId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const warrantyId = `war_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const deviceSummary = sanitizeText(
    `${payload.booking.brand} ${payload.booking.model}`,
    160,
  );
  const days = Math.max(1, Math.min(1095, Math.round(payload.warrantyDays)));
  const expiryDate = addDaysToDateStr(today, days);
  const passportId = payload.booking.deviceId
    ? generatePassportId(payload.booking.deviceId)
    : generatePassportId(payload.booking.id);
  const verifyCode = generateVerifyCode(recordId);
  const cleanParts = payload.partsReplaced.slice(0, 10).map((p) => sanitizeText(p, 80));
  const cleanQc = (payload.qualityChecks ?? payload.booking.qualityChecks ?? [])
    .slice(0, 10)
    .map((c) => sanitizeText(c, 120));
  const cleanAuth = (payload.partsAuthenticity ?? [])
    .slice(0, 10)
    .map((a) => {
      const derivedStatus =
        a.provenanceStatus ||
        deriveProvenanceStatus({
          mfrPartRef: a.mfrPartRef,
          supplierInvoiceRef: a.supplierInvoiceRef,
          batchNumber: a.batchCode,
          docSha256Hex: a.docSha256Hex,
          qrLabelOnly: a.qrLabelOnly,
          attestedVerified: a.verified,
        });
      return {
        partName: sanitizeText(a.partName, 80),
        grade: a.grade,
        batchCode: sanitizeText(a.batchCode || '', 40),
        verified: derivedStatus === 'verified',
        partId: sanitizeText(a.partId || '', 128),
        manufacturer: sanitizeText(a.manufacturer || '', 120),
        supplier: sanitizeText(a.supplier || '', 120),
        classification: a.classification || (a.grade === 'oem' ? 'oem_supplied' : a.grade === 'certified_refurb' ? 'refurbished' : a.grade === 'aftermarket' ? 'aftermarket' : 'unverified'),
        provenanceStatus: derivedStatus,
        mfrPartRef: sanitizeText(a.mfrPartRef || '', 80),
        supplierInvoiceRef: sanitizeText(a.supplierInvoiceRef || '', 80),
        docFileName: sanitizeText(a.docFileName || '', 140),
        docSha256Hex: sanitizeText(a.docSha256Hex || '', 64),
        qrLabelOnly: Boolean(a.qrLabelOnly),
      };
    });
  const finalCost = Math.max(0, Number(payload.finalCost) || 0);
  const recordHash = await sha256Text(
    buildRecordFingerprintInput({
      recordId,
      bookingId: payload.booking.id,
      deviceSummary,
      completedDate: today,
      finalCost,
      technicianName: payload.technicianName,
      partsReplaced: cleanParts,
    }),
  );

  try {
    await setDoc(doc(db, 'repairRecords', recordId), {
      id: recordId,
      bookingId: payload.booking.id,
      ownerId: payload.booking.ownerId,
      technicianUid: payload.technicianUid,
      technicianName: sanitizeText(payload.technicianName, 100),
      deviceSummary,
      diagnosis: sanitizeMultiline(payload.diagnosis, 600),
      workPerformed: sanitizeMultiline(payload.workPerformed, 800),
      partsReplaced: cleanParts,
      finalCost,
      completedDate: today,
      isDemo: payload.booking.isDemo,
      deviceId: payload.booking.deviceId || '',
      passportId,
      verifyCode,
      warrantyId,
      partsAuthenticity: cleanAuth,
      qualityChecks: cleanQc,
      maintenanceNotes: sanitizeMultiline(payload.maintenanceNotes || '', 800),
      recordHash,
      revisionCount: 0,
      verifiedTechBadge: Boolean(payload.verifiedTechBadge),
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'warranties', warrantyId), {
      id: warrantyId,
      bookingId: payload.booking.id,
      recordId,
      ownerId: payload.booking.ownerId,
      deviceSummary,
      coverage: sanitizeMultiline(payload.warrantyCoverage, 400),
      durationDays: days,
      startDate: today,
      expiryDate,
      status: 'active',
      claimNote: '',
      isDemo: payload.booking.isDemo,
      deviceId: payload.booking.deviceId || '',
      passportId,
      verifyCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'bookings', payload.booking.id), {
      status: 'completed',
      statusNote: `Repair completed (${today}). Warranty issued for ${days} days. Passport ${passportId} updated.`,
      updatedAt: serverTimestamp(),
    });

    // Publish privacy-safe public QR verification record (strictly NO owner PII!)
    try {
      await setDoc(doc(db, 'publicPassports', verifyCode), {
        verifyCode,
        passportId,
        deviceCategory: sanitizeText(payload.booking.deviceCategorySlug || 'device', 60),
        brand: sanitizeText(payload.booking.brand, 80),
        model: sanitizeText(payload.booking.model, 120),
        maskedSerial: 'Verified record',
        repairCount: 1,
        lastServiceDate: today,
        verifiedTechName: sanitizeText(payload.technicianName, 100),
        verifiedTechBadge: Boolean(payload.verifiedTechBadge),
        warrantyActive: true,
        warrantyExpiryDate: expiryDate,
        partsSummary: (cleanAuth.length
          ? cleanAuth.map((a) => formatPartSummaryLine(a))
          : cleanParts
        ).slice(0, 15),
        qcPassedCount: cleanQc.length,
        recordHash,
        issuedDate: today,
        isDemo: payload.booking.isDemo,
        updatedAt: serverTimestamp(),
      });
    } catch (pubErr) {
      console.warn('Public verification snapshot skipped:', pubErr);
    }

    return { recordId, warrantyId, verifyCode, passportId, recordHash };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `repairRecords/${recordId}`);
  }
}

export async function claimWarranty(warrantyId: string, note: string): Promise<void> {
  const path = `warranties/${warrantyId}`;
  const cleanNote = sanitizeMultiline(note, 400) || 'Warranty claim submitted by customer';
  try {
    await updateDoc(doc(db, 'warranties', warrantyId), {
      status: 'claimed',
      claimNote: cleanNote,
      claimReason: sanitizeMultiline(note, 600),
      claimSubmittedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---- Admin Management ----
export async function listAllUsersAdmin(): Promise<UserProfileRecord[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as UserProfileRecord), uid: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserRoleAdmin(uid: string, role: UserRole): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function savePricingRuleAdmin(rule: PricingRuleInput): Promise<void> {
  const path = `pricingRules/${rule.id}`;
  const ref = doc(db, 'pricingRules', rule.id);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        deviceSlug: sanitizeText(rule.deviceSlug, 40),
        faultSlug: sanitizeText(rule.faultSlug, 40),
        partsMinInr: Math.max(0, Number(rule.partsMinInr) || 0),
        partsMaxInr: Math.max(Number(rule.partsMinInr) || 0, Number(rule.partsMaxInr) || 0),
        labourBaseInr: Math.max(0, Number(rule.labourBaseInr) || 0),
        pickupFeeInr: Math.max(0, Number(rule.pickupFeeInr) || 0),
        durationMinHours: Math.max(0.5, Number(rule.durationMinHours) || 1),
        durationMaxHours: Math.max(
          Number(rule.durationMinHours) || 1,
          Number(rule.durationMaxHours) || 1,
        ),
        uncertaintyPct: Math.min(80, Math.max(0, Number(rule.uncertaintyPct) || 0)),
        warrantyDays: Math.min(1095, Math.max(0, Math.round(Number(rule.warrantyDays) || 0))),
        notes: sanitizeText(rule.notes, 300),
        isDemo: Boolean(rule.isDemo),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...rule,
        notes: sanitizeText(rule.notes, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTechnicianAdmin(tech: TechnicianRecord): Promise<void> {
  const path = `technicians/${tech.id}`;
  const ref = doc(db, 'technicians', tech.id);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name: sanitizeText(tech.name, 100),
        code: sanitizeText(tech.code, 16),
        area: sanitizeText(tech.area, 60),
        experienceYears: Math.max(0, Math.min(60, Number(tech.experienceYears) || 0)),
        priceMultiplier: Math.max(0.5, Math.min(3.0, Number(tech.priceMultiplier) || 1)),
        availabilityStatus: tech.availabilityStatus,
        verified: Boolean(tech.verified),
        isDemo: Boolean(tech.isDemo),
        ownerUid: sanitizeText(tech.ownerUid, 128),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...tech,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateTechnicianAvailability(
  techId: string,
  availabilityStatus: 0 | 1 | 2,
): Promise<void> {
  const path = `technicians/${techId}`;
  try {
    await updateDoc(doc(db, 'technicians', techId), {
      availabilityStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Explicit admin-triggered sample catalog seed (guarded, <= 10 pricing rules & 4 sample techs)
export async function seedSampleCatalogAdmin(): Promise<{ rulesSeeded: number; techsSeeded: number }> {
  const batch = writeBatch(db);
  const rulesToSeed = SAMPLE_PRICING_RULES.slice(0, 10);
  for (const r of rulesToSeed) {
    batch.set(
      doc(db, 'pricingRules', r.id),
      {
        ...r,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false },
    );
  }
  const techs = buildSampleTechnicians();
  for (const tech of techs) {
    batch.set(
      doc(db, 'technicians', tech.id),
      {
        ...tech,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false },
    );
  }
  try {
    await batch.commit();
    return { rulesSeeded: rulesToSeed.length, techsSeeded: techs.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'pricingRules+technicians');
  }
}

// ---- Technician Applications & Private Credentials ----
export async function getOwnTechApplication(
  uid: string,
): Promise<TechnicianApplicationRecord | null> {
  const path = `technicianApplications/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'technicianApplications', uid));
    if (!snap.exists()) return null;
    return snap.data() as TechnicianApplicationRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitTechApplication(
  uid: string,
  input: Omit<
    TechnicianApplicationRecord,
    'uid' | 'verificationStatus' | 'reviewerNotes' | 'createdAt' | 'updatedAt'
  >,
): Promise<void> {
  const path = `technicianApplications/${uid}`;
  const ref = doc(db, 'technicianApplications', uid);
  const payload = {
    uid,
    displayName: sanitizeText(input.displayName, 120),
    email: sanitizeText(input.email, 200),
    phone: sanitizeText(input.phone, 30),
    area: sanitizeText(input.area, 60),
    workshopName: sanitizeText(input.workshopName, 120),
    bio: sanitizeMultiline(input.bio, 800),
    experienceYears: Math.max(0, Math.min(60, Number(input.experienceYears) || 0)),
    languages: (input.languages || []).slice(0, 5),
    specialties: (input.specialties || []).slice(0, 12),
    priceMultiplier: Math.max(0.5, Math.min(3.0, Number(input.priceMultiplier) || 1.0)),
    availabilityStatus: input.availabilityStatus,
    certificationsSummary: sanitizeMultiline(input.certificationsSummary, 500),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const prev = snap.data() as TechnicianApplicationRecord;
      await updateDoc(ref, {
        ...payload,
        verificationStatus: prev.verificationStatus === 'rejected' ? 'pending' : prev.verificationStatus,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        verificationStatus: 'pending',
        reviewerNotes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listAllTechApplicationsAdmin(): Promise<TechnicianApplicationRecord[]> {
  const path = 'technicianApplications';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as TechnicianApplicationRecord),
      uid: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function uploadCredentialRecord(
  ownerUid: string,
  cred: Omit<TechnicianCredentialRecord, 'id' | 'ownerUid' | 'status' | 'createdAt'>,
): Promise<string> {
  const id = `cred_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `technicianApplications/${ownerUid}/credentials/${id}`;
  try {
    await setDoc(doc(db, 'technicianApplications', ownerUid, 'credentials', id), {
      id,
      ownerUid,
      docType: cred.docType,
      fileName: sanitizeText(cred.fileName, 160),
      mimeType: sanitizeText(cred.mimeType, 80),
      byteSize: Math.max(1, Math.min(10485760, Math.round(cred.byteSize))),
      sha256Hex: sanitizeText(cred.sha256Hex, 64),
      previewDataUrl: (cred.previewDataUrl || '').slice(0, 120000),
      notes: sanitizeMultiline(cred.notes, 300),
      status: 'submitted',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCredentials(ownerUid: string): Promise<TechnicianCredentialRecord[]> {
  const path = `technicianApplications/${ownerUid}/credentials`;
  try {
    const q = query(collection(db, path), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as TechnicianCredentialRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCredentialRecord(ownerUid: string, credId: string): Promise<void> {
  const path = `technicianApplications/${ownerUid}/credentials/${credId}`;
  try {
    await deleteDoc(doc(db, 'technicianApplications', ownerUid, 'credentials', credId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reviewCredentialAdmin(
  ownerUid: string,
  credId: string,
  status: 'verified' | 'rejected',
): Promise<void> {
  const path = `technicianApplications/${ownerUid}/credentials/${credId}`;
  try {
    await updateDoc(doc(db, 'technicianApplications', ownerUid, 'credentials', credId), {
      status,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reviewTechApplicationAdmin(
  app: TechnicianApplicationRecord,
  decision: VerificationStatus,
  reviewerNotes: string,
): Promise<void> {
  const appPath = `technicianApplications/${app.uid}`;
  const techId = `tech_${app.uid.slice(0, 20)}`;
  const cleanNote = sanitizeMultiline(reviewerNotes, 600);
  try {
    await updateDoc(doc(db, 'technicianApplications', app.uid), {
      verificationStatus: decision,
      reviewerNotes: cleanNote,
      updatedAt: serverTimestamp(),
    });

    if (decision === 'approved') {
      await updateDoc(doc(db, 'users', app.uid), {
        role: 'technician',
        updatedAt: serverTimestamp(),
      });
      const techRef = doc(db, 'technicians', techId);
      const existingTech = await getDoc(techRef);
      const baseTech = {
        id: techId,
        name: sanitizeText(app.displayName, 100),
        code: (app.displayName || 'T').slice(0, 2).toUpperCase(),
        area: sanitizeText(app.area, 60),
        experienceYears: Number(app.experienceYears) || 0,
        languages: app.languages?.length ? app.languages.slice(0, 5) : [0],
        priceMultiplier: Number(app.priceMultiplier) || 1.0,
        rating: existingTech.exists() ? (existingTech.data().rating ?? 5.0) : 5.0,
        reviewIds: existingTech.exists() ? (existingTech.data().reviewIds ?? []) : [],
        availabilityStatus: app.availabilityStatus ?? 0,
        specialties: app.specialties?.length ? app.specialties.slice(0, 12) : ['phone'],
        verified: true,
        isDemo: false,
        ownerUid: app.uid,
        approvalStatus: 'approved',
        bio: sanitizeMultiline(app.bio, 600),
        workshopName: sanitizeText(app.workshopName, 120),
        updatedAt: serverTimestamp(),
      };
      if (existingTech.exists()) {
        await updateDoc(techRef, baseTech);
      } else {
        await setDoc(techRef, { ...baseTech, createdAt: serverTimestamp() });
      }
    } else if (decision === 'suspended' || decision === 'rejected') {
      const techRef = doc(db, 'technicians', techId);
      const existingTech = await getDoc(techRef);
      if (existingTech.exists()) {
        await updateDoc(techRef, {
          verified: false,
          approvalStatus: decision,
          availabilityStatus: 2,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await createNotification(
      app.uid,
      '',
      `Technician application ${decision.replace('_', ' ')}`,
      cleanNote || `Your application status is now ${decision.replace('_', ' ')}.`,
      decision === 'approved' ? 'success' : decision === 'rejected' || decision === 'suspended' ? 'warning' : 'info',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, appPath);
  }
}

// ---- Booking Timeline Events & Persistent Notifications ----
export async function appendBookingEvent(
  bookingId: string,
  actor: { uid: string; role: UserRole; displayName: string },
  eventType: string,
  fromStatus: string,
  toStatus: string,
  note: string,
): Promise<string> {
  const id = `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `bookings/${bookingId}/events/${id}`;
  try {
    await setDoc(doc(db, 'bookings', bookingId, 'events', id), {
      id,
      bookingId,
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: sanitizeText(actor.displayName, 120) || 'User',
      eventType: sanitizeText(eventType, 40),
      fromStatus: sanitizeText(fromStatus, 40),
      toStatus: sanitizeText(toStatus, 40),
      note: sanitizeMultiline(note, 600),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listBookingEvents(bookingId: string): Promise<BookingEventRecord[]> {
  const path = `bookings/${bookingId}/events`;
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as BookingEventRecord), id: d.id }))
      .sort((a, b) => a.id.localeCompare(b.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNotification(
  recipientUid: string,
  bookingId: string,
  title: string,
  message: string,
  type: 'info' | 'action' | 'warning' | 'success' = 'info',
): Promise<void> {
  if (!recipientUid) return;
  const id = `nt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `notifications/${id}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientUid,
      bookingId: sanitizeText(bookingId, 128),
      title: sanitizeText(title, 140),
      message: sanitizeMultiline(message, 600),
      type,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Do not crash primary workflow if notification write fails on demo recipient
    console.warn('Notification skipped:', error);
  }
}

export async function listMyNotifications(uid: string): Promise<NotificationRecord[]> {
  const path = 'notifications';
  try {
    const q = query(collection(db, path), where('recipientUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as NotificationRecord), id: d.id }))
      .sort((a, b) => b.id.localeCompare(a.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  const path = `notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---- Controlled Repair Lifecycle Transitions ----
export async function transitionBookingStatus(
  booking: BookingRecord,
  nextStatus: RepairStatus,
  actor: UserProfileRecord,
  note: string,
  extras?: {
    diagnosisNotes?: string;
    spareParts?: SparePartItem[];
    qualityChecks?: string[];
    etaDate?: string;
    delayReason?: string;
    disputeReason?: string;
    disputeResolution?: string;
  },
): Promise<void> {
  if (!canTransition(booking.status, nextStatus, actor.role)) {
    throw new Error(`Invalid transition: ${booking.status} → ${nextStatus} is not permitted for role ${actor.role}.`);
  }

  const path = `bookings/${booking.id}`;
  const updatePayload: Record<string, unknown> = {
    status: nextStatus,
    statusNote: sanitizeText(note, 400),
    updatedAt: serverTimestamp(),
  };

  if (extras?.diagnosisNotes !== undefined) {
    updatePayload.diagnosisNotes = sanitizeMultiline(extras.diagnosisNotes, 1000);
  }
  if (extras?.spareParts !== undefined) {
    updatePayload.spareParts = extras.spareParts.slice(0, 10).map((p) => ({
      name: sanitizeText(p.name, 80),
      quantity: Math.max(1, Math.min(99, Math.round(Number(p.quantity) || 1))),
      unitCost: Math.max(0, Number(p.unitCost) || 0),
      available: Boolean(p.available),
    }));
  }
  if (extras?.qualityChecks !== undefined) {
    updatePayload.qualityChecks = extras.qualityChecks.slice(0, 10).map((c) => sanitizeText(c, 120));
  }
  if (extras?.etaDate !== undefined) {
    updatePayload.etaDate = extras.etaDate;
  }
  if (extras?.delayReason !== undefined) {
    updatePayload.delayReason = sanitizeMultiline(extras.delayReason, 400);
  }
  if (extras?.disputeReason !== undefined) {
    updatePayload.disputeReason = sanitizeMultiline(extras.disputeReason, 600);
  }
  if (extras?.disputeResolution !== undefined) {
    updatePayload.disputeResolution = sanitizeMultiline(extras.disputeResolution, 600);
  }

  try {
    await updateDoc(doc(db, 'bookings', booking.id), updatePayload);
    await appendBookingEvent(
      booking.id,
      actor,
      nextStatus === 'disputed' ? 'dispute_opened' : 'status_changed',
      booking.status,
      nextStatus,
      note || `Status changed from ${booking.status} to ${nextStatus}`,
    );

    // Notify opposite party
    const recipient = actor.uid === booking.ownerId ? booking.technicianUid : booking.ownerId;
    if (recipient) {
      await createNotification(
        recipient,
        booking.id,
        `Booking ${booking.id}: ${nextStatus.replace('_', ' ')}`,
        note || `${booking.brand} ${booking.model} moved to ${nextStatus.replace('_', ' ')}.`,
        nextStatus === 'delayed' || nextStatus === 'disputed' || nextStatus === 'awaiting_parts'
          ? 'warning'
          : nextStatus === 'completed' || nextStatus === 'ready_delivery'
            ? 'success'
            : 'info',
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignApprovedTechnicianAdmin(
  booking: BookingRecord,
  tech: TechnicianRecord,
  adminActor: UserProfileRecord,
): Promise<void> {
  if (!isApprovedVerifiedTechnician(tech)) {
    throw new Error('Only administrator-approved, verified technicians can receive repair assignments.');
  }
  const path = `bookings/${booking.id}`;
  const nextStatus: RepairStatus = booking.status === 'pending' || booking.status === 'confirmed' ? 'assigned' : booking.status;
  try {
    await updateDoc(doc(db, 'bookings', booking.id), {
      technicianId: tech.id,
      technicianUid: tech.ownerUid,
      technicianName: tech.name,
      status: nextStatus,
      statusNote: `Assigned to verified technician ${tech.name}`,
      updatedAt: serverTimestamp(),
    });
    await appendBookingEvent(
      booking.id,
      adminActor,
      'assigned',
      booking.status,
      nextStatus,
      `Assigned to verified technician ${tech.name}.`,
    );
    await createNotification(
      booking.ownerId,
      booking.id,
      'Verified technician assigned',
      `${tech.name} has been assigned to your ${booking.brand} ${booking.model} repair.`,
      'success',
    );
    if (tech.ownerUid) {
      await createNotification(
        tech.ownerUid,
        booking.id,
        'New repair job assigned',
        `Booking ${booking.id} (${booking.brand} ${booking.model}) has been assigned to you.`,
        'action',
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function issueItemizedQuotation(
  booking: BookingRecord,
  input: {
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
    spareParts: SparePartItem[];
    partOptions?: QuotePartOption[];
    notes: string;
  },
  actor: UserProfileRecord,
  previousQuote?: QuotationRecord | null,
): Promise<string> {
  const id = `qt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const revision = (previousQuote?.revision ?? 0) + 1;

  try {
    if (previousQuote && ['sent', 'clarification_requested', 'rejected'].includes(previousQuote.status)) {
      await updateDoc(doc(db, 'quotations', previousQuote.id), {
        status: 'superseded',
        updatedAt: serverTimestamp(),
      });
    }

    const cleanOptions = (input.partOptions || []).slice(0, 6).map((opt) => ({
      optionId: sanitizeText(opt.optionId || opt.partId, 128),
      partId: sanitizeText(opt.partId, 128),
      name: sanitizeText(opt.name, 120),
      manufacturer: sanitizeText(opt.manufacturer, 100),
      supplier: sanitizeText(opt.supplier, 100),
      classification: opt.classification,
      provenanceStatus: opt.provenanceStatus,
      unitCost: Math.max(0, Number(opt.unitCost) || 0),
      quantity: Math.max(1, Math.round(Number(opt.quantity) || 1)),
      availability: opt.availability,
      leadTimeDays: Math.max(0, Math.round(Number(opt.leadTimeDays) || 0)),
      warrantyDays: Math.max(0, Math.round(Number(opt.warrantyDays) || 0)),
      mfrPartRef: sanitizeText(opt.mfrPartRef || '', 80),
      supplierInvoiceRef: sanitizeText(opt.supplierInvoiceRef || '', 80),
      batchNumber: sanitizeText(opt.batchNumber || '', 80),
      docSha256Hex: sanitizeText(opt.docSha256Hex || '', 64),
      qrLabelOnly: Boolean(opt.qrLabelOnly),
      isDemo: Boolean(opt.isDemo),
    }));

    await setDoc(doc(db, 'quotations', id), {
      id,
      bookingId: booking.id,
      ownerId: booking.ownerId,
      technicianUid: actor.uid,
      diagnosisSummary: sanitizeMultiline(input.diagnosisSummary, 600),
      diagnosisFee: Math.max(0, Number(input.diagnosisFee) || 0),
      partsCost: Math.max(0, Number(input.partsCost) || 0),
      labourCost: Math.max(0, Number(input.labourCost) || 0),
      pickupFee: Math.max(0, Number(input.pickupFee) || 0),
      otherCharges: Math.max(0, Number(input.otherCharges) || 0),
      taxAmount: Math.max(0, Number(input.taxAmount) || 0),
      totalCost: Math.max(0, Number(input.totalCost) || 0),
      estimatedCompletionDate: input.estimatedCompletionDate || '',
      warrantyDays: Math.max(0, Math.min(1095, Math.round(Number(input.warrantyDays) || 0))),
      warrantyTerms: sanitizeMultiline(input.warrantyTerms, 500),
      spareParts: input.spareParts.slice(0, 10),
      partOptions: cleanOptions,
      selectedPartOptionId: '',
      selectedPartSnapshot: '',
      revision,
      previousQuoteId: previousQuote?.id || '',
      customerNote: '',
      notes: sanitizeMultiline(input.notes, 600),
      status: 'sent',
      isDemo: booking.isDemo,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'bookings', booking.id), {
      status: 'quoted',
      statusNote: `Itemized quotation v${revision} sent (₹${Math.round(input.totalCost).toLocaleString('en-IN')}) — awaiting customer approval`,
      updatedAt: serverTimestamp(),
    });

    await appendBookingEvent(
      booking.id,
      actor,
      'quote_sent',
      booking.status,
      'quoted',
      `Issued itemized quotation v${revision} totaling ₹${Math.round(input.totalCost).toLocaleString('en-IN')}.`,
    );

    await createNotification(
      booking.ownerId,
      booking.id,
      `Quotation v${revision} ready for approval`,
      `Review itemized quote (₹${Math.round(input.totalCost).toLocaleString('en-IN')}) for ${booking.brand} ${booking.model}.`,
      'action',
    );
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `quotations/${id}`);
  }
}

export async function respondToQuotationV2(
  quote: QuotationRecord,
  booking: BookingRecord,
  decision: 'approved' | 'rejected' | 'clarification_requested',
  customerNote: string,
  actor: UserProfileRecord,
  selectedPart?: { optionId: string; snapshot: string },
): Promise<void> {
  const cleanNote = sanitizeMultiline(customerNote, 500);
  try {
    const quoteUpdate: Record<string, unknown> = {
      status: decision,
      customerNote: cleanNote,
      updatedAt: serverTimestamp(),
    };
    if (selectedPart) {
      quoteUpdate.selectedPartOptionId = sanitizeText(selectedPart.optionId, 128);
      quoteUpdate.selectedPartSnapshot = sanitizeText(selectedPart.snapshot, 400);
    }
    await updateDoc(doc(db, 'quotations', quote.id), quoteUpdate);

    if (decision === 'approved') {
      await updateDoc(doc(db, 'bookings', booking.id), {
        status: 'approved',
        statusNote: `Quotation v${quote.revision || 1} approved by customer`,
        updatedAt: serverTimestamp(),
      });
    } else if (decision === 'rejected') {
      await updateDoc(doc(db, 'bookings', booking.id), {
        status: 'quote_rejected',
        statusNote: cleanNote || `Quotation v${quote.revision || 1} rejected by customer`,
        updatedAt: serverTimestamp(),
      });
    }

    await appendBookingEvent(
      booking.id,
      actor,
      `quote_${decision}`,
      booking.status,
      decision === 'approved' ? 'approved' : decision === 'rejected' ? 'quote_rejected' : booking.status,
      cleanNote || `Customer marked quotation v${quote.revision || 1} as ${decision.replace('_', ' ')}.`,
    );

    if (quote.technicianUid) {
      await createNotification(
        quote.technicianUid,
        booking.id,
        `Quotation v${quote.revision || 1}: ${decision.replace('_', ' ')}`,
        cleanNote || `Customer responded to your quotation for ${booking.id}.`,
        decision === 'approved' ? 'success' : 'warning',
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quotations/${quote.id}`);
  }
}

export async function listQuotationsForBooking(bookingId: string, uid: string, role: UserRole): Promise<QuotationRecord[]> {
  const path = 'quotations';
  try {
    const q =
      role === 'admin'
        ? query(collection(db, path), where('bookingId', '==', bookingId), limit(25))
        : role === 'technician'
          ? query(collection(db, path), where('bookingId', '==', bookingId), where('technicianUid', '==', uid), limit(25))
          : query(collection(db, path), where('bookingId', '==', bookingId), where('ownerId', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as QuotationRecord), id: d.id }))
      .sort((a, b) => (b.revision || 1) - (a.revision || 1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function resolveDisputeAdmin(
  booking: BookingRecord,
  resolutionStatus: 'in_repair' | 'ready_delivery' | 'completed' | 'cancelled',
  resolutionNote: string,
  adminActor: UserProfileRecord,
): Promise<void> {
  await transitionBookingStatus(booking, resolutionStatus, adminActor, `Dispute resolved: ${resolutionNote}`, {
    disputeResolution: resolutionNote,
  });
}

// ---- Logistics, Chain of Custody & Expiring One-Time Handover Codes ----
export async function updateBookingLogistics(
  booking: BookingRecord,
  nextLogistics: LogisticsStatus,
  actor: UserProfileRecord,
  opts?: { assigneeName?: string; notes?: string },
): Promise<void> {
  const path = `bookings/${booking.id}`;
  const updateData: Record<string, unknown> = {
    logisticsStatus: nextLogistics,
    updatedAt: serverTimestamp(),
  };
  if (opts?.assigneeName !== undefined) {
    updateData.logisticsAssigneeName = sanitizeText(opts.assigneeName, 100);
  }
  if (opts?.notes !== undefined) {
    updateData.logisticsNotes = sanitizeMultiline(opts.notes, 400);
  }
  try {
    await updateDoc(doc(db, 'bookings', booking.id), updateData);
    await appendBookingEvent(
      booking.id,
      actor,
      'logistics_update',
      booking.status,
      booking.status,
      opts?.notes?.trim() || `Logistics updated to ${nextLogistics.replace(/_/g, ' ')}.`,
    );
    const recipient = actor.uid === booking.ownerId ? booking.technicianUid : booking.ownerId;
    if (recipient) {
      await createNotification(
        recipient,
        booking.id,
        `Logistics: ${nextLogistics.replace(/_/g, ' ')}`,
        opts?.notes?.trim() || `Update for ${booking.brand} ${booking.model}.`,
        nextLogistics === 'delivered' || nextLogistics === 'collected' ? 'success' : 'info',
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createCustodyEntry(
  booking: BookingRecord,
  actor: UserProfileRecord,
  input: {
    stage: CustodyStage;
    conditionNotes: string;
    accessories: string[];
    photoPreviewDataUrl?: string;
    photoFileName?: string;
    locationNote: string;
    otpVerified: boolean;
    customerAcknowledged?: boolean;
  },
): Promise<string> {
  const id = `cus_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `bookings/${booking.id}/custody/${id}`;
  const ack = Boolean(input.customerAcknowledged || actor.uid === booking.ownerId);
  try {
    await setDoc(doc(db, 'bookings', booking.id, 'custody', id), {
      id,
      bookingId: booking.id,
      stage: input.stage,
      conditionNotes: sanitizeMultiline(input.conditionNotes, 800) || 'Standard condition check',
      accessories: input.accessories.slice(0, 15).map((a) => sanitizeText(a, 60)),
      photoPreviewDataUrl: (input.photoPreviewDataUrl || '').slice(0, 120000),
      photoFileName: sanitizeText(input.photoFileName || '', 160),
      locationNote: sanitizeText(input.locationNote, 200) || 'Manual checkpoint',
      actorUid: actor.uid,
      actorRole: actor.role,
      actorName: sanitizeText(actor.displayName, 120),
      otpVerified: Boolean(input.otpVerified),
      customerAcknowledged: ack,
      acknowledgedAt: ack ? new Date().toISOString() : '',
      createdAt: serverTimestamp(),
    });
    await appendBookingEvent(
      booking.id,
      actor,
      'custody_logged',
      booking.status,
      booking.status,
      `Chain of custody logged (${input.stage.replace(/_/g, ' ')})${input.otpVerified ? ' · OTP verified' : ''}.`,
    );
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCustodyEntries(bookingId: string): Promise<CustodyEntryRecord[]> {
  const path = `bookings/${bookingId}/custody`;
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as CustodyEntryRecord), id: d.id }))
      .sort((a, b) => a.id.localeCompare(b.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function acknowledgeCustodyEntry(bookingId: string, entryId: string): Promise<void> {
  const path = `bookings/${bookingId}/custody/${entryId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId, 'custody', entryId), {
      customerAcknowledged: true,
      acknowledgedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function issueHandoverCode(
  bookingId: string,
  purpose: HandoverPurpose,
  ownerUid: string,
): Promise<{ codeId: string; code: string; expiresAtMs: number }> {
  const codeId = `otp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const code = generateHandoverCode();
  const saltHex = generateRandomHex(16);
  const codeHash = await hashHandoverCode(saltHex, bookingId, purpose, code);
  const expiresAtMs = Date.now() + HANDOVER_CODE_TTL_MS;
  const path = `bookings/${bookingId}/handoverCodes/${codeId}`;

  try {
    await setDoc(doc(db, 'bookings', bookingId, 'handoverCodes', codeId), {
      id: codeId,
      bookingId,
      purpose,
      saltHex,
      codeHash,
      expiresAtMs,
      attempts: 0,
      used: false,
      createdByUid: ownerUid,
      createdAt: serverTimestamp(),
    });
    // Store plaintext strictly in owner+admin-only subcollection (never readable by technicians!)
    await setDoc(doc(db, 'bookings', bookingId, 'handoverCodes', codeId, 'ownerSecret', 'current'), {
      code,
      expiresAtMs,
      createdAt: serverTimestamp(),
    });
    return { codeId, code, expiresAtMs };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listHandoverCodes(bookingId: string): Promise<HandoverCodeRecord[]> {
  const path = `bookings/${bookingId}/handoverCodes`;
  try {
    const q = query(collection(db, path), limit(20));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as HandoverCodeRecord), id: d.id }))
      .sort((a, b) => b.expiresAtMs - a.expiresAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getHandoverOwnerCode(bookingId: string, codeId: string): Promise<string | null> {
  try {
    const snap = await getDoc(doc(db, 'bookings', bookingId, 'handoverCodes', codeId, 'ownerSecret', 'current'));
    if (!snap.exists()) return null;
    return String(snap.data().code || '');
  } catch {
    return null;
  }
}

export async function verifyAndConsumeHandoverCode(
  bookingId: string,
  purpose: HandoverPurpose,
  enteredCode: string,
): Promise<{ ok: boolean; message: string; codeId?: string }> {
  const codes = await listHandoverCodes(bookingId);
  const candidate = codes.find((c) => c.purpose === purpose && !c.used);
  if (!candidate) {
    return { ok: false, message: `No active ${purpose.replace('_', ' ')} code found. Ask the customer to generate a fresh code.` };
  }
  const result = await verifyHandoverCode({
    enteredCode,
    saltHex: candidate.saltHex,
    expectedHash: candidate.codeHash,
    bookingId,
    purpose,
    expiresAtMs: candidate.expiresAtMs,
    used: candidate.used,
    attempts: candidate.attempts,
  });

  const ref = doc(db, 'bookings', bookingId, 'handoverCodes', candidate.id);
  if (result.ok) {
    await updateDoc(ref, { used: true, attempts: candidate.attempts + 1 });
    return { ok: true, message: 'Handover code verified and consumed.', codeId: candidate.id };
  }
  if (result.reason === 'expired') {
    return { ok: false, message: 'This handover code has expired. Ask the customer to generate a new 15-minute code.' };
  }
  if (result.reason === 'locked') {
    return { ok: false, message: `Maximum attempts (${HANDOVER_MAX_ATTEMPTS}) reached. Ask the customer to issue a new code.` };
  }
  if (result.reason === 'invalid_format') {
    return { ok: false, message: 'Enter all 6 digits of the customer handover code.' };
  }
  await updateDoc(ref, { attempts: candidate.attempts + 1 });
  const left = Math.max(0, HANDOVER_MAX_ATTEMPTS - (candidate.attempts + 1));
  return { ok: false, message: `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} remaining.` };
}

// ---- Digital Repair Passport, Revisions & Public Verification ----
export async function getDeviceById(deviceId: string): Promise<DeviceProfileRecord | null> {
  const path = `devices/${deviceId}`;
  try {
    const snap = await getDoc(doc(db, 'devices', deviceId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as DeviceProfileRecord), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listRepairRecordsForDevice(
  ownerId: string,
  deviceId: string,
  brand: string,
  model: string,
): Promise<RepairRecordDoc[]> {
  const all = await listCustomerRepairRecords(ownerId);
  const needle = `${brand} ${model}`.trim().toLowerCase();
  return all
    .filter(
      (r) =>
        (r.deviceId && r.deviceId === deviceId) ||
        (!r.deviceId && r.deviceSummary.trim().toLowerCase() === needle),
    )
    .sort((a, b) => b.completedDate.localeCompare(a.completedDate));
}

export async function addRepairRecordRevision(
  record: RepairRecordDoc,
  actor: UserProfileRecord,
  input: { reason: string; changesSummary: string; maintenanceNotes: string },
): Promise<string> {
  const existing = await listRepairRecordRevisions(record.id);
  const revisionNumber = existing.length + 1;
  const revId = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `repairRecords/${record.id}/revisions/${revId}`;
  try {
    await setDoc(doc(db, 'repairRecords', record.id, 'revisions', revId), {
      id: revId,
      recordId: record.id,
      revisionNumber,
      reason: sanitizeText(input.reason, 300),
      changesSummary: sanitizeMultiline(input.changesSummary, 800),
      maintenanceNotes: sanitizeMultiline(input.maintenanceNotes, 600),
      editorUid: actor.uid,
      editorName: sanitizeText(actor.displayName, 120),
      editorRole: actor.role === 'admin' ? 'admin' : 'technician',
      createdAt: serverTimestamp(),
    });
    if (actor.role === 'admin') {
      await updateDoc(doc(db, 'repairRecords', record.id), {
        revisionCount: revisionNumber,
      });
    }
    return revId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listRepairRecordRevisions(recordId: string): Promise<RepairRecordRevision[]> {
  const path = `repairRecords/${recordId}/revisions`;
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as RepairRecordRevision), id: d.id }))
      .sort((a, b) => b.revisionNumber - a.revisionNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function publishPublicPassportSnapshot(
  device: DeviceProfileRecord,
  records: RepairRecordDoc[],
  warranties: WarrantyRecord[],
): Promise<PublicPassportRecord> {
  const passportId = device.passportId || generatePassportId(device.id);
  const latestRecord = records[0] || null;
  const verifyCode = latestRecord?.verifyCode || generateVerifyCode(device.id);
  const today = new Date().toLocaleDateString('en-CA');
  const activeWar = warranties.find(
    (w) => getEffectiveWarrantyStatus(w.status, w.expiryDate, today) === 'active',
  );
  const partsSummary = latestRecord?.partsAuthenticity?.length
    ? latestRecord.partsAuthenticity.map((a) => formatPartSummaryLine(a))
    : latestRecord?.partsReplaced || [];
  const recordHash =
    latestRecord?.recordHash ||
    (await sha256Text(`${passportId}|${device.brand}|${device.model}|${records.length}`));

  const payload: PublicPassportRecord = {
    verifyCode,
    passportId,
    deviceCategory: sanitizeText(device.categorySlug || 'device', 60),
    brand: sanitizeText(device.brand, 80),
    model: sanitizeText(device.model, 120),
    maskedSerial: maskSerialNote(device.serialNote),
    repairCount: records.length,
    lastServiceDate: latestRecord?.completedDate || '',
    verifiedTechName: sanitizeText(latestRecord?.technicianName || '', 100),
    verifiedTechBadge: Boolean(latestRecord?.verifiedTechBadge),
    warrantyActive: Boolean(activeWar),
    warrantyExpiryDate: activeWar?.expiryDate || '',
    partsSummary: partsSummary.slice(0, 15),
    qcPassedCount: latestRecord?.qualityChecks?.length || 0,
    recordHash,
    issuedDate: today,
    isDemo: records.some((r) => r.isDemo),
  };

  try {
    await setDoc(doc(db, 'publicPassports', verifyCode), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicPassports/${verifyCode}`);
  }
}

export async function getPublicPassport(verifyCode: string): Promise<PublicPassportRecord | null> {
  const path = `publicPassports/${verifyCode}`;
  try {
    const snap = await getDoc(doc(db, 'publicPassports', verifyCode));
    if (!snap.exists()) return null;
    return snap.data() as PublicPassportRecord;
  } catch {
    return null;
  }
}

// ---- Extended Warranty Claims (Admin) ----
export async function listAllWarrantiesAdmin(): Promise<WarrantyRecord[]> {
  const path = 'warranties';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as WarrantyRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function resolveWarrantyClaimAdmin(
  warranty: WarrantyRecord,
  status: WarrantyStatus,
  resolutionNote: string,
): Promise<void> {
  const path = `warranties/${warranty.id}`;
  const cleanNote = sanitizeMultiline(resolutionNote, 600);
  try {
    await updateDoc(doc(db, 'warranties', warranty.id), {
      status,
      claimResolution: cleanNote,
      resolvedAt: ['approved', 'rejected', 'resolved'].includes(status) ? new Date().toISOString() : '',
      updatedAt: serverTimestamp(),
    });
    await createNotification(
      warranty.ownerId,
      warranty.bookingId,
      `Warranty claim: ${status.replace('_', ' ')}`,
      cleanNote || `Your warranty claim for ${warranty.deviceSummary} is now ${status.replace('_', ' ')}.`,
      status === 'approved' || status === 'resolved' ? 'success' : status === 'rejected' ? 'warning' : 'info',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---- Spare-Part Catalogue & Provenance Tracking ----
export async function loadSparePartsCatalog(): Promise<{
  items: PartCatalogItem[];
  source: 'firestore' | 'sample_fallback';
}> {
  const path = 'spareParts';
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { items: SAMPLE_SPARE_PARTS, source: 'sample_fallback' };
    }
    const items = snap.docs.map((d) => ({ ...(d.data() as PartCatalogItem), id: d.id }));
    return { items, source: 'firestore' };
  } catch {
    return { items: SAMPLE_SPARE_PARTS, source: 'sample_fallback' };
  }
}

export async function saveSparePartRecord(
  part: Omit<PartCatalogItem, 'attestedVerified' | 'attestedBy'> & {
    attestedVerified?: boolean;
    attestedBy?: string;
  },
  actor: UserProfileRecord,
): Promise<void> {
  const cleanId = sanitizeText(part.id.replace(/[^a-zA-Z0-9_-]/g, ''), 120) || `sp_${Date.now()}`;
  const path = `spareParts/${cleanId}`;
  const ref = doc(db, 'spareParts', cleanId);
  const isAdminActor = actor.role === 'admin';
  try {
    const existing = await getDoc(ref);
    const prev = existing.exists() ? (existing.data() as PartCatalogItem) : null;
    const payload = {
      id: cleanId,
      name: sanitizeText(part.name, 140),
      deviceSlug: sanitizeText(part.deviceSlug, 40),
      faultSlug: sanitizeText(part.faultSlug, 40),
      compatibleModels: (part.compatibleModels || ['universal'])
        .map((m) => sanitizeText(m, 60))
        .filter(Boolean)
        .slice(0, 20),
      manufacturer: sanitizeText(part.manufacturer, 120) || 'Unknown',
      supplier: sanitizeText(part.supplier, 120) || 'Unlisted',
      classification: part.classification,
      priceInr: Math.max(0, Math.round(Number(part.priceInr) || 0)),
      availability: part.availability,
      leadTimeDays: Math.max(0, Math.min(120, Math.round(Number(part.leadTimeDays) || 0))),
      warrantyDays: Math.max(0, Math.min(1095, Math.round(Number(part.warrantyDays) || 0))),
      mfrPartRef: sanitizeText(part.mfrPartRef || '', 80),
      supplierInvoiceRef: sanitizeText(part.supplierInvoiceRef || '', 80),
      batchNumber: sanitizeText(part.batchNumber || '', 80),
      docFileName: sanitizeText(part.docFileName || '', 160),
      docSha256Hex: sanitizeText(part.docSha256Hex || '', 64),
      qrLabelOnly: Boolean(part.qrLabelOnly),
      attestedVerified: isAdminActor
        ? Boolean(part.attestedVerified)
        : prev?.attestedVerified ?? false,
      attestedBy: isAdminActor
        ? (part.attestedVerified ? sanitizeText(part.attestedBy || actor.displayName, 120) : '')
        : prev?.attestedBy ?? '',
      notes: sanitizeMultiline(part.notes || '', 500),
      isDemo: Boolean(part.isDemo),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSparePartAdmin(partId: string): Promise<void> {
  const path = `spareParts/${partId}`;
  try {
    await deleteDoc(doc(db, 'spareParts', partId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedSampleSparePartsAdmin(): Promise<number> {
  const batch = writeBatch(db);
  for (const part of SAMPLE_SPARE_PARTS) {
    batch.set(
      doc(db, 'spareParts', part.id),
      {
        ...part,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false },
    );
  }
  try {
    await batch.commit();
    return SAMPLE_SPARE_PARTS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'spareParts');
  }
}

