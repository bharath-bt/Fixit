import { onAuthStateChanged } from 'firebase/auth';
import { W, P, D, A, L3, R, IC, ART, AV, BR } from './data.js';
import { tr, STATUS_LABELS } from './i18n';
import { auth } from './firebase';
import {
  DEVICE_SLUGS,
  computeEstimate,
  findPricingRule,
  calculateDistanceKm,
  formatDurationRange,
  formatINR,
  SAMPLE_PRICING_RULES,
} from './utils/pricing';
import {
  appendBookingEvent,
  buildSampleTechnicians,
  createBooking,
  createDevice,
  ensureUserProfile,
  listUserDevices,
  loadPricingRulesCatalog,
  loadTechniciansCatalog,
  signInWithGoogle,
  signOutUser,
} from './services/db';
import { STATUS_META, isApprovedVerifiedTechnician } from './utils/lifecycle';
import { classifyFaultWithGemini, validateBookingServer } from './services/api';
import { formatUserFacingError } from './services/firestoreErrors';
import { actionBtn, badge, banner, el, kvRow } from './ui/dom';
import { renderCustomerDashboard } from './views/customerDashboard';
import { renderTechnicianApply } from './views/technicianApply';
import { renderTechnicianConsole } from './views/technicianConsole';
import { renderAdminConsole } from './views/adminConsole';
import { renderPassportView } from './views/passportView';
import { renderVerifyPassportView } from './views/verifyPassportView';
import { renderPartsCatalogView } from './views/partsCatalogView';
import { renderDemoWorkspace } from './views/demoWorkspace';
import { openDecisionModal } from './ui/decisionPanel';
import { buildDefaultLogisticsStatus } from './utils/logistics';

const svg = (k, par) =>
  par.insertAdjacentHTML('beforeend', `<svg class="i" viewBox="0 0 48 48" aria-hidden="true">${IC[k]}</svg>`);

let L = 0;
try {
  L = Number(localStorage.getItem('fixit-lang')) || 0;
} catch {
  L = 0;
}

let S = {
  servicePreference: 'pickup',
  urgency: 'standard',
  timeSlot: 'morning',
  saveDevice: false,
  photoAttachedName: '',
  photoSummary: '',
  photoBase64: '',
  photoMimeType: '',
  photoPreviewUrl: '',
  aiClassification: null,
};

let sort = 'near';
let only = false;
let authReady = false;
let currentUser = null;
let userProfile = null;
let techCatalog = { items: buildSampleTechnicians(), source: 'sample_fallback' };
let pricingCatalog = { items: SAMPLE_PRICING_RULES, source: 'sample_fallback' };
let savedDevices = [];
let catalogLoaded = false;

let lastConfirmedBooking = null;
let isClassifying = false;
let classifyError = '';
let isSubmitting = false;

const t = (k) => W[k][L];
const m = document.getElementById('m');
const navEl = document.getElementById('nav');
const sel = document.getElementById('lang');

function nav(p) {
  if (location.hash === `#${p}`) draw();
  else location.hash = p;
}

function keep(fn) {
  const y = window.scrollY;
  fn();
  draw();
  window.scrollTo(0, y);
}

function minDate() {
  const d = new Date();
  const x = techCatalog.items.find((v) => v.id === S.teId);
  if (x && x.availabilityStatus === 1) d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('en-CA');
}

function resetDraft(prefill = {}) {
  S = {
    servicePreference: 'pickup',
    urgency: 'standard',
    timeSlot: 'morning',
    saveDevice: false,
    photoAttachedName: '',
    photoSummary: '',
    photoBase64: '',
    photoMimeType: '',
    photoPreviewUrl: '',
    aiClassification: null,
    ...prefill,
  };
  classifyError = '';
}

function renderHeaderNav() {
  if (!navEl) return;
  navEl.textContent = '';

  const page = (location.hash.slice(1) || 'home').split('?')[0];
  const link = (text, hash) => {
    const isActive = page === hash;
    const a = el('a', text, navEl, isActive ? 'nav-on' : 'nav-link');
    a.href = `#${hash}`;
    if (isActive) a.setAttribute('aria-current', 'page');
    return a;
  };

  link(tr('navBook', L), 'book');
  link('Parts', 'parts');
  link('Demo', 'demo');
  if (currentUser && userProfile) {
    link(tr('navDash', L), 'dashboard');
    if (userProfile.role === 'technician' || userProfile.role === 'admin') {
      link(tr('navTech', L), 'technician');
    } else {
      link(tr('navApplyTech', L), 'apply-tech');
    }
    if (userProfile.role === 'admin') {
      link(tr('navAdmin', L), 'admin');
    }
    actionBtn(
      tr('signOut', L),
      async () => {
        await signOutUser();
        nav('home');
      },
      navEl,
      'nav-btn',
    );
  } else {
    link(tr('navApplyTech', L), 'apply-tech');
    link(tr('signIn', L), 'auth');
  }
}

async function ensureCatalogLoaded() {
  if (catalogLoaded) return;
  catalogLoaded = true;
  const [techs, rules] = await Promise.all([
    loadTechniciansCatalog(),
    loadPricingRulesCatalog(),
  ]);
  techCatalog = techs;
  pricingCatalog = rules;
  draw();
}

async function refreshUserDevices() {
  if (!currentUser) {
    savedDevices = [];
    return;
  }
  try {
    savedDevices = await listUserDevices(currentUser.uid);
  } catch {
    savedDevices = [];
  }
}

