/**
 * Pure multi-tenant M-Pesa (Safaricom Daraja) configuration validation, masking,
 * callback URL construction, and tenant-isolation helpers.
 *
 * Zero Firebase / Next.js runtime dependencies so it can be shared cleanly
 * across API routes, React UI components, and native Node.js unit tests.
 */

export type MpesaEnvironment = 'sandbox' | 'production';
export type MpesaTransactionType = 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';
export type MpesaTestStatusCode =
  | 'connection_successful'
  | 'authentication_failed'
  | 'invalid_configuration'
  | 'service_unavailable'
  | 'configuration_incomplete';

export const SANDBOX_PASSKEY =
  'bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919';
export const SANDBOX_SHORTCODE = '174379';
export const FORBIDDEN_CALLBACK_KEYWORDS = [
  'mpesa',
  'm-pesa',
  'safaricom',
  'exe',
  'exec',
  'cmd',
  'sql',
  'query',
];

export interface TenantMpesaStoredDoc {
  enabled?: boolean;
  environment?: MpesaEnvironment | string;
  transactionType?: MpesaTransactionType | string;
  consumerKey?: string;
  consumerSecret?: string;
  passkey?: string;
  shortCode?: string;
  partyB?: string;
  accountReference?: string | null;
  callbackToken?: string | null;
  callbackTokenHash?: string | null;
  callbackBaseUrl?: string | null;
  /** Legacy field; no longer written on new encrypted saves. */
  callbackUrl?: string | null;
  encryptionVersion?: string | null;
  updatedAt?: unknown;
  updatedByEmail?: string | null;
  lastTestedAt?: unknown;
  lastTestOk?: boolean | null;
  lastTestStatus?: MpesaTestStatusCode | string | null;
  lastTestMessage?: string | null;
}

export interface TenantMpesaInput {
  enabled?: boolean;
  environment?: unknown;
  transactionType?: unknown;
  consumerKey?: unknown;
  consumerSecret?: unknown;
  passkey?: unknown;
  shortCode?: unknown;
  partyB?: unknown;
  accountReference?: unknown;
  callbackBaseUrl?: string;
  callbackToken?: string | null;
}

export interface SafeTenantGatewaySummary {
  businessId: string;
  source: 'firestore' | 'env' | 'none';
  configured: boolean;
  enabled: boolean;
  gatewayReady: boolean;
  environment: MpesaEnvironment;
  transactionType: MpesaTransactionType;
  shortCode: string;
  partyB: string;
  accountReference: string;
  callbackBaseUrl: string;
  hasConsumerKey: boolean;
  hasConsumerSecret: boolean;
  hasPasskey: boolean;
  hasCallbackToken: boolean;
  vaultEncrypted: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestStatus: MpesaTestStatusCode | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

export function normalizeMpesaEnv(value: unknown): MpesaEnvironment {
  return String(value || '').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
}

export function normalizeMpesaTxType(
  value: unknown,
  env: MpesaEnvironment
): MpesaTransactionType {
  const v = String(value || '').trim();
  if (v === 'CustomerPayBillOnline' || v === 'CustomerBuyGoodsOnline') return v;
  return env === 'sandbox' ? 'CustomerPayBillOnline' : 'CustomerBuyGoodsOnline';
}

export function mapTestStatusToMessage(code: MpesaTestStatusCode): string {
  switch (code) {
    case 'connection_successful':
      return 'Connection successful';
    case 'authentication_failed':
      return 'Authentication failed';
    case 'invalid_configuration':
      return 'Invalid configuration';
    case 'service_unavailable':
      return 'Service temporarily unavailable';
    case 'configuration_incomplete':
      return 'Configuration incomplete';
  }
}

export function sanitizeDarajaTestStatus(params: {
  ok?: boolean | null;
  statusCode?: unknown;
  rawMessage?: unknown;
}): { status: MpesaTestStatusCode | null; message: string | null } {
  const code = String(params.statusCode || '').trim() as MpesaTestStatusCode;
  if (
    code === 'connection_successful' ||
    code === 'authentication_failed' ||
    code === 'invalid_configuration' ||
    code === 'service_unavailable' ||
    code === 'configuration_incomplete'
  ) {
    return { status: code, message: mapTestStatusToMessage(code) };
  }
  if (params.ok === true) {
    return {
      status: 'connection_successful',
      message: mapTestStatusToMessage('connection_successful'),
    };
  }
  const msg = String(params.rawMessage || '').toLowerCase();
  if (!msg && params.ok === null) return { status: null, message: null };
  if (msg.includes('incomplete') || msg.includes('missing')) {
    return {
      status: 'configuration_incomplete',
      message: mapTestStatusToMessage('configuration_incomplete'),
    };
  }
  if (msg.includes('401') || msg.includes('403') || msg.includes('oauth') || msg.includes('auth') || msg.includes('invalid client')) {
    return {
      status: 'authentication_failed',
      message: mapTestStatusToMessage('authentication_failed'),
    };
  }
  if (msg.includes('shortcode') || msg.includes('callback') || msg.includes('sandbox') || msg.includes('invalid')) {
    return {
      status: 'invalid_configuration',
      message: mapTestStatusToMessage('invalid_configuration'),
    };
  }
  if (params.ok === false || msg) {
    return {
      status: 'service_unavailable',
      message: mapTestStatusToMessage('service_unavailable'),
    };
  }
  return { status: null, message: null };
}

export function extractSafeCallbackBaseUrl(urlOrBase: unknown): string {
  const raw = String(urlOrBase || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.origin;
  } catch {
    const idx = raw.indexOf('/api/');
    return (idx >= 0 ? raw.slice(0, idx) : raw).replace(/\/+$/, '');
  }
}

export function buildTenantCallbackUrl(
  baseUrl: string,
  callbackToken: string
): string | null {
  const cleanBase = String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '');
  const cleanTok = String(callbackToken || '').trim();
  if (!cleanBase || cleanTok.length < 16) return null;
  return `${cleanBase}/api/payments/stk-callback/${cleanTok}`;
}

