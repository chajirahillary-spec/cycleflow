/**
 * Redaction utilities. Everything that is stored in Firestore or sent to an LLM by the
 * diagnostics system MUST pass through these helpers first.
 *
 * Safe for client and server. Env-secret scrubbing only activates where `process.env` holds them
 * (server).
 */

const REDACTED = '[REDACTED]';
const MAX_STRING = 2000;
const MAX_STACK = 6000;
const MAX_DEPTH = 4;
const MAX_ARRAY = 30;
const MAX_KEYS = 40;

/** Keys whose values are always dropped, regardless of content. */
const SENSITIVE_KEY_RE =
  /(pass(word|key)?|secret|token|authorization|cookie|api[-_]?key|private[-_]?key|credential|consumer[-_]?(key|secret)|signature|bearer|otp|pin\b|cvv|card)/i;

/** Env var names whose *values* must never appear in any stored text. */
const SENSITIVE_ENV_NAMES = [
  'MPESA_CALLBACK_TOKEN',
  'MPESA_PASSKEY',
  'MPESA_CONSUMER_SECRET',
  'MPESA_CONSUMER_KEY',
  'MPESA_VAULT_MASTER_KEY',
  'MPESA_VAULT_PREVIOUS_KEYS',
  'MPESA_INITIATOR_NAME',
  'MPESA_SECURITY_CREDENTIAL',
  'FIREBASE_PRIVATE_KEY',
  'FIREBASE_CLIENT_EMAIL',
  'GEMINI_API_KEY',
  'CRON_SECRET',
  'GITHUB_TOKEN',
];

function sensitiveEnvValues(): string[] {
  if (typeof process === 'undefined' || !process.env) return [];
  const out: string[] = [];
  for (const name of SENSITIVE_ENV_NAMES) {
    const v = process.env[name];
    if (v && v.length >= 8) {
      out.push(v);
      // Private keys are often stored with escaped newlines — scrub the first line body too.
      if (name === 'FIREBASE_PRIVATE_KEY') out.push(v.replace(/\\n/g, '\n'));
    }
  }
  return out;
}

const PHONE_RE = /(?<![\d])(?:\+?254|0)([71]\d{8})(?![\d])/g;
const EMAIL_RE = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._\-+/=]+/gi;
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
// Long opaque tokens. M-Pesa CheckoutRequestIDs ("ws_CO_...") are identifiers we want to keep.
const LONG_TOKEN_RE = /\b(?!ws_CO_)[A-Za-z0-9_-]{40,}\b/g;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

function maskPhoneMatch(_m: string, rest: string): string {
  const national = `0${rest}`;
  return `${national.slice(0, 4)} *** ${national.slice(-3)}`;
}

/** Redacts secrets / PII from free text. */
export function redactString(input: unknown, maxLen: number = MAX_STRING): string {
  let s = typeof input === 'string' ? input : input == null ? '' : String(input);

  for (const secret of sensitiveEnvValues()) {
    if (s.includes(secret)) s = s.split(secret).join('[REDACTED_ENV]');
  }

  s = s
    .replace(PRIVATE_KEY_BLOCK_RE, '[REDACTED_PRIVATE_KEY]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(PHONE_RE, maskPhoneMatch)
    .replace(EMAIL_RE, '$1***@$2')
    .replace(LONG_TOKEN_RE, '[REDACTED_TOKEN]');

  if (s.length > maxLen) s = s.slice(0, maxLen) + '…[truncated]';
  return s;
}

export function redactStack(stack: unknown): string {
  return redactString(stack, MAX_STACK);
}

/**
 * Redacts a URL path/query. Removes the M-Pesa callback token path segment and drops all query
 * values (keeps the parameter names so the shape of the request is still visible).
 */
export function redactPath(path: unknown): string {
  if (typeof path !== 'string') return '';
  let p = path;
  try {
    // Accept absolute URLs too.
    if (/^https?:\/\//i.test(p)) {
      const u = new URL(p);
      p = u.pathname + u.search;
    }
  } catch {
    /* keep as-is */
  }
  const [pathname, query] = p.split('?');
  const cleanPath = pathname
    .replace(/(\/stk-callback\/)[^/]+/i, '$1[token]')
    .replace(/(\/tx-status-callback\/)[^/]+/i, '$1[token]')
    .replace(/(\/invites\/)[^/]+/i, '$1[token]')
    .replace(/(\/join\/)[^/]+/i, '$1[token]');
  let cleanQuery = '';
  if (query) {
    const names = query
      .split('&')
      .map((kv) => kv.split('=')[0])
      .filter(Boolean)
      .slice(0, 10);
    cleanQuery = '?' + names.map((n) => `${n}=…`).join('&');
  }
  return redactString(cleanPath + cleanQuery, 500);
}

/** Deep-redacts an arbitrary JSON-like value into something safe to store. */
export function redactValue(value: unknown, depth = 0): unknown {
  if (value == null) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message), stack: redactStack(value.stack) };
  }
  if (depth >= MAX_DEPTH) return '[max-depth]';
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((v) => redactValue(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let n = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (n++ >= MAX_KEYS) {
        out['…'] = 'more keys truncated';
        break;
      }
      out[k] = SENSITIVE_KEY_RE.test(k) ? REDACTED : redactValue(v, depth + 1);
    }
    return out;
  }
  return undefined;
}

export function redactRecord(value: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  return redactValue(value) as Record<string, unknown>;
}
