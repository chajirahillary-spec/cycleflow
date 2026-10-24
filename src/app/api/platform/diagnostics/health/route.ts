import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { requirePlatformAdmin, serialize } from '@/lib/diagnostics/adminApi';
import { getDiagnosticsSettings } from '@/lib/diagnostics/ingest';
import { DIAGNOSTICS_COLLECTIONS, OPEN_ISSUE_STATUSES } from '@/lib/diagnostics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_TTL_MS = 30_000;
const g = globalThis as unknown as { __cfDiagHealth?: { at: number; value: unknown } };

function hourKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}`;
}

/** GET /api/platform/diagnostics/health — overview numbers for the Super Admin dashboard. */
export async function GET(req: NextRequest) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  const db = adminDb;

  if (g.__cfDiagHealth && Date.now() - g.__cfDiagHealth.at < CACHE_TTL_MS) {
    return NextResponse.json(g.__cfDiagHealth.value);
  }

  try {
    const since24h = Timestamp.fromMillis(Date.now() - 24 * 3_600_000);

    const [openSnap, txSnap, metricsSnap, heartbeatSnap, settings] = await Promise.all([
      db.collection(DIAGNOSTICS_COLLECTIONS.issues).where('status', 'in', OPEN_ISSUE_STATUSES).limit(500).get(),
      db.collection('mpesaTransactions').where('createdAt', '>=', since24h).limit(1000).get(),
      db
        .collection(DIAGNOSTICS_COLLECTIONS.providerMetrics)
        .where('hour', '>=', hourKey(new Date(Date.now() - 24 * 3_600_000)))
        .limit(200)
        .get(),
      db.collection(DIAGNOSTICS_COLLECTIONS.settings).doc('heartbeat').get(),
      getDiagnosticsSettings(),
    ]);

    // Open issues by severity (ignore customer-caused "expected" outcomes).
    const openBySeverity: Record<string, number> = { P0: 0, P1: 0, P2: 0, P3: 0 };
    const openByArea: Record<string, number> = {};
    let regressed = 0;
    for (const d of openSnap.docs) {
      const x = d.data();
      if (x.expected) continue;
      openBySeverity[x.severity] = (openBySeverity[x.severity] || 0) + 1;
      openByArea[x.area] = (openByArea[x.area] || 0) + 1;
      if (x.status === 'REGRESSED') regressed += 1;
    }

    // M-Pesa health, last 24h.
    const byStatus: Record<string, number> = {};
    let systemErrors = 0;
    let needsReview = 0;
    const settleSeconds: number[] = [];
    for (const d of txSnap.docs) {
      const x = d.data();
      byStatus[x.status] = (byStatus[x.status] || 0) + 1;
      if (x.failureCategory === 'SYSTEM_ERROR') systemErrors += 1;
      if (x.needsReview) needsReview += 1;
      if (x.status === 'SUCCESS' && x.createdAt?.toMillis && x.completedAt?.toMillis) {
        settleSeconds.push((x.completedAt.toMillis() - x.createdAt.toMillis()) / 1000);
      }
    }
    const finished = (byStatus.SUCCESS || 0) + (byStatus.FAILED || 0) + (byStatus.CANCELLED || 0) + (byStatus.TIMEOUT || 0);
    settleSeconds.sort((a, b) => a - b);
    const p50 = settleSeconds.length ? settleSeconds[Math.floor(settleSeconds.length * 0.5)] : null;
    const p95 = settleSeconds.length ? settleSeconds[Math.min(settleSeconds.length - 1, Math.floor(settleSeconds.length * 0.95))] : null;

    // Provider health, last 24h.
    const providers: Record<string, { calls: number; failures: number; avgLatencyMs: number }> = {};
    for (const d of metricsSnap.docs) {
      const x = d.data();
      const p = (providers[x.provider] ||= { calls: 0, failures: 0, avgLatencyMs: 0 });
      p.calls += Number(x.calls) || 0;
      p.failures += Number(x.failures) || 0;
      p.avgLatencyMs += Number(x.totalLatencyMs) || 0; // temporarily the sum
    }
    for (const p of Object.values(providers)) p.avgLatencyMs = p.calls ? Math.round(p.avgLatencyMs / p.calls) : 0;

    const heartbeat = heartbeatSnap.exists ? heartbeatSnap.data()! : null;
    const lastRunMs = heartbeat?.lastRunAt?.toMillis?.() ?? 0;

    const value = serialize({
      generatedAt: new Date().toISOString(),
      captureEnabled: settings.enabled,
      openBySeverity,
      openByArea,
      regressed,
      mpesa: {
        windowHours: 24,
        total: txSnap.size,
        byStatus,
        successRate: finished ? Math.round(((byStatus.SUCCESS || 0) / finished) * 1000) / 10 : null,
        pending: byStatus.PENDING || 0,
        systemErrors,
        needsReview,
        settleSecondsP50: p50 !== null ? Math.round(p50) : null,
        settleSecondsP95: p95 !== null ? Math.round(p95) : null,
        truncated: txSnap.size >= 1000,
      },
      providers,
      detectors: {
        lastRunAt: heartbeat?.lastRunAt ?? null,
        ageMinutes: lastRunMs ? Math.round((Date.now() - lastRunMs) / 60_000) : null,
        stale: !lastRunMs || Date.now() - lastRunMs > 15 * 60_000,
        findings: heartbeat?.findings ?? {},
        errors: heartbeat?.errors ?? [],
      },
    });
    g.__cfDiagHealth = { at: Date.now(), value };
    return NextResponse.json(value);
  } catch (err) {
    console.warn('[Diagnostics] health failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load health data' }, { status: 500 });
  }
}
