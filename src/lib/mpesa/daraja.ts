/**
 * Safaricom Daraja API client (Lipa Na M-Pesa Online / STK Push) — SERVER ONLY.
 *
 * Docs: https://developer.safaricom.co.ke/APIs/MpesaExpressSimulate
 */

import { getDarajaBaseUrl, getDarajaEndpoints, DARAJA_PATHS, type MpesaConfig } from './config';
import { externalCall } from '@/lib/diagnostics/server';

const REQUEST_TIMEOUT_MS = 25_000;

/** Daraja replies that just mean "customer hasn't finished / slow down" — not a platform fault. */
function isDarajaPendingError(err: unknown): boolean {
  if (!(err instanceof DarajaError)) return false;
  const msg = err.message.toLowerCase();
  return err.code === '500.001.1001' || msg.includes('being processed') || msg.includes('spike arrest');
}

// ── OAuth token cache (per environment + consumer key) ──────────────────────
type CachedToken = { token: string; expiresAt: number };
const globalForTokens = globalThis as unknown as { __darajaTokens?: Map<string, CachedToken> };
const tokenCache: Map<string, CachedToken> = globalForTokens.__darajaTokens ?? new Map();
globalForTokens.__darajaTokens = tokenCache;

export class DarajaError extends Error {
  constructor(message: string, public readonly code?: string, public readonly httpStatus?: number) {
    super(message);
  }
}

export async function getAccessToken(cfg: MpesaConfig): Promise<string> {
  const cacheKey = `${cfg.environment}:${cfg.consumerKey}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  return externalCall({ provider: 'daraja', endpoint: 'oauth', area: 'mpesa' }, () => fetchAccessToken(cfg, cacheKey));
}

async function fetchAccessToken(cfg: MpesaConfig, cacheKey: string): Promise<string> {
  const endpoints = getDarajaEndpoints(cfg.environment);
  const auth = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString('base64');
  const res = await fetch(endpoints.oauthClientCredentials, {
    method: 'GET',
    headers: { Authorization: `Basic ${auth}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text) as Record<string, unknown>; } catch { /* non-JSON error body */ }

  if (!res.ok || !data.access_token) {
    throw new DarajaError(
      `Daraja OAuth authentication failed (HTTP ${res.status}). Verify consumer key, secret, and environment.`,
      data.errorCode as string | undefined,
      res.status
    );
  }

  const ttlSeconds = Number(data.expires_in) || 3599;
  const accessToken = String(data.access_token);
  tokenCache.set(cacheKey, {
    token: accessToken,
    // Refresh one minute early to avoid edge-of-expiry failures
    expiresAt: Date.now() + Math.max(60, ttlSeconds - 60) * 1000,
  });
  return accessToken;
}

