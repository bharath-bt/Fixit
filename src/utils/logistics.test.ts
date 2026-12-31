import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HANDOVER_CODE_TTL_MS,
  HANDOVER_MAX_ATTEMPTS,
  buildDefaultLogisticsStatus,
  daysRemaining,
  generateHandoverCode,
  generatePassportId,
  generateRandomHex,
  generateVerifyCode,
  getAllowedLogisticsNext,
  getEffectiveWarrantyStatus,
  getMaintenanceRecommendations,
  hashHandoverCode,
  maskSerialNote,
  verifyHandoverCode,
} from './logistics';

test('generateHandoverCode creates 6-digit zero-padded numeric codes', () => {
  for (let i = 0; i < 20; i += 1) {
    const code = generateHandoverCode();
    assert.match(code, /^\d{6}$/);
  }
});

test('salted handover OTP verification enforces match, expiry, single-use, and lockout', async () => {
  const salt = generateRandomHex(16);
  const code = '482910';
  const hash = await hashHandoverCode(salt, 'FX-1234', 'collection', code);
  const now = 1_700_000_000_000;
  const expiresAtMs = now + HANDOVER_CODE_TTL_MS;

  const ok = await verifyHandoverCode({
    enteredCode: '482 910',
    saltHex: salt,
    expectedHash: hash,
    bookingId: 'FX-1234',
    purpose: 'collection',
    expiresAtMs,
    used: false,
    attempts: 0,
    nowMs: now + 5000,
  });
  assert.equal(ok.ok, true);

  const wrong = await verifyHandoverCode({
    enteredCode: '111111',
    saltHex: salt,
    expectedHash: hash,
    bookingId: 'FX-1234',
    purpose: 'collection',
    expiresAtMs,
    used: false,
    attempts: 0,
    nowMs: now + 5000,
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, 'mismatch');

  const wrongPurpose = await verifyHandoverCode({
    enteredCode: code,
    saltHex: salt,
    expectedHash: hash,
    bookingId: 'FX-1234',
    purpose: 'return_delivery',
    expiresAtMs,
    used: false,
    attempts: 0,
    nowMs: now + 5000,
  });
  assert.equal(wrongPurpose.ok, false);

  const expired = await verifyHandoverCode({
    enteredCode: code,
    saltHex: salt,
    expectedHash: hash,
    bookingId: 'FX-1234',
    purpose: 'collection',
    expiresAtMs,
    used: false,
    attempts: 0,
    nowMs: expiresAtMs + 1,
  });
  assert.equal(expired.reason, 'expired');

  const used = await verifyHandoverCode({
    enteredCode: code,
    saltHex: salt,
    expectedHash: hash,
    bookingId: 'FX-1234',
    purpose: 'collection',
    expiresAtMs,
    used: true,
    attempts: 0,
    nowMs: now + 1000,
  });
  assert.equal(used.reason, 'used');

  const locked = await verifyHandoverCode({
    enteredCode: code,
    saltHex: salt,
    expectedHash: hash,
    bookingId: 'FX-1234',
    purpose: 'collection',
    expiresAtMs,
    used: false,
    attempts: HANDOVER_MAX_ATTEMPTS,
    nowMs: now + 1000,
  });
  assert.equal(locked.reason, 'locked');
});

test('warranty effective status and daysRemaining compute expiry accurately', () => {
  assert.equal(getEffectiveWarrantyStatus('active', '2026-12-20', '2026-12-30'), 'expired');
  assert.equal(getEffectiveWarrantyStatus('active', '2027-01-10', '2026-12-30'), 'active');
  assert.equal(getEffectiveWarrantyStatus('claimed', '2026-12-20', '2026-12-30'), 'claimed');
  assert.equal(daysRemaining('2027-01-09', '2026-12-30'), 10);
});

test('passport ID, verify code, masked serial, and logistics paths', () => {
  assert.equal(generatePassportId('dev_170000_abcd1234'), 'PP-ABCD-1234');
  assert.match(generateVerifyCode('rec_123456'), /^FXV-[A-Z0-9]+-[A-Z0-9]{8}$/);
  assert.equal(maskSerialNote('C02ZX1234567'), '••••4567');
  assert.equal(maskSerialNote(''), 'Not recorded');

  assert.equal(buildDefaultLogisticsStatus('drop_off'), 'centre_awaiting_dropoff');
  assert.equal(buildDefaultLogisticsStatus('pickup'), 'scheduled');
  assert.deepEqual(getAllowedLogisticsNext('scheduled', 'pickup'), ['en_route_pickup', 'collected']);
  assert.deepEqual(getAllowedLogisticsNext('centre_awaiting_dropoff', 'drop_off'), ['centre_received']);

  const tips = getMaintenanceRecommendations('phone', 'Avoid fast-charging for 24h');
  assert.equal(tips[0], 'Avoid fast-charging for 24h');
  assert.ok(tips.length >= 3);
});
