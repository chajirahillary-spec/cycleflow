import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import {
  listDirectoryCustomers,
  hasEffectivePermission,
  MODULE_VIEW_PERMISSION,
  type DirectoryModule,
} from '@/lib/customers/directory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/customers/directory
 *   ?module=customers|loyalty|wallet   (determines the required view permission & enrichment)
 *   &q=<name | phone | reg no | ID no> (optional; organization-scoped indexed search)
 *   &pageSize=25&cursor=<docId>         (server-side cursor pagination for listing)
 *   &includeArchived=1                  (customers module only)
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 90, windowMs: 60_000, keyPrefix: 'customer-directory' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, { orgAccessMode: 'READ' });
  if (errorResponse) return errorResponse;
  const ctx = authContext!;

  const sp = req.nextUrl.searchParams;
  const moduleParam = (sp.get('module') || 'customers') as DirectoryModule;
  if (!(moduleParam in MODULE_VIEW_PERMISSION)) {
    return NextResponse.json({ error: 'Unsupported directory module.' }, { status: 400 });
  }
  if (!hasEffectivePermission(ctx, MODULE_VIEW_PERMISSION[moduleParam])) {
    return NextResponse.json({ error: 'You do not have permission to view this customer directory.' }, { status: 403 });
  }

  const q = (sp.get('q') || '').trim();
  if (q) {
    const dist = await checkDistributedRateLimit(`customer-search:${ctx.uid}`, {
      limit: 120,
      windowMs: 60_000,
    }).catch(() => ({ success: true }));
    if (!dist.success) {
      return NextResponse.json({ error: 'Too many searches. Please wait a moment and try again.' }, { status: 429 });
    }
  }

  try {
    const page = await listDirectoryCustomers({
      businessId: ctx.businessId,
      ctx,
      query: q,
      cursor: sp.get('cursor'),
      pageSize: Number(sp.get('pageSize') || 25),
      includeArchived: moduleParam === 'customers' && sp.get('includeArchived') === '1',
      includeWallet: moduleParam === 'wallet',
    });
    return NextResponse.json({ success: true, module: moduleParam, ...page });
  } catch (err) {
    console.error('[customers/directory] failed', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'The customer directory could not be loaded. Please try again.' },
      { status: 500 }
    );
  }
}
