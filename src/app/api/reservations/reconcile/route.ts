import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { reconcileStaleReservations } from '@/lib/reconcileStaleReservations';

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_BOOKINGS',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin } = authContext!;
    const body = await req.json().catch(() => ({}));

    const dryRun = body.dryRun !== false; // defaults to true unless explicitly false
    const targetBusinessId = isPlatformAdmin ? (body.businessId || undefined) : businessId;

    const report = await reconcileStaleReservations(dryRun, targetBusinessId);

    return NextResponse.json({
      success: true,
      message: dryRun
        ? 'Dry run completed. Review report for affected items before setting dryRun: false.'
        : 'Reconciliation completed. Stale reservations expired and orphaned bikes returned to AVAILABLE.',
      report,
    });
  } catch (error: any) {
    console.error('Reconciliation error:', error);
    return NextResponse.json({ error: error.message || 'Failed to reconcile reservations' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const commit = req.nextUrl.searchParams.get('commit') === 'true';
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: commit ? 'MANAGE_BOOKINGS' : 'VIEW_BOOKINGS',
      orgAccessMode: commit ? 'OPERATION' : 'READ',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin } = authContext!;
    const dryRun = !commit;
    const targetBusinessId = isPlatformAdmin ? (req.nextUrl.searchParams.get('businessId') || undefined) : businessId;

    const report = await reconcileStaleReservations(dryRun, targetBusinessId);

    return NextResponse.json({
      success: true,
      dryRun,
      report,
    });
  } catch (error: any) {
    console.error('Reconciliation GET error:', error);
    return NextResponse.json({ error: error.message || 'Failed to inspect stale reservations' }, { status: 500 });
  }
}
