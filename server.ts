import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  DEVICE_SLUGS,
  SAMPLE_PRICING_RULES,
  computeEstimate,
  findPricingRule,
  generateBookingId,
  type PricingRuleInput,
  type ServicePreference,
  type UrgencyLevel,
} from './src/utils/pricing.ts';
import {
  sanitizeMultiline,
  sanitizeText,
  validateBookingDraft,
} from './src/utils/validation.ts';
import {
  evaluateRepairVsReplace,
  type DeviceCondition,
  type SafetyFlags,
} from './src/utils/decisionEngine.ts';
import type { PartAvailability, PartClassification } from './src/utils/parts.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Load firebase-applet-config.json strictly for Firestore REST lookup (public project/database IDs)
interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

let firebaseCfg: FirebaseAppletConfig | null = null;
try {
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    firebaseCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirebaseAppletConfig;
  }
} catch {
  firebaseCfg = null;
}

// Parse minimal Firestore REST document into plain PricingRuleInput
function parseFirestoreNum(field: Record<string, unknown> | undefined, fallback = 0): number {
  if (!field) return fallback;
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  return fallback;
}

function parseFirestoreStr(field: Record<string, unknown> | undefined, fallback = ''): string {
  if (!field || !('stringValue' in field)) return fallback;
  return String(field.stringValue);
}

function parseFirestoreBool(field: Record<string, unknown> | undefined, fallback = false): boolean {
  if (!field || !('booleanValue' in field)) return fallback;
  return Boolean(field.booleanValue);
}

