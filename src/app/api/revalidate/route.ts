import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';

/**
 * On-demand Next.js path and cache revalidation endpoint for public CMS pages.
 * Supports explicit path revalidation after admin content publications.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { paths, secret } = body;

    const serverSecret = process.env.REVALIDATION_SECRET;
    if (serverSecret && secret !== serverSecret) {
      return NextResponse.json(
        { error: 'Invalid or missing revalidation authorization secret.' },
        { status: 401 }
      );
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
