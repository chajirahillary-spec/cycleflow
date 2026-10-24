/**
 * Diagnostics ingest pipeline — SERVER ONLY.
 *
 *   RawErrorEvent → noise/expected filter → redact → fingerprint → throttle → Firestore
 *
 * Design rules (see implementation_plan.md §4, §6):
 *  - NEVER throws and NEVER blocks a request for long. A hard timeout + circuit breaker guard it.
 *  - State lives in Firestore (the app runs on several short-lived instances).
 *  - Hot fingerprints are coalesced per instance so one error storm cannot hammer a single doc.
 *  - Everything stored has already been redacted.
 */

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import {
  DEFAULT_DIAGNOSTICS_SETTINGS,
  DIAGNOSTICS_COLLECTIONS,
  DIAGNOSTICS_SETTINGS_DOC,
  type DiagnosticsSettings,
  type IngestResult,
  type IssueStatus,
  type RawErrorEvent,
} from './types';
import { redactPath, redactRecord, redactString, redactStack } from './redact';
import { computeFingerprint, hashIdentifier } from './fingerprint';
import { businessFromPath, deriveArea, deriveSeverity, isExpectedOutcome, isNoise } from './triage';

const INGEST_TIMEOUT_MS = 1500;
const SETTINGS_TTL_MS = 60_000;
const MAX_SAMPLE_IDS = 25;
const MAX_BUSINESS_IDS = 20;
const HOURLY_BUCKET_KEEP = 72;
/** Write at most one Firestore update per fingerprint per instance in this window (coalesce the rest). */
const COALESCE_WINDOW_MS = 3_000;
/** Per-instance hard cap, protects Firestore from an error storm. */
const MAX_INGESTS_PER_MINUTE = 120;
/** Circuit breaker: after this many consecutive Firestore failures, pause capture for a while. */
const BREAKER_THRESHOLD = 5;
const BREAKER_PAUSE_MS = 60_000;

const g = globalThis as unknown as { __cfDiag?: DiagState };
interface DiagState {
  settings?: { value: DiagnosticsSettings; at: number };
  coalesce: Map<string, { lastWrite: number; pending: number }>;
  minuteWindowStart: number;
  minuteCount: number;
  consecutiveFailures: number;
  breakerOpenUntil: number;
}
const state: DiagState = (g.__cfDiag ??= {
  coalesce: new Map(),
  minuteWindowStart: 0,
  minuteCount: 0,
  consecutiveFailures: 0,
  breakerOpenUntil: 0,
});

export async function getDiagnosticsSettings(): Promise<DiagnosticsSettings> {
  const now = Date.now();
  if (state.settings && now - state.settings.at < SETTINGS_TTL_MS) return state.settings.value;
  let value = DEFAULT_DIAGNOSTICS_SETTINGS;
  try {
    if (adminDb) {
      const snap = await adminDb
        .collection(DIAGNOSTICS_COLLECTIONS.settings)
        .doc(DIAGNOSTICS_SETTINGS_DOC)
        .get();
      if (snap.exists) value = { ...DEFAULT_DIAGNOSTICS_SETTINGS, ...(snap.data() as Partial<DiagnosticsSettings>) };
    }
  } catch {
    /* use defaults */
  }
  state.settings = { value, at: now };
  return value;
}

function withinInstanceBudget(): boolean {
  const now = Date.now();
  if (now - state.minuteWindowStart > 60_000) {
    state.minuteWindowStart = now;
    state.minuteCount = 0;
  }
  state.minuteCount += 1;
  return state.minuteCount <= MAX_INGESTS_PER_MINUTE;
}

function hourKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}`;
}

/** Public entry point. Always resolves; never throws. */
export async function ingestEvent(raw: RawErrorEvent): Promise<IngestResult> {
  try {
    return await Promise.race<IngestResult>([
      doIngest(raw),
      new Promise<IngestResult>((resolve) => setTimeout(() => resolve({ ok: false, skipped: 'error' }), INGEST_TIMEOUT_MS)),
    ]);
  } catch {
    state.consecutiveFailures += 1;
    if (state.consecutiveFailures >= BREAKER_THRESHOLD) state.breakerOpenUntil = Date.now() + BREAKER_PAUSE_MS;
    return { ok: false, skipped: 'error' };
  }
}

async function doIngest(raw: RawErrorEvent): Promise<IngestResult> {
  if (!adminDb) return { ok: false, skipped: 'error' };
  const db = adminDb;

  if (Date.now() < state.breakerOpenUntil) return { ok: false, skipped: 'circuit_open' };
  if (!withinInstanceBudget()) return { ok: false, skipped: 'throttled' };

  // Local development usually points at the real Firestore project — don't pollute production data
  // unless explicitly requested (DIAGNOSTICS_CAPTURE_DEV=1).
  if (process.env.NODE_ENV !== 'production' && process.env.DIAGNOSTICS_CAPTURE_DEV !== '1') {
    return { ok: false, skipped: 'disabled' };
  }

  const settings = await getDiagnosticsSettings();
  if (!settings.enabled) return { ok: false, skipped: 'disabled' };

  if (isNoise(raw)) return { ok: false, skipped: 'noise' };

  const expected = isExpectedOutcome(raw);
  const area = deriveArea(raw);
  const severity = expected ? 'P3' : deriveSeverity(raw, area);

  // ── Redact everything before it touches storage ──
  const message = redactString(raw.message, 1000);
  const stack = raw.stack ? redactStack(raw.stack) : undefined;
  const safePath = raw.path ? redactPath(raw.path) : undefined;
  const businessId = (raw.businessId || businessFromPath(raw.path) || '').slice(0, 80) || undefined;

  const redactedForFingerprint: RawErrorEvent = { ...raw, message, stack };
  const fingerprint = computeFingerprint(redactedForFingerprint);

  // ── Per-instance coalescing for hot fingerprints ──
  const now = Date.now();
  const co = state.coalesce.get(fingerprint);
  if (co && now - co.lastWrite < COALESCE_WINDOW_MS) {
    co.pending += 1;
    return { ok: true, fingerprint, skipped: 'throttled' };
  }
  const extra = co?.pending ?? 0;
  state.coalesce.set(fingerprint, { lastWrite: now, pending: 0 });
  if (state.coalesce.size > 500) {
    // Bound memory: drop the oldest entries.
    for (const k of Array.from(state.coalesce.keys()).slice(0, 250)) state.coalesce.delete(k);
  }
  const increment = 1 + extra;

  const title = (message.split('\n')[0] || raw.errorName || 'Unknown error').slice(0, 160);
  const issueRef = db.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(fingerprint);
  const eventRef = db.collection(DIAGNOSTICS_COLLECTIONS.events).doc();
  const nowDate = new Date();
  const hk = hourKey(nowDate);

  let created = false;
  let writeEvent = false;

  try {
    await db.runTransaction(async (t) => {
      const snap = await t.get(issueRef);
      const existing = snap.exists ? snap.data()! : null;
      const prevCount = Number(existing?.occurrenceCount) || 0;
      const sampleIds: string[] = Array.isArray(existing?.sampleEventIds) ? existing!.sampleEventIds : [];

      // Sample raw events: all of the first 25, then 1 in 20.
      writeEvent = prevCount < MAX_SAMPLE_IDS || (prevCount + increment) % 20 === 0;
      const nextSampleIds = writeEvent ? [...sampleIds, eventRef.id].slice(-MAX_SAMPLE_IDS) : sampleIds;

      const businessIds: string[] = Array.isArray(existing?.affectedBusinessIds) ? existing!.affectedBusinessIds : [];
      const nextBusinessIds =
        businessId && !businessIds.includes(businessId) && businessIds.length < MAX_BUSINESS_IDS
          ? [...businessIds, businessId]
          : businessIds;

      const uidHash = hashIdentifier(raw.uid);
      const userHashes: string[] = Array.isArray(existing?.userHashSample) ? existing!.userHashSample : [];
      const nextUserHashes =
        uidHash && !userHashes.includes(uidHash) && userHashes.length < 200 ? [...userHashes, uidHash] : userHashes;

      // Prune hourly buckets older than 72h.
      const buckets: Record<string, number> = { ...(existing?.hourlyBuckets || {}) };
      buckets[hk] = (buckets[hk] || 0) + increment;
      const keys = Object.keys(buckets).sort();
      while (keys.length > HOURLY_BUCKET_KEEP) delete buckets[keys.shift()!];

      let status: IssueStatus = (existing?.status as IssueStatus) || (expected ? 'IGNORED' : 'NEW');
      if (existing) {
        if (status === 'RESOLVED' || status === 'VERIFYING') status = 'REGRESSED';
        if (status === 'SNOOZED') {
          const until = existing.snoozedUntil?.toMillis?.() ?? 0;
          if (until && until <= Date.now()) status = 'NEW';
        }
      }

      const base = {
        fingerprint,
        title: existing?.title || title,
        source: raw.source,
        area,
        severity: existing?.severity && existing.severityLocked ? existing.severity : severity,
        routeKey: raw.routeKey || existing?.routeKey || null,
        routePath: raw.routePath || existing?.routePath || null,
        code: raw.code || existing?.code || null,
        status,
        expected,
        lastSeenAt: FieldValue.serverTimestamp(),
        lastMessage: message,
        lastBusinessId: businessId ?? existing?.lastBusinessId ?? null,
        occurrenceCount: prevCount + increment,
        affectedBusinessIds: nextBusinessIds,
        userHashSample: nextUserHashes,
        affectedUsersApprox: nextUserHashes.length,
        hourlyBuckets: buckets,
        sampleEventIds: nextSampleIds,
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (!existing) {
        created = true;
        t.set(issueRef, { ...base, firstSeenAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() });
      } else {
        t.set(issueRef, base, { merge: true });
      }

      if (writeEvent) {
        const retentionMs = settings.eventRetentionDays * 24 * 60 * 60 * 1000;
        t.set(eventRef, {
          issueId: fingerprint,
          ts: FieldValue.serverTimestamp(),
          expiresAt: Timestamp.fromMillis(Date.now() + retentionMs),
          source: raw.source,
          area,
          businessId: businessId ?? null,
          uidHash: uidHash ?? null,
          requestId: raw.requestId ? raw.requestId.slice(0, 64) : null,
          routeKey: raw.routeKey ?? null,
          routePath: raw.routePath ?? null,
          path: safePath ?? null,
          method: raw.method ?? null,
          status: raw.status ?? null,
          durationMs: raw.durationMs ?? null,
          errorName: raw.errorName ? redactString(raw.errorName, 120) : null,
          message,
          stack: stack ?? null,
          digest: raw.digest ? raw.digest.slice(0, 64) : null,
          userAgent: raw.userAgent ? raw.userAgent.slice(0, 200) : null,
          breadcrumbs: (raw.breadcrumbs || []).slice(-30).map((b) => ({
            t: b.t,
            type: b.type,
            msg: redactString(b.msg, 200),
            data: redactRecord(b.data as Record<string, unknown> | undefined) ?? null,
          })),
          external: raw.external ? (redactRecord(raw.external as unknown as Record<string, unknown>) ?? null) : null,
          mpesa: raw.mpesa ? (redactRecord(raw.mpesa as unknown as Record<string, unknown>) ?? null) : null,
          context: redactRecord(raw.context) ?? null,
        });
      }
    });
    state.consecutiveFailures = 0;
    return { ok: true, fingerprint, issueCreated: created };
  } catch (err) {
    state.consecutiveFailures += 1;
    if (state.consecutiveFailures >= BREAKER_THRESHOLD) state.breakerOpenUntil = Date.now() + BREAKER_PAUSE_MS;
    // Put the coalesced count back so it is not silently lost.
    const entry = state.coalesce.get(fingerprint);
    if (entry) entry.pending += increment;
    console.warn('[Diagnostics] ingest failed:', err instanceof Error ? err.message : err);
    return { ok: false, fingerprint, skipped: 'error' };
  }
}
