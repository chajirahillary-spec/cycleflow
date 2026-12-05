import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth, invalidateAuthCache } from '@/lib/firebase/authServer';
import { DEFAULT_ROLE_PERMISSIONS } from '@/lib/permissions';
import { normalizeBusinessStatus } from '@/lib/governancePure';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'invite-validate-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);
  try {
    const { token } = await params;
    if (!token) {
      return NextResponse.json({ error: 'Missing invite token' }, { status: 400 });
    }

    const inviteSnap = await adminDb!.collection('organizationInvites').doc(token).get();
    if (!inviteSnap.exists) {
      return NextResponse.json({ error: 'Invitation not found or invalid' }, { status: 404 });
    }

    const data = inviteSnap.data()!;
    const bizSnap = await adminDb!.collection('businesses').doc(String(data.businessId || '')).get();
    const normBizStatus = bizSnap.exists ? normalizeBusinessStatus(bizSnap.data()?.status) : 'DEACTIVATED';
    if (!bizSnap.exists || normBizStatus === 'REJECTED' || normBizStatus === 'DEACTIVATED' || normBizStatus === 'SUSPENDED') {
      return NextResponse.json(
        { error: `This organization is currently '${normBizStatus}' and cannot accept new team invitations.` },
        { status: 403 }
      );
    }
    const now = Date.now();
    const expiresMs = data.expiresAt?.toDate ? data.expiresAt.toDate().getTime() : new Date(data.expiresAt).getTime();

    if (data.status !== 'pending') {
      return NextResponse.json({
        error: `This invitation has already been ${data.status}.`,
        status: data.status,
      }, { status: 410 });
    }

    if (expiresMs < now) {
      // Mark expired in database
      await adminDb!.collection('organizationInvites').doc(token).update({ status: 'expired' });
      return NextResponse.json({
        error: 'This invitation link has expired. Please ask your administrator to send a new invite.',
        status: 'expired',
      }, { status: 410 });
    }

    // Fetch public branding/location info from the target business
    let location = 'Main Station';
    let logoUrl = '';
    if (bizSnap.exists) {
      const bData = bizSnap.data()!;
      location = bData.location || location;
      logoUrl = bData.logoUrl || bData.settings?.branding?.logoUrl || '';
    }

    return NextResponse.json({
      success: true,
      invite: {
        token,
        businessId: data.businessId,
        businessName: data.businessName,
        businessSlug: data.businessSlug,
        role: data.role,
        inviterName: data.inviterName,
        invitedEmail: data.invitedEmail,
        location,
        logoUrl,
        expiresAt: data.expiresAt?.toDate ? data.expiresAt.toDate().toISOString() : data.expiresAt,
      },
    });
  } catch (error: any) {
    console.error('Validate invite error:', error);
    return NextResponse.json({ error: error.message || 'Failed to validate invite' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      skipBusinessCheck: true,
    });
    if (errorResponse) return errorResponse;

    const { token } = await params;
    const { uid, email } = authContext!;

    const inviteRef = adminDb!.collection('organizationInvites').doc(token);
    const inviteSnap = await inviteRef.get();

    if (!inviteSnap.exists) {
      return NextResponse.json({ error: 'Invitation not found or invalid' }, { status: 404 });
    }

    const data = inviteSnap.data()!;
    const bizSnap = await adminDb!.collection('businesses').doc(String(data.businessId || '')).get();
    const normBizStatus = bizSnap.exists ? normalizeBusinessStatus(bizSnap.data()?.status) : 'DEACTIVATED';
    if (!bizSnap.exists || normBizStatus === 'REJECTED' || normBizStatus === 'DEACTIVATED' || normBizStatus === 'SUSPENDED') {
      return NextResponse.json(
        { error: `This organization is currently '${normBizStatus}' and cannot accept new team invitations.` },
        { status: 403 }
      );
    }
    const now = Date.now();
    const expiresMs = data.expiresAt?.toDate ? data.expiresAt.toDate().getTime() : new Date(data.expiresAt).getTime();

    if (data.status !== 'pending') {
      return NextResponse.json({ error: `This invitation is no longer active (Status: ${data.status}).` }, { status: 410 });
    }

    if (expiresMs < now) {
      await inviteRef.update({ status: 'expired' });
      return NextResponse.json({ error: 'This invitation link has expired. Request a new invite from your administrator.' }, { status: 410 });
    }

    // If invite was restricted to a specific email, verify exact match
    if (data.invitedEmail && data.invitedEmail.toLowerCase() !== email.toLowerCase()) {
      return NextResponse.json({
        error: `This invitation was designated exclusively for ${data.invitedEmail}. You are logged in as ${email}.`,
      }, { status: 403 });
    }

    // Fetch user display name
    const userDocRef = adminDb!.collection('users').doc(uid);
    const userSnap = await userDocRef.get();
    const displayName = userSnap.exists ? (userSnap.data()?.displayName || email.split('@')[0]) : email.split('@')[0];

    // Atomically verify pending status + expiry inside transaction to prevent TOCTOU double-claim race
    const memberId = `${uid}_${data.businessId}`;
    const memberRef = adminDb!.collection('businessMembers').doc(memberId);

    const txResult = await adminDb!.runTransaction(async (transaction) => {
      const freshInviteSnap = await transaction.get(inviteRef);
      if (!freshInviteSnap.exists) {
        return { error: 'Invitation not found or invalid', status: 404 } as const;
      }
      const freshData = freshInviteSnap.data()!;
      if (freshData.status !== 'pending') {
        return {
          error: `This invitation has already been ${freshData.status}.`,
          status: 409,
        } as const;
      }
      const freshExpiresMs = freshData.expiresAt?.toDate
        ? freshData.expiresAt.toDate().getTime()
        : new Date(freshData.expiresAt).getTime();
      if (freshExpiresMs < Date.now()) {
        transaction.update(inviteRef, { status: 'expired' });
        return {
          error: 'This invitation link has expired. Request a new invite from your administrator.',
          status: 410,
        } as const;
      }
      if (freshData.invitedEmail && freshData.invitedEmail.toLowerCase() !== email.toLowerCase()) {
        return {
          error: `This invitation was designated exclusively for ${freshData.invitedEmail}.`,
          status: 403,
        } as const;
      }

      const assignedRole = freshData.role === 'owner' ? 'owner' : 'staff';
      const initialPerms =
        assignedRole === 'staff' && freshData.useCustomPermissions
          ? Array.isArray(freshData.customPermissions)
            ? freshData.customPermissions
            : DEFAULT_ROLE_PERMISSIONS.staff
          : undefined;

      // 1. Create or activate canonical business member doc `${uid}_${businessId}`
      transaction.set(
        memberRef,
        {
          id: memberId,
          userId: uid,
          userEmail: email,
          userName: displayName,
          businessId: freshData.businessId,
          businessName: freshData.businessName,
          role: assignedRole,
          roles: Array.isArray(freshData.roles) && freshData.roles.length > 0 ? freshData.roles : [assignedRole],
          ...(freshData.roleTemplateId ? { roleTemplateId: freshData.roleTemplateId } : {}),
          ...(assignedRole === 'staff'
            ? {
                useCustomPermissions: Boolean(freshData.useCustomPermissions),
                customPermissions: initialPerms || [],
              }
            : { useCustomPermissions: false, customPermissions: [] }),
          permissionsVersion: 1,
          status: 'active',
          invitedBy: freshData.invitedBy,
          joinedViaToken: token,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      // 2. Mark invite as accepted
      transaction.update(inviteRef, {
        status: 'accepted',
        acceptedAt: FieldValue.serverTimestamp(),
        acceptedBy: uid,
        acceptedEmail: email,
        acceptedName: displayName,
      });

      // 3. Update user profile last active business
      transaction.set(
        userDocRef,
        {
          lastActiveBusinessId: freshData.businessId,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const auditRef = adminDb!.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        businessId: freshData.businessId,
        action: 'STAFF_INVITE_ACCEPTED',
        performedByUid: uid,
        performedByEmail: email,
        entityId: token,
        details: { memberId, role: assignedRole, permissionsCount: initialPerms?.length || 0 },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });

      return { ok: true } as const;
    });

    if ('error' in txResult) {
      return NextResponse.json({ error: txResult.error }, { status: txResult.status });
    }

    invalidateAuthCache(uid);

    return NextResponse.json({
      success: true,
      message: `You have successfully joined ${data.businessName} as ${data.role}.`,
      businessId: data.businessId,
      businessName: data.businessName,
      role: data.role,
    });
  } catch (error: any) {
    console.error('Accept invite error:', error);
    return NextResponse.json({ error: error.message || 'Failed to accept invitation' }, { status: 500 });
  }
}
