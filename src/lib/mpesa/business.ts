import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import {
  BusinessLifecycleStatus,
  evaluateOrgOperationAccess,
  normalizeBusinessStatus,
  normalizeWalletEntitlement,
} from '@/lib/governancePure';

/** Resolves a business doc by document ID, `slug` field, or known station alias. */
export async function resolvePortalBusiness(slug: string) {
  if (!adminDb) return null;
  const normalizedSlug = String(slug || '').trim().toLowerCase();
  if (!normalizedSlug) return null;

  let bizDoc = await adminDb.collection('businesses').doc(normalizedSlug).get();
  if (!bizDoc.exists) {
    const snap = await adminDb.collection('businesses').where('slug', '==', normalizedSlug).limit(1).get();
    if (!snap.empty) {
      bizDoc = snap.docs[0];
    } else if (normalizedSlug === 'campus-cruisers') {
      // Historical alias: Campus Cruisers is the Egerton station ('businesses/egerton')
      const egertonDoc = await adminDb.collection('businesses').doc('egerton').get();
      if (egertonDoc.exists) {
        bizDoc = egertonDoc;
      }
    }
  }

  if (!bizDoc.exists) return null;
  const data = bizDoc.data() || {};
  const normalizedStatus: BusinessLifecycleStatus = normalizeBusinessStatus(data.status);
  const portalEnabled = Boolean(data.portalEnabled);
  const cmsApproved = Boolean(data.cmsApproved || data.settings?.modules?.websiteCms);
  const walletEnt = normalizeWalletEntitlement(data as Record<string, unknown>);

  return {
    id: bizDoc.id,
    slug: (data.slug as string) || normalizedSlug,
    name: (data.name as string) || '',
    status: (data.status as string) || 'PENDING_APPROVAL',
    normalizedStatus,
    isApproved: normalizedStatus === 'APPROVED',
    portalEnabled,
    cmsApproved,
    walletEntitled: normalizedStatus === 'APPROVED' && walletEnt.status === 'APPROVED',
    mpesaEnabled: typeof data.mpesaEnabled === 'boolean' ? data.mpesaEnabled : undefined,
    raw: data,
  };
}

export async function requireApprovedPortalBusiness(
  slug: string,
  mode: 'PORTAL_PUBLIC' | 'PORTAL_OPERATION' = 'PORTAL_OPERATION',
  options?: { requirePortalEnabled?: boolean }
) {
  const business = await resolvePortalBusiness(slug);
  if (!business) {
    return {
      business: null,
      errorResponse: NextResponse.json({ error: 'Organization not found' }, { status: 404 }),
    };
  }
  const access = evaluateOrgOperationAccess({
    businessExists: true,
    rawStatus: business.status,
    accessMode: mode,
    portalEnabled: options?.requirePortalEnabled === false ? true : business.portalEnabled,
  });
  if (!access.allowed) {
    return {
      business: null,
      errorResponse: NextResponse.json(
        { error: access.message, code: access.code, organizationStatus: access.normalizedStatus },
        { status: access.httpStatus }
      ),
    };
  }
  return { business, errorResponse: null };
}
