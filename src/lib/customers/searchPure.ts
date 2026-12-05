/**
 * Canonical customer search primitives (pure, zero runtime imports).
 *
 * Firestore cannot do arbitrary substring search, so every canonical customer
 * document carries a bounded `searchTokens` array that supports organization-scoped
 * `array-contains` lookups:
 *
 *   n:<prefix>   lowercase name-word prefixes (2..15 chars) -> partial, case-insensitive name search
 *   p:<phone>    canonical (2547XXXXXXXX) and local (07XXXXXXXX) phone -> exact phone search in any Kenyan format
 *   ps:<digits>  trailing 4..9 phone digits -> partial phone search
 *   r:<REG>      normalized registration / membership number -> exact reg search
 *   i:<ID>       normalized national / configured ID number -> exact ID search (authorized staff only)
 *
 * The raw national ID is never logged and is masked in API responses unless the
 * caller is authorized to view it.
 */

export const SEARCH_TOKEN_SCHEMA_VERSION = 1;
const MAX_NAME_WORDS = 6;
const MIN_PREFIX = 2;
const MAX_PREFIX = 15;

export function normalizeSearchText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIdentifier(input: unknown): string {
  if (typeof input !== 'string' && typeof input !== 'number') return '';
  return String(input).toUpperCase().replace(/[\s\-_.]/g, '').trim();
}

export interface KenyanPhoneForms {
  isValid: boolean;
  canonical: string; // 2547XXXXXXXX / 2541XXXXXXXX
  local: string; // 07XXXXXXXX / 01XXXXXXXX
  international: string; // +2547XXXXXXXX
  digits: string;
}

export function toKenyanPhoneForms(input: unknown): KenyanPhoneForms {
  const digits = typeof input === 'string' || typeof input === 'number' ? String(input).replace(/\D/g, '') : '';
  let nine = '';
  if (digits.length === 12 && digits.startsWith('254')) nine = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith('0')) nine = digits.slice(1);
  else if (digits.length === 9 && /^[17]/.test(digits)) nine = digits;
  const isValid = nine.length === 9 && /^[17]/.test(nine);
  return {
    isValid,
    canonical: isValid ? `254${nine}` : '',
    local: isValid ? `0${nine}` : '',
    international: isValid ? `+254${nine}` : '',
    digits,
  };
}

export interface CustomerSearchSource {
  name?: unknown;
  phone?: unknown;
  canonicalPhone?: unknown;
  registrationNumber?: unknown;
  customerRegNumber?: unknown;
  nationalId?: unknown;
  idNumber?: unknown;
}

export interface CustomerSearchFields {
  nameLower: string;
  searchTokens: string[];
  searchSchemaVersion: number;
  canonicalPhone?: string;
}

