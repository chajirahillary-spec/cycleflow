import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { requirePlatformAdmin } from '@/lib/diagnostics/adminApi';
import { getDiagnosticsSettings } from '@/lib/diagnostics/ingest';
import {
  DEFAULT_DIAGNOSTICS_SETTINGS,
  DIAGNOSTICS_COLLECTIONS,
  DIAGNOSTICS_SETTINGS_DOC,
  type DiagnosticsSettings,
} from '@/lib/diagnostics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/platform/diagnostics/settings */
export async function GET(req: NextRequest) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  return NextResponse.json({ settings: await getDiagnosticsSettings(), defaults: DEFAULT_DIAGNOSTICS_SETTINGS });
}

const clampInt = (v: unknown, min: number, max: number): number | undefined => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
};

/** PUT /api/platform/diagnostics/settings — kill switch + thresholds (audited). */
export async function PUT(req: NextRequest) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  let body: Partial<DiagnosticsSettings>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const patch: Partial<DiagnosticsSettings> = {};
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
  const retention = clampInt(body.eventRetentionDays, 1, 365);
  if (retention !== undefined) patch.eventRetentionDays = retention;
  const stkMin = clampInt(body.stuckStkMinutes, 2, 120);
  if (stkMin !== undefined) patch.stuckStkMinutes = stkMin;
  const bookingHours = clampInt(body.stuckBookingHours, 1, 168);
  if (bookingHours !== undefined) patch.stuckBookingHours = bookingHours;
  const spike = clampInt(body.failureSpikeThreshold, 2, 100);
  if (spike !== undefined) patch.failureSpikeThreshold = spike;

  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'No valid settings supplied' }, { status: 400 });

  try {
    const before = await getDiagnosticsSettings();
    await adminDb
      .collection(DIAGNOSTICS_COLLECTIONS.settings)
      .doc(DIAGNOSTICS_SETTINGS_DOC)
      .set({ ...patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.admin!.email || auth.admin!.uid }, { merge: true });
    await adminDb.collection(DIAGNOSTICS_COLLECTIONS.actions).add({
      issueId: null,
      actor: auth.admin!.email || auth.admin!.uid,
      actorUid: auth.admin!.uid,
      action: 'UPDATE_SETTINGS',
      before,
      after: patch,
      ts: FieldValue.serverTimestamp(),
    });
    // The ingest cache refreshes within ~60s per instance.
    return NextResponse.json({ success: true, settings: { ...before, ...patch } });
  } catch (err) {
    console.warn('[Diagnostics] save settings failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 });
  }
}
