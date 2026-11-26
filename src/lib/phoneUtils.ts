/**
 * Phone Number Utilities for Kenyan Mobile Networks
 * Supports Safaricom, Airtel, Telkom, and Equitel formats:
 * - Local 10-digit: 0722000000, 0110000000
 * - International without plus: 254722000000, 254110000000
 * - International with plus: +254722000000, +254110000000
 * - Stripped 9-digit: 722000000, 110000000
 */

export interface NormalizedPhone {
  isValid: boolean;
  raw: string;
  local: string;          // e.g. "0724776462"
  international: string;  // e.g. "+254724776462"
  digitsOnly: string;     // e.g. "254724776462"
  nationalDigits: string; // e.g. "724776462"
}

export function normalizeKenyanPhone(input: string | null | undefined): NormalizedPhone {
  if (!input) {
    return {
      isValid: false,
      raw: '',
      local: '',
      international: '',
      digitsOnly: '',
      nationalDigits: '',
    };
  }

  // Remove any spaces, dashes, parentheses, or non-digit characters except leading plus
  let cleaned = input.trim().replace(/[\s\-()]/g, '');

  let nationalDigits = '';

  if (cleaned.startsWith('+254')) {
    nationalDigits = cleaned.slice(4);
  } else if (cleaned.startsWith('254')) {
    nationalDigits = cleaned.slice(3);
  } else if (cleaned.startsWith('0')) {
    nationalDigits = cleaned.slice(1);
  } else {
    nationalDigits = cleaned;
  }

  // Remove any remaining non-digit characters
  nationalDigits = nationalDigits.replace(/\D/g, '');

  // Valid Kenyan mobile numbers have exactly 9 digits after country code (e.g. 7xxxxxxxx or 1xxxxxxxx)
  const isValid = nationalDigits.length === 9 && (nationalDigits.startsWith('7') || nationalDigits.startsWith('1'));

  const local = isValid ? `0${nationalDigits}` : cleaned;
  const international = isValid ? `+254${nationalDigits}` : cleaned;
  const digitsOnly = isValid ? `254${nationalDigits}` : cleaned;

  return {
    isValid,
    raw: input,
    local,
    international,
    digitsOnly,
    nationalDigits,
  };
}

/**
 * Returns all possible variations of a phone number to search in Firestore collections
 * where numbers might have been stored as "07...", "+254...", "254...", or with spaces.
 */
export function generatePhoneLookupKeys(input: string | null | undefined): string[] {
  if (!input) return [];
  const normalized = normalizeKenyanPhone(input);
  const keys = new Set<string>();

  const trimmed = input.trim();
  keys.add(trimmed);
  keys.add(trimmed.replace(/\s+/g, ''));

  if (normalized.isValid) {
    keys.add(normalized.local);
    keys.add(normalized.international);
    keys.add(normalized.digitsOnly);
    keys.add(normalized.nationalDigits);
    // Spaced local format e.g. "0724 776 462"
    if (normalized.local.length === 10) {
      keys.add(`${normalized.local.slice(0, 4)} ${normalized.local.slice(4, 7)} ${normalized.local.slice(7)}`);
      keys.add(`${normalized.local.slice(0, 4)} ${normalized.local.slice(4)}`);
    }
  }

  return Array.from(keys).filter(Boolean);
}

/**
 * Formats a phone number cleanly for UI display (e.g. "0724 776 462")
 */
export function formatPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) return '—';
  const normalized = normalizeKenyanPhone(phone);
  if (normalized.isValid && normalized.local.length === 10) {
    return `${normalized.local.slice(0, 4)} ${normalized.local.slice(4, 7)} ${normalized.local.slice(7)}`;
  }
  return phone;
}

/**
 * Checks if a candidate phone matches a search query, taking into account
 * all Kenyan phone formats (07..., +254..., 254..., spaces, dashes, or digit fragments).
 */