export function buildCustomerSearchTokens(src: CustomerSearchSource): string[] {
  const tokens = new Set<string>();

  const words = normalizeSearchText(src.name).split(' ').filter(Boolean).slice(0, MAX_NAME_WORDS);
  for (const w of words) {
    const clean = w.replace(/['-]/g, '');
    for (let len = MIN_PREFIX; len <= Math.min(clean.length, MAX_PREFIX); len++) {
      tokens.add(`n:${clean.slice(0, len)}`);
    }
  }

  const phoneSources = [src.phone, src.canonicalPhone];
  for (const p of phoneSources) {
    const f = toKenyanPhoneForms(p);
    if (!f.isValid) continue;
    tokens.add(`p:${f.canonical}`);
    tokens.add(`p:${f.local}`);
    for (let len = 4; len <= 9; len++) tokens.add(`ps:${f.canonical.slice(-len)}`);
  }

  for (const r of [src.registrationNumber, src.customerRegNumber]) {
    const reg = normalizeIdentifier(r);
    if (reg.length >= 2) tokens.add(`r:${reg}`);
  }

  for (const i of [src.nationalId, src.idNumber]) {
    const id = normalizeIdentifier(i);
    if (id.length >= 4) tokens.add(`i:${id}`);
  }

  return Array.from(tokens).sort();
}

export function buildCustomerSearchFields(src: CustomerSearchSource): CustomerSearchFields {
  const forms = toKenyanPhoneForms(src.canonicalPhone || src.phone);
  const out: CustomerSearchFields = {
    nameLower: normalizeSearchText(src.name),
    searchTokens: buildCustomerSearchTokens(src),
    searchSchemaVersion: SEARCH_TOKEN_SCHEMA_VERSION,
  };
  if (forms.isValid) out.canonicalPhone = forms.canonical;
  return out;
}

export type SearchQueryKind = 'empty' | 'phone' | 'digits' | 'identifier' | 'name';

export interface ParsedCustomerQuery {
  kind: SearchQueryKind;
  raw: string;
  /** Candidate tokens; each is queried with array-contains and results are unioned. */
  tokens: string[];
  /** Words every name match must contain (used for in-memory multi-word refinement). */
  nameWords: string[];
  /** Tokens that require national-ID authorization. */
  idTokens: string[];
}

/**
 * Converts free-form admin input into bounded token lookups.
 * Never returns more than 6 tokens to keep Firestore reads bounded.
 */
export function parseCustomerQuery(input: unknown, opts: { allowIdSearch?: boolean } = {}): ParsedCustomerQuery {
  const raw = typeof input === 'string' ? input.trim().slice(0, 80) : '';
  const empty: ParsedCustomerQuery = { kind: 'empty', raw, tokens: [], nameWords: [], idTokens: [] };
  if (!raw) return empty;

  const phone = toKenyanPhoneForms(raw);
  const compactDigits = raw.replace(/[\s\-+()]/g, '');
  const ident = normalizeIdentifier(raw);
  const idTokens: string[] = [];

  if (phone.isValid && /^\+?[\d\s\-()]+$/.test(raw)) {
    const tokens = [`p:${phone.canonical}`];
    if (opts.allowIdSearch) idTokens.push(`i:${ident}`);
    return { kind: 'phone', raw, tokens: [...tokens, ...idTokens], nameWords: [], idTokens };
  }

  if (/^\d{4,}$/.test(compactDigits)) {
    const tokens: string[] = [];
    if (compactDigits.length <= 9) tokens.push(`ps:${compactDigits}`);
    tokens.push(`r:${ident}`);
    if (opts.allowIdSearch) idTokens.push(`i:${ident}`);
    return { kind: 'digits', raw, tokens: [...tokens, ...idTokens], nameWords: [], idTokens };
  }

  const words = normalizeSearchText(raw)
    .split(' ')
    .map((w) => w.replace(/['-]/g, ''))
    .filter((w) => w.length >= MIN_PREFIX);

  const looksLikeIdentifier = /\d/.test(raw) && /[a-z]/i.test(raw) && ident.length >= 3;
  if (looksLikeIdentifier) {
    const tokens = [`r:${ident}`];
    if (opts.allowIdSearch) idTokens.push(`i:${ident}`);
    if (words.length > 0 && /^[a-z]+$/i.test(raw)) tokens.push(`n:${words[0].slice(0, MAX_PREFIX)}`);
    return { kind: 'identifier', raw, tokens: [...tokens, ...idTokens], nameWords: [], idTokens };
  }

  if (words.length === 0) return empty;
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  return {
    kind: 'name',
    raw,
    tokens: [`n:${longest.slice(0, MAX_PREFIX)}`, `r:${ident}`],
    nameWords: words.map((w) => w.slice(0, MAX_PREFIX)),
    idTokens: [],
  };
}

/** Multi-word refinement: every query word must prefix-match some word in the customer's name. */
export function nameMatchesAllWords(name: unknown, words: string[]): boolean {
  if (words.length <= 1) return true;
  const nameWords = normalizeSearchText(name)
    .split(' ')
    .map((w) => w.replace(/['-]/g, ''));
  return words.every((q) => nameWords.some((nw) => nw.startsWith(q)));
}

export function maskNationalId(value: unknown): string {
  const id = normalizeIdentifier(value);
  if (!id) return '';
  if (id.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(id.length - 3, 6))}${id.slice(-3)}`;
}

export function maskPhone(value: unknown): string {
  const f = toKenyanPhoneForms(value);
  const base = f.isValid ? f.local : String(value || '');
  if (base.length < 7) return base ? '••••' : '';
  return `${base.slice(0, 4)}•••${base.slice(-3)}`;
}

/** Cursor helpers: opaque, URL-safe, validated document-ID cursors. */
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
export function isSafeDocId(id: unknown): id is string {
  return typeof id === 'string' && DOC_ID_RE.test(id);
}

export function clampPageSize(input: unknown, fallback = 25, max = 100): number {
  const n = Math.floor(Number(input));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.max(n, 5), max);
}
