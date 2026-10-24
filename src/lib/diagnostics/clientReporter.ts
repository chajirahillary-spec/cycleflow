/**
 * Browser-side diagnostics reporter. CLIENT ONLY.
 *
 * Captures: window errors, unhandled rejections, failed same-origin /api calls (5xx / network),
 * logged Errors (console.error with an Error or Firebase error code), plus a breadcrumb trail of
 * navigation, clicks (label only — never input values) and fetch outcomes.
 *
 * Rules:
 *  - Never throws, never logs via console.error (would recurse), never blocks the UI.
 *  - Capped per session and per signature so a render loop cannot flood the server.
 *  - Disabled in development unless NEXT_PUBLIC_DIAGNOSTICS_DEV=1 (avoids polluting prod data).
 */

import type { Breadcrumb } from './types';

export type ClientErrorKind =
  | 'uncaught'
  | 'unhandled_rejection'
  | 'render'
  | 'fetch_5xx'
  | 'network_failure'
  | 'logged_error'
  | 'firestore';

export interface ClientErrorInput {
  kind: ClientErrorKind;
  message: string;
  name?: string;
  stack?: string;
  digest?: string;
  status?: number;
  method?: string;
  /** For fetch failures: the API path that failed. */
  apiPath?: string;
  /** Firebase error code, e.g. `permission-denied`. */
  firebaseCode?: string;
}

const ENDPOINT = '/api/telemetry/error';
const MAX_BREADCRUMBS = 30;
const MAX_REPORTS_PER_SESSION = 20;
const MAX_PER_SIGNATURE = 3;

interface ClientState {
  initialized: boolean;
  crumbs: Breadcrumb[];
  reports: number;
  signatures: Map<string, number>;
  uid?: string;
  businessId?: string;
  originalFetch?: typeof fetch;
}

const w = (typeof window !== 'undefined' ? window : undefined) as
  | (Window & { __cfDiagClient?: ClientState })
  | undefined;

function getState(): ClientState | null {
  if (!w) return null;
  return (w.__cfDiagClient ??= { initialized: false, crumbs: [], reports: 0, signatures: new Map() });
}

function enabled(): boolean {
  if (!w) return false;
  if (process.env.NODE_ENV === 'production') return true;
  return process.env.NEXT_PUBLIC_DIAGNOSTICS_DEV === '1';
}

export function addBreadcrumb(type: Breadcrumb['type'], msg: string, data?: Breadcrumb['data']): void {
  const s = getState();
  if (!s) return;
  s.crumbs.push({ t: Date.now(), type, msg: msg.slice(0, 160), data });
  if (s.crumbs.length > MAX_BREADCRUMBS) s.crumbs.splice(0, s.crumbs.length - MAX_BREADCRUMBS);
}

/** Called by a tiny component that knows the signed-in user and active tenant. */
export function setDiagnosticsIdentity(identity: { uid?: string | null; businessId?: string | null }): void {
  const s = getState();
  if (!s) return;
  s.uid = identity.uid || undefined;
  s.businessId = identity.businessId || undefined;
}

function send(payload: Record<string, unknown>): void {
  if (!w) return;
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const ok = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
      if (ok) return;
    }
    const f = getState()?.originalFetch ?? w.fetch.bind(w);
    void f(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* swallow */
  }
}

export function reportClientError(input: ClientErrorInput): void {
  try {
    const s = getState();
    if (!s || !enabled()) return;
    if (s.reports >= MAX_REPORTS_PER_SESSION) return;

    const signature = `${input.kind}|${input.name || ''}|${input.message.slice(0, 120)}|${input.apiPath || ''}`;
    const seen = s.signatures.get(signature) || 0;
    if (seen >= MAX_PER_SIGNATURE) return;
    s.signatures.set(signature, seen + 1);
    s.reports += 1;

    addBreadcrumb('error', `${input.kind}: ${input.message}`.slice(0, 160));

    send({
      ...input,
      message: input.message.slice(0, 1000),
      stack: input.stack?.slice(0, 6000),
      page: w!.location.pathname + w!.location.search,
      uid: s.uid,
      businessId: s.businessId,
      breadcrumbs: s.crumbs.slice(-MAX_BREADCRUMBS),
      ua: navigator.userAgent,
      ts: Date.now(),
    });
  } catch {
    /* swallow */
  }
}

function asError(value: unknown): { name?: string; message: string; stack?: string; code?: string } {
  if (value instanceof Error) {
    const code = (value as Error & { code?: unknown }).code;
    return { name: value.name, message: value.message, stack: value.stack, code: typeof code === 'string' ? code : undefined };
  }
  if (typeof value === 'string') return { message: value };
  if (value && typeof value === 'object') {
    const v = value as { message?: unknown; code?: unknown; name?: unknown };
    return {
      name: typeof v.name === 'string' ? v.name : undefined,
      message: typeof v.message === 'string' ? v.message : safeStringify(value),
      code: typeof v.code === 'string' ? v.code : undefined,
    };
  }
  return { message: String(value) };
}

