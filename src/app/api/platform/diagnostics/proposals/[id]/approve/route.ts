import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requirePlatformAdmin, serialize } from '@/lib/diagnostics/adminApi';
import { DIAGNOSTICS_COLLECTIONS, type ErrorProposal } from '@/lib/diagnostics/types';
import { executeProposal } from '@/lib/diagnostics/playbooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/platform/diagnostics/proposals/[id]/approve
 * Super-Admin approves a proposed fix. If the proposal is a Class A Playbook or Class B Data Patch,
 * it safely executes it, records before/after diffs in errorActions, and transitions the issue to VERIFYING.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  const db = adminDb;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'Missing proposal id' }, { status: 400 });

  let body: { proposalHash?: string; executeImmediately?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body allowed */
  }

  const proposalRef = db.collection(DIAGNOSTICS_COLLECTIONS.proposals).doc(id);
  const snap = await proposalRef.get();
  if (!snap.exists) {
    return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
  }

  const proposal = snap.data() as ErrorProposal;
  if (proposal.status === 'APPLIED') {
    return NextResponse.json({ error: 'Proposal has already been applied.' }, { status: 409 });
  }

  // Integrity Check: ensure proposal hasn't been modified since view
  if (body.proposalHash && proposal.proposalHash && body.proposalHash !== proposal.proposalHash) {
    return NextResponse.json(
      { error: 'Proposal hash mismatch. The recommendation was updated since you loaded it. Please refresh and review.' },
      { status: 409 }
    );
  }

  const actorEmail = auth.admin!.email || auth.admin!.uid;
  const issueId = proposal.issueId;
  const issueRef = db.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(issueId);

  // Mark APPROVED
  await proposalRef.update({
    status: 'APPROVED',
    approvedBy: actorEmail,
    approvedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  const shouldExecute = body.executeImmediately !== false;
  let execResult: { ok: boolean; message: string; details?: Record<string, unknown>; error?: string } = {
    ok: true,
    message: 'Proposal approved by Super-Admin.',
  };

  if (shouldExecute && (proposal.class === 'A' || proposal.class === 'B')) {
    await proposalRef.update({ status: 'APPLYING' });
    execResult = await executeProposal(proposal, actorEmail);

    if (execResult.ok) {
      await proposalRef.update({
        status: 'APPLIED',
        appliedAt: FieldValue.serverTimestamp(),
        resultMessage: execResult.message,
        executionDetails: execResult.details || null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update parent issue to VERIFYING
      await issueRef.update({
        status: 'VERIFYING',
        lastAppliedProposalId: id,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      await proposalRef.update({
        status: 'FAILED',
        resultMessage: execResult.message,
        error: execResult.error || null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      await issueRef.update({
        status: 'FAILED_TO_APPLY',
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  // Audit Action log
  await db.collection(DIAGNOSTICS_COLLECTIONS.actions).add({
    issueId,
    proposalId: id,
    actor: actorEmail,
    actorUid: auth.admin!.uid,
    action: 'APPROVE_PROPOSAL',
    proposalClass: proposal.class,
    proposalTitle: proposal.title,
    executionOutcome: execResult.message,
    executionSuccess: execResult.ok,
    ts: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({
    success: execResult.ok,
    message: execResult.message,
    proposal: serialize({ ...proposal, status: execResult.ok ? 'APPLIED' : 'FAILED' }),
  });
}
