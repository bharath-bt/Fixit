import { D } from '../data.js';
import { formatINR, DEVICE_SLUGS } from '../utils/pricing';
import {
  evaluateRepairVsReplace,
  type DeviceCondition,
  type RepairDecisionInput,
  type RepairDecisionResult,
  type SafetyFlags,
} from '../utils/decisionEngine';
import { PART_CLASSIFICATION_META, type PartAvailability, type PartClassification } from '../utils/parts';
import { evaluateRepairDecisionServer, type GeminiDecisionExplanation } from '../services/api';
import {
  actionBtn,
  badge,
  banner,
  el,
  kvRow,
  labeledInput,
  labeledSelect,
  showModal,
} from './dom';

export interface DecisionModalPrefill {
  deviceCategorySlug?: string;
  brand?: string;
  model?: string;
  deviceAgeYears?: number;
  estimatedRepairCostInr?: number;
  replacementCostInr?: number | null;
  previousRepairsCount?: number;
  previousRepairSpendInr?: number;
  warrantyCoverageActive?: boolean;
  partAvailability?: PartAvailability | 'unknown';
  selectedPartClassification?: PartClassification | '';
}

function verdictTone(verdict: RepairDecisionResult['verdict']): 'ok' | 'accent' | 'warn' | 'neutral' {
  if (verdict === 'inspect_first_safety') return 'warn';
  if (verdict === 'repair') return 'ok';
  if (verdict === 'replace') return 'warn';
  if (verdict === 'borderline') return 'accent';
  return 'neutral';
}

