import { D } from '../data.js';
import { DEVICE_SLUGS } from '../utils/pricing';
import {
  PART_CLASSIFICATIONS,
  PART_CLASSIFICATION_META,
  PROVENANCE_META,
  PROVENANCE_STATUSES,
  filterCompatibleParts,
  type PartCatalogItem,
  type PartClassification,
  type ProvenanceStatus,
} from '../utils/parts';
import { loadSparePartsCatalog } from '../services/db';
import { actionBtn, badge, banner, el, labeledInput, labeledSelect, loadingState } from '../ui/dom';
import { renderPartComparisonGrid } from '../ui/partComparison';
import { openDecisionModal } from '../ui/decisionPanel';

export function renderPartsCatalogView(ctx: {
  container: HTMLElement;
  initialDeviceSlug?: string;
  initialFaultSlug?: string;
  onNavigate: (hash: string) => void;
}): void {
  const { container } = ctx;
  container.textContent = '';

  const head = el('div', '', container, 'page-head');
  const titleWrap = el('div', '', head);
  el('h2', 'Spare-part catalogue & provenance', titleWrap);
  el(
    'p',
    'Compare genuine manufacturer, OEM-supplied, aftermarket, refurbished, and unverified components side by side before approving a repair.',
    titleWrap,
    'muted',
  );
  const headActs = el('div', '', head, 'head-actions');
  actionBtn('Repair vs. Replace check', () => openDecisionModal({ deviceCategorySlug: ctx.initialDeviceSlug || 'phone' }), headActs, 'main');
  actionBtn('Book a repair', () => ctx.onNavigate('book'), headActs);

  const sourceBanner = el('div', '', container);
  const filterCard = el('div', '', container, 'box form-card');
  const filterGrid = el('div', '', filterCard, 'parts-filter-grid');

  let deviceSlug = ctx.initialDeviceSlug || 'all';
  let faultSlug = ctx.initialFaultSlug || 'all';
  let classification: PartClassification | 'all' = 'all';
  let provenance: ProvenanceStatus | 'all' = 'all';
  let modelQuery = '';
  let allParts: PartCatalogItem[] = [];

  const listWrap = el('div', '', container, 'tab-panel');
  loadingState(listWrap, 'Loading spare-part catalogue…');

  const drawResults = () => {
    listWrap.textContent = '';
    const matched = filterCompatibleParts(allParts, {
      deviceSlug,
      faultSlug,
      modelQuery,
      classification,
      provenance,
    });
    const summaryRow = el('div', '', listWrap, 'section-head');
    el('strong', `${matched.length} compatible option${matched.length === 1 ? '' : 's'} shown`, summaryRow);
    const legend = el('div', '', summaryRow, 'badge-row');
    badge(legend, 'Verified = admin attested + docs', 'ok');
    badge(legend, 'Documented = refs/invoice on file', 'accent');
    badge(legend, 'QR alone ≠ proof', 'warn');

    renderPartComparisonGrid(listWrap, { items: matched });
  };

  labeledSelect(filterGrid, {
    id: 'cat-dev',
    label: 'Device category',
    value: deviceSlug,
    options: [
      { value: 'all', label: 'All devices' },
      ...DEVICE_SLUGS.map((slug, idx) => ({
        value: slug,
        label: ((D[idx]?.[1] as string[] | undefined)?.[0]) || slug,
      })),
    ],
    onChange: (v) => {
      deviceSlug = v;
      drawResults();
    },
  });
  labeledSelect(filterGrid, {
    id: 'cat-fault',
    label: 'Fault / component type',
    value: faultSlug,
    options: [
      { value: 'all', label: 'All components' },
      { value: 'scr', label: 'Display / screen' },
      { value: 'bat', label: 'Battery' },
      { value: 'chg', label: 'Charging port' },
      { value: 'kbd', label: 'Keyboard' },
      { value: 'mtr', label: 'Motor / pump' },
      { value: 'oth', label: 'Other' },
    ],
    onChange: (v) => {
      faultSlug = v;
      drawResults();
    },
  });
  labeledSelect(filterGrid, {
    id: 'cat-class',
    label: 'Classification',
    value: classification,
    options: [
      { value: 'all', label: 'All classifications' },
      ...PART_CLASSIFICATIONS.map((c) => ({ value: c, label: PART_CLASSIFICATION_META[c].label })),
    ],
    onChange: (v) => {
      classification = v as PartClassification | 'all';
      drawResults();
    },
  });
  labeledSelect(filterGrid, {
    id: 'cat-prov',
    label: 'Provenance tier',
    value: provenance,
    options: [
      { value: 'all', label: 'All provenance tiers' },
      ...PROVENANCE_STATUSES.map((p) => ({ value: p, label: PROVENANCE_META[p].label })),
    ],
    onChange: (v) => {
      provenance = v as ProvenanceStatus | 'all';
      drawResults();
    },
  });
  labeledInput(filterGrid, {
    id: 'cat-query',
    label: 'Model / supplier / keyword',
    placeholder: 'e.g. Galaxy S24, Inspiron, OEM…',
    onInput: (v) => {
      modelQuery = v;
      drawResults();
    },
  });

  void loadSparePartsCatalog().then((res) => {
    allParts = res.items;
    sourceBanner.textContent = '';
    if (res.source === 'firestore') {
      banner(
        sourceBanner,
        'Live spare-part catalogue loaded from Firestore. Sample entries remain explicitly badged "Sample".',
        'ok',
      );
    } else {
      banner(
        sourceBanner,
        'Showing sample demonstration catalogue entries (baseline pricing for comparison only, not live supplier inventory). Admins can seed/manage live entries in the Admin console.',
        'info',
      );
    }
    drawResults();
  });
}
