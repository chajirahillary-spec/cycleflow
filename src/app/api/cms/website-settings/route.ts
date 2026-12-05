import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyCmsRequestAuth } from '@/lib/cms/serverCmsService';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

const SETTINGS_COLLECTION = 'websiteSettings';
const EGERTON_DOC = 'egertonWebsite';

export async function GET() {
  try {
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const snap = await adminDb.collection(SETTINGS_COLLECTION).doc(EGERTON_DOC).get();
    return NextResponse.json({
      success: true,
      settings: snap.exists ? snap.data() : { isActive: false },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch website settings' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'cms-web-settings' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { auth, errorResponse } = await verifyCmsRequestAuth(req, EGERTON_DOC);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const body = await req.json();
    const isToggleActivation = typeof body?.isActive === 'boolean';
    if (isToggleActivation && !auth.isPlatformAdmin && !auth.canPublish) {
      return NextResponse.json(
        { error: 'Forbidden: Requires PUBLISH_CMS permission to activate or deactivate the website.' },
        { status: 403 }
      );
    }
    if (!auth.isPlatformAdmin && !auth.canEdit && !auth.canPublish) {
      return NextResponse.json({ error: 'Forbidden: Missing CMS authorization.' }, { status: 403 });
    }

    const docRef = adminDb.collection(SETTINGS_COLLECTION).doc(EGERTON_DOC);
    const snap = await docRef.get();
    const current = snap.exists ? snap.data() || {} : { isActive: false };
    const now = new Date().toISOString();
    const actorLabel = typeof body?.actorName === 'string' && body.actorName.trim() ? body.actorName.trim() : auth.email;

    const allowedFields: Record<string, unknown> = {};
    for (const key of [
      'isActive',
      'comingSoonTitle',
      'comingSoonSubtitle',
      'comingSoonMessage',
      'expectedLaunchText',
      'launchDate',
      'allowAdminPreview',
      'contactEmail',
      'contactPhone',
      'maintenanceMode',
      'heroTagline',
    ]) {
      if (body?.[key] !== undefined) {
        allowedFields[key] = body[key];
      }
    }

    const updated: Record<string, unknown> = {
      ...current,
      ...allowedFields,
      updatedAt: now,
      updatedByUid: auth.uid,
      updatedByEmail: auth.email,
    };

    if (isToggleActivation) {
      if (body.isActive) {
        updated.activatedAt = now;
        updated.activatedBy = actorLabel;
      } else {
        updated.deactivatedAt = now;
        updated.deactivatedBy = actorLabel;
      }
    }

    await docRef.set(updated, { merge: true });

    await adminDb.collection('auditLogs').add({
      businessId: auth.matchedBusinessId || EGERTON_DOC,
      action: isToggleActivation ? (body.isActive ? 'CMS_WEBSITE_ACTIVATED' : 'CMS_WEBSITE_DEACTIVATED') : 'CMS_WEBSITE_SETTINGS_UPDATED',
      performedByUid: auth.uid,
      performedByEmail: auth.email,
      entityId: EGERTON_DOC,
      details: allowedFields,
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, settings: updated });
  } catch (err: unknown) {
    console.error('CMS website settings PATCH error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update website settings' },
      { status: 500 }
    );
  }
}
