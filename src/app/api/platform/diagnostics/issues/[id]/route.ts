import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { requirePlatformAdmin, serialize, trendFromBuckets } from '@/lib/diagnostics/adminApi';
import { DIAGNOSTICS_COLLECTIONS, type IssueSeverity, type IssueStatus } from '@/lib/diagnostics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

/** GET /api/platform/diagnostics/issues/[id] — issue, sample events and audit trail. */
export async function GET(req: NextRequest, ctx: RouteContext) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { id } = await ctx.params;
  if (!ID_RE.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  try {
    const issueRef = adminDb.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(id);
    const issueSnap = await issueRef.get();
    if (!issueSnap.exists) return NextResponse.json({ error: 'Issue not found' }, { status: 404 });
    const issue = issueSnap.data()!;

    const sampleIds: string[] = Array.isArray(issue.sampleEventIds) ? issue.sampleEventIds.slice(-10) : [];
    const [eventSnaps, actionsSnap, diagnosisSnap, proposalsSnap] = await Promise.all([
      sampleIds.length
        ? adminDb.getAll(...sampleIds.map((eid) => adminDb!.collection(DIAGNOSTICS_COLLECTIONS.events).doc(eid)))
        : Promise.resolve([]),
      adminDb
        .collection(DIAGNOSTICS_COLLECTIONS.actions)
        .where('issueId', '==', id)
        .orderBy('ts', 'desc')
        .limit(30)
        .get()
        .catch(() => null), // index may still be building
      issue.diagnosisId
        ? adminDb.collection(DIAGNOSTICS_COLLECTIONS.diagnoses).doc(issue.diagnosisId).get().catch(() => null)
        : Promise.resolve(null),
      adminDb
        .collection(DIAGNOSTICS_COLLECTIONS.proposals)
        .where('issueId', '==', id)
        .orderBy('createdAt', 'desc')
        .limit(10)
        .get()
        .catch(() => null),
    ]);

    const events = eventSnaps
      .filter((s) => s.exists)
      .map((s) => ({ id: s.id, ...s.data() }))
      .sort((a, b) => {
        const ta = (a as { ts?: Timestamp }).ts?.toMillis?.() ?? 0;
        const tb = (b as { ts?: Timestamp }).ts?.toMillis?.() ?? 0;
        return tb - ta;
      });

    const diagnosis = diagnosisSnap && diagnosisSnap.exists ? { id: diagnosisSnap.id, ...diagnosisSnap.data() } : null;
    const proposals = proposalsSnap ? proposalsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];

    const { hourlyBuckets, userHashSample: _omit, ...rest } = issue;
    void _omit;
    return NextResponse.json(
      serialize({
        issue: { id, ...rest, trend: trendFromBuckets(hourlyBuckets, 72) },
        events,
        actions: actionsSnap ? actionsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [],
        diagnosis,
        proposals,
      })
    );
  } catch (err) {
    console.warn('[Diagnostics] load issue failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load issue' }, { status: 500 });
  }
}

type PatchBody = {
  action?: 'acknowledge' | 'resolve' | 'ignore' | 'snooze' | 'reopen' | 'set_severity';
  note?: string;
  hours?: number;
  severity?: IssueSeverity;
};

/** PATCH /api/platform/diagnostics/issues/[id] — triage actions (all audited). */
export async function PATCH(req: NextRequest, ctx: RouteContext) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  const db = adminDb;

  const { id } = await ctx.params;
  if (!ID_RE.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  let body: PatchBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';

  const issueRef = db.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(id);

  try {
    const result = await db.runTransaction(async (t) => {
      const snap = await t.get(issueRef);
      if (!snap.exists) return { status: 404 as const, error: 'Issue not found' };
      const before = snap.data()!;
      const beforeStatus = before.status as IssueStatus;
      const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
      let afterStatus: IssueStatus = beforeStatus;

      switch (body.action) {
        case 'acknowledge':
          if (beforeStatus === 'NEW' || beforeStatus === 'REGRESSED') afterStatus = 'TRIAGED';
          break;
        case 'resolve':
          afterStatus = 'RESOLVED';
          update.resolvedAt = FieldValue.serverTimestamp();
          update.resolution = note || 'Marked resolved by Super Admin';
          break;
        case 'ignore':
          afterStatus = 'IGNORED';
          update.ignoredReason = note || 'Ignored by Super Admin';
          break;
        case 'snooze': {
          const hours = Math.min(720, Math.max(1, Math.floor(Number(body.hours) || 24)));
          afterStatus = 'SNOOZED';
          update.snoozedUntil = Timestamp.fromMillis(Date.now() + hours * 3_600_000);
          break;
        }
        case 'reopen':
          afterStatus = 'NEW';
          update.snoozedUntil = FieldValue.delete();
          break;
        case 'set_severity': {
          if (!body.severity || !['P0', 'P1', 'P2', 'P3'].includes(body.severity)) {
            return { status: 400 as const, error: 'Invalid severity' };
          }
          update.severity = body.severity;
          update.severityLocked = true;
          break;
        }
        default:
          return { status: 400 as const, error: 'Unknown action' };
      }

      update.status = afterStatus;
      t.update(issueRef, update);
      t.set(db.collection(DIAGNOSTICS_COLLECTIONS.actions).doc(), {
        issueId: id,
        actor: auth.admin!.email || auth.admin!.uid,
        actorUid: auth.admin!.uid,
        action: String(body.action).toUpperCase(),
        before: { status: beforeStatus, severity: before.severity },
        after: { status: afterStatus, ...(body.severity ? { severity: body.severity } : {}) },
        note: note || null,
        ts: FieldValue.serverTimestamp(),
      });
      return { status: 200 as const, newStatus: afterStatus };
    });

    if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, status: result.newStatus });
  } catch (err) {
    console.warn('[Diagnostics] update issue failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to update issue' }, { status: 500 });
  }
}
