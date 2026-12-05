import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { getIntelligencePolicy, saveIntelligencePolicy } from '@/lib/intelligence/policy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'intel-policy-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_FLEET',
    });
    if (errorResponse) return errorResponse;

    const policy = await getIntelligencePolicy(authContext!.businessId);
    return NextResponse.json({ success: true, policy });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load intelligence policy' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'intel-policy-patch' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_BIKE_CLASSIFICATIONS',
    });
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

    const policy = await saveIntelligencePolicy(
      authContext!.businessId,
      body,
      authContext!.uid,
      authContext!.email
    );
    return NextResponse.json({ success: true, policy });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to update intelligence policy' },
      { status: 500 }
    );
  }
}
