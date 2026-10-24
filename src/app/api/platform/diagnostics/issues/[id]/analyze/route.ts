import { NextRequest, NextResponse } from 'next/server';
import { requirePlatformAdmin, serialize } from '@/lib/diagnostics/adminApi';
import { runIssueDiagnosis } from '@/lib/diagnostics/ai/diagnose';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/platform/diagnostics/issues/[id]/analyze
 * Triggers AI root-cause diagnosis and generates ranked, researched remediation proposals.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const auth = await requirePlatformAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'Missing issue id' }, { status: 400 });

  try {
    const diagnosis = await runIssueDiagnosis(id);
    return NextResponse.json({ success: true, diagnosis: serialize(diagnosis) });
  } catch (err: any) {
    console.error('[Diagnostics] Diagnosis failed:', err);
    return NextResponse.json({ error: err.message || 'Diagnosis failed' }, { status: 500 });
  }
}
