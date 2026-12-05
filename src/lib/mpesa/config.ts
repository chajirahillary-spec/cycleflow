/**
 * M-Pesa (Safaricom Daraja) configuration resolver — SERVER ONLY.
 *
 * Resolution order for a given business:
 *   0. Verify Super-Admin organization status & M-Pesa entitlement on `businesses/{businessId}`
 *      (unless `options.forReconciliation` is true for an already-initiated transaction).
 *   1. Firestore `paymentGatewayConfigs/{businessId}` with `mpesa.enabled === true`
 *      (per-tenant tills; collection is locked down in firestore.rules — Admin SDK only).
 *   2. Environment variables (MPESA_*) — ONLY for businesses listed in MPESA_BUSINESS_IDS.
 *
 * If neither applies, M-Pesa is disabled for that business. This is deliberate: in a
 * multi-tenant platform, falling back to a global till would send one tenant's customer
 * payments into another tenant's account.
 */

import { adminDb } from '@/lib/firebase/admin';
import { normalizeBusinessStatus } from '@/lib/governancePure';
import { extractCallbackTokenFromUrl, matchCallbackToken } from './callbackToken';
import {
  DARAJA_BASE_URLS,
  DARAJA_PATHS,
  DARAJA_PRODUCTION_URLS,
  getDarajaEndpoints,
  type DarajaEndpointSet,
} from './endpoints';
import {
  decryptTenantMpesaField,
  safeTokenEquals,
} from './secretVault';
import {
  SANDBOX_PASSKEY,
  SANDBOX_SHORTCODE,
  buildSafeGatewaySummary,
  buildTenantCallbackUrl,
  extractSafeCallbackBaseUrl,
  normalizeMpesaEnv,
  normalizeMpesaTxType,
  validateTenantCallbackUrl,
  type SafeTenantGatewaySummary,
  type TenantMpesaStoredDoc,
} from './tenantConfigPure';

export {
  DARAJA_BASE_URLS,
  DARAJA_PATHS,
  DARAJA_PRODUCTION_URLS,
  getDarajaEndpoints,
  type DarajaEndpointSet,
  extractCallbackTokenFromUrl,
  matchCallbackToken,
  type SafeTenantGatewaySummary,
};

export type MpesaEnvironment = 'sandbox' | 'production';
export type MpesaTransactionType = 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';

export interface MpesaConfig {
  environment: MpesaEnvironment;
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  /**
   * `BusinessShortCode` sent to Daraja and used to build the password.
   * - Till (Buy Goods): the STORE / HEAD OFFICE number (NOT the till number).
   * - Paybill: the paybill number.
   * - Sandbox: 174379.
   */
  shortCode: string;
  /**
   * `PartyB` — the account that receives the money.
   * - Till (Buy Goods): the TILL number customers normally pay to.
   * - Paybill: same as shortCode.
   */
  partyB: string;
  transactionType: MpesaTransactionType;
  callbackUrl: string;
  /** Optional fixed AccountReference (max 12 chars). Defaults to the booking code. */
  accountReference?: string;
  source: 'firestore' | 'env';
}

export interface ResolveMpesaOptions {
  /**
   * When true, resolves credentials for reconciling an already-initiated PENDING transaction
   * even if M-Pesa was subsequently toggled off for new payment initiation.
   */
  forReconciliation?: boolean;
}

/** Platform M-Pesa gateway defaults (all credentials loaded strictly from environment / Secret Manager) */
const DEFAULT_MPESA_CONFIG = {
  environment: (process.env.MPESA_ENV || 'production') as MpesaEnvironment,
  consumerKey: process.env.MPESA_CONSUMER_KEY || '',
  consumerSecret: process.env.MPESA_CONSUMER_SECRET || '',
  passkey: process.env.MPESA_PASSKEY || '',
  shortCode: process.env.MPESA_SHORTCODE || '',
  partyB: process.env.MPESA_PARTY_B || '',
  transactionType: (process.env.MPESA_TRANSACTION_TYPE || 'CustomerBuyGoodsOnline') as MpesaTransactionType,
  callbackBaseUrl: process.env.MPESA_CALLBACK_BASE_URL || 'https://cycleflow.site',
  callbackToken: process.env.MPESA_CALLBACK_TOKEN || '',
};

