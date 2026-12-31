import { A, D, L3 } from '../data.js';
import { DEVICE_SLUGS } from '../utils/pricing';
import { sha256HexFromBuffer } from '../utils/lifecycle';
import {
  deleteCredentialRecord,
  getOwnTechApplication,
  listCredentials,
  submitTechApplication,
  uploadCredentialRecord,
  type CredentialDocType,
  type TechnicianApplicationRecord,
  type TechnicianCredentialRecord,
  type UserProfileRecord,
} from '../services/db';
import { formatUserFacingError } from '../services/firestoreErrors';
import {
  actionBtn,
  badge,
  banner,
  el,
  emptyState,
  isSafeImageDataUrl,
  kvRow,
  labeledInput,
  labeledSelect,
  loadingState,
} from '../ui/dom';
import { formatTimestamp } from '../ui/trackingModal';

export interface TechApplyContext {
  container: HTMLElement;
  lang: number;
  userProfile: UserProfileRecord;
  onNavigate: (hash: string) => void;
}

const DOC_TYPE_LABELS: Record<CredentialDocType, string> = {
  gov_id: 'Government ID (redacted copy)',
  trade_certificate: 'Technical / trade certificate',
  shop_license: 'Workshop / business license',
  brand_auth: 'Authorized service certificate',
  other: 'Supporting credential',
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

function compressCredentialPreview(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File could not be decoded as an image.'));
      img.onload = () => {
        const maxDim = 920;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        // Step down quality until data URL fits comfortably under Firestore's 120,000-char rule cap
        let dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl.length > 95000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.45);
        }
        if (dataUrl.length > 110000) {
          const sm = document.createElement('canvas');
          sm.width = Math.round(width * 0.65);
          sm.height = Math.round(height * 0.65);
          const smCtx = sm.getContext('2d');
          if (smCtx) {
            smCtx.drawImage(canvas, 0, 0, sm.width, sm.height);
            dataUrl = sm.toDataURL('image/jpeg', 0.45);
          }
        }
        resolve(dataUrl.length <= 115000 ? dataUrl : '');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function statusBadgeTone(status: string): 'ok' | 'warn' | 'accent' | 'neutral' {
  if (status === 'approved' || status === 'verified') return 'ok';
  if (status === 'rejected' || status === 'suspended') return 'warn';
  if (status === 'under_review') return 'accent';
  return 'neutral';
}

export function renderTechnicianApply(ctx: TechApplyContext): void {
  const { container, lang, userProfile } = ctx;
  container.textContent = '';

  const head = el('div', '', container, 'page-head');
  const titleWrap = el('div', '', head);
  el('h2', 'Technician registration & verification', titleWrap);
  el(
    'p',
    'Submit your professional profile, device specializations, availability, and private credentials. Only administrator-approved technicians receive verified badges and repair assignments.',
    titleWrap,
    'muted',
  );
  const headActions = el('div', '', head, 'head-actions');
  actionBtn('Back to dashboard', () => ctx.onNavigate('dashboard'), headActions);
  if (userProfile.role === 'technician' || userProfile.role === 'admin') {
    actionBtn('Technician workspace', () => ctx.onNavigate('technician'), headActions, 'main');
  }

  const body = el('div', '', container, 'stack');
  loadingState(body, 'Loading your application status…');

  async function loadAndRender() {
    try {
      const [app, creds] = await Promise.all([
        getOwnTechApplication(userProfile.uid),
        listCredentials(userProfile.uid).catch(() => [] as TechnicianCredentialRecord[]),
      ]);
      body.textContent = '';
      renderContent(body, app, creds);
    } catch (err) {
      body.textContent = '';
      banner(body, formatUserFacingError(err), 'error');
    }
  }

  function renderContent(
    parent: HTMLElement,
    existing: TechnicianApplicationRecord | null,
    creds: TechnicianCredentialRecord[],
  ) {
    if (existing) {
      const stCard = el('div', '', parent, 'box');
      const stHead = el('div', '', stCard, 'card-head');
      el('strong', 'Current application status', stHead);
      badge(
        stHead,
        existing.verificationStatus.replace('_', ' '),
        statusBadgeTone(existing.verificationStatus),
      );
      if (existing.verificationStatus === 'approved') {
        banner(
          stCard,
          'Your profile is approved and verified. You can now manage assigned jobs and availability in the Technician workspace.',
          'ok',
        );
      } else if (existing.verificationStatus === 'under_review') {
        banner(stCard, 'An administrator is currently reviewing your profile and credentials.', 'info');
      } else if (existing.verificationStatus === 'pending') {
        banner(stCard, 'Application submitted. Upload supporting credentials below to accelerate verification.', 'info');
      } else if (existing.verificationStatus === 'rejected') {
        banner(stCard, 'Your previous submission was rejected. Review the notes below, update your details, and resubmit.', 'error');
      } else if (existing.verificationStatus === 'suspended') {
        banner(stCard, 'Your technician verification is currently suspended. Contact an administrator for assistance.', 'error');
      }
      if (existing.reviewerNotes) {
        kvRow(stCard, 'Reviewer notes', existing.reviewerNotes);
      }
      kvRow(stCard, 'Last updated', formatTimestamp(existing.updatedAt));
    }

    // Profile form
    const formCard = el('div', '', parent, 'box form-card');
    el('h3', existing ? 'Update technician profile' : 'Professional profile', formCard, 'card-title');

    let displayName = existing?.displayName || userProfile.displayName || '';
    let phone = existing?.phone || userProfile.phone || '';
    let area = existing?.area || Object.keys(A)[0] || 'Indiranagar';
    let workshopName = existing?.workshopName || '';
    let bio = existing?.bio || '';
    let experienceYears = String(existing?.experienceYears ?? 3);
    let priceMultiplier = String(existing?.priceMultiplier ?? 1.0);
    let availabilityStatus: 0 | 1 | 2 = existing?.availabilityStatus ?? 0;
    let certificationsSummary = existing?.certificationsSummary || '';
    const selectedLangs = new Set<number>(existing?.languages?.length ? existing.languages : [0]);
    const selectedSpecs = new Set<string>(existing?.specialties?.length ? existing.specialties : ['phone']);

    const gridFields = el('div', '', formCard, 'kv-grid');
    labeledInput(gridFields, {
      id: 'ta-name',
      label: 'Full name / display name',
      value: displayName,
      placeholder: 'e.g., Arjun Rao',
      onInput: (v) => (displayName = v),
    });
    labeledInput(gridFields, {
      id: 'ta-phone',
      label: 'Contact phone (private, owner & admin only)',
      value: phone,
      placeholder: '+91 98xxxxxxxx',
      onInput: (v) => (phone = v),
    });
    labeledSelect(gridFields, {
      id: 'ta-area',
      label: 'Primary service area',
      value: area,
      options: Object.keys(A).map((a) => ({ value: a, label: a })),
      onChange: (v) => (area = v),
    });
    labeledInput(gridFields, {
      id: 'ta-workshop',
      label: 'Workshop / service center name (optional)',
      value: workshopName,
      placeholder: 'e.g., Precision Micro-Repair',
      onInput: (v) => (workshopName = v),
    });
    labeledInput(gridFields, {
      id: 'ta-exp',
      label: 'Years of experience',
      type: 'number',
      min: '0',
      max: '60',
      value: experienceYears,
      onInput: (v) => (experienceYears = v),
    });
    labeledInput(gridFields, {
      id: 'ta-mult',
      label: 'Rate multiplier (0.5–3.0× baseline)',
      type: 'number',
      min: '0.5',
      max: '3.0',
      step: '0.05',
      value: priceMultiplier,
      onInput: (v) => (priceMultiplier = v),
    });
    labeledSelect(gridFields, {
      id: 'ta-avail',
      label: 'Service availability',
      value: String(availabilityStatus),
      options: [
        { value: '0', label: 'Available today' },
        { value: '1', label: 'Available tomorrow' },
        { value: '2', label: 'Currently unavailable' },
      ],
      onChange: (v) => (availabilityStatus = Number(v) as 0 | 1 | 2),
    });

    // Languages multi-select
    const langField = el('div', '', formCard, 'field');
    el('label', 'Languages spoken', langField);
    const langChips = el('div', '', langField, 'chip-grid');
    L3.forEach((lbl: string, idx: number) => {
      const btn = actionBtn(
        lbl,
        () => {
          if (selectedLangs.has(idx) && selectedLangs.size > 1) selectedLangs.delete(idx);
          else selectedLangs.add(idx);
          btn.className = selectedLangs.has(idx) ? 'on' : '';
          btn.setAttribute('aria-pressed', String(selectedLangs.has(idx)));
        },
        langChips,
        selectedLangs.has(idx) ? 'on' : '',
      );
      btn.setAttribute('aria-pressed', String(selectedLangs.has(idx)));
    });

    // Device specializations multi-select
    const specField = el('div', '', formCard, 'field');
    el('label', 'Device specializations', specField);
    const specChips = el('div', '', specField, 'chip-grid');
    DEVICE_SLUGS.forEach((slug, i) => {
      const names = D[i]?.[1] as string[] | undefined;
      const label = names?.[lang] || names?.[0] || slug;
      const btn = actionBtn(
        label,
        () => {
          if (selectedSpecs.has(slug) && selectedSpecs.size > 1) selectedSpecs.delete(slug);
          else selectedSpecs.add(slug);
          btn.className = selectedSpecs.has(slug) ? 'on' : '';
          btn.setAttribute('aria-pressed', String(selectedSpecs.has(slug)));
        },
        specChips,
        selectedSpecs.has(slug) ? 'on' : '',
      );
      btn.setAttribute('aria-pressed', String(selectedSpecs.has(slug)));
    });

    labeledInput(formCard, {
      id: 'ta-bio',
      label: 'Professional bio & repair expertise',
      type: 'textarea',
      value: bio,
      placeholder: 'Summarize board-level skills, warranty standards, diagnostic tools, and typical turnaround.',
      onInput: (v) => (bio = v),
    });
    labeledInput(formCard, {
      id: 'ta-certs',
      label: 'Certifications & authorizations summary',
      type: 'textarea',
      value: certificationsSummary,
      placeholder: 'List trade diplomas, OEM training, or workshop registrations.',
      onInput: (v) => (certificationsSummary = v),
    });

    const formMsg = el('div', '', formCard);
    const formActions = el('div', '', formCard, 'card-actions');
    const submitBtn = actionBtn(
      existing
        ? existing.verificationStatus === 'rejected'
          ? 'Resubmit application for review'
          : 'Save profile updates'
        : 'Submit technician application',
      async () => {
        formMsg.textContent = '';
        if (displayName.trim().length < 2) {
          banner(formMsg, 'Please enter your display name (at least 2 characters).', 'error');
          return;
        }
        if (phone.trim().length < 6) {
          banner(formMsg, 'Please provide a valid contact phone number.', 'error');
          return;
        }
        const expNum = Number(experienceYears);
        const multNum = Number(priceMultiplier);
        if (Number.isNaN(expNum) || expNum < 0 || expNum > 60) {
          banner(formMsg, 'Experience years must be between 0 and 60.', 'error');
          return;
        }
        if (Number.isNaN(multNum) || multNum < 0.5 || multNum > 3.0) {
          banner(formMsg, 'Rate multiplier must be between 0.5 and 3.0.', 'error');
          return;
        }
        submitBtn.disabled = true;
        try {
          await submitTechApplication(userProfile.uid, {
            displayName: displayName.trim(),
            email: userProfile.email,
            phone: phone.trim(),
            area,
            workshopName: workshopName.trim(),
            bio: bio.trim(),
            experienceYears: expNum,
            languages: Array.from(selectedLangs).sort(),
            specialties: Array.from(selectedSpecs),
            priceMultiplier: multNum,
            availabilityStatus,
            certificationsSummary: certificationsSummary.trim(),
          });
          await loadAndRender();
          banner(body, 'Application saved and queued for administrator verification.', 'ok');
        } catch (err) {
          banner(formMsg, formatUserFacingError(err), 'error');
          submitBtn.disabled = false;
        }
      },
      formActions,
      'main',
    );

    // Private Credential Upload section
    const credCard = el('div', '', parent, 'box form-card');
    el('h3', 'Private verification credentials', credCard, 'card-title');
    el(
      'p',
      'Files are hashed client-side (SHA-256) and stored in an owner-and-admin-only subcollection. Images are compressed into redacted thumbnails for manual inspection; PDFs store metadata and SHA-256 digest only. Credentials are never visible on the public directory.',
      credCard,
      'muted small-note',
    );

    if (!existing) {
      banner(credCard, 'Submit your profile above before attaching verification credentials.', 'info');
    } else {
      let docType: CredentialDocType = 'trade_certificate';
      let notes = '';
      let selectedFile: File | null = null;

      labeledSelect(credCard, {
        id: 'cred-type',
        label: 'Document type',
        value: docType,
        options: (Object.keys(DOC_TYPE_LABELS) as CredentialDocType[]).map((k) => ({
          value: k,
          label: DOC_TYPE_LABELS[k],
        })),
        onChange: (v) => (docType = v as CredentialDocType),
      });

      const fileWrap = el('div', '', credCard, 'field');
      const fileLbl = el('label', 'Select file (JPEG, PNG, WebP, or PDF · max 10 MB)', fileWrap);
      fileLbl.htmlFor = 'cred-file';
      const fileInput = el('input', '', fileWrap);
      fileInput.id = 'cred-file';
      fileInput.type = 'file';
      fileInput.accept = 'image/jpeg,image/png,image/webp,application/pdf';
      fileInput.onchange = () => {
        selectedFile = fileInput.files?.[0] ?? null;
      };

      labeledInput(credCard, {
        id: 'cred-notes',
        label: 'Document notes (optional)',
        placeholder: 'Issuing authority, certificate number (last 4 digits), or expiry date',
        onInput: (v) => (notes = v),
      });

      const credMsg = el('div', '', credCard);
      const uploadRow = el('div', '', credCard, 'card-actions');
      const uploadBtn = actionBtn(
        'Upload credential',
        async () => {
          credMsg.textContent = '';
          if (!selectedFile) {
            banner(credMsg, 'Please choose a file to upload.', 'error');
            return;
          }
          if (!ALLOWED_MIME_TYPES.includes(selectedFile.type)) {
            banner(credMsg, 'Unsupported file type. Upload JPEG, PNG, WebP, or PDF.', 'error');
            return;
          }
          if (selectedFile.size <= 0 || selectedFile.size > MAX_UPLOAD_BYTES) {
            banner(credMsg, 'File size must be between 1 byte and 10 MB.', 'error');
            return;
          }
          uploadBtn.disabled = true;
          uploadBtn.textContent = 'Hashing & saving…';
          try {
            const buf = await selectedFile.arrayBuffer();
            const sha256Hex = await sha256HexFromBuffer(buf);
            const previewDataUrl = selectedFile.type.startsWith('image/')
              ? await compressCredentialPreview(selectedFile)
              : '';
            await uploadCredentialRecord(userProfile.uid, {
              docType,
              fileName: selectedFile.name,
              mimeType: selectedFile.type,
              byteSize: selectedFile.size,
              sha256Hex,
              previewDataUrl,
              notes: notes.trim(),
            });
            await loadAndRender();
          } catch (err) {
            banner(credMsg, formatUserFacingError(err), 'error');
            uploadBtn.disabled = false;
            uploadBtn.textContent = 'Upload credential';
          }
        },
        uploadRow,
        'main',
      );
    }

    el('h3', 'Uploaded credentials', credCard);
    if (creds.length === 0) {
      emptyState(credCard, 'No credentials uploaded yet', 'Attach at least one trade certificate, ID, or workshop license to help administrators verify your profile.');
    } else {
      const cList = el('div', '', credCard, 'stack');
      creds.forEach((cr) => {
        const item = el('article', '', cList, 'box');
        const top = el('div', '', item, 'card-head');
        el('strong', `${DOC_TYPE_LABELS[cr.docType] || cr.docType} — ${cr.fileName}`, top);
        badge(top, cr.status, statusBadgeTone(cr.status));
        if (isSafeImageDataUrl(cr.previewDataUrl)) {
          const img = el('img', '', item, 'cred-preview');
          img.src = cr.previewDataUrl;
          img.alt = cr.fileName;
        }
        const meta = el('div', '', item, 'kv-grid');
        kvRow(meta, 'File size', `${(cr.byteSize / 1024).toFixed(1)} KB (${cr.mimeType})`);
        kvRow(meta, 'SHA-256 digest', `${cr.sha256Hex.slice(0, 18)}…`);
        if (cr.notes) kvRow(meta, 'Notes', cr.notes);
        if (cr.status !== 'verified') {
          const row = el('div', '', item, 'card-actions');
          actionBtn(
            'Remove',
            async () => {
              try {
                await deleteCredentialRecord(userProfile.uid, cr.id);
                await loadAndRender();
              } catch (err) {
                banner(credCard, formatUserFacingError(err), 'error');
              }
            },
            row,
            'danger-btn',
          );
        }
      });
    }
  }

  void loadAndRender();
}
