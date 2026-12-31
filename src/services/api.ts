import { auth } from '../firebase';
import type { ComputedEstimate, ServicePreference, UrgencyLevel } from '../utils/pricing';

async function getAuthHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

export interface ApiHealth {
  ok: boolean;
  geminiConfigured: boolean;
  firestoreConfigured: boolean;
}

export async function fetchApiHealth(): Promise<ApiHealth> {
  const resp = await fetch('/api/health');
  if (!resp.ok) throw new Error('Backend service unavailable.');
  return (await resp.json()) as ApiHealth;
}

export interface FaultClassificationResponse {
  suggestedFaultSlug: string;
  confidence: 'low' | 'medium' | 'high';
  severity: 'low' | 'medium' | 'high';
  summary: string;
  inspectionChecks: string[];
  photoObservation: string;
  model: string;
  usedGemini: boolean;
}

export async function classifyFaultWithGemini(payload: {
  deviceCategory: string;
  brand: string;
  model: string;
  description: string;
  knownFaults: Array<{ slug: string; label: string }>;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<FaultClassificationResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(await getAuthHeader()),
  };
  const resp = await fetch('/api/classify-fault', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as FaultClassificationResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not classify fault.');
  }
  return data;
}

export interface EstimateResponse {
  estimate: ComputedEstimate;
  ruleNotes: string;
  pricingSource: 'firestore' | 'sample_baseline';
  isDemoEstimate: boolean;
}

export async function requestEstimate(payload: {
  deviceCategoryIndex: number;
  faultSlug: string;
  servicePreference: ServicePreference;
  urgency: UrgencyLevel;
  technicianMultiplier: number;
}): Promise<EstimateResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(await getAuthHeader()),
  };
  const resp = await fetch('/api/estimate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as EstimateResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not compute preliminary estimate.');
  }
  return data;
}

export interface BookingValidationResponse {
  valid: boolean;
  bookingId?: string;
  estimate?: ComputedEstimate;
  pricingSource?: 'firestore' | 'sample_baseline';
  errors?: Record<string, string>;
}

export async function validateBookingServer(payload: {
  deviceCategoryIndex: number;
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
  technicianMultiplier: number;
  minDate: string;
}): Promise<BookingValidationResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(await getAuthHeader()),
  };
  const resp = await fetch('/api/bookings/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as BookingValidationResponse;
  if (!resp.ok && !data.errors) {
    throw new Error('Server validation failed.');
  }
  return data;
}

export interface GeminiDecisionExplanation {
  headline: string;
  rationale: string;
  keyTradeoffs: string[];
  sustainabilityContext: string;
  nextStep: string;
  model: string;
}

export interface RepairDecisionApiResponse {
  deterministic: import('../utils/decisionEngine').RepairDecisionResult;
  gemini: GeminiDecisionExplanation | null;
  geminiAvailable: boolean;
  geminiStatus: 'ok' | 'skipped' | 'not_configured' | 'error';
  geminiError?: string;
}

export async function evaluateRepairDecisionServer(
  payload: import('../utils/decisionEngine').RepairDecisionInput & { includeGeminiExplanation?: boolean },
): Promise<RepairDecisionApiResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(await getAuthHeader()),
  };
  const resp = await fetch('/api/repair-decision', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as RepairDecisionApiResponse & { error?: string };
  if (!resp.ok && !data.deterministic) {
    throw new Error(data.error || data.geminiError || 'Could not evaluate repair-versus-replacement decision.');
  }
  return data;
}