export function getDarajaBaseUrl(env: MpesaEnvironment): string {
  return DARAJA_BASE_URLS[env];
}

export function getCallbackToken(): string | null {
  const token = (process.env.MPESA_CALLBACK_TOKEN || DEFAULT_MPESA_CONFIG.callbackToken).trim();
  return token && token.length >= 16 ? token : null;
}

function collectTokensFromMpesaDoc(
  businessId: string,
  m: Record<string, unknown> | null | undefined
): string[] {
  if (!m) return [];
  const out: string[] = [];
  if (typeof m.callbackToken === 'string' && m.callbackToken.trim()) {
    try {
      const tok = decryptTenantMpesaField(businessId, 'callbackToken', m.callbackToken);
      if (tok.length >= 16) out.push(tok);
    } catch {
      // Unreadable / rotated-out ciphertext ignored safely
    }
  }
  const fromUrl = extractCallbackTokenFromUrl(m.callbackUrl);
  if (fromUrl) out.push(fromUrl);
  return out;
}

const TOKEN_CACHE_TTL_MS = 60_000;
const gTokenCache = globalThis as unknown as {
  __mpesaCallbackTokens?: { tokens: string[]; expiresAt: number };
};

export function invalidateCallbackTokenCache() {
  delete gTokenCache.__mpesaCallbackTokens;
}

/**
 * Resolves valid Daraja callback tokens from server environment and encrypted
 * `paymentGatewayConfigs` documents. Enforces tenant isolation: when a known
 * tenant has its own isolated gateway token, the shared env token is only
 * admitted if that tenant is also explicitly listed in `MPESA_BUSINESS_IDS`.
 */
export async function getValidCallbackTokens(options?: {
  checkoutRequestId?: string;
  businessId?: string;
  originatorConversationId?: string;
  conversationId?: string;
  forceRefresh?: boolean;
}): Promise<string[]> {
  const tokenSet = new Set<string>();
  const envToken = getCallbackToken();

  const now = Date.now();
  const cached = gTokenCache.__mpesaCallbackTokens;
  if (adminDb) {
    let targetBizId = options?.businessId;
    if (!targetBizId && options?.checkoutRequestId && /^[A-Za-z0-9._-]{4,128}$/.test(options.checkoutRequestId)) {
      try {
        const txSnap = await adminDb.collection('mpesaTransactions').doc(options.checkoutRequestId).get();
        if (txSnap.exists) targetBizId = String(txSnap.data()?.businessId || '');
      } catch {
        /* ignore */
      }
    }
    if (!targetBizId && (options?.originatorConversationId || options?.conversationId)) {
      try {
        const field = options.originatorConversationId
          ? 'reconcileOriginatorConversationId'
          : 'reconcileConversationId';
        const val = options.originatorConversationId || options.conversationId || '';
        if (val) {
          const txQ = await adminDb
            .collection('mpesaTransactions')
            .where(field, '==', val)
            .limit(1)
            .get();
          if (!txQ.empty) targetBizId = String(txQ.docs[0].data()?.businessId || '');
        }
      } catch {
        /* ignore */
      }
    }

    if (targetBizId) {
      let tenantHasIsolatedToken = false;
      try {
        const bizGw = await adminDb.collection('paymentGatewayConfigs').doc(targetBizId).get();
        const m = bizGw.exists ? (bizGw.data()?.mpesa as Record<string, unknown> | undefined) : undefined;
        for (const t of collectTokensFromMpesaDoc(targetBizId, m)) {
          tokenSet.add(t);
          tenantHasIsolatedToken = true;
        }
      } catch {
        /* ignore */
      }
      let envAllowed = false;
      try {
        envAllowed = isBusinessAllowedByEnv(targetBizId, undefined);
      } catch {
        envAllowed = false;
      }
      if (envToken && (envAllowed || !tenantHasIsolatedToken)) {
        tokenSet.add(envToken);
      }
      return Array.from(tokenSet);
    }

    if (envToken) tokenSet.add(envToken);

    const cooldownExpired = !cached || now - (cached.expiresAt - TOKEN_CACHE_TTL_MS) > 15_000;
    if ((!options?.forceRefresh || !cooldownExpired) && cached && cached.expiresAt > now) {
      for (const t of cached.tokens) tokenSet.add(t);
    } else {
      try {
        const gwSnap = await adminDb.collection('paymentGatewayConfigs').get();
        const freshTokens: string[] = [];
        for (const docSnap of gwSnap.docs) {
          const m = docSnap.data()?.mpesa as Record<string, unknown> | undefined;
          for (const t of collectTokensFromMpesaDoc(docSnap.id, m)) {
            freshTokens.push(t);
            tokenSet.add(t);
          }
        }
        gTokenCache.__mpesaCallbackTokens = {
          tokens: Array.from(new Set(freshTokens)),
          expiresAt: now + TOKEN_CACHE_TTL_MS,
        };
      } catch {
        // Non-fatal: still check env/target token
      }
    }
  } else if (envToken) {
    tokenSet.add(envToken);
  }

  return Array.from(tokenSet);
}

