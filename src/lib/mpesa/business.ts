import { adminDb } from '@/lib/firebase/admin';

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
  return {
    id: bizDoc.id,
    slug: (data.slug as string) || normalizedSlug,
    name: (data.name as string) || '',
    status: (data.status as string) || 'active',
    mpesaEnabled: typeof data.mpesaEnabled === 'boolean' ? data.mpesaEnabled : undefined,
  };
}
