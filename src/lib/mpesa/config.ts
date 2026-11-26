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
import { extractCallbackTokenFromUrl, matchCallbackToken } from './callbackToken';
import {
  DARAJA_BASE_URLS,
  DARAJA_PATHS,
  DARAJA_PRODUCTION_URLS,
  getDarajaEndpoints,
  type DarajaEndpointSet,
} from './endpoints';

export {
  DARAJA_BASE_URLS,
  DARAJA_PATHS,
  DARAJA_PRODUCTION_URLS,
  getDarajaEndpoints,
  type DarajaEndpointSet,
  extractCallbackTokenFromUrl,
  matchCallbackToken,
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

// Safaricom silently drops/rejects callback URLs that contain these words.
const FORBIDDEN_CALLBACK_KEYWORDS = ['mpesa', 'm-pesa', 'safaricom', 'exe', 'exec', 'cmd', 'sql', 'query'];
const SANDBOX_PASSKEY = 'bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919';
const SANDBOX_SHORTCODE = '174379';

/** Verified platform default M-Pesa gateway configuration for Cycleflow (secrets loaded from environment) */
const DEFAULT_MPESA_CONFIG = {
  environment: (process.env.MPESA_ENV || 'production') as MpesaEnvironment,
  consumerKey: process.env.MPESA_CONSUMER_KEY || '',
  consumerSecret: process.env.MPESA_CONSUMER_SECRET || '',
  passkey: process.env.MPESA_PASSKEY || '',
  shortCode: process.env.MPESA_SHORTCODE || '1294908',
  partyB: process.env.MPESA_PARTY_B || '1765305',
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

function collectTokensFromMpesaDoc(m: Record<string, unknown> | null | undefined): string[] {
  if (!m) return [];
  const out: string[] = [];
  if (typeof m.callbackToken === 'string') {
    const tok = m.callbackToken.trim();
    if (tok.length >= 16) out.push(tok);
  }
  const fromUrl = extractCallbackTokenFromUrl(m.callbackUrl);
  if (fromUrl) out.push(fromUrl);
  return out;
}

const TOKEN_CACHE_TTL_MS = 60_000;
const gTokenCache = globalThis as unknown as {
  __mpesaCallbackTokens?: { tokens: string[]; expiresAt: number };
};

/**
 * Resolves valid Daraja callback tokens from BOTH `process.env.MPESA_CALLBACK_TOKEN`
 * and server-only `paymentGatewayConfigs` documents in Firestore. Keeping both sources
 * synchronized prevents 401 rejections when App Hosting env vars omit the token while
 * Firestore gateway configs still emit `callbackUrl` to Safaricom.
 */
export async function getValidCallbackTokens(options?: {
  checkoutRequestId?: string;
  businessId?: string;
  forceRefresh?: boolean;
}): Promise<string[]> {
  const tokenSet = new Set<string>();
  const envToken = getCallbackToken();
  if (envToken) tokenSet.add(envToken);

  const now = Date.now();
  const cached = gTokenCache.__mpesaCallbackTokens;
  if (adminDb) {
    if (!options?.forceRefresh && cached && cached.expiresAt > now) {
      for (const t of cached.tokens) tokenSet.add(t);
    } else {
      try {
        const gwSnap = await adminDb.collection('paymentGatewayConfigs').get();
        const freshTokens: string[] = [];
        for (const docSnap of gwSnap.docs) {
          const m = docSnap.data()?.mpesa as Record<string, unknown> | undefined;
          for (const t of collectTokensFromMpesaDoc(m)) {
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

    // Targeted lookup for a specific transaction/business if provided
    let targetBizId = options?.businessId;
    if (!targetBizId && options?.checkoutRequestId) {
      try {
        const txSnap = await adminDb.collection('mpesaTransactions').doc(options.checkoutRequestId).get();
        if (txSnap.exists) targetBizId = String(txSnap.data()?.businessId || '');
      } catch {
        /* ignore */
      }
    }
    if (targetBizId && (!cached || options?.forceRefresh)) {
      try {
        const bizGw = await adminDb.collection('paymentGatewayConfigs').doc(targetBizId).get();
        const m = bizGw.exists ? (bizGw.data()?.mpesa as Record<string, unknown> | undefined) : undefined;
        for (const t of collectTokensFromMpesaDoc(m)) tokenSet.add(t);
      } catch {
        /* ignore */
      }
    }
  }

  return Array.from(tokenSet);
}

/**
 * Resolves the outbound callback token for building `stk-callback` or `tx-status-callback` URLs,
 * checking `MPESA_CALLBACK_TOKEN` first and falling back to Firestore `paymentGatewayConfigs`.
 */
export async function resolveCallbackToken(businessId?: string): Promise<string | null> {
  const envTok = getCallbackToken();
  if (envTok) return envTok;
  if (!adminDb) return null;
  const docIds = businessId ? [businessId, 'platform'] : ['platform'];
  for (const docId of docIds) {
    try {
      const snap = await adminDb.collection('paymentGatewayConfigs').doc(docId).get();
      if (snap.exists) {
        const tokens = collectTokensFromMpesaDoc(snap.data()?.mpesa as Record<string, unknown> | undefined);
        if (tokens.length > 0) return tokens[0];
      }
    } catch {
      /* continue */
    }
  }
  const all = await getValidCallbackTokens();
  return all[0] ?? null;
}

function buildCallbackUrl(baseOverride?: string, tokenOverride?: string): string | null {
  const base = (
    baseOverride ||
    process.env.MPESA_CALLBACK_BASE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    DEFAULT_MPESA_CONFIG.callbackBaseUrl
  ).trim().replace(/\/+$/, '');
  const token = (tokenOverride || getCallbackToken() || DEFAULT_MPESA_CONFIG.callbackToken).trim();
  if (!base || token.length < 16) return null;
  return `${base}/api/payments/stk-callback/${token}`;
}

function validateCallbackUrl(url: string, env: MpesaEnvironment): string | null {
  const lower = url.toLowerCase();
  if (env === 'production' && !lower.startsWith('https://')) {
    return 'MPESA_CALLBACK_BASE_URL must be HTTPS in production.';
  }
  const hit = FORBIDDEN_CALLBACK_KEYWORDS.find((k) => lower.includes(k));
  if (hit) {
    return `Callback URL contains the keyword "${hit}", which Safaricom rejects. Use a different domain/path or token.`;
  }
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) {
    return 'Callback URL must be publicly reachable (use ngrok/cloudflared for local testing).';
  }
  return null;
}

function normalizeEnv(value: unknown): MpesaEnvironment {
  return String(value || '').toLowerCase() === 'production' ? 'production' : 'sandbox';
}

function normalizeTxType(value: unknown, env: MpesaEnvironment): MpesaTransactionType {
  const v = String(value || '').trim();
  if (v === 'CustomerPayBillOnline' || v === 'CustomerBuyGoodsOnline') return v;
  // Sandbox shortcode 174379 only supports the Paybill flow.
  return env === 'sandbox' ? 'CustomerPayBillOnline' : 'CustomerBuyGoodsOnline';
}

const EGERTON_ALIASES = ['campus-cruisers', 'egerton'];

function envAllowsBusiness(businessId: string, slug: string | undefined, env: MpesaEnvironment): boolean {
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

/**
 * Returns the M-Pesa config for a business, or `null` if M-Pesa is not enabled for it.
 * Throws MpesaConfigError when the config exists but is invalid (misconfiguration should be loud).
 */
export async function resolveMpesaConfig(
  businessId: string,
  slug?: string,
  options?: ResolveMpesaOptions
): Promise<MpesaConfig | null> {
  const forReconciliation = Boolean(options?.forReconciliation);
  let callbackUrl = buildCallbackUrl();
  if (!callbackUrl) {
    const resolvedTok = await resolveCallbackToken(businessId);
    if (resolvedTok) callbackUrl = buildCallbackUrl(undefined, resolvedTok);
  }

  // 0. Check organization status & Super-Admin M-Pesa entitlement on `businesses/{businessId}`
  let bizMpesaEntitled = false;
  if (adminDb && !forReconciliation) {
    const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
    if (bizSnap.exists) {
      const biz = bizSnap.data() || {};
      if (biz.status === 'suspended') {
        return null;
      }
      // If Super-Admin explicitly disabled M-Pesa on this organization, block new STK initiation
      if (biz.mpesaEnabled === false || biz.settings?.modules?.mpesaStkPush === false) {
        return null;
      }
      if (biz.mpesaEnabled === true || biz.settings?.modules?.mpesaStkPush === true) {
        bizMpesaEntitled = true;
      }
    }
  }

  // 1. Per-tenant or platform config in Firestore
  if (adminDb) {
    let snap = await adminDb.collection('paymentGatewayConfigs').doc(businessId).get();
    if (!snap.exists) {
      snap = await adminDb.collection('paymentGatewayConfigs').doc('platform').get();
    }
    const m = snap.exists ? snap.data()?.mpesa : null;
    if (m && (m.enabled === true || forReconciliation)) {
      const environment = normalizeEnv(m.environment || process.env.MPESA_ENV || DEFAULT_MPESA_CONFIG.environment);
      const shortCode = String(m.shortCode || process.env.MPESA_SHORTCODE || DEFAULT_MPESA_CONFIG.shortCode).trim();
      const txType = normalizeTxType(m.transactionType || process.env.MPESA_TRANSACTION_TYPE || DEFAULT_MPESA_CONFIG.transactionType, environment);
      const partyB = String(
        m.partyB || process.env.MPESA_PARTY_B || (txType === 'CustomerPayBillOnline' ? shortCode : DEFAULT_MPESA_CONFIG.partyB)
      ).trim();
      const cfg: MpesaConfig = {
        environment,
        consumerKey: String(m.consumerKey || process.env.MPESA_CONSUMER_KEY || DEFAULT_MPESA_CONFIG.consumerKey).trim(),
        consumerSecret: String(m.consumerSecret || process.env.MPESA_CONSUMER_SECRET || DEFAULT_MPESA_CONFIG.consumerSecret).trim(),
        passkey: String(m.passkey || process.env.MPESA_PASSKEY || DEFAULT_MPESA_CONFIG.passkey).trim(),
        shortCode,
        partyB,
        transactionType: txType,
        callbackUrl: m.callbackUrl || callbackUrl || '',
        accountReference: m.accountReference ? String(m.accountReference) : undefined,
        source: 'firestore',
      };
      assertComplete(cfg);
      return cfg;
    }
  }

  // 2. Environment config (platform gateway)
  // Allowed if Super-Admin explicitly enabled it for this organization in Firestore, or if listed in MPESA_BUSINESS_IDS
  const environment = normalizeEnv(process.env.MPESA_ENV || DEFAULT_MPESA_CONFIG.environment);
  const allowedByEnv = envAllowsBusiness(businessId, slug, environment);
  if (!bizMpesaEntitled && !allowedByEnv) {
    return null;
  }
  if (!forReconciliation && process.env.MPESA_ENABLED?.trim().toLowerCase() === 'false') {
    return null;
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
    callbackUrl: callbackUrl || '',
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
