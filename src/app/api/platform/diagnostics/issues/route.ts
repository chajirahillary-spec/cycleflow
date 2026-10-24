import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { requirePlatformAdmin, serialize, trendFromBuckets } from '@/lib/diagnostics/adminApi';
import { DIAGNOSTICS_COLLECTIONS, OPEN_ISSUE_STATUSES, type IssueStatus } from '@/lib/diagnostics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FETCH_LIMIT = 300;
const PAGE_LIMIT = 100;

/**
 * GET /api/platform/diagnostics/issues
 * Query: status, severity, area, source, q, view=open|all (default open)
 * One equality filter is applied in Firestore (indexed); the rest are applied in memory.
 */
export async function GET(req: NextRequest) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const sp = req.nextUrl.searchParams;
  const status = sp.get('status') || '';
  const severity = sp.get('severity') || '';
  const area = sp.get('area') || '';
  const source = sp.get('source') || '';
  const q = (sp.get('q') || '').trim().toLowerCase();
  const view = sp.get('view') === 'all' ? 'all' : 'open';

  try {
    let query: FirebaseFirestore.Query = adminDb.collection(DIAGNOSTICS_COLLECTIONS.issues);
    if (status) query = query.where('status', '==', status);
    else if (severity) query = query.where('severity', '==', severity);
    else if (area) query = query.where('area', '==', area);
    const snap = await query.orderBy('lastSeenAt', 'desc').limit(FETCH_LIMIT).get();

    const sevRank: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
    let issues = snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        title: x.title,
        source: x.source,
        area: x.area,
        severity: x.severity,
        status: x.status as IssueStatus,
        expected: !!x.expected,
        routeKey: x.routeKey ?? null,
        code: x.code ?? null,
        lastMessage: x.lastMessage ?? '',
        occurrenceCount: x.occurrenceCount ?? 0,
        affectedUsersApprox: x.affectedUsersApprox ?? 0,
        affectedBusinessIds: x.affectedBusinessIds ?? [],
        firstSeenAt: x.firstSeenAt,
        lastSeenAt: x.lastSeenAt,
        snoozedUntil: x.snoozedUntil ?? null,
        trend: trendFromBuckets(x.hourlyBuckets, 24),
      };
    });

    if (!status && view === 'open') issues = issues.filter((i) => OPEN_ISSUE_STATUSES.includes(i.status));
    if (severity) issues = issues.filter((i) => i.severity === severity);
    if (area) issues = issues.filter((i) => i.area === area);
    if (source) issues = issues.filter((i) => i.source === source);
    if (q) {
      issues = issues.filter((i) =>
        `${i.title} ${i.lastMessage} ${i.routeKey ?? ''} ${i.code ?? ''}`.toLowerCase().includes(q)
      );
    }

    // Most severe first, then most recent (list is already recency-ordered; sort is stable).
    issues.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));

    return NextResponse.json({ issues: serialize(issues.slice(0, PAGE_LIMIT)), total: issues.length });
  } catch (err) {
    console.warn('[Diagnostics] list issues failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load issues' }, { status: 500 });
  }
}
