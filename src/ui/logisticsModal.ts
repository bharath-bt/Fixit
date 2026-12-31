import {
  COMMON_ACCESSORIES,
  CUSTODY_STAGE_LABELS,
  LOGISTICS_META,
  buildDefaultLogisticsStatus,
  getAllowedLogisticsNext,
  type CustodyStage,
  type HandoverPurpose,
  type LogisticsStatus,
} from '../utils/logistics';
import {
  acknowledgeCustodyEntry,
  createCustodyEntry,
  getHandoverOwnerCode,
  issueHandoverCode,
  listCustodyEntries,
  listHandoverCodes,
  updateBookingLogistics,
  verifyAndConsumeHandoverCode,
  type BookingRecord,
  type CustodyEntryRecord,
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
  showModal,
} from './dom';
import { formatTimestamp } from './trackingModal';

function compressCustodyPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File could not be decoded as an image.'));
      img.onload = () => {
        const maxDim = 820;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const s = maxDim / Math.max(width, height);
          width = Math.round(width * s);
          height = Math.round(height * s);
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
        let url = canvas.toDataURL('image/jpeg', 0.65);
        if (url.length > 95000) url = canvas.toDataURL('image/jpeg', 0.42);
        resolve(url.length <= 115000 ? url : '');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function formatExpiry(ms: number): string {
  const diffMin = Math.round((ms - Date.now()) / 60000);
  if (diffMin <= 0) return 'Expired';
  return `Expires in ${diffMin} min (${new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })})`;
}

export function openLogisticsModal(
  booking: BookingRecord,
  viewer: UserProfileRecord,
  onUpdated?: () => Promise<void>,
): void {
  const isOwner = viewer.uid === booking.ownerId;
  const isTechOrAdmin = viewer.role === 'technician' || viewer.role === 'admin';

  showModal(`Logistics & chain of custody · ${booking.id}`, (body, close) => {
    const currentLogistics: LogisticsStatus =
      booking.logisticsStatus || buildDefaultLogisticsStatus(booking.servicePreference);
    const meta = LOGISTICS_META[currentLogistics];

    const top = el('div', '', body, 'card-head');
    el('strong', `${booking.brand} ${booking.model} · ${booking.servicePreference.replace('_', ' ')}`, top);
    badge(top, meta.label, meta.tone);

    banner(
      body,
      'Checkpoint-based manual tracking. Live GPS tracking is intentionally not simulated until a real location carrier is connected.',
      'info',
    );

    const summary = el('div', '', body, 'kv-grid');
    kvRow(summary, 'Schedule', `${booking.pickupDate} (${booking.timeSlot})`);
    kvRow(summary, 'Location', `${booking.address}, ${booking.area}`);
    kvRow(summary, 'Handler / tech', booking.logisticsAssigneeName || booking.technicianName);
    if (booking.rescheduleCount) kvRow(summary, 'Reschedules', String(booking.rescheduleCount));
    if (booking.logisticsNotes) kvRow(summary, 'Latest checkpoint note', booking.logisticsNotes);

    const dynamicBox = el('div', '', body, 'stack');
    loadingState(dynamicBox, 'Loading chain of custody and handover codes…');

    async function refresh() {
      dynamicBox.textContent = '';
      try {
        const [entries, codes] = await Promise.all([
          listCustodyEntries(booking.id),
          listHandoverCodes(booking.id),
        ]);

        // --- SECTION 1: One-Time Handover Codes ---
        const otpCard = el('section', '', dynamicBox, 'box');
        el('h3', 'Expiring one-time handover code', otpCard, 'card-title');
        el(
          'p',
          'Protects physical handovers with a salted, single-use 6-digit code valid for 15 minutes (max 5 attempts).',
          otpCard,
          'muted small-note',
        );

        const activeCollection = codes.find((c) => c.purpose === 'collection' && !c.used && c.expiresAtMs > Date.now());
        const activeReturn = codes.find((c) => c.purpose === 'return_delivery' && !c.used && c.expiresAtMs > Date.now());

        if (isOwner) {
          const showOwnerCode = async (label: string, rec: typeof activeCollection) => {
            if (!rec) return;
            const secret = await getHandoverOwnerCode(booking.id, rec.id);
            const box = el('div', '', otpCard, 'otp-display');
            el('small', `${label} · ${formatExpiry(rec.expiresAtMs)}`, box, 'muted');
            el('strong', secret ? `${secret.slice(0, 3)} ${secret.slice(3)}` : 'Active (generated in another session)', box, 'otp-digits');
            el('small', `Attempts used: ${rec.attempts}/5 · Share verbally at handover`, box, 'muted');
          };
          await showOwnerCode('Collection code', activeCollection);
          await showOwnerCode('Return delivery code', activeReturn);

          const btnRow = el('div', '', otpCard, 'card-actions');
          const msg = el('div', '', otpCard);
          const gen = (purpose: HandoverPurpose, label: string) =>
            actionBtn(
              label,
              async () => {
                msg.textContent = '';
                try {
                  await issueHandoverCode(booking.id, purpose, viewer.uid);
                  await refresh();
                } catch (err) {
                  banner(msg, formatUserFacingError(err), 'error');
                }
              },
              btnRow,
              purpose === 'collection' && !activeCollection ? 'main' : '',
            );
          gen('collection', activeCollection ? 'Regenerate collection code' : 'Generate collection code');
          gen('return_delivery', activeReturn ? 'Regenerate return code' : 'Generate return code');
        } else {
          const statusRow = el('div', '', otpCard, 'kv-grid');
          kvRow(
            statusRow,
            'Collection code',
            activeCollection ? `Active · ${formatExpiry(activeCollection.expiresAtMs)}` : 'Not active / expired',
          );
          kvRow(
            statusRow,
            'Return delivery code',
            activeReturn ? `Active · ${formatExpiry(activeReturn.expiresAtMs)}` : 'Not active / expired',
          );
        }

        // --- SECTION 2: Technician/Admin Logistics Step + Custody Form ---
        if (isTechOrAdmin && booking.status !== 'completed' && booking.status !== 'cancelled') {
          const allowedNext = getAllowedLogisticsNext(currentLogistics, booking.servicePreference);
          if (allowedNext.length > 0) {
            const logCard = el('section', '', dynamicBox, 'box');
            el('h3', 'Update logistics checkpoint', logCard, 'card-title');
            let assignee = booking.logisticsAssigneeName || viewer.displayName;
            let note = '';
            labeledInput(logCard, {
              id: 'log-assignee',
              label: 'Assigned handler / courier name',
              value: assignee,
              onInput: (v) => (assignee = v),
            });
            labeledInput(logCard, {
              id: 'log-note',
              label: 'Checkpoint note (manual update)',
              placeholder: 'e.g., Dispatched from Indiranagar desk, arriving in slot window.',
              onInput: (v) => (note = v),
            });
            const row = el('div', '', logCard, 'card-actions');
            const msg = el('div', '', logCard);
            allowedNext.forEach((st) => {
              actionBtn(
                `Set: ${LOGISTICS_META[st].label}`,
                async () => {
                  try {
                    await updateBookingLogistics(booking, st, viewer, {
                      assigneeName: assignee.trim(),
                      notes: note.trim(),
                    });
                    booking.logisticsStatus = st;
                    booking.logisticsAssigneeName = assignee.trim();
                    booking.logisticsNotes = note.trim();
                    if (onUpdated) await onUpdated();
                    await refresh();
                  } catch (err) {
                    banner(msg, formatUserFacingError(err), 'error');
                  }
                },
                row,
                'main',
              );
            });
          }

          // Log new custody handover entry
          const formCard = el('section', '', dynamicBox, 'box');
          el('h3', 'Record chain-of-custody handover', formCard, 'card-title');
          let stage: CustodyStage =
            booking.servicePreference === 'drop_off'
              ? 'centre_dropoff'
              : currentLogistics === 'out_for_delivery' || booking.status === 'ready_delivery'
                ? 'return_delivery'
                : 'pickup_collection';
          let conditionNotes = '';
          let locationNote = booking.servicePreference === 'drop_off' ? 'FixIt service centre desk' : `Doorstep — ${booking.area}`;
          let enteredOtp = '';
          let photoDataUrl = '';
          let photoName = '';
          const accessories = new Set<string>();

          const stageNeedsOtp = (s: CustodyStage) =>
            s === 'pickup_collection' || s === 'return_delivery' || s === 'centre_pickup';
          let otpLabelEl: HTMLLabelElement | null = null;
          const otpPromptText = (s: CustodyStage) =>
            stageNeedsOtp(s)
              ? 'Customer 6-digit handover code (required to verify collection/return)'
              : 'Handover code (optional for internal checkpoints)';

          labeledSelect(formCard, {
            id: 'cus-stage',
            label: 'Custody stage',
            value: stage,
            options: (Object.keys(CUSTODY_STAGE_LABELS) as CustodyStage[]).map((k) => ({
              value: k,
              label: CUSTODY_STAGE_LABELS[k],
            })),
            onChange: (v) => {
              stage = v as CustodyStage;
              if (otpLabelEl) otpLabelEl.textContent = otpPromptText(stage);
            },
          });
          labeledInput(formCard, {
            id: 'cus-loc',
            label: 'Manual checkpoint / location note',
            value: locationNote,
            onInput: (v) => (locationNote = v),
          });
          labeledInput(formCard, {
            id: 'cus-cond',
            label: 'Device condition (scratches, screen cracks, power state)',
            type: 'textarea',
            placeholder: 'e.g., Minor bezel scuff on top-left corner, powers on, display cracked.',
            onInput: (v) => (conditionNotes = v),
          });

          const accField = el('div', '', formCard, 'field');
          el('label', 'Accessories handed over', accField);
          const accChips = el('div', '', accField, 'chip-grid');
          COMMON_ACCESSORIES.forEach((acc) => {
            const b = actionBtn(
              acc,
              () => {
                if (accessories.has(acc)) accessories.delete(acc);
                else accessories.add(acc);
                b.className = accessories.has(acc) ? 'on' : '';
              },
              accChips,
            );
          });

          const photoWrap = el('div', '', formCard, 'field');
          el('label', 'Optional handover photo (compressed preview, max 95 KB stored)', photoWrap);
          const fi = el('input', '', photoWrap);
          fi.type = 'file';
          fi.accept = 'image/jpeg,image/png,image/webp';
          fi.onchange = async () => {
            const f = fi.files?.[0];
            if (!f) return;
            photoDataUrl = await compressCustodyPhoto(f);
            photoName = f.name;
          };

          const otpInputEl = labeledInput(formCard, {
            id: 'cus-otp',
            label: otpPromptText(stage),
            placeholder: '6 digits',
            onInput: (v) => (enteredOtp = v),
          });
          otpLabelEl = otpInputEl.previousElementSibling as HTMLLabelElement | null;

          const msg = el('div', '', formCard);
          const actions = el('div', '', formCard, 'card-actions');
          const saveBtn = actionBtn(
            'Verify & log custody record',
            async () => {
              msg.textContent = '';
              if (conditionNotes.trim().length < 5) {
                banner(msg, 'Please record device condition notes (at least 5 characters).', 'error');
                return;
              }
              saveBtn.disabled = true;
              let otpVerified = false;
              try {
                if (enteredOtp.trim().length > 0 || (stageNeedsOtp(stage) && (activeCollection || activeReturn))) {
                  const purpose: HandoverPurpose =
                    stage === 'return_delivery' || stage === 'centre_pickup' ? 'return_delivery' : 'collection';
                  const res = await verifyAndConsumeHandoverCode(booking.id, purpose, enteredOtp);
                  if (!res.ok) {
                    banner(msg, res.message, 'error');
                    saveBtn.disabled = false;
                    return;
                  }
                  otpVerified = true;
                }
                await createCustodyEntry(booking, viewer, {
                  stage,
                  conditionNotes: conditionNotes.trim(),
                  accessories: Array.from(accessories),
                  photoPreviewDataUrl: photoDataUrl,
                  photoFileName: photoName,
                  locationNote: locationNote.trim(),
                  otpVerified,
                });
                if (onUpdated) await onUpdated();
                await refresh();
              } catch (err) {
                banner(msg, formatUserFacingError(err), 'error');
                saveBtn.disabled = false;
              }
            },
            actions,
            'main',
          );
        }

        // --- SECTION 3: Digital Chain of Custody Log ---
        const logWrap = el('section', '', dynamicBox);
        el('h3', 'Digital chain of custody', logWrap);
        if (entries.length === 0) {
          emptyState(
            logWrap,
            'No custody handovers logged yet',
            'When the device is collected, checked in, or returned, condition notes, accessories, photos, and handover confirmations appear here.',
          );
        } else {
          const ol = el('ol', '', logWrap, 'timeline-list');
          entries.forEach((entry: CustodyEntryRecord) => {
            const li = el('li', '', ol, 'timeline-item');
            const head = el('div', '', li, 'card-head');
            el('strong', CUSTODY_STAGE_LABELS[entry.stage] || entry.stage, head);
            const badges = el('div', '', head, 'badge-row');
            if (entry.otpVerified) badge(badges, 'OTP verified', 'ok');
            badge(
              badges,
              entry.customerAcknowledged ? 'Acknowledged' : 'Pending acknowledgement',
              entry.customerAcknowledged ? 'ok' : 'neutral',
            );
            el('p', entry.conditionNotes, li);
            if (entry.accessories?.length) {
              el('small', `Accessories: ${entry.accessories.join(', ')}`, li, 'muted');
            }
            if (isSafeImageDataUrl(entry.photoPreviewDataUrl)) {
              const img = el('img', '', li, 'cred-preview');
              img.src = entry.photoPreviewDataUrl;
              img.alt = entry.photoFileName || 'Custody photo';
            }
            const foot = el('div', '', li, 'inline-row');
            el(
              'small',
              `${entry.locationNote} · ${entry.actorName} (${entry.actorRole}) · ${formatTimestamp(entry.createdAt)}`,
              foot,
              'muted mono',
            );
            if (isOwner && !entry.customerAcknowledged) {
              const ackBtn = actionBtn(
                'Acknowledge handover',
                async () => {
                  ackBtn.disabled = true;
                  try {
                    await acknowledgeCustodyEntry(booking.id, entry.id);
                    await refresh();
                  } catch (err) {
                    ackBtn.disabled = false;
                    banner(logWrap, formatUserFacingError(err), 'error');
                  }
                },
                foot,
                'main',
              );
            }
          });
        }
      } catch (err) {
        dynamicBox.textContent = '';
        banner(dynamicBox, formatUserFacingError(err), 'error');
      }
    }

    void refresh();
    const bar = el('div', '', body, 'bar');
    actionBtn('Close', close, bar);
  });
}