export function phoneMatchesQuery(candidatePhone: string | null | undefined, query: string | null | undefined): boolean {
  if (!candidatePhone || !query) return false;
  const qClean = query.trim();
  if (!qClean) return false;

  const candTrimmed = candidatePhone.trim();
  // Direct substring match
  if (candTrimmed.toLowerCase().includes(qClean.toLowerCase())) return true;

  // Stripped spaces/dashes comparison
  const candNoSpace = candTrimmed.replace(/[\s\-()]/g, '');
  const qNoSpace = qClean.replace(/[\s\-()]/g, '');
  if (candNoSpace.includes(qNoSpace) || qNoSpace.includes(candNoSpace)) return true;

  // Digits-only comparison
  const candDigits = candTrimmed.replace(/\D/g, '');
  const qDigits = qClean.replace(/\D/g, '');
  if (qDigits.length >= 3) {
    if (candDigits.includes(qDigits)) return true;

    // National 9-digit comparison
    const candNorm = normalizeKenyanPhone(candTrimmed);
    const qNorm = normalizeKenyanPhone(qClean);
    if (candNorm.nationalDigits && qNorm.nationalDigits) {
      if (candNorm.nationalDigits.includes(qNorm.nationalDigits) || qNorm.nationalDigits.includes(candNorm.nationalDigits)) {
        return true;
      }
    }
    if (candNorm.nationalDigits && candNorm.nationalDigits.includes(qDigits)) {
      return true;
    }
  }

  // Check generated lookup keys
  const lookupKeys = generatePhoneLookupKeys(candidatePhone);
  for (const k of lookupKeys) {
    if (k.toLowerCase().includes(qClean.toLowerCase()) || qClean.toLowerCase().includes(k.toLowerCase())) {
      return true;
    }
  }

  return false;
}

/**
 * Canonical phone format for Firestore indexing & deduplication:
 * normalized international digits-only form (e.g. "254724776462" or "254112345678").
 * Falls back to stripped digits/string when non-Kenyan or incomplete so lookups remain deterministic.
 */
export function toCanonicalPhone(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') return '';
  const norm = normalizeKenyanPhone(input);
  if (norm.isValid && norm.digitsOnly) {
    return norm.digitsOnly;
  }
  const stripped = input.replace(/[^\d]/g, '');
  if (!stripped) return '';
  if (stripped.startsWith('0') && stripped.length === 10) {
    return `254${stripped.slice(1)}`;
  }
  if (stripped.length === 9 && (stripped.startsWith('7') || stripped.startsWith('1'))) {
    return `254${stripped}`;
  }
  return stripped;
}

/**
 * Compares two phone numbers using canonical Kenyan phone normalization.
 */
export function isSameCanonicalPhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = toCanonicalPhone(a);
  const cb = toCanonicalPhone(b);
  if (!ca || !cb) return false;
  return ca === cb;
}

/**
 * Normalizes university / student registration numbers for clean comparison
 * (e.g. "SC211-0042/2022" -> "SC21100422022")
 */
export function normalizeRegNumber(regNo: string | null | undefined): string {
  if (!regNo) return '';
  return regNo.trim().toUpperCase();
}

/**
 * Unified customer search matcher across Name, Phone, Registration Number aliases, and Email.
 */
export function matchCustomerQuery(customer: any, query: string | null | undefined): boolean {
  if (!customer) return false;
  if (!query || !query.trim()) return true;

  const q = query.trim().toLowerCase();
  const qUpper = query.trim().toUpperCase();
  const qAlphaNum = query.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  // 1. Name match
  if (customer.name && typeof customer.name === 'string' && customer.name.toLowerCase().includes(q)) {
    return true;
  }

  // 2. Phone match (resilient across Kenyan prefixes)
  const phone = customer.phone || customer.customerPhone;
  if (phone && phoneMatchesQuery(phone, query)) {
    return true;
  }

  // 3. Registration Number match (checks all potential aliases)
  const regCandidates = [
    customer.registrationNumber,
    customer.customerRegNumber,
    customer.studentId,
    customer.regNum,
    customer.regNo,
  ].filter(Boolean);

  for (const reg of regCandidates) {
    const regStr = String(reg).trim();
    if (regStr.toLowerCase().includes(q)) return true;
    if (regStr.toUpperCase().includes(qUpper)) return true;
    if (qAlphaNum && qAlphaNum.length >= 3) {
      const regAlphaNum = regStr.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (regAlphaNum.includes(qAlphaNum) || qAlphaNum.includes(regAlphaNum)) return true;
    }
  }

  // 4. Email match
  const email = customer.email || customer.customerEmail;
  if (email && typeof email === 'string' && email.toLowerCase().includes(q)) {
    return true;
  }

  return false;
}

