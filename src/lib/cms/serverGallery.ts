import { adminDb } from '@/lib/firebase/admin';
import { LEGACY_CMS_COLLECTION } from '@/lib/cms/egertonCmsService';
import { sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';
import type { GalleryMediaItem, GalleryPlacement } from '@/lib/cms/types';

export interface ServerGalleryImage {
  id: string;
  imageUrl: string;
  category: string;
  name: string;
  altText?: string;
  isActive: boolean;
  width?: number;
  height?: number;
  luminance?: number;
  focalPoint?: string;
  placements?: GalleryPlacement[];
}

/**
 * Resolves a portal slug or org ID into the Firestore tenant organisation/business document ID.
 */
export async function resolveServerTenantOrgId(slugOrOrgId: string): Promise<string> {
  const clean = (slugOrOrgId || '').trim() || 'egerton';
  if (!adminDb) return clean;

  const directBiz = await adminDb.collection('businesses').doc(clean).get();
  if (directBiz.exists) return directBiz.id;

  const bizBySlug = await adminDb
    .collection('businesses')
    .where('slug', '==', clean)
    .limit(1)
    .get();
  if (!bizBySlug.empty) return bizBySlug.docs[0].id;

  const directOrg = await adminDb.collection('organisations').doc(clean).get();
  if (directOrg.exists) return directOrg.id;

  const orgBySlug = await adminDb
    .collection('organisations')
    .where('slug', '==', clean)
    .limit(1)
    .get();
  if (!orgBySlug.empty) return orgBySlug.docs[0].id;

  return clean;
}

/**
 * Loads published Firebase Storage gallery frames for an organisation using Firebase Admin SDK.
 * Filters out any disallowed AI/stock URLs so API consumers only receive real tenant media.
 */
export async function fetchTenantGalleryImages(
  orgIdOrSlug: string,
  slugHint?: string
): Promise<ServerGalleryImage[]> {
  if (!adminDb) return [];

  const orgId = await resolveServerTenantOrgId(orgIdOrSlug);
  const candidatePaths = [
    `organisations/${orgId}/website/gallery`,
    `businesses/${orgId}/website/gallery`,
    `organisations/${orgId}/website_pages/gallery`,
  ];

  if (orgId === 'egerton' || slugHint === 'egerton') {
    candidatePaths.push(`${LEGACY_CMS_COLLECTION}/gallery`);
  }

  for (const docPath of candidatePaths) {
    try {
      const snap = await adminDb.doc(docPath).get();
      if (!snap.exists) continue;
      const data = snap.data() as { items?: GalleryMediaItem[] } | undefined;
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const valid = rawItems
        .filter((item) => item && item.isPublished !== false)
        .map((item, index): ServerGalleryImage | null => {
          const cleanUrl = sanitizeCmsImageUrl(item.imageUrl);
          if (!cleanUrl) return null;
          return {
            id: item.id || `gallery-${index + 1}`,
            imageUrl: cleanUrl,
            category: item.category || 'Gallery',
            name: item.title || `Campus Cruiser Photo ${index + 1}`,
            altText: item.altText || item.title,
            isActive: true,
            width: item.width,
            height: item.height,
            luminance: item.luminance,
            focalPoint: item.focalPoint,
            placements: item.placements,
          };
        })
        .filter((entry): entry is ServerGalleryImage => entry !== null);

      if (valid.length > 0) {
        return valid;
      }
    } catch {
      // Continue trying fallback Firestore CMS paths
    }
  }

  return [];
}
