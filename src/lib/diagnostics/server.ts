/**
 * Server-side helpers used by API routes — SERVER ONLY.
 *
 *  - reportIssue():     report a handled / "soft" failure (e.g. the swallowed M-Pesa callback error).
 *  - withApiHandler():  wraps a route handler; reports thrown errors and 5xx responses.
 *  - externalCall():    wraps a third-party API call; records latency + failures per provider.
 *
 * None of these ever throw into the caller and none change the response a route returns for
 * successful requests.
 */

import { after, NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { ingestEvent } from './ingest';
import type { IngestResult, IssueArea, RawErrorEvent } from './types';

function newRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function errorParts(error: unknown): { errorName?: string; message: string; stack?: string; code?: string } {
  if (error instanceof Error) {
    const anyErr = error as Error & { code?: unknown; digest?: unknown };
    return {
      errorName: error.name,
      message: error.message || String(error),
      stack: error.stack,
      code: typeof anyErr.code === 'string' || typeof anyErr.code === 'number' ? String(anyErr.code) : undefined,
    };
  }
  if (typeof error === 'string') return { message: error };
  try {
    return { message: JSON.stringify(error).slice(0, 500) };
  } catch {
    return { message: String(error) };
  }
}

export interface ReportIssueParams extends Omit<RawErrorEvent, 'message' | 'source'> {
  source?: RawErrorEvent['source'];
  /** Human message. Falls back to the error's message. */
  message?: string;
  /** The caught error, if any. */
  error?: unknown;
  /**
   * The request being served. Fills in path/method/user-agent and tells `withApiHandler` that the
   * underlying error was already reported, so it does not also raise a generic "HTTP 5xx" issue.
   */
  req?: Request;
  /**
   * `true` schedules ingest after the response via `after()`. Default `false` (awaited, bounded to
   * ~1.5s by the ingest timeout) — appropriate for money paths.
   */
  background?: boolean;
}

/** Requests whose underlying failure has already been reported (see ReportIssueParams.req). */
const reportedRequests = new WeakSet<object>();
/** Error objects already reported (e.g. by externalCall) so callers can avoid a duplicate issue. */
const reportedErrors = new WeakSet<object>();

export function wasReported(error: unknown): boolean {
  return typeof error === 'object' && error !== null && reportedErrors.has(error);
}

/** Reports an issue. Always resolves; never throws. */
export async function reportIssue(params: ReportIssueParams): Promise<IngestResult> {
  try {
    const { error, background, source, message, req, ...rest } = params;
    const parts = error !== undefined ? errorParts(error) : { message: message || 'Unknown issue' };
    if (req) reportedRequests.add(req);
    let reqPath: string | undefined;
    if (req) {
      try {
        reqPath = new URL(req.url).pathname;
      } catch {
        /* ignore */
      }
    }
    const event: RawErrorEvent = {
      ...rest,
      source: source ?? 'server',
      message: message || parts.message,
      errorName: rest.errorName ?? parts.errorName,
      stack: rest.stack ?? parts.stack,
      code: rest.code ?? parts.code,
      requestId: rest.requestId ?? newRequestId(),
      path: rest.path ?? reqPath,
      method: rest.method ?? req?.method,
      userAgent: rest.userAgent ?? req?.headers.get('user-agent') ?? undefined,
      businessId: rest.businessId ?? req?.headers.get('x-business-id') ?? undefined,
    };

    if (background) {
      try {
        after(async () => {
          await ingestEvent(event);
        });
        return { ok: true };
      } catch {
        /* `after` unavailable (outside a request) — fall through and await */
      }
    }
    return await ingestEvent(event);
  } catch {
    return { ok: false, skipped: 'error' };
  }
}


type RouteHandler<C> = (req: NextRequest, ctx: C) => Promise<Response> | Response;

export interface ApiHandlerOptions {
  area?: IssueArea;
  /** Await the report before responding (use for money paths). Default false. */
  awaitReport?: boolean;
}

async function describeErrorResponse(res: Response): Promise<string> {
  try {
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return `HTTP ${res.status}`;
    const body = (await res.clone().json()) as { error?: unknown; message?: unknown };
    const text = typeof body?.error === 'string' ? body.error : typeof body?.message === 'string' ? body.message : '';
    return text ? text.slice(0, 500) : `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

/**
 * Wraps a route handler:
 *   export const POST = withApiHandler('portal.mpesa.stkpush', async (req, ctx) => { ... });
 */
export function withApiHandler<C = unknown>(
  routeKey: string,
  handler: RouteHandler<C>,
  options: ApiHandlerOptions = {}
): (req: NextRequest, ctx: C) => Promise<Response> {
  return async (req: NextRequest, ctx: C) => {
    const started = Date.now();
    const requestId = newRequestId();
    const base = {
      routeKey,
      area: options.area,
      path: req.nextUrl?.pathname ?? new URL(req.url).pathname,
      method: req.method,
      requestId,
      userAgent: req.headers.get('user-agent') ?? undefined,
      businessId: req.headers.get('x-business-id') ?? undefined,
      background: !options.awaitReport,
    };

    try {
      const res = await handler(req, ctx);
      if (res && res.status >= 500 && !reportedRequests.has(req)) {
        const message = await describeErrorResponse(res);
        void reportIssue({
          ...base,
          message,
          status: res.status,
          durationMs: Date.now() - started,
          code: 'HTTP_5XX_RESPONSE',
        });
      }
      return res;
    } catch (error) {
      await reportIssue({
        ...base,
        error,
        status: 500,
        durationMs: Date.now() - started,
        code: 'UNCAUGHT_ROUTE_ERROR',
      });
      return NextResponse.json({ error: 'Internal Server Error', reference: requestId }, { status: 500 });
    }
  };
}

// ── External provider instrumentation ─────────────────────────────────────────

function hourKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}`;
}

async function recordProviderCall(provider: string, ok: boolean, latencyMs: number): Promise<void> {
  if (!adminDb) return;
  try {
    const hk = hourKey(new Date());
    await adminDb
      .collection('providerMetrics')
      .doc(`${provider}_${hk}`)
      .set(
        {
          provider,
          hour: hk,
          calls: FieldValue.increment(1),
          failures: FieldValue.increment(ok ? 0 : 1),
          totalLatencyMs: FieldValue.increment(Math.round(latencyMs)),
          updatedAt: FieldValue.serverTimestamp(),
          expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
        { merge: true }
      );
  } catch {
    /* metrics are best-effort */
  }
}

export interface ExternalCallMeta {
  provider: 'daraja' | 'gemini' | 'vision' | 'firebase' | 'github' | string;
  endpoint: string;
  /** Extra non-secret context, e.g. { checkoutRequestId }. */
  context?: Record<string, unknown>;
  businessId?: string;
  area?: IssueArea;
  /** Suppress issue creation (still counted in metrics) for outcomes that are expected. */
  isExpectedError?: (error: unknown) => boolean;
}

/**
 * Wraps a third-party call. On failure it reports an `external` issue (grouped by provider+code)
 * and rethrows the original error unchanged so callers keep their existing handling.
 */
export async function externalCall<T>(meta: ExternalCallMeta, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    void recordProviderCall(meta.provider, true, Date.now() - started);
    return result;
  } catch (error) {
    const latency = Date.now() - started;
    void recordProviderCall(meta.provider, false, latency);
    if (!meta.isExpectedError?.(error)) {
      if (typeof error === 'object' && error !== null) reportedErrors.add(error);
      const anyErr = error as { code?: unknown; httpStatus?: unknown } | undefined;
      void reportIssue({
        source: 'external',
        error,
        area: meta.area,
        businessId: meta.businessId,
        routeKey: `${meta.provider}.${meta.endpoint}`,
        code: `EXTERNAL_${meta.provider.toUpperCase()}_FAILED`,
        durationMs: latency,
        external: {
          provider: meta.provider,
          endpoint: meta.endpoint,
          code: typeof anyErr?.code === 'string' || typeof anyErr?.code === 'number' ? anyErr.code : undefined,
          httpStatus: typeof anyErr?.httpStatus === 'number' ? anyErr.httpStatus : undefined,
        },
        context: meta.context,
        background: true,
      });
    }
    throw error;
  }
}
