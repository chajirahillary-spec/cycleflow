import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createHash } from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { resolveAuthenticatedCustomerWallet } from '@/lib/wallet/accounts';
import { getOrgWalletConfigBundle } from '@/lib/wallet/config';
import { resolveOrgWalletTermsDocument } from '@/lib/wallet/termsServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

function termsAcceptanceDocRef(businessId: string, customerId: string, version: string) {
  const safeVer = version.replace(/[^A-Za-z0-9._-]/g, '_');
  return adminDb!
    .collection('businesses')
    .doc(businessId)
    .collection('walletTermsAcceptances')
    .doc(`${customerId}_${safeVer}`);
}

/**
 * GET /api/portal/[slug]/wallet/terms
 * Returns the full current Digital Wallet Terms of Service document + caller's acceptance record (if signed in).
 */
export async function GET(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'wallet-terms-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { slug } = await ctx.params;
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }
  const business = portalCheck.business;
  const bundle = await getOrgWalletConfigBundle(business.id);
  const activeVersion = bundle.orgSettings.termsVersion || bundle.platformConfig.currentTermsVersion;
  const doc = await resolveOrgWalletTermsDocument(business.id, activeVersion);

  // Ensure canonical platform baseline snapshot is preserved immutably without overwriting prior versions.
  const verRef =
    doc.source === 'ORG_CUSTOM'
      ? adminDb.collection('businesses').doc(business.id).collection('walletTermsVersions').doc(doc.version)
      : adminDb.collection('platformLegalDocuments').doc(`walletTerms_${doc.version}`);
  if (doc.source === 'PLATFORM_DEFAULT') {
    await adminDb
      .collection('platformLegalDocuments')
      .doc(`walletTerms_${doc.version}`)
      .create({
        type: 'WALLET_TERMS',
        version: doc.version,
        effectiveDate: doc.effectiveDate,
        legalReviewStatus: doc.legalReviewStatus,
        title: doc.title,
        subtitle: doc.subtitle,
        sections: doc.sections,
        immutable: true,
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
  }
  void verRef;

  let acceptance: { accepted: boolean; acceptedVersion: string | null; acceptedAt: string | null } = {
    accepted: false,
    acceptedVersion: null,
    acceptedAt: null,
  };

  const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null);
  if (callerAuth && !callerAuth.errorResponse && callerAuth.authContext) {
    const ownerRes = await resolveAuthenticatedCustomerWallet({
      uid: callerAuth.authContext.uid,
      email: callerAuth.authContext.email,
      businessId: business.id,
      createCustomerIfMissing: false,
    });
    if (ownerRes.ok) {
      const snap = await termsAcceptanceDocRef(business.id, ownerRes.owner.customerId, doc.version).get();
      if (snap.exists) {
        const d = snap.data()!;
        acceptance = {
          accepted: true,
          acceptedVersion: String(d.termsVersion || doc.version),
          acceptedAt: (d.acceptedAt as { toDate?: () => Date } | undefined)?.toDate?.()?.toISOString?.() || null,
        };
      }
    }
  }

  return NextResponse.json({
    success: true,
    organization: {
      id: business.id,
      name: bundle.businessName,
      slug: bundle.businessSlug,
      supportPhone: (business.raw?.contactPhone as string) || (business.raw?.phone as string) || null,
      supportEmail: (business.raw?.contactEmail as string) || (business.raw?.email as string) || null,
    },
    terms: doc,
    acceptance,
  });
}

/**
 * POST /api/portal/[slug]/wallet/terms
 * Records explicit, versioned, org-scoped customer acceptance of the current Wallet Terms of Service.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'wallet-terms-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { slug } = await ctx.params;
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }
  const business = portalCheck.business;

  const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true });
  if (callerAuth.errorResponse) return callerAuth.errorResponse;
  const { uid, email } = callerAuth.authContext!;

  const ownerRes = await resolveAuthenticatedCustomerWallet({
    uid,
    email,
    businessId: business.id,
    createCustomerIfMissing: true,
  });
  if (!ownerRes.ok) {
    return NextResponse.json({ error: ownerRes.error, code: ownerRes.code }, { status: ownerRes.status });
  }

  const body = await req.json().catch(() => null);
  const acceptedVersion = String(body?.termsVersion || '').trim();
  const bundle = await getOrgWalletConfigBundle(business.id);
  const activeVersion = bundle.orgSettings.termsVersion || bundle.platformConfig.currentTermsVersion;

  if (!acceptedVersion || acceptedVersion !== activeVersion) {
    return NextResponse.json(
      {
        error: `Please review and accept the latest Digital Wallet Terms of Service (version ${activeVersion}).`,
        requiredVersion: activeVersion,
      },
      { status: 409 }
    );
  }

  const doc = await resolveOrgWalletTermsDocument(business.id, activeVersion);
  const verRef =
    doc.source === 'ORG_CUSTOM'
      ? adminDb.collection('businesses').doc(business.id).collection('walletTermsVersions').doc(doc.version)
      : adminDb.collection('platformLegalDocuments').doc(`walletTerms_${doc.version}`);
  if (doc.source === 'PLATFORM_DEFAULT') {
    await adminDb
      .collection('platformLegalDocuments')
      .doc(`walletTerms_${doc.version}`)
      .create({
        type: 'WALLET_TERMS',
        version: doc.version,
        effectiveDate: doc.effectiveDate,
        legalReviewStatus: doc.legalReviewStatus,
        title: doc.title,
        subtitle: doc.subtitle,
        sections: doc.sections,
        immutable: true,
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
  }

  const accRef = termsAcceptanceDocRef(business.id, ownerRes.owner.customerId, activeVersion);
  const ua = req.headers.get('user-agent') || '';
  const uaHash = ua ? createHash('sha256').update(ua).digest('hex').slice(0, 16) : null;

  await accRef.set(
    {
      businessId: business.id,
      customerId: ownerRes.owner.customerId,
      walletId: ownerRes.owner.walletId,
      userId: uid,
      termsVersion: activeVersion,
      termsDocumentRef: verRef.path,
      userAgentHash: uaHash,
      acceptedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  const auditRef = adminDb.collection('auditLogs').doc();
  await auditRef.set({
    id: auditRef.id,
    businessId: business.id,
    action: 'WALLET_TERMS_ACCEPTED',
    performedByUid: uid,
    entityId: ownerRes.owner.customerId,
    details: { termsVersion: activeVersion, walletId: ownerRes.owner.walletId },
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({
    success: true,
    acceptance: {
      accepted: true,
      acceptedVersion: activeVersion,
      acceptedAt: new Date().toISOString(),
    },
  });
}