export function validateTenantCallbackUrl(
  url: string,
  env: MpesaEnvironment
): string | null {
  const lower = String(url || '').trim().toLowerCase();
  if (!lower) return 'Callback URL is missing.';
  if (env === 'production' && !lower.startsWith('https://')) {
    return 'Callback base URL must use HTTPS in production.';
  }
  const hit = FORBIDDEN_CALLBACK_KEYWORDS.find((k) => lower.includes(k));
  if (hit) {
    return `Callback URL contains the keyword "${hit}", which Safaricom rejects. Use a clean domain/token.`;
  }
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) {
    return 'Callback URL must be publicly reachable (cannot point to localhost in production).';
  }
  return null;
}

/**
 * Validates and normalizes pasted Daraja credentials for a specific organization.
 * Supports partial secret preservation when editing an already-configured gateway:
 * blank `consumerKey`, `consumerSecret`, or `passkey` preserves the existing stored secret.
 */
export function validateAndNormalizeTenantMpesaInput(
  input: TenantMpesaInput,
  options?: {
    existing?: TenantMpesaStoredDoc | null;
    generatedCallbackToken?: string;
    defaultCallbackBaseUrl?: string;
    requireAllSecrets?: boolean;
  }
):
  | {
      ok: true;
      config: {
        enabled: boolean;
        environment: MpesaEnvironment;
        transactionType: MpesaTransactionType;
        consumerKey: string;
        consumerSecret: string;
        passkey: string;
        shortCode: string;
        partyB: string;
        accountReference: string | null;
        callbackBaseUrl: string;
        callbackToken: string;
        callbackUrl: string;
      };
    }
  | { ok: false; error: string } {
  const existing = options?.existing || null;
  const environment = normalizeMpesaEnv(
    input.environment ?? existing?.environment ?? 'production'
  );
  const transactionType = normalizeMpesaTxType(
    input.transactionType ?? existing?.transactionType,
    environment
  );

  const consumerKey = String(input.consumerKey ?? '').trim() || String(existing?.consumerKey ?? '').trim();
  const consumerSecret =
    String(input.consumerSecret ?? '').trim() || String(existing?.consumerSecret ?? '').trim();
  const passkey = String(input.passkey ?? '').trim() || String(existing?.passkey ?? '').trim();
  const shortCode = String(input.shortCode ?? '').trim() || String(existing?.shortCode ?? '').trim();
  const rawPartyB = String(input.partyB ?? '').trim() || String(existing?.partyB ?? '').trim();
  const partyB =
    transactionType === 'CustomerPayBillOnline' ? rawPartyB || shortCode : rawPartyB;

  const accountRefRaw =
    input.accountReference !== undefined
      ? String(input.accountReference ?? '')
      : String(existing?.accountReference ?? '');
  const accountReferenceClean = accountRefRaw
    .trim()
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, 12);

  const missing: string[] = [];
  if (options?.requireAllSecrets !== false) {
    if (!consumerKey) missing.push('Consumer Key');
    if (!consumerSecret) missing.push('Consumer Secret');
    if (!passkey) missing.push('Lipa Na M-Pesa Passkey');
  }
  if (!shortCode) missing.push(transactionType === 'CustomerBuyGoodsOnline' ? 'Store / Head Office Shortcode' : 'Paybill Shortcode');
  if (!partyB) missing.push(transactionType === 'CustomerBuyGoodsOnline' ? 'Till Number (Party B)' : 'Paybill Party B');
  if (missing.length > 0) {
    return { ok: false, error: `Missing required Daraja credentials: ${missing.join(', ')}.` };
  }

  if (!/^\d{4,12}$/.test(shortCode)) {
    return { ok: false, error: 'Shortcode / Store HO Number must be 4-12 numeric digits.' };
  }
  if (!/^\d{4,12}$/.test(partyB)) {
    return {
      ok: false,
      error:
        transactionType === 'CustomerBuyGoodsOnline'
          ? 'Till Number (Party B) must be 4-12 numeric digits.'
          : 'Paybill Party B must be 4-12 numeric digits.',
    };
  }

  if (environment === 'production') {
    if (passkey === SANDBOX_PASSKEY) {
      return {
        ok: false,
        error: 'Production M-Pesa config cannot use the public Daraja sandbox passkey.',
      };
    }
    if (shortCode === SANDBOX_SHORTCODE || partyB === SANDBOX_SHORTCODE) {
      return {
        ok: false,
        error: 'Production M-Pesa config cannot use the Daraja sandbox shortcode 174379.',
      };
    }
  }

  const callbackToken =
    String(input.callbackToken ?? '').trim() ||
    String(existing?.callbackToken ?? '').trim() ||
    String(options?.generatedCallbackToken ?? '').trim();
  if (callbackToken.length < 16) {
    return { ok: false, error: 'Callback verification token must be at least 16 characters.' };
  }

  const callbackBase =
    String(input.callbackBaseUrl || options?.defaultCallbackBaseUrl || 'https://cycleflow.site').trim();
  const callbackUrl = buildTenantCallbackUrl(callbackBase, callbackToken);
  if (!callbackUrl) {
    return { ok: false, error: 'Could not construct valid M-Pesa callback URL.' };
  }
  const urlErr = validateTenantCallbackUrl(callbackUrl, environment);
  if (urlErr) {
    return { ok: false, error: urlErr };
  }

  return {
    ok: true,
    config: {
      enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing?.enabled ?? true,
      environment,
      transactionType,
      consumerKey,
      consumerSecret,
      passkey,
      shortCode,
      partyB,
      accountReference: accountReferenceClean || null,
      callbackBaseUrl: extractSafeCallbackBaseUrl(callbackBase),
      callbackToken,
      callbackUrl,
    },
  };
}

