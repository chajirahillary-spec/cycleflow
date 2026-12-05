import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyCmsRequestAuth } from '@/lib/cms/serverCmsService';

/**
 * On-demand Next.js path and cache revalidation endpoint for public CMS pages.
 * Requires either valid REVALIDATION_SECRET or an authenticated CMS editor token.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { paths, secret, orgId } = body;

    const serverSecret = process.env.REVALIDATION_SECRET;
    const headerSecret = req.headers.get('x-revalidation-secret');
    const secretMatch = Boolean(serverSecret && (secret === serverSecret || headerSecret === serverSecret));

    let verifiedAuth: { isPlatformAdmin: boolean; orgId: string; matchedBusinessId?: string; canPublish: boolean } | null = null;
    if (!secretMatch) {
      const { auth, errorResponse } = await verifyCmsRequestAuth(
        req,
        typeof orgId === 'string' ? orgId : 'egerton'
      );
      if (errorResponse || !auth) {
        return errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      if (!auth.isPlatformAdmin && !auth.canPublish) {
        return NextResponse.json({ error: 'Forbidden: Requires PUBLISH_CMS permission to revalidate site paths.' }, { status: 403 });
      }
      verifiedAuth = auth;
    }

    if (!Array.isArray(paths) || paths.length === 0) {
      return NextResponse.json(
        { error: 'An array of path strings is required for on-demand revalidation.' },
        { status: 400 }
      );
    }

    const revalidatedPaths: string[] = [];

    for (const p of paths) {
      if (typeof p === 'string' && p.startsWith('/')) {
        if (verifiedAuth && !verifiedAuth.isPlatformAdmin) {
          const allowedPrefixes = [
            `/${verifiedAuth.orgId}`,
            ...(verifiedAuth.matchedBusinessId ? [`/${verifiedAuth.matchedBusinessId}`] : []),
          ];
          const isAllowed = allowedPrefixes.some(
            (prefix) => p === prefix || p.startsWith(`${prefix}/`)
          );
          if (!isAllowed) {
            continue;
          }
        }
        try {
          revalidatePath(p);
          revalidatedPaths.push(p);
        } catch (revalErr) {
          console.warn(`[Revalidation] Failed to revalidate path "${p}":`, revalErr);
        }
      }
    }

    return NextResponse.json({
      revalidated: true,
      paths: revalidatedPaths,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[Revalidation API Error]:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal revalidation server error.' },
      { status: 500 }
    );
  }
}