export function openDecisionModal(prefill: DecisionModalPrefill = {}): void {
  const titleDevice = [prefill.brand, prefill.model].filter(Boolean).join(' ') || 'your device';
  showModal(`Repair vs. Replace Intelligence · ${titleDevice}`, (body, close) => {
    el(
      'p',
      'Numerical comparisons run deterministically from the figures you provide. FixIt never fabricates retail replacement prices, diagnoses, or device-specific carbon numbers.',
      body,
      'muted small-note',
    );

    const state: RepairDecisionInput = {
      deviceCategorySlug: prefill.deviceCategorySlug || 'phone',
      brand: prefill.brand || '',
      model: prefill.model || '',
      deviceAgeYears: prefill.deviceAgeYears ?? 2,
      condition: 'good',
      estimatedRepairCostInr: Math.max(0, Math.round(prefill.estimatedRepairCostInr ?? 0)),
      replacementCostInr: prefill.replacementCostInr ?? null,
      previousRepairsCount: prefill.previousRepairsCount ?? 0,
      previousRepairSpendInr: prefill.previousRepairSpendInr ?? 0,
      hasRecurringFault: false,
      partAvailability: prefill.partAvailability ?? 'unknown',
      warrantyCoverageActive: Boolean(prefill.warrantyCoverageActive),
      selectedPartClassification: prefill.selectedPartClassification || '',
      safetyFlags: {
        swollenBattery: false,
        smokeOrBurningSmell: false,
        sparksOrElectricShock: false,
        liquidNearMains: false,
        overheatingToTouch: false,
      },
    };

    let geminiResult: GeminiDecisionExplanation | null = null;
    let geminiMessage = '';
    let geminiTone: 'info' | 'error' = 'info';
    let isLoadingAi = false;

    const split = el('div', '', body, 'decision-split');
    const leftCol = el('div', '', split, 'decision-col-inputs');
    const formGrid = el('div', '', leftCol, 'decision-form-grid');
    labeledSelect(formGrid, {
      id: 'dec-cat',
      label: 'Device category',
      value: state.deviceCategorySlug,
      options: DEVICE_SLUGS.map((slug, idx) => ({
        value: slug,
        label: ((D[idx]?.[1] as string[] | undefined)?.[0]) || slug,
      })),
      onChange: (v) => {
        state.deviceCategorySlug = v;
        renderResults();
      },
    });
    labeledInput(formGrid, {
      id: 'dec-age',
      label: 'Device age (years)',
      type: 'number',
      min: '0',
      max: '25',
      step: '0.5',
      value: String(state.deviceAgeYears),
      onInput: (v) => {
        state.deviceAgeYears = Math.max(0, Number(v) || 0);
        renderResults();
      },
    });
    labeledSelect(formGrid, {
      id: 'dec-cond',
      label: 'Overall physical condition',
      value: state.condition,
      options: [
        { value: 'excellent', label: 'Excellent' },
        { value: 'good', label: 'Good' },
        { value: 'fair', label: 'Fair (wear/scuffs)' },
        { value: 'poor', label: 'Poor (heavy wear)' },
      ],
      onChange: (v) => {
        state.condition = v as DeviceCondition;
        renderResults();
      },
    });
    labeledInput(formGrid, {
      id: 'dec-rep-cost',
      label: 'Repair cost / estimate (INR)',
      type: 'number',
      min: '0',
      value: String(state.estimatedRepairCostInr),
      onInput: (v) => {
        state.estimatedRepairCostInr = Math.max(0, Number(v) || 0);
        renderResults();
      },
    });
    labeledInput(formGrid, {
      id: 'dec-new-cost',
      label: 'Replacement cost (INR)',
      type: 'number',
      min: '0',
      placeholder: 'Real quote/price (blank if unknown)',
      value: state.replacementCostInr ? String(state.replacementCostInr) : '',
      onInput: (v) => {
        const n = Number(v);
        state.replacementCostInr = v.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
        renderResults();
      },
    });
    labeledInput(formGrid, {
      id: 'dec-prev-cnt',
      label: 'Previous repairs count',
      type: 'number',
      min: '0',
      value: String(state.previousRepairsCount),
      onInput: (v) => {
        state.previousRepairsCount = Math.max(0, Math.round(Number(v) || 0));
        renderResults();
      },
    });
    labeledInput(formGrid, {
      id: 'dec-prev-spend',
      label: 'Previous repair spend (INR)',
      type: 'number',
      min: '0',
      value: String(state.previousRepairSpendInr),
      onInput: (v) => {
        state.previousRepairSpendInr = Math.max(0, Number(v) || 0);
        renderResults();
      },
    });
    labeledSelect(formGrid, {
      id: 'dec-part-avail',
      label: 'Spare-part availability',
      value: state.partAvailability,
      options: [
        { value: 'unknown', label: 'Unknown / pending inspection' },
        { value: 'in_stock', label: 'In stock' },
        { value: 'low_stock', label: 'Low stock' },
        { value: 'backordered', label: 'Backordered' },
        { value: 'out_of_stock', label: 'Out of stock' },
      ],
      onChange: (v) => {
        state.partAvailability = v as PartAvailability | 'unknown';
        renderResults();
      },
    });
    labeledSelect(formGrid, {
      id: 'dec-part-class',
      label: 'Planned part grade',
      value: state.selectedPartClassification || '',
      options: [
        { value: '', label: 'Not decided yet' },
        ...(Object.keys(PART_CLASSIFICATION_META) as PartClassification[]).map((k) => ({
          value: k,
          label: PART_CLASSIFICATION_META[k].label,
        })),
      ],
      onChange: (v) => {
        state.selectedPartClassification = v as PartClassification | '';
        renderResults();
      },
    });

    // Context toggles
    const toggleWrap = el('div', '', leftCol, 'decision-checks');
    const makeToggle = (label: string, checked: boolean, onToggle: (val: boolean) => void) => {
      const row = el('label', '', toggleWrap, 'check-row');
      const cb = el('input', '', row);
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.onchange = () => {
        onToggle(cb.checked);
        renderResults();
      };
      el('span', label, row);
    };
    makeToggle('Recurring fault (returned after prior fix)', state.hasRecurringFault, (v) => (state.hasRecurringFault = v));
    makeToggle('Covered by active warranty', state.warrantyCoverageActive, (v) => (state.warrantyCoverageActive = v));

    // Safety hazards block
    const safetyBox = el('div', '', leftCol, 'box decision-safety-box');
    el('strong', 'Safety check — tick any that apply', safetyBox);
    const sf = state.safetyFlags as SafetyFlags;
    const sfGrid = el('div', '', safetyBox, 'decision-checks');
    const addSafety = (key: keyof SafetyFlags, label: string) => {
      const row = el('label', '', sfGrid, 'check-row');
      const cb = el('input', '', row);
      cb.type = 'checkbox';
      cb.checked = Boolean(sf[key]);
      cb.onchange = () => {
        sf[key] = cb.checked;
        renderResults();
      };
      el('span', label, row);
    };
    addSafety('swollenBattery', 'Swollen / bulging battery');
    addSafety('smokeOrBurningSmell', 'Smoke or burning odour');
    addSafety('sparksOrElectricShock', 'Sparks / electric shock risk');
    addSafety('liquidNearMains', 'Liquid exposure near mains power');
    addSafety('overheatingToTouch', 'Extreme overheating to touch');

    const resultsWrap = el('div', '', split, 'stack decision-results');

    function renderResults() {
      const res = evaluateRepairVsReplace(state);
      resultsWrap.textContent = '';

      if (res.safetyHold) {
        banner(
          resultsWrap,
          `SAFETY PRIORITY: ${res.activeSafetyFlags.join(', ')}. Power off and disconnect the device safely if possible. Do not attempt DIY charging or repairs — arrange certified professional inspection first.`,
          'error',
        );
      }

      const verdictCard = el('div', '', resultsWrap, `box decision-verdict verdict-${res.verdict}`);
      const vh = el('div', '', verdictCard, 'card-head');
      const vLeft = el('div', '', vh);
      el('small', 'DETERMINISTIC EVALUATION', vLeft, 'passport-eyebrow');
      el('h3', res.verdictLabel, vLeft, 'card-title');
      badge(vh, `Confidence: ${res.confidence}`, verdictTone(res.verdict));

      const kpi = el('div', '', verdictCard, 'kpi-row');
      const kCell = (lbl: string, val: string) => {
        const c = el('div', '', kpi, 'kpi-card');
        el('span', lbl, c, 'muted');
        el('strong', val, c);
      };
      kCell('Repair cost', formatINR(res.metrics.repairCostInr));
      kCell(
        'Replacement cost',
        res.metrics.replacementCostInr !== null ? formatINR(res.metrics.replacementCostInr) : 'Enter above',
      );
      kCell(
        'Upfront difference',
        res.metrics.upfrontSavingsInr !== null
          ? `${res.metrics.upfrontSavingsInr >= 0 ? 'Save ' : 'Costs +'}${formatINR(Math.abs(res.metrics.upfrontSavingsInr))}`
          : '—',
      );
      kCell(
        'Est. remaining life',
        `${res.metrics.estimatedRemainingLifeMinYears}–${res.metrics.estimatedRemainingLifeMaxYears} yrs`,
      );

      if (res.metrics.repairToReplacementPct !== null) {
        const g = el('div', '', verdictCard, 'kv-grid');
        kvRow(g, 'Repair / Replacement ratio', `${res.metrics.repairToReplacementPct}%`);
        kvRow(
          g,
          'Cumulative spend ratio',
          res.metrics.cumulativeToReplacementPct !== null
            ? `${res.metrics.cumulativeToReplacementPct}% (${formatINR(res.metrics.cumulativeRepairSpendInr)})`
            : '—',
        );
        if (res.metrics.costPerYearRepairInr !== null) {
          kvRow(g, 'Est. cost / remaining yr (repair)', formatINR(res.metrics.costPerYearRepairInr));
        }
        if (res.metrics.costPerYearReplaceInr !== null) {
          kvRow(g, 'Est. cost / yr (new unit)', formatINR(res.metrics.costPerYearReplaceInr));
        }
      }

      // Decision Factors
      const fBox = el('div', '', resultsWrap, 'box');
      el('strong', 'Key decision factors', fBox);
      const fList = el('ul', '', fBox, 'decision-factors');
      res.factors.forEach((f) => {
        const li = el('li', '', fList, `factor-${f.signal}`);
        el('b', f.label, li);
        el('span', ` — ${f.detail}`, li);
      });

      // Sustainability Context (explicit approximate band)
      const eco = el('div', '', resultsWrap, 'box');
      el('strong', 'Sustainability context (approximate reference range)', eco);
      el('p', res.sustainabilityNote.embodiedCarbonBandKg, eco, 'small-note');
      el('p', res.sustainabilityNote.eWasteNote, eco, 'muted small-note');
      el('small', res.sustainabilityNote.caveat, eco, 'muted');

      // Gemini Explainable Layer
      const aiBox = el('div', '', resultsWrap, 'box');
      const aiHead = el('div', '', aiBox, 'card-head');
      el('strong', 'Gemini explainable recommendation', aiHead);
      const askBtn = actionBtn(
        isLoadingAi ? 'Generating explanation…' : 'Explain with Gemini',
        async () => {
          isLoadingAi = true;
          geminiMessage = '';
          renderResults();
          try {
            const resp = await evaluateRepairDecisionServer({
              ...state,
              includeGeminiExplanation: true,
            });
            if (resp.gemini) {
              geminiResult = resp.gemini;
              geminiMessage = '';
            } else {
              geminiResult = null;
              geminiMessage =
                resp.geminiError ||
                'Gemini explanation is unavailable. Configure GEMINI_API_KEY in Settings > Secrets.';
              geminiTone = resp.geminiStatus === 'error' ? 'error' : 'info';
            }
          } catch (err) {
            geminiResult = null;
            geminiMessage = err instanceof Error ? err.message : 'Could not contact decision service.';
            geminiTone = 'error';
          } finally {
            isLoadingAi = false;
            renderResults();
          }
        },
        aiHead,
        'main',
      );
      askBtn.disabled = isLoadingAi;

      if (geminiResult) {
        el('p', geminiResult.headline, aiBox);
        el('p', geminiResult.rationale, aiBox, 'muted small-note');
        if (geminiResult.keyTradeoffs.length) {
          const ul = el('ul', '', aiBox, 'check-list');
          geminiResult.keyTradeoffs.forEach((t) => el('li', t, ul));
        }
        el('p', `Sustainability note: ${geminiResult.sustainabilityContext}`, aiBox, 'muted small-note');
        banner(aiBox, `Recommended next step: ${geminiResult.nextStep}`, 'ok');
        el('small', `Generated by ${geminiResult.model} strictly from the deterministic metrics above.`, aiBox, 'muted mono');
      } else if (geminiMessage) {
        banner(aiBox, geminiMessage, geminiTone);
      } else {
        el(
          'small',
          'Uses server-side Gemini to translate these exact deterministic figures into plain-language trade-offs without inventing prices or eco data.',
          aiBox,
          'muted',
        );
      }

      // Assumptions & Uncertainties
      const det = el('details', '', resultsWrap, 'box');
      el('summary', 'Assumptions & uncertainties', det);
      el('p', 'Assumptions:', det, 'small-note');
      const aUl = el('ul', '', det, 'check-list');
      res.assumptions.forEach((a) => el('li', a, aUl));
      el('p', 'Uncertainties:', det, 'small-note');
      const uUl = el('ul', '', det, 'check-list');
      res.uncertainties.forEach((u) => el('li', u, uUl));
    }

    renderResults();

    const bar = el('div', '', body, 'bar');
    actionBtn('Close', close, bar);
  }, { wide: true });
}
