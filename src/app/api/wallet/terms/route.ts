import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasEffectivePermission } from '@/lib/customers/directory';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { getOrgWalletConfigBundle } from '@/lib/wallet/config';
import {
  activateOrgWalletTermsVersion,
  listOrgWalletTermsVersions,
  saveOrgWalletTermsDocument,
} from '@/lib/wallet/termsServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/wallet/terms
 * Returns the organization's active Wallet Terms of Service document, full version history,
 * per-version customer acceptance counts, and suggested next version identifier.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'org-wallet-terms-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'VIEW_WALLET_OVERVIEW',
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { businessId } = authContext!;
  const [bundle, termsList] = await Promise.all([
    getOrgWalletConfigBundle(businessId),
    listOrgWalletTermsVersions(businessId),
  ]);
  const canEdit = hasEffectivePermission(authContext!, 'MANAGE_WALLET_SETTINGS');

  return NextResponse.json({
    success: true,
    walletEntitled: bundle.walletEntitled,
    businessName: bundle.businessName,
    businessSlug: bundle.businessSlug,
    canEdit,
    ...termsList,
  });
}

/**
 * PUT /api/wallet/terms
 * Publishes a new versioned Digital Wallet Terms of Service, amends an unaccepted draft version,
 * or switches the active version back to a saved version / platform default.
 */
export async function PUT(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'org-wallet-terms-put' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'MANAGE_WALLET_SETTINGS',
    orgAccessMode: 'OPERATION',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { businessId, uid, email } = authContext!;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const bundle = await getOrgWalletConfigBundle(businessId);
  if (!bundle.walletEntitled) {
    return NextResponse.json(
      { error: 'Digital Wallet has not been activated for this organization by Platform Admin.' },
      { status: 403 }
    );
  }

  const action = String(body.action || 'SAVE_TERMS').trim();

  if (action === 'ACTIVATE_VERSION') {
    const res = await activateOrgWalletTermsVersion({
      businessId,
      version: String(body.version || ''),
      actorUid: uid,
      actorEmail: email || uid,
    });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    const updated = await listOrgWalletTermsVersions(businessId);
    return NextResponse.json({ success: true, ...updated });
  }

  const mode = body.mode === 'AMEND_DRAFT' ? 'AMEND_DRAFT' : 'PUBLISH_NEW_VERSION';
  const res = await saveOrgWalletTermsDocument({
    businessId,
    input: body.document,
    mode,
    changeNote: typeof body.changeNote === 'string' ? body.changeNote : undefined,
    actorUid: uid,
    actorEmail: email || uid,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  const updated = await listOrgWalletTermsVersions(businessId);
  return NextResponse.json({ success: true, ...updated });
}