function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v).slice(0, 300);
  } catch {
    return '[unserializable]';
  }
}

/** Convenience for Firestore listener / promise error handlers. */
export function reportFirestoreError(error: unknown, where?: string): void {
  const e = asError(error);
  reportClientError({
    kind: 'firestore',
    name: e.name,
    message: `${where ? `[${where}] ` : ''}${e.message}`,
    stack: e.stack,
    firebaseCode: e.code?.replace(/^firestore\//, ''),
  });
}

const FIREBASE_CODE_RE = /^(permission-denied|failed-precondition|resource-exhausted|unavailable|deadline-exceeded|unauthenticated|auth\/[\w-]+|storage\/[\w-]+)$/;

function describeTarget(el: Element | null): string {
  if (!el) return '';
  const target = (el.closest('button,a,[role="button"]') as HTMLElement | null) ?? (el as HTMLElement);
  const label =
    target.getAttribute('aria-label') ||
    (target.tagName === 'INPUT' ? '' : (target.textContent || '').trim().slice(0, 40)) ||
    target.getAttribute('title') ||
    '';
  return `${target.tagName.toLowerCase()}${label ? `: ${label}` : ''}`;
}

function apiPathOf(url: string): string | null {
  try {
    const u = new URL(url, w!.location.href);
    if (u.origin !== w!.location.origin) return null;
    if (!u.pathname.startsWith('/api/') || u.pathname.startsWith('/api/telemetry')) return null;
    return u.pathname;
  } catch {
    return null;
  }
}

/** Idempotent. Call once from instrumentation-client.ts. */
export function initClientDiagnostics(): void {
  const s = getState();
  if (!s || !w || s.initialized) return;
  s.initialized = true;

  try {
    addBreadcrumb('nav', `load ${w.location.pathname}`);

    w.addEventListener('error', (event) => {
      // Resource-load errors (img/script) have no `error`; skip them.
      if (!event.error && !event.message) return;
      const e = asError(event.error ?? event.message);
      reportClientError({ kind: 'uncaught', name: e.name, message: e.message, stack: e.stack });
    });

    w.addEventListener('unhandledrejection', (event) => {
      const e = asError(event.reason);
      const isFirebase = !!e.code && FIREBASE_CODE_RE.test(e.code);
      reportClientError({
        kind: isFirebase ? 'firestore' : 'unhandled_rejection',
        name: e.name,
        message: e.message,
        stack: e.stack,
        firebaseCode: isFirebase ? e.code : undefined,
      });
    });

    w.document.addEventListener(
      'click',
      (ev) => {
        const label = describeTarget(ev.target as Element | null);
        if (label) addBreadcrumb('click', label);
      },
      { capture: true, passive: true }
    );

    // Errors logged (not thrown): only Errors / Firebase-coded objects, never plain strings.
    const originalConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      try {
        for (const arg of args) {
          if (arg instanceof Error || (arg && typeof arg === 'object' && typeof (arg as { code?: unknown }).code === 'string')) {
            const e = asError(arg);
            const isFirebase = !!e.code && FIREBASE_CODE_RE.test(e.code);
            reportClientError({
              kind: isFirebase ? 'firestore' : 'logged_error',
              name: e.name,
              message: e.message,
              stack: e.stack,
              firebaseCode: isFirebase ? e.code : undefined,
            });
            break;
          }
        }
      } catch {
        /* swallow */
      }
      originalConsoleError(...args);
    };

    // fetch wrapper: breadcrumbs for every same-origin API call; reports 5xx and network failures.
    s.originalFetch = w.fetch.bind(w);
    const original = s.originalFetch;
    w.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const apiPath = apiPathOf(url);
      if (!apiPath) return original(input, init);

      const method = (init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET')).toUpperCase();
      const started = performance.now();
      try {
        const res = await original(input, init);
        const ms = Math.round(performance.now() - started);
        addBreadcrumb('fetch', `${method} ${apiPath} → ${res.status}`, { status: res.status, ms });
        if (res.status >= 500) {
          reportClientError({
            kind: 'fetch_5xx',
            message: `${method} ${apiPath} returned ${res.status}`,
            status: res.status,
            method,
            apiPath,
          });
        }
        return res;
      } catch (err) {
        const e = asError(err);
        const aborted = e.name === 'AbortError';
        const ms = Math.round(performance.now() - started);
        addBreadcrumb('fetch', `${method} ${apiPath} ✕ ${aborted ? 'aborted' : 'network error'}`, { ms });
        if (!aborted) {
          reportClientError({
            kind: 'network_failure',
            name: e.name,
            message: `${method} ${apiPath}: ${e.message}`,
            method,
            apiPath,
          });
        }
        throw err;
      }
    };
  } catch {
    /* never break the app because of diagnostics */
  }
}