function getSelectedRule() {
  const deviceSlug = S.d != null ? DEVICE_SLUGS[S.d] : 'default';
  const faultSlug = S.p || 'default';
  return (
    findPricingRule(pricingCatalog.items, deviceSlug, faultSlug) ||
    SAMPLE_PRICING_RULES[SAMPLE_PRICING_RULES.length - 1]
  );
}

function getEstimateForTech(tech) {
  const rule = getSelectedRule();
  const est = computeEstimate(rule, {
    technicianMultiplier: tech ? tech.priceMultiplier : 1.0,
    servicePreference: S.servicePreference || 'pickup',
    urgency: S.urgency || 'standard',
  });
  return {
    ...est,
    isDemoEstimate: pricingCatalog.source !== 'firestore' || est.isDemoEstimate,
    ruleNotes: rule.notes,
  };
}

function distanceFromArea(areaName) {
  return calculateDistanceKm(A[areaName], A[S.a]);
}

function choices(list, key, label, parent = m) {
  const g = el('div', '', parent, 'grid');
  list.forEach((v) => {
    const b = actionBtn(
      label(v),
      () =>
        keep(() => {
          S[key] = v;
          if (key === 'd') {
            delete S.p;
            delete S.teId;
            S.aiClassification = null;
          }
        }),
      g,
      S[key] === v ? 'on' : '',
    );
    b.setAttribute('aria-pressed', String(S[key] === v));
  });
}

function stepBar(back, label, ok, next) {
  const e = el('p', '', m);
  e.id = 'err';
  e.setAttribute('role', 'alert');
  const b = el('div', '', m, 'bar');
  actionBtn(t('back'), () => nav(back), b);
  if (next) {
    actionBtn(
      label,
      () => {
        const res = ok();
        if (res === true) nav(next);
        else e.textContent = typeof res === 'string' ? res : t('need');
      },
      b,
      'main',
    );
  }
}

function renderField(type, label, key, placeholder = '', parent = m) {
  const wrap = el('div', '', parent, 'field');
  const id = `fld-${key}`;
  const lbl = el('label', label, wrap);
  lbl.htmlFor = id;
  const i = el(type === 'textarea' ? 'textarea' : 'input', '', wrap);
  i.id = id;
  if (type === 'date') {
    i.type = 'date';
    i.min = minDate();
  } else if (type !== 'textarea') {
    i.type = type;
  } else {
    i.rows = 3;
  }
  if (placeholder) i.placeholder = placeholder;
  i.value = S[key] || '';
  i.oninput = () => {
    S[key] = i.value;
  };
  return i;
}

