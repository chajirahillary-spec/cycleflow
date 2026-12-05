import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { assertGroupPermissionOrLog } from '@/lib/groupCheckoutAuth';
import { syncGroupObligationsAndSummary } from '@/lib/payments/groupObligations';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { id: groupId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const viewDenied = await assertGroupPermissionOrLog(authContext!, 'GROUP_CHECKOUT_RETURN', {
      action: 'sync-group-obligations',
      groupCheckoutId: groupId,
    });
    if (viewDenied) return viewDenied;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const groupSnap = await adminDb.collection('groupCheckouts').doc(groupId).get();
    if (!groupSnap.exists) {
      return NextResponse.json({ error: 'Group check-out not found' }, { status: 404 });
    }
    const groupData = groupSnap.data()!;
    if (!authContext!.isPlatformAdmin && groupData.businessId !== authContext!.businessId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const summary = await syncGroupObligationsAndSummary(groupId);
    return NextResponse.json({ success: true, paymentSummary: summary });
  } catch (error: any) {
    console.error('Sync group obligations error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to sync group payment obligations' },
      { status: 500 }
    );
  }
}