function toIsoMaybe(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v;
  const maybe = v as { toDate?: () => Date };
  if (typeof maybe.toDate === 'function') return maybe.toDate().toISOString();
  return null;
}

/**
 * Checks whether a stored per-tenant Firestore M-Pesa doc has all required
 * Daraja credentials filled in (never falls back to another org's till).
 */
export function hasCompleteTenantMpesaCredentials(
  m: TenantMpesaStoredDoc | null | undefined
): boolean {
  if (!m) return false;
  const env = normalizeMpesaEnv(m.environment || 'production');
  const txType = normalizeMpesaTxType(m.transactionType, env);
  const shortCode = String(m.shortCode || '').trim();
  const partyB = txType === 'CustomerPayBillOnline' ? String(m.partyB || shortCode).trim() : String(m.partyB || '').trim();
  return Boolean(
    String(m.consumerKey || '').trim() &&
      String(m.consumerSecret || '').trim() &&
      String(m.passkey || '').trim() &&
      shortCode &&
      partyB
  );
}

/**
 * Produces a strictly secret-masked summary for the Platform Super-Admin / Org Settings UI.
 */
export function buildSafeGatewaySummary(params: {
  businessId: string;
  tenantMpesa: TenantMpesaStoredDoc | null | undefined;
  allowedByEnv: boolean;
  envConfigSummary?: {
    configured: boolean;
    environment: MpesaEnvironment;
    transactionType: MpesaTransactionType;
    shortCode: string;
    partyB: string;
    accountReference: string;
    callbackBaseUrl: string;
    hasConsumerKey: boolean;
    hasConsumerSecret: boolean;
    hasPasskey: boolean;
    hasCallbackToken: boolean;
  } | null;
  bizMpesaEnabled: boolean;
}): SafeTenantGatewaySummary {
  const { businessId, tenantMpesa, allowedByEnv, envConfigSummary, bizMpesaEnabled } = params;

  if (tenantMpesa) {
    const env = normalizeMpesaEnv(tenantMpesa.environment || 'production');
    const txType = normalizeMpesaTxType(tenantMpesa.transactionType, env);
    const shortCode = String(tenantMpesa.shortCode || '').trim();
    const partyB =
      txType === 'CustomerPayBillOnline'
        ? String(tenantMpesa.partyB || shortCode).trim()
        : String(tenantMpesa.partyB || '').trim();
    const configured = hasCompleteTenantMpesaCredentials(tenantMpesa);
    const enabled = Boolean(tenantMpesa.enabled);
    const sanitizedTest = sanitizeDarajaTestStatus({
      ok: typeof tenantMpesa.lastTestOk === 'boolean' ? tenantMpesa.lastTestOk : null,
      statusCode: tenantMpesa.lastTestStatus,
      rawMessage: tenantMpesa.lastTestMessage,
    });
    const vaultEncrypted =
      String(tenantMpesa.encryptionVersion || '').trim().length > 0 ||
      String(tenantMpesa.consumerKey || '').startsWith('v1:');
    const hasCbTok =
      String(tenantMpesa.callbackToken || '').trim().length >= 16 ||
      Boolean(String(tenantMpesa.callbackTokenHash || '').trim());

    return {
      businessId,
      source: 'firestore',
      configured,
      enabled,
      gatewayReady: configured && enabled && bizMpesaEnabled,
      environment: env,
      transactionType: txType,
      shortCode,
      partyB,
      accountReference: String(tenantMpesa.accountReference || ''),
      callbackBaseUrl: extractSafeCallbackBaseUrl(
        tenantMpesa.callbackBaseUrl || tenantMpesa.callbackUrl || 'https://cycleflow.site'
      ),
      hasConsumerKey: Boolean(String(tenantMpesa.consumerKey || '').trim()),
      hasConsumerSecret: Boolean(String(tenantMpesa.consumerSecret || '').trim()),
      hasPasskey: Boolean(String(tenantMpesa.passkey || '').trim()),
      hasCallbackToken: hasCbTok,
      vaultEncrypted,
      lastTestedAt: toIsoMaybe(tenantMpesa.lastTestedAt),
      lastTestOk: typeof tenantMpesa.lastTestOk === 'boolean' ? tenantMpesa.lastTestOk : null,
      lastTestStatus: sanitizedTest.status,
      lastTestMessage: sanitizedTest.message,
      updatedAt: toIsoMaybe(tenantMpesa.updatedAt),
      updatedByEmail: tenantMpesa.updatedByEmail ? String(tenantMpesa.updatedByEmail) : null,
    };
  }

  if (allowedByEnv && envConfigSummary) {
    return {
      businessId,
      source: 'env',
      configured: envConfigSummary.configured,
      enabled: envConfigSummary.configured,
      gatewayReady: envConfigSummary.configured && bizMpesaEnabled,
      environment: envConfigSummary.environment,
      transactionType: envConfigSummary.transactionType,
      shortCode: envConfigSummary.shortCode,
      partyB: envConfigSummary.partyB,
      accountReference: envConfigSummary.accountReference,
      callbackBaseUrl: envConfigSummary.callbackBaseUrl,
      hasConsumerKey: envConfigSummary.hasConsumerKey,
      hasConsumerSecret: envConfigSummary.hasConsumerSecret,
      hasPasskey: envConfigSummary.hasPasskey,
      hasCallbackToken: envConfigSummary.hasCallbackToken,
      vaultEncrypted: true,
      lastTestedAt: null,
      lastTestOk: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
      updatedByEmail: 'App Hosting Secret Manager',
    };
  }

  return {
    businessId,
    source: 'none',
    configured: false,
    enabled: false,
    gatewayReady: false,
    environment: 'production',
    transactionType: 'CustomerBuyGoodsOnline',
    shortCode: '',
    partyB: '',
    accountReference: '',
    callbackBaseUrl: 'https://cycleflow.site',
    hasConsumerKey: false,
    hasConsumerSecret: false,
    hasPasskey: false,
    hasCallbackToken: false,
    vaultEncrypted: false,
    lastTestedAt: null,
    lastTestOk: null,
    lastTestStatus: null,
    lastTestMessage: null,
    updatedAt: null,
    updatedByEmail: null,
  };
}
