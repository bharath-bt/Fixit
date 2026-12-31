import { REPAIR_STATUSES, type RepairStatus } from './lifecycle.ts';

export const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const BOOKING_STATUSES = REPAIR_STATUSES;

export type BookingStatus = RepairStatus;

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function isValidDateStr(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === value;
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHAR_RE, '').trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

export function sanitizeMultiline(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHAR_RE, '').trim().slice(0, maxLen);
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateBookingDraft(input: {
  deviceCategoryIndex?: unknown;
  brand?: unknown;
  model?: unknown;
  area?: unknown;
  faultSlug?: unknown;
  faultDescription?: unknown;
  servicePreference?: unknown;
  urgency?: unknown;
  address?: unknown;
  pickupDate?: unknown;
  timeSlot?: unknown;
  technicianId?: unknown;
  minDate?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};

  if (
    typeof input.deviceCategoryIndex !== 'number' ||
    !Number.isInteger(input.deviceCategoryIndex) ||
    input.deviceCategoryIndex < 0 ||
    input.deviceCategoryIndex > 7
  ) {
    errors.deviceCategoryIndex = 'Please choose a valid device category.';
  }

  const brand = sanitizeText(input.brand, 80);
  if (!brand) errors.brand = 'Please select or enter the device brand.';

  const model = sanitizeText(input.model, 120);
  if (!model) errors.model = 'Please enter the device model.';

  const area = sanitizeText(input.area, 60);
  if (!area) errors.area = 'Please choose your service area.';

  const faultSlug = sanitizeText(input.faultSlug, 40);
  if (!faultSlug) errors.faultSlug = 'Please select the problem type.';

  const faultDescription = sanitizeMultiline(input.faultDescription, 1000);
  if (faultSlug === 'oth' && faultDescription.length < 5) {
    errors.faultDescription = 'Please describe the problem (at least 5 characters).';
  }

  if (!['pickup', 'drop_off', 'onsite'].includes(String(input.servicePreference))) {
    errors.servicePreference = 'Please choose a valid service preference.';
  }

  if (!['standard', 'express'].includes(String(input.urgency))) {
    errors.urgency = 'Please choose standard or express service.';
  }

  const address = sanitizeMultiline(input.address, 300);
  if (address.length < 5) {
    errors.address = 'Please enter a pickup or service address (at least 5 characters).';
  }

  if (!isValidDateStr(input.pickupDate)) {
    errors.pickupDate = 'Please select a valid pickup date.';
  } else if (input.minDate && isValidDateStr(input.minDate) && input.pickupDate < input.minDate) {
    errors.pickupDate = `Pickup date must be on or after ${input.minDate}.`;
  }

  if (!['morning', 'afternoon', 'evening'].includes(String(input.timeSlot))) {
    errors.timeSlot = 'Please select a time slot.';
  }

  if (!isValidId(input.technicianId)) {
    errors.technicianId = 'Please choose a technician.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateDeviceInput(input: {
  categoryIndex?: unknown;
  brand?: unknown;
  model?: unknown;
  serialNote?: unknown;
  purchaseYear?: unknown;
  notes?: unknown;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (
    typeof input.categoryIndex !== 'number' ||
    !Number.isInteger(input.categoryIndex) ||
    input.categoryIndex < 0 ||
    input.categoryIndex > 7
  ) {
    errors.categoryIndex = 'Select a valid device category.';
  }
  if (!sanitizeText(input.brand, 80)) errors.brand = 'Brand is required.';
  if (!sanitizeText(input.model, 120)) errors.model = 'Model is required.';
  const year = Number(input.purchaseYear);
  if (!Number.isInteger(year) || year < 1990 || year > 2035) {
    errors.purchaseYear = 'Enter a purchase year between 1990 and 2035.';
  }
  if (typeof input.serialNote === 'string' && input.serialNote.length > 80) {
    errors.serialNote = 'Serial note must be under 80 characters.';
  }
  if (typeof input.notes === 'string' && input.notes.length > 400) {
    errors.notes = 'Notes must be under 400 characters.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateQuotationInput(input: {
  partsCost?: unknown;
  labourCost?: unknown;
  pickupFee?: unknown;
  taxAmount?: unknown;
  warrantyDays?: unknown;
}): ValidationResult {
  const errors: Record<string, string> = {};
  const parts = Number(input.partsCost);
  const labour = Number(input.labourCost);
  const pickup = Number(input.pickupFee);
  const tax = Number(input.taxAmount);
  const warranty = Number(input.warrantyDays);

  if (!Number.isFinite(parts) || parts < 0 || parts > 500000) errors.partsCost = 'Invalid parts cost.';
  if (!Number.isFinite(labour) || labour < 0 || labour > 100000) errors.labourCost = 'Invalid labour cost.';
  if (!Number.isFinite(pickup) || pickup < 0 || pickup > 20000) errors.pickupFee = 'Invalid pickup fee.';
  if (!Number.isFinite(tax) || tax < 0 || tax > 150000) errors.taxAmount = 'Invalid tax amount.';
  if (!Number.isInteger(warranty) || warranty < 0 || warranty > 1095) errors.warrantyDays = 'Warranty must be 0–1095 days.';

  return { valid: Object.keys(errors).length === 0, errors };
}
