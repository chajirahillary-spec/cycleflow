import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { ingestEvent } from '@/lib/diagnostics/ingest';
import { redactPath } from '@/lib/diagnostics/redact';
import type { Breadcrumb, IssueSeverity, RawErrorEvent } from '@/lib/diagnostics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 24 * 1024;
const NO_CONTENT = () => new NextResponse(null, { status: 204 });

const KIND_CODES: Record<string, string> = {
  uncaught: 'CLIENT_UNCAUGHT_ERROR',
  unhandled_rejection: 'CLIENT_UNHANDLED_REJECTION',
  render: 'CLIENT_RENDER_ERROR',
  fetch_5xx: 'CLIENT_FETCH_5XX',
  network_failure: 'CLIENT_NETWORK_FAILURE',
  logged_error: 'CLIENT_LOGGED_ERROR',
  firestore: 'CLIENT_FIRESTORE_ERROR',
  server_uncaught: 'SERVER_UNCAUGHT_ERROR',
};

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined;

/** Replace id-like path segments so `/fleet/abc123…` and `/fleet/xyz789…` group together. */
function normalizePathForGrouping(path: string): string {
  return path
    .split('?')[0]
    .split('/')
    .map((seg) => (seg.length >= 16 || /^\d{4,}$/.test(seg) ? '[id]' : seg))
    .join('/');
}

function sanitizeBreadcrumbs(input: unknown): Breadcrumb[] {
  if (!Array.isArray(input)) return [];
  const types = new Set(['nav', 'click', 'fetch', 'error', 'log']);
  return input
    .slice(-30)
    .filter((b): b is Record<string, unknown> => !!b && typeof b === 'object')
    .map((b) => ({
      t: typeof b.t === 'number' ? b.t : Date.now(),
      type: (types.has(String(b.type)) ? b.type : 'log') as Breadcrumb['type'],
      msg: str(b.msg, 160) || '',
      data:
        b.data && typeof b.data === 'object'
          ? Object.fromEntries(
              Object.entries(b.data as Record<string, unknown>)
                .slice(0, 6)
                .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
                .map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 80) : (v as number | boolean)])
            )
          : undefined,
    }));
}

function firebaseSeverity(code?: string): IssueSeverity {
  if (code === 'failed-precondition') return 'P1'; // usually a missing index → a feature is broken
  if (code === 'permission-denied' || code === 'resource-exhausted') return 'P2';
  return 'P3';
}

/**
 * POST /api/telemetry/error — public (anonymous portal customers must be able to report).
 * Always answers 204 and reveals nothing. Protected by size cap, schema checks, same-origin check
 * and in-memory + distributed rate limits. Everything is re-redacted server side.
 */
export async function POST(req: NextRequest) {
  try {
    // Same-origin only (browsers always send Origin on POST; non-browser callers are ignored).
    const origin = req.headers.get('origin');
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        return NO_CONTENT();
      }
      if (host && originHost !== host) return NO_CONTENT();
    }

    const ip = getClientIp(req);
    if (!checkRateLimit(ip, { limit: 30, windowMs: 60_000, keyPrefix: 'telemetry-mem' }).success) return NO_CONTENT();

    const declared = Number(req.headers.get('content-length') || 0);
    if (declared > MAX_BODY_BYTES) return NO_CONTENT();
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return NO_CONTENT();

    const isInternalServer = req.headers.get('x-internal-telemetry') === 'server-uncaught';

    // Shared limiter across instances: 60 reports / 10 min / IP (skip for internal server telemetry).
    if (!isInternalServer) {
      const dist = await checkDistributedRateLimit(`telemetry:${ip}`, { limit: 60, windowMs: 10 * 60_000 });
      if (!dist.success) return NO_CONTENT();
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text);
    } catch {
      return NO_CONTENT();
    }
    if (!body || typeof body !== 'object') return NO_CONTENT();

    const kind = str(body.kind, 30) || 'uncaught';
    const code = KIND_CODES[kind];
    const message = str(body.message, 1000);
    if (!code || !message) return NO_CONTENT();

    const page = str(body.page, 500) || '/';
    const apiPath = str(body.apiPath, 300);
    const firebaseCode = str(body.firebaseCode, 60);
    const status = typeof body.status === 'number' ? Math.trunc(body.status) : undefined;
    const method = str(body.method, 10)?.toUpperCase();
    const metadata = (body.metadata && typeof body.metadata === 'object' ? body.metadata : {}) as Record<string, unknown>;
    const routePath = str(metadata.routePath, 300);

    const isServer = body.source === 'server' || isInternalServer;
    const source = isServer ? 'server' : (kind === 'firestore' ? 'firestore' : 'client');

    const defaultRouteKey = apiPath
      ? `fetch:${method || 'GET'} ${normalizePathForGrouping(apiPath)}`
      : `page:${normalizePathForGrouping(page)}`;

    const event: RawErrorEvent = {
      source,
      code: isServer
        ? `NEXT_${String(metadata.routeType || 'unknown').toUpperCase()}_ERROR`
        : (kind === 'firestore' && firebaseCode ? `${code}_${firebaseCode.replace(/[^\w-]/g, '').toUpperCase()}` : code),
      message,
      errorName: str(body.name, 80),
      stack: str(body.stack, 6000),
      digest: str(body.digest, 64),
      routeKey: routePath || defaultRouteKey,
      routePath,
      path: redactPath(page),
      method,
      status,
      userAgent: str(body.ua, 200) || req.headers.get('user-agent') || undefined,
      uid: str(body.uid, 128),
      businessId: str(body.businessId, 80),
      breadcrumbs: sanitizeBreadcrumbs(body.breadcrumbs),
      ...(firebaseCode
        ? { external: { provider: 'firebase', code: firebaseCode }, severity: firebaseSeverity(firebaseCode) }
        : {}),
      context: {
        kind,
        clientTs: typeof body.ts === 'number' ? body.ts : undefined,
        ...metadata,
      },
    };

    await ingestEvent(event);
  } catch {
    /* never reveal anything */
  }
  return NO_CONTENT();
}
