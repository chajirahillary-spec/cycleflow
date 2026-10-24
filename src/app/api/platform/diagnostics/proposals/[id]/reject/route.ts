import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requirePlatformAdmin } from '@/lib/diagnostics/adminApi';
import { DIAGNOSTICS_COLLECTIONS, type ErrorProposal } from '@/lib/diagnostics/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/platform/diagnostics/proposals/[id]/reject
 * Super-Admin rejects a proposed fix with an optional explanation note.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  const db = adminDb;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'Missing proposal id' }, { status: 400 });

  let body: { reason?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* allowed */
  }

  const proposalRef = db.collection(DIAGNOSTICS_COLLECTIONS.proposals).doc(id);
  const snap = await proposalRef.get();
  if (!snap.exists) {
    return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
  }

  const proposal = snap.data() as ErrorProposal;
  const actorEmail = auth.admin!.email || auth.admin!.uid;
  const reason = String(body.reason || 'Rejected by Super-Admin').slice(0, 500);

  await proposalRef.update({
    status: 'REJECTED',
    rejectedBy: actorEmail,
    rejectedReason: reason,
    rejectedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await db.collection(DIAGNOSTICS_COLLECTIONS.actions).add({
    issueId: proposal.issueId,
    proposalId: id,
    actor: actorEmail,
    actorUid: auth.admin!.uid,
    action: 'REJECT_PROPOSAL',
    reason,
    ts: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ success: true, message: 'Proposal rejected' });
}
