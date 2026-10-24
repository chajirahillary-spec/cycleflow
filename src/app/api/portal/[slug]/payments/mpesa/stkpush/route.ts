/**
 * POST /api/portal/[slug]/payments/mpesa/stkpush
 *
 * Backwards-compatible alias of `POST /api/portal/[slug]/payments/mpesa`.
 * Without this file, a POST to `/mpesa/stkpush` is matched by the sibling dynamic
 * `[checkoutRequestId]` route (which only supports GET) and returns an empty-body 405.
 */
export { POST } from '../route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
