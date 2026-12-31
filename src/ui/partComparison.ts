import { formatINR } from '../utils/pricing';
import {
  PART_AVAILABILITY_META,
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  computeOptionQuoteTotal,
  deriveProvenanceStatus,
  getPartComparisonHighlights,
  type PartCatalogItem,
  type QuotePartOption,
} from '../utils/parts';
import { actionBtn, badge, banner, el, emptyState, kvRow } from './dom';

export interface PartComparisonFees {
  diagnosisFee?: number;
  labourCost: number;
  pickupFee: number;
  otherCharges?: number;
  taxRatePct?: number;
}

/**
 * Renders a side-by-side comparison grid of compatible spare parts.
 * Supports read-only browsing or interactive customer selection during quote approval.
 */
export function renderPartComparisonGrid(
  parent: HTMLElement,
  options: {
    items: Array<PartCatalogItem | QuotePartOption>;
    fees?: PartComparisonFees;
    selectedId?: string;
    selectable?: boolean;
    onSelect?: (option: PartCatalogItem | QuotePartOption) => void;
    compact?: boolean;
  },
): void {
  const { items, fees, selectedId, selectable, onSelect } = options;

  if (items.length === 0) {
    emptyState(
      parent,
      'No compatible parts matched',
      'Adjust filters above or ask your technician to document a custom part option for this model.',
    );
    return;
  }

  const normalized = items.map((item) => {
    const isQuoteOpt = 'optionId' in item;
    const id = isQuoteOpt ? item.optionId : item.id;
    const unitCost = isQuoteOpt ? item.unitCost : item.priceInr;
    const qty = isQuoteOpt ? item.quantity : 1;
    const provenanceStatus = isQuoteOpt ? item.provenanceStatus : deriveProvenanceStatus(item);
    return { item, id, unitCost, qty, provenanceStatus };
  });

  const highlights = getPartComparisonHighlights(
    normalized.map((n) => ({
      id: n.id,
      priceInr: n.unitCost * n.qty,
      warrantyDays: n.item.warrantyDays,
      provenanceStatus: n.provenanceStatus,
    })),
  );

  const hasUnverified = normalized.some((n) => n.provenanceStatus === 'unverified' || n.item.qrLabelOnly);
  if (hasUnverified) {
    banner(
      parent,
      'Authenticity note: A QR sticker alone is never accepted as proof of authenticity. Compare invoice, manufacturer reference, and batch documentation before choosing.',
      'info',
    );
  }

  const grid = el('div', '', parent, 'parts-compare-grid');
  normalized.forEach(({ item, id, unitCost, qty, provenanceStatus }) => {
    const classMeta = PART_CLASSIFICATION_META[item.classification];
    const provMeta = PROVENANCE_META[provenanceStatus];
    const availMeta = PART_AVAILABILITY_META[item.availability];
    const isSelected = Boolean(selectedId && selectedId === id);

    const card = el(
      'article',
      '',
      grid,
      `box part-compare-card${isSelected ? ' part-card-selected' : ''}`,
    );

    const topBadges = el('div', '', card, 'badge-row');
    badge(topBadges, classMeta.shortLabel, classMeta.tone);
    badge(topBadges, provMeta.label, provMeta.tone);
    if (item.isDemo) badge(topBadges, 'Sample', 'neutral');

    el('h4', item.name, card, 'part-card-title');

    const callouts: string[] = [];
    if (highlights.lowestPriceId === id && normalized.length > 1) callouts.push('Lowest price');
    if (highlights.longestWarrantyId === id && normalized.length > 1) callouts.push('Longest warranty');
    if (highlights.strongestProvenanceId === id && normalized.length > 1) callouts.push('Strongest records');
    if (callouts.length > 0) {
      el('small', callouts.join(' · '), card, 'part-callout');
    }

    const priceBox = el('div', '', card, 'part-price-block');
    el('strong', formatINR(unitCost * qty), priceBox, 'part-price');
    el('small', qty > 1 ? `Part cost (×${qty})` : 'Component price', priceBox, 'muted');

    if (fees) {
      const totals = computeOptionQuoteTotal({ unitCost, quantity: qty }, fees);
      el('small', `Est. quote total incl. tax: ${formatINR(totals.totalCost)}`, priceBox, 'part-all-in');
    }

    const kv = el('div', '', card, 'part-kv-list');
    kvRow(kv, 'Availability', `${availMeta.label}${item.leadTimeDays > 0 ? ` (${item.leadTimeDays}d)` : ' (ready)'}`);
    kvRow(kv, 'Warranty', `${item.warrantyDays} days`);
    kvRow(kv, 'Manufacturer', item.manufacturer || 'Unknown');
    kvRow(kv, 'Supplier', item.supplier || 'Unlisted');
    if (item.mfrPartRef) kvRow(kv, 'Mfr ref', item.mfrPartRef);
    if (item.batchNumber) kvRow(kv, 'Batch / lot', item.batchNumber);
    if (item.supplierInvoiceRef) kvRow(kv, 'Invoice ref', item.supplierInvoiceRef);
    if (item.docSha256Hex) {
      kvRow(kv, 'Doc SHA-256', `${item.docSha256Hex.slice(0, 12)}…`);
    }

    if (item.qrLabelOnly) {
      banner(card, 'QR label only — no invoice, batch, or manufacturer record on file.', 'error');
    } else if (provenanceStatus === 'unverified') {
      el('small', 'No supporting provenance documentation recorded.', card, 'muted small-note');
    } else if (!options.compact && 'notes' in item && item.notes) {
      el('small', item.notes, card, 'muted small-note');
    }

    if (selectable && onSelect) {
      const btn = actionBtn(
        isSelected ? 'Selected option ✓' : 'Select this part',
        () => onSelect(item),
        card,
        isSelected ? 'main part-select-btn' : 'part-select-btn',
      );
      btn.setAttribute('aria-pressed', String(isSelected));
    }
  });
}
