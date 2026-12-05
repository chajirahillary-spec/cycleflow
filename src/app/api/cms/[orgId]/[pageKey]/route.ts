import { NextRequest, NextResponse } from 'next/server';
import {
  CmsMutationAction,
  getServerCmsEditorState,
  isValidCmsPageKey,
  mutateServerCmsContent,
  verifyCmsRequestAuth,
} from '@/lib/cms/serverCmsService';

type RouteContext = {
  params: Promise<{ orgId: string; pageKey: string }>;
};

const VALID_ACTIONS = new Set<CmsMutationAction>([
  'publish_fields',
  'publish_full',
  'save_draft_fields',
  'save_draft_full',
  'publish_draft',
  'discard_draft',
  'restore_revision',
  'reset_defaults',
]);

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { orgId, pageKey } = await ctx.params;
    if (!isValidCmsPageKey(pageKey)) {
      return NextResponse.json({ error: `Invalid CMS pageKey: "${pageKey}"` }, { status: 400 });
    }

    const { auth, errorResponse } = await verifyCmsRequestAuth(req, orgId, pageKey);
    if (errorResponse || !auth) return errorResponse!;

    const state = await getServerCmsEditorState(pageKey, auth.orgId);
    return NextResponse.json(state, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    console.error('[API /cms GET Error]:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to load CMS editor state' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { orgId, pageKey } = await ctx.params;
    if (!isValidCmsPageKey(pageKey)) {
      return NextResponse.json({ error: `Invalid CMS pageKey: "${pageKey}"` }, { status: 400 });
    }

    const { auth, errorResponse } = await verifyCmsRequestAuth(req, orgId, pageKey);
    if (errorResponse || !auth) return errorResponse!;

    const body = await req.json().catch(() => ({}));
    const action = body?.action as CmsMutationAction;

    if (!action || !VALID_ACTIONS.has(action)) {
      return NextResponse.json({ error: 'Invalid or missing CMS action.' }, { status: 400 });
    }

    const isPublishAction =
      action === 'publish_fields' ||
      action === 'publish_full' ||
      action === 'publish_draft' ||
      action === 'restore_revision' ||
      action === 'reset_defaults';

    if (isPublishAction && !auth.canPublish) {
      return NextResponse.json(
        { error: 'Forbidden: Only Owners, Managers, or Super Admins can publish live changes.' },
        { status: 403 }
      );
    }

    const result = await mutateServerCmsContent({
      pageKey,
      orgId: auth.orgId,
      action,
      actorEmail: auth.email || auth.uid,
      matchedBusinessId: auth.matchedBusinessId,
      patches: body?.patches,
      payload: body?.payload,
      revisionId: body?.revisionId,
      summary: body?.summary,
      extraRevalidatePaths: Array.isArray(body?.extraRevalidatePaths)
        ? body.extraRevalidatePaths
        : undefined,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[API /cms POST Error]:', err);
    const status = /Disallowed stock\/AI/i.test(err?.message || '') ? 400 : 500;
    return NextResponse.json(
      { error: err?.message || 'Failed to persist CMS content' },
      { status }
    );
  }
}