function compressImageToJpeg(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File could not be decoded as an image.'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx2 = canvas.getContext('2d');
        ctx2.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve({
          dataUrl,
          base64: dataUrl.split(',')[1] || '',
          mimeType: 'image/jpeg',
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function renderAuthView() {
  const card = el('div', '', m, 'box form-card');
  el('h2', currentUser ? 'Your FixIt account' : 'Sign in to FixIt', card);

  if (currentUser && userProfile) {
    kvRow(card, 'Name', userProfile.displayName);
    kvRow(card, 'Email', userProfile.email);
    kvRow(card, 'Role', userProfile.role);
    kvRow(card, 'Email verified', currentUser.emailVerified ? 'Yes' : 'No');
    const actions = el('div', '', card, 'card-actions');
    actionBtn(tr('navDash', L), () => nav('dashboard'), actions, 'main');
    if (userProfile.role === 'technician' || userProfile.role === 'admin') {
      actionBtn(tr('navTech', L), () => nav('technician'), actions);
    }
    if (userProfile.role === 'admin') {
      actionBtn(tr('navAdmin', L), () => nav('admin'), actions);
    }
    actionBtn(tr('signOut', L), async () => {
      await signOutUser();
      nav('home');
    }, actions, 'danger-btn');
    return;
  }

  el(
    'p',
    'Sign in with your Google account to save devices, confirm bookings, view itemized quotations, reschedule pickups, and track repair warranties across sessions.',
    card,
    'muted',
  );
  const roleInfo = el('div', '', card, 'role-notes');
  el('p', '• Customer accounts can book repairs, save devices, and manage warranties.', roleInfo, 'muted');
  el('p', '• Technician accounts access assigned jobs and issue formal quotes.', roleInfo, 'muted');
  el('p', '• Administrator accounts configure pricing rules, technicians, and roles.', roleInfo, 'muted');

  const msg = el('div', '', card);
  const actions = el('div', '', card, 'card-actions');
  const btn = actionBtn(
    'Continue with Google',
    async () => {
      msg.textContent = '';
      btn.disabled = true;
      try {
        await signInWithGoogle();
        if (S.d != null && S.teId && S.addr && S.date) {
          nav('pickup');
        } else {
          nav('dashboard');
        }
      } catch (err) {
        banner(msg, formatUserFacingError(err), 'error');
        btn.disabled = false;
      }
    },
    actions,
    'main',
  );
  const demoNote = el('div', '', card, 'auth-demo-note');
  el('small', 'Presenting or evaluating without signing in? Try the isolated Inceptrix 3.0 Demonstration Mode.', demoNote, 'muted');
  actionBtn('Launch Demo Mode', () => nav('demo'), demoNote, 'hero-ghost');
}

function draw() {
  renderHeaderNav();
  document.documentElement.lang = ['en', 'hi', 'kn'][L];
  let p = location.hash.slice(1) || 'home';

  // Public privacy-safe QR verification route (accessible signed-out, zero owner PII)
  if (p.startsWith('verify/')) {
    m.textContent = '';
    const verifyCode = decodeURIComponent(p.slice(7));
    renderVerifyPassportView({ container: m, verifyCode, onNavigate: nav });
    return;
  }

  // Public spare-part catalogue & provenance comparison route
  if (p === 'parts' || p.startsWith('parts?')) {
    m.textContent = '';
    const qs = p.includes('?') ? new URLSearchParams(p.slice(p.indexOf('?') + 1)) : null;
    renderPartsCatalogView({
      container: m,
      initialDeviceSlug: qs?.get('device') || (S.d != null ? DEVICE_SLUGS[S.d] : 'all'),
      initialFaultSlug: qs?.get('fault') || S.p || 'all',
      onNavigate: nav,
    });
    return;
  }

  // Public isolated Demonstration Mode showcase (Inceptrix 3.0 by Team Orbyx)
  if (p === 'demo') {
    m.textContent = '';
    renderDemoWorkspace({ container: m, onNavigate: nav });
    return;
  }

  if (
    p === 'dashboard' ||
    p === 'technician' ||
    p === 'admin' ||
    p === 'apply-tech' ||
    p.startsWith('passport/')
  ) {
    m.textContent = '';
    if (!authReady) {
      el('div', 'Checking your session…', m, 'state-box');
      return;
    }
    if (!currentUser || !userProfile) {
      banner(
        m,
        p === 'apply-tech'
          ? 'Sign in with Google to register as a technician and submit verification credentials.'
          : p.startsWith('passport/')
            ? 'Please sign in to view this Digital Repair Passport.'
            : 'Please sign in to access your dashboard.',
        'info',
      );
      renderAuthView();
      return;
    }
    if (p.startsWith('passport/')) {
      renderPassportView({
        container: m,
        lang: L,
        deviceId: decodeURIComponent(p.slice(9)),
        userProfile,
        onNavigate: (hash) => nav(hash),
      });
      return;
    }
    if (p === 'dashboard') {
      renderCustomerDashboard({
        container: m,
        lang: L,
        userProfile,
        onStartBooking: (dev) => {
          if (dev) {
            resetDraft({
              d: dev.categoryIndex,
              deviceId: dev.id,
              br: dev.brand,
              model: dev.model,
            });
            nav('area');
          } else {
            resetDraft();
            nav('book');
          }
        },
        onProfileUpdated: (prof) => {
          userProfile = prof;
          L = prof.preferredLang;
          sel.value = String(L);
          draw();
        },
        onNavigate: (hash) => nav(hash),
      });
    } else if (p === 'apply-tech') {
      renderTechnicianApply({
        container: m,
        lang: L,
        userProfile,
        onNavigate: (hash) => nav(hash),
      });
    } else if (p === 'technician') {
      renderTechnicianConsole({ container: m, userProfile, onNavigate: (hash) => nav(hash) });
    } else {
      renderAdminConsole({ container: m, userProfile, onNavigate: (hash) => nav(hash) });
    }
    return;
  }

  if (p === 'auth') {
    m.textContent = '';
    renderAuthView();
    return;
  }

  // Booking wizard route guards (preserve original flow)
  if (p !== 'home' && p !== 'book' && p !== 'done') {
    if (S.d == null) p = 'book';
    else if (p !== 'brand' && (!S.br || !(S.model || '').trim())) p = 'brand';
    else if (p !== 'brand' && p !== 'area' && !S.a) p = 'area';
    else if (
      p !== 'brand' &&
      p !== 'area' &&
      p !== 'problem' &&
      (!S.p || (S.p === 'oth' && !(S.faultDesc || '').trim()))
    ) {
      p = 'problem';
    } else if (p === 'pickup' && !S.teId) {
      p = 'technicians';
    }
  }
  if (p === 'done' && !lastConfirmedBooking) {
    p = 'home';
  }

  m.textContent = '';

  const pages = ['book', 'brand', 'area', 'problem', 'technicians', 'pickup'];
  const at = pages.indexOf(p);
  if (at >= 0) {
    const s = el('div', '', m, 'steps');
    const names = [
      ['Device', 'डिवाइस', 'ಸಾಧನ'],
      ['Brand', 'ब्रांड', 'ಬ್ರ್ಯಾಂಡ್'],
      ['Area', 'इलाका', 'ಪ್ರದೇಶ'],
      ['Problem', 'समस्या', 'ಸಮಸ್ಯೆ'],
      ['Technician', 'तकनीशियन', 'ತಂತ್ರಜ್ಞ'],
      ['Pickup', 'पिकअप', 'ಪಿಕಪ್'],
    ];
    const pickedTech = techCatalog.items.find((x) => x.id === S.teId);
    const val = [
      S.d != null ? D[S.d][1][L] : '',
      S.br ? `${S.br === 'Other' ? P.oth[L] : S.br}${S.model ? ` ${S.model}` : ''}` : '',
      S.a || '',
      S.p ? P[S.p][L] : '',
      pickedTech ? pickedTech.code : '',
      S.date || '',
    ];
    names.forEach((n, i) => {
      const b = actionBtn(`${n[L]}\n${val[i] || '–'}`, () => nav(pages[i]), s, i <= at ? 'f' : '');
      b.disabled = i > at;
      if (i === at) b.setAttribute('aria-current', 'step');
    });
  }

  if (p === 'home') {
    const x = el('div', '', m, 'hero');
    const left = el('div', '', x);
    el('h1', t('hero'), left);
    el('p', t('sub'), left);
    const ctaRow = el('div', '', left, 'hero-actions');
    actionBtn(
      t('book'),
      () => {
        resetDraft();
        nav('book');
      },
      ctaRow,
      'main',
    );
    if (currentUser) {
      actionBtn(tr('navDash', L), () => nav('dashboard'), ctaRow, 'hero-ghost');
    } else {
      actionBtn(tr('signIn', L), () => nav('auth'), ctaRow, 'hero-ghost');
    }
    actionBtn('Inceptrix 3.0 Demo', () => nav('demo'), ctaRow, 'hero-ghost');
    x.insertAdjacentHTML('beforeend', ART);

    el('h3', t('dev'), m);
    const quick = el('div', '', m, 'grid');
    D.forEach((d, i) => {
      const b = actionBtn('', () => keep(() => resetDraft({ d: i })), quick, S.d === i ? 'on' : '');
      svg(`d${i}`, b);
      el('span', d[1][L], b);
    });
    if (S.d != null) {
      const bb = el('div', '', m, 'bar');
      bb.style.justifyContent = 'flex-end';
      actionBtn(`${t('next')} →`, () => nav('brand'), bb, 'main');
    }

    const g = el('div', '', m, 'grid');
    g.style.marginTop = '20px';
    [0, 1, 2, 3].forEach((i) => {
      const c = el('div', '', g, 'box');
      svg(`f${i}`, c);
      el('b', t(`f${i + 1}`), c);
    });

    el('h3', ['How FixIt works', 'FixIt कैसे काम करता है', 'FixIt ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ'][L], m);
    const how = el('div', '', m, 'how');
    ['dev', 'prob', 'tech', 'when', 'f4'].forEach((k, i) => {
      const c = el('div', '', how);
      el('b', i + 1, c);
      el('span', t(k), c);
    });

    const end = el('div', '', m, 'end');
    el(
      'h2',
      [
        'Broken things deserve better solutions.',
        'ख़राब चीज़ों को बेहतर समाधान चाहिए।',
        'ಕೆಟ್ಟ ವಸ್ತುಗಳಿಗೆ ಉತ್ತಮ ಪರಿಹಾರ ಬೇಕು.',
      ][L],
      end,
    );
    actionBtn(
      `${t('book')} →`,
      () => {
        resetDraft();
        nav('book');
      },
      end,
      'main',
    );
  } else if (p === 'book') {
    el('h2', t('dev'), m);
    if (currentUser && savedDevices.length > 0) {
      const savedCard = el('div', '', m, 'box saved-strip');
      el('b', tr('savedDevices', L), savedCard);
      const sg = el('div', '', savedCard, 'grid');
      savedDevices.forEach((dev) => {
        actionBtn(
          `${dev.brand} ${dev.model}`,
          () => {
            resetDraft({
              d: dev.categoryIndex,
              deviceId: dev.id,
              br: dev.brand,
              model: dev.model,
            });
            nav('area');
          },
          sg,
        );
      });
    }

    const g = el('div', '', m, 'grid');
    D.forEach((d, i) => {
      const b = actionBtn(
        '',
        () =>
          keep(() => {
            if (S.d !== i) {
              delete S.p;
              delete S.teId;
              delete S.br;
              delete S.model;
              delete S.deviceId;
              S.aiClassification = null;
            }
            S.d = i;
          }),
        g,
        S.d === i ? 'on' : '',
      );
      svg(`d${i}`, b);
      el('span', d[1][L], b);
    });
    stepBar('home', t('next'), () => (S.d != null ? true : t('need')), 'brand');
  } else if (p === 'brand') {
    el('h2', `${D[S.d][1][L]}: ${['Choose the brand', 'ब्रांड चुनें', 'ಬ್ರ್ಯಾಂಡ್ ಆಯ್ಕೆಮಾಡಿ'][L]}`, m);
    choices(BR[S.d].concat('Other'), 'br', (v) => (v === 'Other' ? P.oth[L] : v));
    if (S.br === 'Other') {
      renderField('text', 'Brand name', 'customBrand', 'Enter manufacturer name');
    }
    renderField('text', tr('modelLabel', L), 'model', tr('modelPlaceholder', L));
    stepBar(
      'book',
      t('next'),
      () => {
        const brandVal = S.br === 'Other' ? (S.customBrand || '').trim() : S.br;
        if (!brandVal) return 'Please select or enter a brand.';
        if (!(S.model || '').trim()) return 'Please enter the device model.';
        return true;
      },
      'area',
    );
  } else if (p === 'area') {
    el('h2', t('area'), m);
    choices(Object.keys(A), 'a', (v) => v);
    stepBar('brand', t('next'), () => (S.a ? true : t('need')), 'problem');
  } else if (p === 'problem') {
    el('h2', `${D[S.d][1][L]}: ${t('prob')}`, m);
    choices([...D[S.d][2].split(' '), 'oth'], 'p', (k) => P[k][L]);

    const intakeBox = el('div', '', m, 'box form-card');
    el('h3', 'Fault details & AI intake triage', intakeBox, 'card-title');
    renderField(
      'textarea',
      `${t('desc')} (recommended for accurate estimation)`,
      'faultDesc',
      'Describe symptoms, error messages, or what happened before the fault.',
      intakeBox,
    );

    // Optional photo upload (analyzed by Gemini, NOT stored as base64 in Firestore)
    const photoWrap = el('div', '', intakeBox, 'field');
    const photoLbl = el('label', tr('photoLabel', L), photoWrap);
    photoLbl.htmlFor = 'photo-input';
    const fileInput = el('input', '', photoWrap);
    fileInput.id = 'photo-input';
    fileInput.type = 'file';
    fileInput.accept = 'image/jpeg,image/png,image/webp';
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      classifyError = '';
      try {
        const compressed = await compressImageToJpeg(file);
        keep(() => {
          S.photoAttachedName = file.name.slice(0, 140);
          S.photoBase64 = compressed.base64;
          S.photoMimeType = compressed.mimeType;
          S.photoPreviewUrl = compressed.dataUrl;
        });
      } catch (err) {
        classifyError = formatUserFacingError(err);
        draw();
      }
    };
    el('small', 'Photos are sent to Gemini for fault triage only and are not stored in the booking database.', photoWrap, 'muted');

    if (S.photoPreviewUrl) {
      const prev = el('div', '', photoWrap, 'photo-preview');
      const img = el('img', '', prev);
      img.src = S.photoPreviewUrl;
      img.alt = S.photoAttachedName || 'Uploaded device photo';
      const meta = el('div', '', prev);
      el('small', S.photoAttachedName, meta, 'muted');
      actionBtn(
        'Remove photo',
        () =>
          keep(() => {
            S.photoAttachedName = '';
            S.photoBase64 = '';
            S.photoMimeType = '';
            S.photoPreviewUrl = '';
          }),
        meta,
      );
    }

    const aiRow = el('div', '', intakeBox, 'card-actions');
    const classifyBtn = actionBtn(
      isClassifying ? 'Analyzing with Gemini…' : tr('classifyBtn', L),
      async () => {
        classifyError = '';
        const knownFaults = D[S.d][2].split(' ').map((slug) => ({
          slug,
          label: P[slug][0],
        }));
        isClassifying = true;
        draw();
        try {
          const result = await classifyFaultWithGemini({
            deviceCategory: D[S.d][1][0],
            brand: S.br === 'Other' ? S.customBrand || 'Other' : S.br,
            model: S.model || '',
            description: S.faultDesc || '',
            knownFaults,
            imageBase64: S.photoBase64 || undefined,
            imageMimeType: S.photoMimeType || undefined,
          });
          S.aiClassification = result;
          S.photoSummary = result.photoObservation || '';
          if (result.suggestedFaultSlug && !S.p) {
            S.p = result.suggestedFaultSlug;
          }
        } catch (err) {
          classifyError = formatUserFacingError(err);
        } finally {
          isClassifying = false;
          draw();
        }
      },
      aiRow,
    );
    classifyBtn.disabled = isClassifying;

    if (classifyError) {
      banner(intakeBox, classifyError, 'error');
    }

    if (S.aiClassification) {
      const aiCard = el('div', '', intakeBox, 'ai-card');
      const head = el('div', '', aiCard, 'card-head');
      el('strong', `Gemini triage (${S.aiClassification.model})`, head);
      badge(head, `${S.aiClassification.severity} severity`, S.aiClassification.severity === 'high' ? 'warn' : 'accent');
      el('p', S.aiClassification.summary, aiCard);
      if (S.aiClassification.photoObservation) {
        el('p', `Photo note: ${S.aiClassification.photoObservation}`, aiCard, 'muted');
      }
      if (S.aiClassification.inspectionChecks?.length) {
        const ul = el('ul', '', aiCard, 'check-list');
        S.aiClassification.inspectionChecks.forEach((c) => el('li', c, ul));
      }
      const slug = S.aiClassification.suggestedFaultSlug;
      if (slug && P[slug] && slug !== S.p) {
        actionBtn(
          `Apply suggested fault: ${P[slug][L]}`,
          () => keep(() => (S.p = slug)),
          aiCard,
          'main',
        );
      }
    }

    // Service preference & urgency
    const prefBox = el('div', '', m, 'box form-card');
    el('h3', tr('servicePref', L), prefBox, 'card-title');
    const prefGrid = el('div', '', prefBox, 'seg-row');
    [
      ['pickup', tr('prefPickup', L)],
      ['drop_off', tr('prefDropoff', L)],
      ['onsite', tr('prefOnsite', L)],
    ].forEach(([val, lbl]) => {
      const b = actionBtn(lbl, () => keep(() => (S.servicePreference = val)), prefGrid, S.servicePreference === val ? 'on' : '');
      b.setAttribute('aria-pressed', String(S.servicePreference === val));
    });

    el('h3', tr('urgencyLabel', L), prefBox, 'card-title');
    const urgGrid = el('div', '', prefBox, 'seg-row');
    [
      ['standard', tr('urgStandard', L)],
      ['express', tr('urgExpress', L)],
    ].forEach(([val, lbl]) => {
      const b = actionBtn(lbl, () => keep(() => (S.urgency = val)), urgGrid, S.urgency === val ? 'on' : '');
      b.setAttribute('aria-pressed', String(S.urgency === val));
    });

    stepBar(
      'area',
      t('next'),
      () => {
        if (!S.p) return 'Please choose a problem category.';
        if (S.p === 'oth' && (S.faultDesc || '').trim().length < 5) {
          return 'Please describe your problem (at least 5 characters).';
        }
        return true;
      },
      'technicians',
    );
  } else if (p === 'technicians') {
    el('h2', t('tech'), m);

    const rule = getSelectedRule();
    banner(
      m,
      pricingCatalog.source === 'firestore' && !rule.isDemo
        ? `${tr('dbLabel', L)} (${rule.id}) — ${rule.notes}`
        : `${tr('sampleLabel', L)} (${rule.id}).`,
      pricingCatalog.source === 'firestore' && !rule.isDemo ? 'ok' : 'info',
    );

    const s = el('div', '', m, 'bar filter-bar');
    ['near', 'cheap'].forEach((k) =>
      actionBtn(t(k), () => keep(() => (sort = k)), s, sort === k ? 'on' : ''),
    );
    actionBtn(
      ['Show available only', 'केवल उपलब्ध दिखाएँ', 'ಲಭ್ಯರನ್ನು ಮಾತ್ರ ತೋರಿಸಿ'][L],
      () => keep(() => (only = !only)),
      s,
      only ? 'on' : '',
    );

    const dsBar = el('div', '', m, 'box inline-row decision-strip');
    el('small', 'Not sure whether to repair or replace, or want to compare spare-part grades?', dsBar, 'muted');
    const dsActs = el('div', '', dsBar, 'head-actions');
    actionBtn(
      'Compare compatible parts',
      () => nav(`parts?device=${encodeURIComponent(DEVICE_SLUGS[S.d])}&fault=${encodeURIComponent(S.p || 'all')}`),
      dsActs,
    );
    actionBtn(
      'Repair vs. Replace check',
      () => {
        const baseEst = getEstimateForTech(techCatalog.items[0]);
        const linkedDev = savedDevices.find((dev) => dev.id === S.deviceId);
        const ageYears = linkedDev?.purchaseYear
          ? Math.max(0, new Date().getFullYear() - linkedDev.purchaseYear)
          : 2;
        openDecisionModal({
          deviceCategorySlug: DEVICE_SLUGS[S.d],
          brand: S.br === 'Other' ? S.customBrand || '' : S.br || '',
          model: S.model || '',
          deviceAgeYears: ageYears,
          estimatedRepairCostInr: Math.round((baseEst.totalMin + baseEst.totalMax) / 2),
        });
      },
      dsActs,
    );

    const visibleTechs = techCatalog.items
      .filter((x) => !only || x.availabilityStatus < 2)
      .sort((a, b) =>
        sort === 'near'
          ? distanceFromArea(a.area) - distanceFromArea(b.area)
          : a.priceMultiplier - b.priceMultiplier,
      );

    const hasApprovedTech = techCatalog.items.some((t) => isApprovedVerifiedTechnician(t));
    if (!hasApprovedTech) {
      banner(m, tr('sampleTechNotice', L), 'info');
    }

    const g = el('div', '', m, 'grid tech-grid');
    visibleTechs.forEach((x) => {
      const c = el('article', '', g, S.teId === x.id ? 'box tech-card on-card' : 'box tech-card');
      const est = getEstimateForTech(x);
      const isVerified = isApprovedVerifiedTechnician(x);
      const badgeRow = el('div', '', c, 'badge-row');
      if (techCatalog.items.every((v) => distanceFromArea(x.area) <= distanceFromArea(v.area))) {
        el('span', ['Nearest', 'सबसे पास', 'ಅತಿ ಹತ್ತಿರ'][L], badgeRow, 'tag');
      }
      if (techCatalog.items.every((v) => x.priceMultiplier <= v.priceMultiplier)) {
        el('span', ['Lowest price', 'सबसे कम कीमत', 'ಕಡಿಮೆ ಬೆಲೆ'][L], badgeRow, 'tag');
      }
      if (isVerified) {
        badge(badgeRow, `✓ ${tr('verifiedSingle', L)}`, 'ok');
      } else if (x.isDemo) {
        badge(badgeRow, tr('unverifiedLabel', L), 'neutral');
      } else {
        badge(badgeRow, tr('pendingVerifyLabel', L), 'neutral');
      }

      el('h3', x.name, c, 'card-title');
      el(
        'b',
        isVerified ? `★ ${x.rating} · ✓ ${tr('verifiedSingle', L)}` : `★ ${x.rating} · ${x.isDemo ? 'Sample profile' : 'Unverified'}`,
        c,
      );
      const av = el('p', `● ${AV[x.availabilityStatus][L]}`, c, 'avail-line');
      av.style.color = AV[x.availabilityStatus][3];
      el('p', `${x.area}, ${distanceFromArea(x.area).toFixed(1)} ${t('km')}`, c, 'muted');
      el('p', `${t('exp')}: ${x.experienceYears} · ${t('speak')}: ${x.languages.map((i) => L3[i]).join(', ')}`, c, 'muted');

      const estBox = el('div', '', c, 'est-breakdown');
      kvRow(estBox, t('parts'), `${formatINR(est.partsMin)} – ${formatINR(est.partsMax)}`);
      kvRow(estBox, t('lab'), formatINR(est.labour));
      kvRow(estBox, tr('serviceFeeLabel', L), est.pickupFee === 0 ? '₹0 (drop-off)' : formatINR(est.pickupFee));
      if (est.urgencyFee > 0) {
        kvRow(estBox, tr('urgencyFee', L), formatINR(est.urgencyFee));
      }
      kvRow(estBox, tr('estRange', L), `${formatINR(est.totalMin)} – ${formatINR(est.totalMax)}`);
      kvRow(estBox, tr('estDuration', L), formatDurationRange(est.durationMinHours, est.durationMaxHours));
      kvRow(estBox, tr('estUncertainty', L), `±${est.uncertaintyPct}% · ${est.warrantyDays}d warranty`);

      const d = el('details', '', c);
      el('summary', t('rev'), d);
      (x.reviewIds || []).forEach((i) => {
        if (R[i]) el('p', `“${R[i][L]}”`, d);
      });

      const pickBtn = actionBtn(
        t('pick'),
        () => keep(() => (S.teId = x.id)),
        c,
        S.teId === x.id ? 'on tech-pick-btn' : 'main tech-pick-btn',
      );
      pickBtn.setAttribute('aria-pressed', String(S.teId === x.id));
      pickBtn.disabled = x.availabilityStatus === 2;
    });

    stepBar('problem', t('next'), () => (S.teId ? true : 'Please choose a technician.'), 'pickup');
  } else if (p === 'pickup') {
    el('h2', t('when'), m);
    const chosenTech = techCatalog.items.find((x) => x.id === S.teId);
    const est = getEstimateForTech(chosenTech);

    const summary = el('div', '', m, 'box');
    el('strong', `${S.br === 'Other' ? S.customBrand : S.br} ${S.model} · ${S.a}`, summary);
    el('p', `${P[S.p][L]} · ${chosenTech?.name || ''} · ${tr('estRange', L)}: ${formatINR(est.totalMin)} – ${formatINR(est.totalMax)}`, summary, 'muted');

    renderField('text', t('addr'), 'addr', 'House/Flat no., street, landmark');
    renderField('date', t('date'), 'date');

    el('h3', tr('timeSlot', L), m);
    const slotRow = el('div', '', m, 'seg-row');
    [
      ['morning', tr('slotMorning', L)],
      ['afternoon', tr('slotAfternoon', L)],
      ['evening', tr('slotEvening', L)],
    ].forEach(([val, lbl]) => {
      const b = actionBtn(lbl, () => keep(() => (S.timeSlot = val)), slotRow, S.timeSlot === val ? 'on' : '');
      b.setAttribute('aria-pressed', String(S.timeSlot === val));
    });

    if (currentUser && !S.deviceId) {
      const saveRow = el('label', '', m, 'check-row');
      const cb = el('input', '', saveRow);
      cb.type = 'checkbox';
      cb.checked = Boolean(S.saveDevice);
      cb.onchange = () => {
        S.saveDevice = cb.checked;
      };
      el('span', 'Save this device profile to my account for future repairs', saveRow);
    }

    const msgBox = el('div', '', m);

    if (!currentUser) {
      const authNote = el('div', '', m, 'box form-card');
      banner(authNote, tr('signInToSave', L), 'info');
      actionBtn(
        'Sign in with Google to confirm booking',
        async () => {
          msgBox.textContent = '';
          try {
            await signInWithGoogle();
            draw();
          } catch (err) {
            banner(msgBox, formatUserFacingError(err), 'error');
          }
        },
        authNote,
        'main',
      );
      stepBar('technicians', '', () => false, '');
      return;
    }

    const bar = el('div', '', m, 'bar');
    actionBtn(t('back'), () => nav('technicians'), bar);
    const confirmBtn = actionBtn(
      isSubmitting ? 'Validating & saving…' : t('ok'),
      async () => {
        msgBox.textContent = '';
        const brandVal = S.br === 'Other' ? (S.customBrand || '').trim() : S.br;
        isSubmitting = true;
        confirmBtn.disabled = true;
        try {
          const check = await validateBookingServer({
            deviceCategoryIndex: S.d,
            brand: brandVal,
            model: (S.model || '').trim(),
            area: S.a,
            faultSlug: S.p,
            faultDescription: (S.faultDesc || '').trim(),
            servicePreference: S.servicePreference,
            urgency: S.urgency,
            address: (S.addr || '').trim(),
            pickupDate: S.date || '',
            timeSlot: S.timeSlot,
            technicianId: chosenTech.id,
            technicianMultiplier: chosenTech.priceMultiplier,
            minDate: minDate(),
          });
          if (!check.valid) {
            const firstErr = check.errors ? Object.values(check.errors)[0] : 'Please complete all required fields.';
            banner(msgBox, firstErr, 'error');
            return;
          }

          let linkedDeviceId = S.deviceId || '';
          if (S.saveDevice && !linkedDeviceId) {
            linkedDeviceId = await createDevice(currentUser.uid, {
              categoryIndex: S.d,
              categorySlug: DEVICE_SLUGS[S.d],
              brand: brandVal,
              model: (S.model || '').trim(),
              serialNote: '',
              purchaseYear: new Date().getFullYear(),
              notes: '',
            });
          }

          const finalEst = check.estimate || est;
          const bookingPayload = {
            id: check.bookingId,
            ownerId: currentUser.uid,
            ownerName: userProfile?.displayName || currentUser.displayName || 'Customer',
            deviceId: linkedDeviceId,
            deviceCategoryIndex: S.d,
            deviceCategorySlug: DEVICE_SLUGS[S.d],
            brand: brandVal,
            model: (S.model || '').trim(),
            area: S.a,
            faultSlug: S.p,
            faultDescription: (S.faultDesc || '').trim(),
            servicePreference: S.servicePreference,
            urgency: S.urgency,
            address: (S.addr || '').trim(),
            pickupDate: S.date,
            timeSlot: S.timeSlot,
            technicianId: chosenTech.id,
            technicianUid: chosenTech.ownerUid || '',
            technicianName: chosenTech.name,
            photoAttachedName: S.photoAttachedName || '',
            photoSummary: S.photoSummary || '',
            aiClassification: S.aiClassification
              ? {
                  suggestedFaultSlug: S.aiClassification.suggestedFaultSlug,
                  confidence: S.aiClassification.confidence,
                  severity: S.aiClassification.severity,
                  summary: S.aiClassification.summary,
                  model: S.aiClassification.model,
                  usedGemini: Boolean(S.aiClassification.usedGemini),
                }
              : {},
            estimate: {
              partsMin: finalEst.partsMin,
              partsMax: finalEst.partsMax,
              labour: finalEst.labour,
              pickupFee: finalEst.pickupFee,
              urgencyFee: finalEst.urgencyFee,
              totalMin: finalEst.totalMin,
              totalMax: finalEst.totalMax,
              durationMinHours: finalEst.durationMinHours,
              durationMaxHours: finalEst.durationMaxHours,
              uncertaintyPct: finalEst.uncertaintyPct,
              ruleId: finalEst.ruleId,
              isDemoEstimate: Boolean(finalEst.isDemoEstimate),
            },
            status: 'pending',
            statusNote: 'Booking created online',
            logisticsStatus: buildDefaultLogisticsStatus(S.servicePreference),
            rescheduleCount: 0,
            isDemo: Boolean(chosenTech.isDemo || finalEst.isDemoEstimate),
          };

          await createBooking(bookingPayload);
          try {
            await appendBookingEvent(
              bookingPayload.id,
              {
                uid: currentUser.uid,
                role: userProfile?.role || 'customer',
                displayName: userProfile?.displayName || currentUser.displayName || 'Customer',
              },
              'created',
              '',
              'pending',
              `Repair booking created for ${bookingPayload.brand} ${bookingPayload.model} (${bookingPayload.pickupDate}, ${bookingPayload.timeSlot}).`,
            );
          } catch (evErr) {
            console.warn('Initial timeline event skipped:', evErr);
          }
          lastConfirmedBooking = bookingPayload;
          await refreshUserDevices();
          nav('done');
        } catch (err) {
          banner(msgBox, formatUserFacingError(err), 'error');
        } finally {
          isSubmitting = false;
          confirmBtn.disabled = false;
        }
      },
      bar,
      'main',
    );
    confirmBtn.disabled = isSubmitting;
  } else if (p === 'done') {
    const b = lastConfirmedBooking;
    const c = el('div', '', m, 'box form-card');
    svg('ok', c);
    el('h2', 'Booking confirmed', c);
    el('p', `Unique booking ID: ${b.id}`, c, 'mono');
    const details = el('div', '', c, 'kv-grid');
    kvRow(details, 'Device', `${b.brand} ${b.model}`);
    kvRow(details, 'Fault', b.faultSlug === 'oth' ? b.faultDescription : P[b.faultSlug]?.[L] || b.faultSlug);
    kvRow(details, 'Technician', b.technicianName);
    kvRow(details, 'Schedule', `${b.pickupDate} (${b.timeSlot})`);
    kvRow(details, 'Address', `${b.address}, ${b.area}`);
    kvRow(details, 'Estimate range', `${formatINR(b.estimate.totalMin)} – ${formatINR(b.estimate.totalMax)}`);
    kvRow(details, 'Status', STATUS_META[b.status]?.label || STATUS_LABELS[b.status] || b.status);
    if (b.isDemo) {
      banner(c, 'Note: This booking uses sample catalog/baseline pricing data pending technician inspection.', 'info');
    }
    const actions = el('div', '', c, 'card-actions');
    actionBtn('View in dashboard', () => {
      resetDraft();
      nav('dashboard');
    }, actions, 'main');
    actionBtn(t('home'), () => {
      resetDraft();
      nav('home');
    }, actions);
  }

  const foot = el('p', tr('footerNote', L), m);
  foot.style.cssText = 'margin-top:28px;font-size:13px';
}

sel.value = String(L);
sel.onchange = () => {
  L = Number(sel.value);
  try {
    localStorage.setItem('fixit-lang', String(L));
  } catch {
    // ignore storage errors
  }
  keep(() => {});
};

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (user) {
    try {
      userProfile = await ensureUserProfile(user, L);
      await refreshUserDevices();
    } catch (err) {
      console.error('Profile sync error:', err);
      userProfile = null;
    }
  } else {
    userProfile = null;
    savedDevices = [];
  }
  authReady = true;
  draw();
});

window.addEventListener('hashchange', () => {
  draw();
  window.scrollTo(0, 0);
  m.classList.remove('in');
  void m.offsetWidth;
  m.classList.add('in');
});

void ensureCatalogLoaded();
draw();