/**
 * Constant-time callback token verification scoped strictly to the owning
 * organization when identifiable from the callback payload.
 */
export async function verifyScopedCallbackToken(options: {
  presentedToken: string;
  checkoutRequestId?: string;
  businessId?: string;
  originatorConversationId?: string;
  conversationId?: string;
}): Promise<boolean> {
  const token = options.presentedToken.trim();
  if (token.length < 16) return false;

  let validTokens = await getValidCallbackTokens(options);
  if (validTokens.some((candidate) => safeTokenEquals(token, candidate))) {
    return true;
  }

  validTokens = await getValidCallbackTokens({ ...options, forceRefresh: true });
  return validTokens.some((candidate) => safeTokenEquals(token, candidate));
}

/**
 * Resolves the outbound callback token for building `stk-callback` or `tx-status-callback` URLs,
 * prioritizing the organization's isolated gateway token when configured.
 */
export async function resolveCallbackToken(businessId?: string): Promise<string | null> {
  if (adminDb && businessId) {
    try {
      const snap = await adminDb.collection('paymentGatewayConfigs').doc(businessId).get();
      if (snap.exists) {
        const tokens = collectTokensFromMpesaDoc(
          businessId,
          snap.data()?.mpesa as Record<string, unknown> | undefined
        );
        if (tokens.length > 0) return tokens[0];
      }
    } catch {
      /* continue */
    }
  }
  const envTok = getCallbackToken();
  if (envTok) return envTok;
  if (!adminDb) return null;
  try {
    const snap = await adminDb.collection('paymentGatewayConfigs').doc('platform').get();
    if (snap.exists) {
      const tokens = collectTokensFromMpesaDoc(
        'platform',
        snap.data()?.mpesa as Record<string, unknown> | undefined
      );
      if (tokens.length > 0) return tokens[0];
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function getDefaultCallbackBaseUrl(): string {
  return (
    process.env.MPESA_CALLBACK_BASE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    DEFAULT_MPESA_CONFIG.callbackBaseUrl
  )
    .trim()
    .replace(/\/+$/, '');
}

function buildCallbackUrl(baseOverride?: string, tokenOverride?: string): string | null {
  const base = (baseOverride || getDefaultCallbackBaseUrl()).trim().replace(/\/+$/, '');
  const token = (tokenOverride || getCallbackToken() || DEFAULT_MPESA_CONFIG.callbackToken).trim();
  return buildTenantCallbackUrl(base, token);
}

function validateCallbackUrl(url: string, env: MpesaEnvironment): string | null {
  return validateTenantCallbackUrl(url, env);
}

const normalizeEnv = normalizeMpesaEnv;
const normalizeTxType = normalizeMpesaTxType;

const EGERTON_ALIASES = ['campus-cruisers', 'egerton'];

export function isBusinessAllowedByEnv(
  businessId: string,
  slug: string | undefined,
  env: MpesaEnvironment = normalizeEnv(process.env.MPESA_ENV || DEFAULT_MPESA_CONFIG.environment)
): boolean {
  const raw = process.env.MPESA_BUSINESS_IDS?.trim();
  if (!raw) return false;
  const list = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.includes('*')) {
    if (env === 'production') {
      throw new MpesaConfigError(
        'Wildcard MPESA_BUSINESS_IDS=* is forbidden in production. Specify explicit organization IDs/slugs (e.g. campus-cruisers).'
      );
    }
    return true;
  }
  const normId = businessId.trim().toLowerCase();
  const normSlug = slug?.trim().toLowerCase();
  if (list.includes(normId) || (!!normSlug && list.includes(normSlug))) {
    return true;
  }
  // Egerton Campus Cruisers uses ID 'egerton' and alias 'campus-cruisers'
  const isTargetEgerton = EGERTON_ALIASES.includes(normId) || (!!normSlug && EGERTON_ALIASES.includes(normSlug));
  const listHasEgerton = list.some((item) => EGERTON_ALIASES.includes(item));
  return isTargetEgerton && listHasEgerton;
}

export class MpesaConfigError extends Error {}

export function getEnvGatewaySummary(): {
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
} {
  const environment = normalizeEnv(process.env.MPESA_ENV || DEFAULT_MPESA_CONFIG.environment);
  const transactionType = normalizeTxType(
    process.env.MPESA_TRANSACTION_TYPE || DEFAULT_MPESA_CONFIG.transactionType,
    environment
  );
  const shortCode = (process.env.MPESA_SHORTCODE || DEFAULT_MPESA_CONFIG.shortCode).trim();
  const partyB =
    (process.env.MPESA_PARTY_B || DEFAULT_MPESA_CONFIG.partyB).trim() ||
    (transactionType === 'CustomerPayBillOnline' ? shortCode : '');
  const consumerKey = (process.env.MPESA_CONSUMER_KEY || DEFAULT_MPESA_CONFIG.consumerKey).trim();
  const consumerSecret = (process.env.MPESA_CONSUMER_SECRET || DEFAULT_MPESA_CONFIG.consumerSecret).trim();
  const passkey = (process.env.MPESA_PASSKEY || DEFAULT_MPESA_CONFIG.passkey).trim();
  const cbTok = getCallbackToken();
  const callbackUrl = buildCallbackUrl() || '';
  const accountReference =
    process.env.MPESA_ACCOUNT_REFERENCE?.trim() ||
    process.env.MPESA_ACCOUNT_REFERENCE_PREFIX?.trim() ||
    '';

  return {
    configured: Boolean(consumerKey && consumerSecret && passkey && shortCode && partyB && callbackUrl),
    environment,
    transactionType,
    shortCode,
    partyB,
    accountReference,
    callbackBaseUrl: extractSafeCallbackBaseUrl(callbackUrl || getDefaultCallbackBaseUrl()),
    hasConsumerKey: Boolean(consumerKey),
    hasConsumerSecret: Boolean(consumerSecret),
    hasPasskey: Boolean(passkey),
    hasCallbackToken: Boolean(cbTok),
  };
}

export async function getTenantGatewaySummary(params: {
  businessId: string;
  slug?: string;
  bizMpesaEnabled: boolean;
  tenantDocData?: TenantMpesaStoredDoc | null;
}): Promise<SafeTenantGatewaySummary> {
  let tenantMpesa = params.tenantDocData;
  if (tenantMpesa === undefined && adminDb) {
    const snap = await adminDb.collection('paymentGatewayConfigs').doc(params.businessId).get();
    tenantMpesa = snap.exists ? ((snap.data()?.mpesa as TenantMpesaStoredDoc) || null) : null;
  }
  let allowedByEnv = false;
  try {
    allowedByEnv = isBusinessAllowedByEnv(params.businessId, params.slug);
  } catch {
    allowedByEnv = false;
  }
  return buildSafeGatewaySummary({
    businessId: params.businessId,
    tenantMpesa,
    allowedByEnv,
    envConfigSummary: allowedByEnv ? getEnvGatewaySummary() : null,
    bizMpesaEnabled: params.bizMpesaEnabled,
  });
}

/**
 * Returns the M-Pesa config for a business, or `null` if M-Pesa is not enabled for it.
 * Throws MpesaConfigError when a tenant gateway exists but is incomplete or invalid.
 *
 * Strict multi-tenant isolation:
 *  - Per-tenant `paymentGatewayConfigs/{businessId}` NEVER inherits secrets, shortCode,
 *    or till `partyB` from `process.env` or another organization's configuration.
 *  - Env var credentials ONLY apply to businesses explicitly listed in `MPESA_BUSINESS_IDS`.
 */
export async function resolveMpesaConfig(
  businessId: string,
  slug?: string,
  options?: ResolveMpesaOptions
): Promise<MpesaConfig | null> {
  const forReconciliation = Boolean(options?.forReconciliation);

  // 0. Check organization status & Super-Admin M-Pesa entitlement on `businesses/{businessId}`
  if (adminDb && !forReconciliation) {
    const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
    if (bizSnap.exists) {
      const biz = bizSnap.data() || {};
      if (biz.status && normalizeBusinessStatus(biz.status) !== 'APPROVED') {
        return null;
      }
      // If Super-Admin explicitly disabled M-Pesa on this organization, block new STK initiation
      if (biz.mpesaEnabled === false || biz.settings?.modules?.mpesaStkPush === false) {
        return null;
      }
    }
  }

  // 1. Per-tenant config in Firestore (strictly isolated — zero fallback to platform/env tills)
  if (adminDb) {
    const snap = await adminDb.collection('paymentGatewayConfigs').doc(businessId).get();
    const m = snap.exists ? (snap.data()?.mpesa as TenantMpesaStoredDoc | undefined) : null;
    if (m && (m.enabled === true || forReconciliation)) {
      const environment = normalizeEnv(m.environment || 'production');
      const shortCode = String(m.shortCode || '').trim();
      const txType = normalizeTxType(m.transactionType, environment);
      const partyB = String(
        m.partyB || (txType === 'CustomerPayBillOnline' ? shortCode : '')
      ).trim();

      const decryptedCallbackToken = decryptTenantMpesaField(
        businessId,
        'callbackToken',
        m.callbackToken
      );
      const safeBase = extractSafeCallbackBaseUrl(m.callbackBaseUrl || m.callbackUrl);
      let callbackUrl = '';
      if (decryptedCallbackToken) {
        callbackUrl = buildCallbackUrl(safeBase || undefined, decryptedCallbackToken) || '';
      } else if (typeof m.callbackUrl === 'string' && m.callbackUrl.trim()) {
        // Legacy un-migrated row fallback (only server-side)
        callbackUrl = m.callbackUrl.trim();
      }
      if (!callbackUrl) {
        const tok = (await resolveCallbackToken(businessId)) || '';
        callbackUrl = buildCallbackUrl(safeBase || undefined, tok) || '';
      }

      const cfg: MpesaConfig = {
        environment,
        consumerKey: decryptTenantMpesaField(businessId, 'consumerKey', m.consumerKey),
        consumerSecret: decryptTenantMpesaField(businessId, 'consumerSecret', m.consumerSecret),
        passkey: decryptTenantMpesaField(businessId, 'passkey', m.passkey),
        shortCode,
        partyB,
        transactionType: txType,
        callbackUrl,
        accountReference: m.accountReference ? String(m.accountReference) : undefined,
        source: 'firestore',
      };
      assertComplete(cfg);
      return cfg;
    }
  }

  // 2. Environment config (ONLY for organizations explicitly listed in MPESA_BUSINESS_IDS)
  const environment = normalizeEnv(process.env.MPESA_ENV || DEFAULT_MPESA_CONFIG.environment);
  const allowedByEnv = isBusinessAllowedByEnv(businessId, slug, environment);
  if (!allowedByEnv) {
    return null;
  }
  if (!forReconciliation && process.env.MPESA_ENABLED?.trim().toLowerCase() === 'false') {
    return null;
  }

  let envCallbackUrl = buildCallbackUrl();
  if (!envCallbackUrl) {
    const resolvedTok = await resolveCallbackToken(businessId);
    if (resolvedTok) envCallbackUrl = buildCallbackUrl(undefined, resolvedTok);
  }

  const shortCode = (process.env.MPESA_SHORTCODE || DEFAULT_MPESA_CONFIG.shortCode).trim();
  const transactionType = normalizeTxType(process.env.MPESA_TRANSACTION_TYPE || DEFAULT_MPESA_CONFIG.transactionType, environment);
  const partyB =
    (process.env.MPESA_PARTY_B || DEFAULT_MPESA_CONFIG.partyB).trim() ||
    (transactionType === 'CustomerPayBillOnline' ? shortCode : '');
  const accountReference =
    process.env.MPESA_ACCOUNT_REFERENCE?.trim() ||
    process.env.MPESA_ACCOUNT_REFERENCE_PREFIX?.trim() ||
    undefined;

  const cfg: MpesaConfig = {
    environment,
    consumerKey: (process.env.MPESA_CONSUMER_KEY || DEFAULT_MPESA_CONFIG.consumerKey).trim(),
    consumerSecret: (process.env.MPESA_CONSUMER_SECRET || DEFAULT_MPESA_CONFIG.consumerSecret).trim(),
    passkey: (process.env.MPESA_PASSKEY || DEFAULT_MPESA_CONFIG.passkey).trim(),
    shortCode,
    partyB,
    transactionType,
    callbackUrl: envCallbackUrl || '',
    accountReference,
    source: 'env',
  };
  assertComplete(cfg);
  return cfg;
}

function assertComplete(cfg: MpesaConfig) {
  const missing: string[] = [];
  if (!cfg.consumerKey) missing.push('consumerKey');
  if (!cfg.consumerSecret) missing.push('consumerSecret');
  if (!cfg.passkey) missing.push('passkey');
  if (!cfg.shortCode) missing.push('shortCode (Store/HO Number)');
  if (!cfg.partyB) {
    missing.push(
      cfg.transactionType === 'CustomerBuyGoodsOnline'
        ? 'partyB (MPESA_PARTY_B Till Number is required for CustomerBuyGoodsOnline)'
        : 'partyB'
    );
  }
  if (!cfg.callbackUrl) missing.push('MPESA_CALLBACK_BASE_URL / MPESA_CALLBACK_TOKEN (min 16 chars)');
  if (missing.length) {
    throw new MpesaConfigError(`M-Pesa config (${cfg.source}) is incomplete: missing ${missing.join(', ')}`);
  }

  if (cfg.environment === 'production') {
    if (cfg.passkey === SANDBOX_PASSKEY) {
      throw new MpesaConfigError('Production M-Pesa config cannot use the public Daraja sandbox passkey.');
    }
    if (cfg.shortCode === SANDBOX_SHORTCODE || cfg.partyB === SANDBOX_SHORTCODE) {
      throw new MpesaConfigError('Production M-Pesa config cannot use the Daraja sandbox shortcode 174379.');
    }
  }

  const urlError = validateCallbackUrl(cfg.callbackUrl, cfg.environment);
  if (urlError) throw new MpesaConfigError(urlError);
}