/** Daraja timestamp: YYYYMMDDHHmmss in Kenya time (EAT). */
export function darajaTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}${get('month')}${get('day')}${get('hour')}${get('minute')}${get('second')}`;
}

function stkPassword(cfg: MpesaConfig, timestamp: string): string {
  return Buffer.from(`${cfg.shortCode}${cfg.passkey}${timestamp}`).toString('base64');
}

async function darajaPost<T>(cfg: MpesaConfig, pathOrUrl: string, body: Record<string, unknown>): Promise<T> {
  const endpoint = pathOrUrl.replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '') || 'unknown';
  return externalCall(
    { provider: 'daraja', endpoint, area: 'mpesa', isExpectedError: isDarajaPendingError },
    () => darajaPostRaw<T>(cfg, pathOrUrl, body)
  );
}

async function darajaPostRaw<T>(cfg: MpesaConfig, pathOrUrl: string, body: Record<string, unknown>): Promise<T> {
  const token = await getAccessToken(cfg);
  const targetUrl = pathOrUrl.startsWith('https://')
    ? pathOrUrl
    : `${getDarajaBaseUrl(cfg.environment)}${pathOrUrl}`;
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text) as Record<string, unknown>; } catch { /* ignore */ }

  if (!res.ok) {
    // Token revoked/expired early — drop it so the next call re-authenticates.
    if (res.status === 401) tokenCache.delete(`${cfg.environment}:${cfg.consumerKey}`);
    const errMsgLower = String(data.errorMessage || data.ResponseDescription || '').toLowerCase();
    const pendingHint = errMsgLower.includes('being processed')
      ? 'Transaction is still being processed'
      : errMsgLower.includes('spike arrest')
        ? 'Spike arrest policy triggered; retry shortly'
        : undefined;
    throw new DarajaError(
      pendingHint || `Daraja gateway request failed (HTTP ${res.status}).`,
      (data.errorCode as string | undefined) || (data.ResponseCode as string | undefined),
      res.status
    );
  }
  return data as T;
}

// ── STK Push ────────────────────────────────────────────────────────────────

export interface StkPushParams {
  amount: number;          // Whole KES, >= 1
  phone: string;           // 2547XXXXXXXX / 2541XXXXXXXX
  accountReference: string; // Shown on the customer's prompt (max 12 chars)
  description: string;     // Max 13 chars
}

export interface StkPushResponse {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;    // "0" = accepted for processing
  ResponseDescription: string;
  CustomerMessage: string;
}

export async function initiateStkPush(cfg: MpesaConfig, p: StkPushParams): Promise<StkPushResponse> {
  const amount = Math.ceil(p.amount);
  if (!Number.isFinite(amount) || amount < 1) throw new DarajaError('Amount must be at least KES 1.');

  const endpoints = getDarajaEndpoints(cfg.environment);
  const timestamp = darajaTimestamp();
  const data = await darajaPost<StkPushResponse>(cfg, endpoints.stkPush, {
    BusinessShortCode: cfg.shortCode,
    Password: stkPassword(cfg, timestamp),
    Timestamp: timestamp,
    TransactionType: cfg.transactionType,
    Amount: amount,
    PartyA: p.phone,
    PartyB: cfg.partyB,
    PhoneNumber: p.phone,
    CallBackURL: cfg.callbackUrl,
    AccountReference: p.accountReference.replace(/[^A-Za-z0-9-]/g, '').slice(0, 12) || 'Payment',
    TransactionDesc: p.description.slice(0, 13) || 'Payment',
  });

  if (String(data.ResponseCode) !== '0' || !data.CheckoutRequestID) {
    throw new DarajaError(data.ResponseDescription || 'STK push was not accepted', String(data.ResponseCode));
  }
  return data;
}

// ── STK Query (fallback when the callback is late or lost) ───────────────────

export type StkQueryResult =
  | { state: 'pending' }
  | { state: 'final'; resultCode: number; resultDesc: string };

export async function queryStkStatus(cfg: MpesaConfig, checkoutRequestId: string): Promise<StkQueryResult> {
  const endpoints = getDarajaEndpoints(cfg.environment);
  const timestamp = darajaTimestamp();
  try {
    const data = await darajaPost<Record<string, unknown>>(cfg, endpoints.stkPushQuery, {
      BusinessShortCode: cfg.shortCode,
      Password: stkPassword(cfg, timestamp),
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    });
    if (data.ResultCode === undefined || data.ResultCode === null || data.ResultCode === '') {
      return { state: 'pending' };
    }
    return { state: 'final', resultCode: Number(data.ResultCode), resultDesc: String(data.ResultDesc || '') };
  } catch (err) {
    // "500.001.1001 — The transaction is being processed" means the customer hasn't finished yet.
    // Rate limiting (spike arrest) is also treated as "still pending" so we simply retry later.
    if (err instanceof DarajaError) {
      const msg = err.message.toLowerCase();
      if (err.code === '500.001.1001' || msg.includes('being processed') || msg.includes('spike arrest')) {
        return { state: 'pending' };
      }
    }
    throw err;
  }
}

// ── Result codes → friendly text ─────────────────────────────────────────────

export type StkFinalStatus = 'SUCCESS' | 'CANCELLED' | 'TIMEOUT' | 'FAILED';

export type StkFailureCategory =
  | 'NONE'
  | 'WRONG_PIN'
  | 'INSUFFICIENT_FUNDS'
  | 'USER_CANCELLED'
  | 'PHONE_UNREACHABLE'
  | 'SUBSCRIBER_LOCKED'
  | 'SYSTEM_ERROR';

export function classifyResultCode(code: number): StkFinalStatus {
  if (code === 0) return 'SUCCESS';
  if (code === 1032) return 'CANCELLED';
  if (code === 1037 || code === 1019) return 'TIMEOUT';
  return 'FAILED';
}

export function classifyFailureCategory(code: number): StkFailureCategory {
  switch (code) {
    case 0:
      return 'NONE';
    case 2001:
      return 'WRONG_PIN';
    case 1:
      return 'INSUFFICIENT_FUNDS';
    case 1032:
      return 'USER_CANCELLED';
    case 1037:
    case 1019:
      return 'PHONE_UNREACHABLE';
    case 1001:
      return 'SUBSCRIBER_LOCKED';
    default:
      return 'SYSTEM_ERROR';
  }
}

export function friendlyResultMessage(code: number, fallback?: string): string {
  switch (code) {
    case 0: return 'Payment received. Thank you!';
    case 1: return 'Insufficient M-Pesa balance on this number. Top up, use Fuliza, or try another number.';
    case 1001: return 'Another M-Pesa prompt is still open on this phone. Complete or dismiss it, then resend.';
    case 1019: return 'The payment prompt expired before PIN entry. Click Resend Prompt to try again.';
    case 1025:
    case 9999: return 'M-Pesa could not complete the request. Please resend the prompt.';
    case 1032: return 'The M-Pesa prompt was cancelled on the phone.';
    case 1037: return 'Phone could not be reached. Ensure the screen is unlocked and has network signal, then resend.';
    case 2001: return 'Incorrect M-Pesa PIN entered. No money was deducted — resend prompt to try again.';
    default: return fallback || 'The M-Pesa payment did not complete. Please try again.';
  }
}