async function fetchPricingRulesFromFirestore(bearerToken?: string): Promise<PricingRuleInput[] | null> {
  if (!firebaseCfg?.projectId || !firebaseCfg?.firestoreDatabaseId) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseCfg.projectId,
  )}/databases/${encodeURIComponent(
    firebaseCfg.firestoreDatabaseId,
  )}/documents/pricingRules?pageSize=100`;

  const headers: Record<string, string> = {};
  if (bearerToken && bearerToken.startsWith('Bearer ')) {
    headers.Authorization = bearerToken;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timeout);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
    };
    const docs = data.documents ?? [];
    if (docs.length === 0) return null;
    return docs.map((d) => {
      const f = d.fields ?? {};
      const id = parseFirestoreStr(f.id) || (d.name ? d.name.split('/').pop() || '' : '');
      return {
        id,
        deviceSlug: parseFirestoreStr(f.deviceSlug, 'default'),
        faultSlug: parseFirestoreStr(f.faultSlug, 'default'),
        partsMinInr: parseFirestoreNum(f.partsMinInr),
        partsMaxInr: parseFirestoreNum(f.partsMaxInr),
        labourBaseInr: parseFirestoreNum(f.labourBaseInr),
        pickupFeeInr: parseFirestoreNum(f.pickupFeeInr),
        durationMinHours: parseFirestoreNum(f.durationMinHours, 4),
        durationMaxHours: parseFirestoreNum(f.durationMaxHours, 24),
        uncertaintyPct: parseFirestoreNum(f.uncertaintyPct, 25),
        warrantyDays: parseFirestoreNum(f.warrantyDays, 60),
        notes: parseFirestoreStr(f.notes),
        isDemo: parseFirestoreBool(f.isDemo, false),
      };
    });
  } catch {
    return null;
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline security headers (avoid X-Frame-Options because preview runs inside an iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Lightweight in-memory per-IP sliding-window rate limiter
function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 2000) {
        for (const [k, v] of buckets) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      next();
      return;
    }
    if (entry.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    entry.count += 1;
    next();
  };
}

const aiLimiter = createRateLimiter(25, 60_000);
const apiLimiter = createRateLimiter(90, 60_000);

app.use(express.json({ limit: '6mb' }));
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && typeof err === 'object') {
    const e = err as { type?: string; status?: number };
    if (e.type === 'entity.too.large' || e.status === 413) {
      res.status(413).json({ error: 'Request payload is too large. Please upload a smaller image.' });
      return;
    }
    if (err instanceof SyntaxError || e.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
  }
  next(err);
});

// Shared Gemini client (server-side ONLY)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) return null;
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    firestoreConfigured: Boolean(firebaseCfg?.projectId && firebaseCfg?.firestoreDatabaseId),
  });
});

// ---- POST /api/classify-fault (Gemini Interactions API) ----
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const BASE64_DATA_RE = /^[A-Za-z0-9+/=]+$/;

app.post('/api/classify-fault', aiLimiter, async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini fault classification is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      code: 'GEMINI_NOT_CONFIGURED',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const deviceCategory = sanitizeText(body.deviceCategory, 60);
  const brand = sanitizeText(body.brand, 80);
  const model = sanitizeText(body.model, 120);
  const description = sanitizeMultiline(body.description, 1000);
  const knownFaultsRaw = Array.isArray(body.knownFaults) ? body.knownFaults : [];
  const knownFaults = knownFaultsRaw
    .slice(0, 25)
    .map((f) => {
      if (f && typeof f === 'object') {
        const rec = f as Record<string, unknown>;
        return {
          slug: sanitizeText(rec.slug, 40),
          label: sanitizeText(rec.label, 80),
        };
      }
      return null;
    })
    .filter((x): x is { slug: string; label: string } => Boolean(x && x.slug && x.label));

  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const imageMimeType = typeof body.imageMimeType === 'string' ? body.imageMimeType.trim() : '';

  if (!deviceCategory || (description.length < 3 && !imageBase64)) {
    res.status(400).json({
      error: 'Provide a device category and either a fault description (at least 3 characters) or a device photo.',
    });
    return;
  }

  if (imageBase64) {
    if (!ALLOWED_IMAGE_MIMES.has(imageMimeType)) {
      res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are supported.' });
      return;
    }
    if (imageBase64.length > 5_600_000) {
      res.status(413).json({ error: 'Image is too large. Please attach a photo under 4 MB.' });
      return;
    }
    if (!BASE64_DATA_RE.test(imageBase64.replace(/\s+/g, ''))) {
      res.status(400).json({ error: 'Attached image data is malformed.' });
      return;
    }
  }

  const allowedSlugs = knownFaults.map((k) => k.slug);
  if (!allowedSlugs.includes('oth')) allowedSlugs.push('oth');

  const promptText = [
    `Device category: ${deviceCategory}`,
    brand ? `Brand: ${brand}` : '',
    model ? `Model: ${model}` : '',
    `Customer description: ${description || '(none provided; analyze attached photo)'}`,
    `Allowed fault slugs: ${knownFaults.map((k) => `${k.slug} (${k.label})`).join(', ')}, oth (Other)`,
    'Classify the most likely primary fault from the allowed fault slugs, assess severity (low, medium, high), confidence (low, medium, high), and provide a concise plain-language diagnostic summary (under 240 chars) plus up to 3 technician inspection checks.',
    'Do not quote prices or claim a guaranteed diagnosis; clearly note physical inspection is needed.',
  ]
    .filter(Boolean)
    .join('\n');

  const contentBlocks: Array<Record<string, unknown>> = [];
  if (imageBase64) {
    contentBlocks.push({
      type: 'image',
      mime_type: imageMimeType,
      data: imageBase64,
    });
  }
  contentBlocks.push({
    type: 'text',
    text: promptText,
  });

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a careful electronics repair intake triage assistant. Always return structured JSON strictly matching the schema. Never invent market prices or claim certainty without bench inspection.',
      input: imageBase64 ? (contentBlocks as never) : promptText,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            suggestedFaultSlug: {
              type: 'string',
              description: 'Best matching fault slug from the allowed list.',
            },
            confidence: {
              type: 'string',
              enum: ['low', 'medium', 'high'],
            },
            severity: {
              type: 'string',
              enum: ['low', 'medium', 'high'],
            },
            summary: {
              type: 'string',
              description: 'Concise triage summary under 240 characters.',
            },
            inspectionChecks: {
              type: 'array',
              items: { type: 'string' },
              description: 'Up to 3 recommended technician inspection checks.',
            },
            photoObservation: {
              type: 'string',
              description: 'Visible damage observed in photo, or empty string if no photo.',
            },
          },
          required: [
            'suggestedFaultSlug',
            'confidence',
            'severity',
            'summary',
            'inspectionChecks',
            'photoObservation',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty classification response.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const suggestedSlug = sanitizeText(parsed.suggestedFaultSlug, 40);
    const validSlug = allowedSlugs.includes(suggestedSlug) ? suggestedSlug : 'oth';
    const confidence = ['low', 'medium', 'high'].includes(String(parsed.confidence))
      ? String(parsed.confidence)
      : 'medium';
    const severity = ['low', 'medium', 'high'].includes(String(parsed.severity))
      ? String(parsed.severity)
      : 'medium';
    const inspectionChecks = Array.isArray(parsed.inspectionChecks)
      ? parsed.inspectionChecks.slice(0, 3).map((s) => sanitizeText(s, 120)).filter(Boolean)
      : [];

    res.json({
      suggestedFaultSlug: validSlug,
      confidence,
      severity,
      summary: sanitizeText(parsed.summary, 350),
      inspectionChecks,
      photoObservation: imageBase64 ? sanitizeText(parsed.photoObservation, 400) : '',
      model: 'gemini-helium',
      usedGemini: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();
    if (lower.includes('429') || lower.includes('resource_exhausted')) {
      res.status(429).json({
        error: 'Gemini quota limit reached. Please retry shortly or check your API billing tier in Settings > Secrets.',
      });
      return;
    }
    if (lower.includes('api_key_invalid') || lower.includes('403') || lower.includes('permission_denied')) {
      res.status(403).json({
        error: 'Gemini API key was rejected. Please verify the key in Settings > Secrets.',
      });
      return;
    }
    res.status(502).json({
      error: `Fault classification failed: ${message.slice(0, 200)}`,
    });
  }
});

// ---- POST /api/estimate (Server-side database-backed pricing computation) ----
app.post('/api/estimate', apiLimiter, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const deviceCategoryIndex = Number(body.deviceCategoryIndex);
  const deviceSlug =
    DEVICE_SLUGS[deviceCategoryIndex] ?? sanitizeText(body.deviceSlug, 40) ?? 'default';
  const faultSlug = sanitizeText(body.faultSlug, 40) || 'default';
  const servicePreference: ServicePreference = ['pickup', 'drop_off', 'onsite'].includes(
    String(body.servicePreference),
  )
    ? (String(body.servicePreference) as ServicePreference)
    : 'pickup';
  const urgency: UrgencyLevel = body.urgency === 'express' ? 'express' : 'standard';
  const technicianMultiplier = Number(body.technicianMultiplier);

  const firestoreRules = await fetchPricingRulesFromFirestore(req.headers.authorization);
  const activeRules = firestoreRules ?? SAMPLE_PRICING_RULES;
  const pricingSource = firestoreRules ? 'firestore' : 'sample_baseline';

  const rule = findPricingRule(activeRules, deviceSlug, faultSlug);
  if (!rule) {
    res.status(404).json({ error: 'No pricing rule found for this device and fault.' });
    return;
  }

  const estimate = computeEstimate(rule, {
    technicianMultiplier: Number.isFinite(technicianMultiplier) ? technicianMultiplier : 1.0,
    servicePreference,
    urgency,
  });

  res.json({
    estimate,
    ruleNotes: rule.notes,
    pricingSource,
    isDemoEstimate: pricingSource !== 'firestore' || rule.isDemo,
  });
});

// ---- POST /api/bookings/validate (Server-side booking validation & ID generation) ----
app.post('/api/bookings/validate', apiLimiter, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const minDate = new Date().toLocaleDateString('en-CA');
  const check = validateBookingDraft({
    deviceCategoryIndex: body.deviceCategoryIndex,
    brand: body.brand,
    model: body.model,
    area: body.area,
    faultSlug: body.faultSlug,
    faultDescription: body.faultDescription,
    servicePreference: body.servicePreference,
    urgency: body.urgency,
    address: body.address,
    pickupDate: body.pickupDate,
    timeSlot: body.timeSlot,
    technicianId: body.technicianId,
    minDate: typeof body.minDate === 'string' ? body.minDate : minDate,
  });

  if (!check.valid) {
    res.status(400).json({ valid: false, errors: check.errors });
    return;
  }

  const deviceSlug = DEVICE_SLUGS[Number(body.deviceCategoryIndex)] ?? 'default';
  const faultSlug = sanitizeText(body.faultSlug, 40) || 'default';
  const firestoreRules = await fetchPricingRulesFromFirestore(req.headers.authorization);
  const activeRules = firestoreRules ?? SAMPLE_PRICING_RULES;
  const rule = findPricingRule(activeRules, deviceSlug, faultSlug) ?? SAMPLE_PRICING_RULES[SAMPLE_PRICING_RULES.length - 1];

  const estimate = computeEstimate(rule, {
    technicianMultiplier: Number.isFinite(Number(body.technicianMultiplier))
      ? Number(body.technicianMultiplier)
      : 1.0,
    servicePreference: String(body.servicePreference) as ServicePreference,
    urgency: String(body.urgency) as UrgencyLevel,
  });

  res.json({
    valid: true,
    bookingId: generateBookingId(),
    estimate: {
      ...estimate,
      isDemoEstimate: !firestoreRules || rule.isDemo,
    },
    pricingSource: firestoreRules ? 'firestore' : 'sample_baseline',
  });
});

// ---- POST /api/repair-decision (Deterministic engine + Gemini explainable layer) ----
app.post('/api/repair-decision', aiLimiter, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const deviceCategorySlug = sanitizeText(body.deviceCategorySlug, 40) || 'default';
  const brand = sanitizeText(body.brand, 80);
  const model = sanitizeText(body.model, 120);
  const deviceAgeYears = Math.max(0, Math.min(30, Number(body.deviceAgeYears) || 0));
  const conditionRaw = String(body.condition || 'good');
  const condition: DeviceCondition = ['excellent', 'good', 'fair', 'poor'].includes(conditionRaw)
    ? (conditionRaw as DeviceCondition)
    : 'good';
  const estimatedRepairCostInr = Math.max(0, Number(body.estimatedRepairCostInr) || 0);
  const rawRepCost = body.replacementCostInr;
  const replacementCostInr =
    rawRepCost !== null && rawRepCost !== undefined && rawRepCost !== '' && Number.isFinite(Number(rawRepCost)) && Number(rawRepCost) > 0
      ? Number(rawRepCost)
      : null;
  const previousRepairsCount = Math.max(0, Math.min(50, Math.round(Number(body.previousRepairsCount) || 0)));
  const previousRepairSpendInr = Math.max(0, Number(body.previousRepairSpendInr) || 0);
  const hasRecurringFault = Boolean(body.hasRecurringFault);
  const availRaw = String(body.partAvailability || 'unknown');
  const partAvailability: PartAvailability | 'unknown' = ['in_stock', 'low_stock', 'backordered', 'out_of_stock', 'unknown'].includes(availRaw)
    ? (availRaw as PartAvailability | 'unknown')
    : 'unknown';
  const warrantyCoverageActive = Boolean(body.warrantyCoverageActive);
  const classRaw = String(body.selectedPartClassification || '');
  const selectedPartClassification = [
    'genuine_manufacturer',
    'oem_supplied',
    'aftermarket',
    'refurbished',
    'unverified',
  ].includes(classRaw)
    ? (classRaw as PartClassification)
    : '';
  const sfRaw = (body.safetyFlags && typeof body.safetyFlags === 'object' ? body.safetyFlags : {}) as Record<string, unknown>;
  const safetyFlags: SafetyFlags = {
    swollenBattery: Boolean(sfRaw.swollenBattery),
    smokeOrBurningSmell: Boolean(sfRaw.smokeOrBurningSmell),
    sparksOrElectricShock: Boolean(sfRaw.sparksOrElectricShock),
    liquidNearMains: Boolean(sfRaw.liquidNearMains),
    overheatingToTouch: Boolean(sfRaw.overheatingToTouch),
  };

  const deterministic = evaluateRepairVsReplace({
    deviceCategorySlug,
    brand,
    model,
    deviceAgeYears,
    condition,
    estimatedRepairCostInr,
    replacementCostInr,
    previousRepairsCount,
    previousRepairSpendInr,
    hasRecurringFault,
    partAvailability,
    warrantyCoverageActive,
    selectedPartClassification,
    safetyFlags,
  });

  const wantAi = Boolean(body.includeGeminiExplanation);
  if (!wantAi) {
    res.json({
      deterministic,
      gemini: null,
      geminiAvailable: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
      geminiStatus: 'skipped',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.json({
      deterministic,
      gemini: null,
      geminiAvailable: false,
      geminiStatus: 'not_configured',
      geminiError: 'Gemini explanation is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets. The deterministic comparison above is still calculated accurately.',
    });
    return;
  }

  const promptPayload = JSON.stringify({
    device: { category: deviceCategorySlug, brand, model, ageYears: deviceAgeYears, condition },
    userSuppliedInputs: {
      previousRepairsCount,
      previousRepairSpendInr,
      hasRecurringFault,
      partAvailability,
      warrantyCoverageActive,
      selectedPartClassification: selectedPartClassification || 'not selected',
    },
    deterministicCalculation: deterministic,
  });

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: [
        'You are FixIt\'s Repair-versus-Replacement decision-support explainer.',
        'STRICT RULES:',
        '1. Use ONLY the numbers inside deterministicCalculation. Never invent retail prices, repair costs, exact kg CO2 figures, or guaranteed lifespans.',
        '2. If safetyHold is true, immediately prioritize safe power-off and certified physical inspection before discussing economics.',
        '3. If replacementCostInr is null, explicitly note that savings cannot be computed until the owner enters a real replacement price.',
        '4. Clearly highlight key trade-offs, uncertainties, and next recommended action in plain, honest language.',
      ].join('\n'),
      input: `Explain this deterministic repair-vs-replacement evaluation concisely in structured JSON:\n${promptPayload}`,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string', description: 'One concise plain-English sentence.' },
            rationale: { type: 'string', description: '2-3 sentences referencing the deterministic metrics only.' },
            keyTradeoffs: {
              type: 'array',
              items: { type: 'string' },
              description: 'Up to 3 concise trade-off points.',
            },
            sustainabilityContext: {
              type: 'string',
              description: 'Careful, non-fabricated note framed strictly around approximate bands and e-waste reduction.',
            },
            nextStep: { type: 'string', description: 'Clear single recommended next action.' },
          },
          required: ['headline', 'rationale', 'keyTradeoffs', 'sustainabilityContext', 'nextStep'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        deterministic,
        gemini: null,
        geminiAvailable: true,
        geminiStatus: 'error',
        geminiError: 'Gemini returned an empty explanation response.',
      });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    res.json({
      deterministic,
      gemini: {
        headline: sanitizeText(parsed.headline, 220),
        rationale: sanitizeMultiline(parsed.rationale, 700),
        keyTradeoffs: Array.isArray(parsed.keyTradeoffs)
          ? parsed.keyTradeoffs.slice(0, 3).map((t) => sanitizeText(t, 180)).filter(Boolean)
          : [],
        sustainabilityContext: sanitizeMultiline(parsed.sustainabilityContext, 400),
        nextStep: sanitizeText(parsed.nextStep, 220),
        model: 'gemini-helium',
      },
      geminiAvailable: true,
      geminiStatus: 'ok',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();
    const isQuota = lower.includes('429') || lower.includes('resource_exhausted');
    const isAuth = lower.includes('api_key_invalid') || lower.includes('403') || lower.includes('permission_denied');
    res.status(isQuota ? 429 : isAuth ? 403 : 502).json({
      deterministic,
      gemini: null,
      geminiAvailable: true,
      geminiStatus: 'error',
      geminiError: isQuota
        ? 'Gemini quota limit reached. Please retry shortly or update your API tier in Settings > Secrets.'
        : isAuth
          ? 'Gemini API key was rejected. Please verify the key in Settings > Secrets.'
          : `Gemini explanation failed: ${message.slice(0, 180)}`,
    });
  }
});

// Return clean JSON 404 for unknown /api routes instead of HTML
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---- Vite dev middleware or static dist ----
const isProd = process.env.NODE_ENV === 'production';

async function start() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`FixIt server running on http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start FixIt server:', err);
  process.exit(1);
});
