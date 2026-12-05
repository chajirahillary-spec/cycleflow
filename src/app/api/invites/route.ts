import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { SITE_URL } from '@/lib/seo';
import {
  DEFAULT_ROLE_PERMISSIONS,
  getStaffRoleTemplate,
  normalizeBusinessRole,
  validateDelegatedPermissions,
} from '@/lib/permissions';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredAnyPermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL'],
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;

    const [snap, membersSnap] = await Promise.all([
      adminDb!
        .collection('organizationInvites')
        .where('businessId', '==', businessId)
        .limit(100)
        .get(),
      adminDb!
        .collection('businessMembers')
        .where('businessId', '==', businessId)
        .get(),
    ]);

    const membersMap = new Map<string, any>();
    membersSnap.docs.forEach((doc) => {
      membersMap.set(doc.data().userId, doc.data());
    });

    const now = Date.now();
    const invites = snap.docs
      .map((doc) => {
        const data = doc.data();
        let status = data.status;

        // Auto-compute expired status if pending but past expiry
        if (status === 'pending' && data.expiresAt) {
          const expMs = data.expiresAt.toDate ? data.expiresAt.toDate().getTime() : new Date(data.expiresAt).getTime();
          if (expMs < now) {
            status = 'expired';
          }
        }

        // Backfill acceptedName from membersMap if not directly on the invite doc
        let acceptedName = data.acceptedName;
        if (!acceptedName && data.acceptedBy && membersMap.has(data.acceptedBy)) {
          acceptedName = membersMap.get(data.acceptedBy)?.userName;
        }

        return {
          id: doc.id,
          ...data,
          status,
          acceptedBy: data.acceptedBy || null,
          acceptedEmail: data.acceptedEmail || null,
          acceptedName: acceptedName || null,
          inviteUrl: `${SITE_URL}/join/${doc.id}`,
          createdAt: data.createdAt?.toDate?.()?.toISOString() ?? (typeof data.createdAt === 'string' ? data.createdAt : null),
          expiresAt: data.expiresAt?.toDate?.()?.toISOString() ?? (typeof data.expiresAt === 'string' ? data.expiresAt : null),
          acceptedAt: data.acceptedAt?.toDate?.()?.toISOString() ?? (typeof data.acceptedAt === 'string' ? data.acceptedAt : null),
        };
      })
      .sort((a, b) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });

    // Extract all users who registered via an invite link
    const registeredUsers = membersSnap.docs
      .map((doc) => {
        const m = doc.data();
        return {
          id: doc.id,
          userId: m.userId,
          userName: m.userName || 'Team Member',
          userEmail: m.userEmail || '',
          role: m.role || 'staff',
          status: m.status || 'active',
          joinedViaToken: m.joinedViaToken || null,
          invitedBy: m.invitedBy || null,
          createdAt: m.createdAt?.toDate?.()?.toISOString() ?? (typeof m.createdAt === 'string' ? m.createdAt : null),
        };
      })
      .filter((m) => Boolean(m.joinedViaToken) || invites.some((inv: any) => inv.acceptedBy === m.userId))
      .sort((a, b) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });

    return NextResponse.json({ success: true, invites, registeredUsers });
  } catch (error: any) {
    console.error('List invites error:', error);
    return NextResponse.json({ error: error.message || 'Failed to list invites' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const {
      businessId,
      uid: callerUid,
      email: callerEmail,
      role: callerRole,
      roles: callerRoles,
      effectivePermissions: callerPerms = [],
      isPlatformAdmin,
    } = authContext!;
    const callerIsOwner =
      callerRole === 'owner' || (Array.isArray(callerRoles) && callerRoles.includes('owner'));
    const body = await req.json();
    const {
      role = 'staff',
      roles,
      roleTemplateId,
      customPermissions,
      useCustomPermissions,
      invitedEmail,
      expiresInDays = 7,
    } = body;

    const validInviteRoles = ['owner', 'staff'];
    if (!validInviteRoles.includes(role)) {
      return NextResponse.json({ error: 'Invalid role specified. Must be owner or staff.' }, { status: 400 });
    }

    const template = getStaffRoleTemplate(typeof roleTemplateId === 'string' ? roleTemplateId : undefined);
    const seedPerms: string[] = Array.isArray(customPermissions)
      ? customPermissions
      : template
        ? template.permissions
        : DEFAULT_ROLE_PERMISSIONS.staff;

    const delegation = validateDelegatedPermissions({
      actorIsOwner: callerIsOwner,
      actorIsPlatformAdmin: isPlatformAdmin,
      actorEffectivePermissions: callerPerms,
      requestedRole: normalizeBusinessRole(role),
      requestedPermissions: seedPerms,
    });
    if (!delegation.ok) {
      return NextResponse.json({ error: delegation.error }, { status: 403 });
    }

    const normalizedRoles: string[] = Array.isArray(roles)
      ? roles.filter((r: string) => validInviteRoles.includes(r))
      : [role];

    // Fetch business details
    const bizSnap = await adminDb!.collection('businesses').doc(businessId).get();
    if (!bizSnap.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }
    const bizData = bizSnap.data()!;

    // Fetch inviter user profile name
    const callerSnap = await adminDb!.collection('users').doc(callerUid).get();
    const inviterName = callerSnap.exists ? (callerSnap.data()?.displayName || callerEmail) : callerEmail;

    // Generate cryptographic token (16 alphanumeric chars)
    const token = crypto.randomBytes(12).toString('hex');

    const durationDays = Math.max(1, Math.min(Number(expiresInDays) || 7, 30));
    const expiresDate = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

    const inviteDoc = {
      id: token,
      businessId,
      businessName: bizData.name || 'Organization',
      businessSlug: bizData.slug || businessId,
      role,
      roles: normalizedRoles.length > 0 ? normalizedRoles : [role],
      ...(template ? { roleTemplateId: template.id } : {}),
      ...(role === 'staff'
        ? (() => {
            const useCustom =
              typeof useCustomPermissions === 'boolean'
                ? useCustomPermissions
                : Boolean(template || Array.isArray(customPermissions));
            return {
              useCustomPermissions: useCustom,
              customPermissions: useCustom ? delegation.sanitizedPermissions : [],
            };
          })()
        : { useCustomPermissions: false, customPermissions: [] }),
      invitedEmail: invitedEmail ? String(invitedEmail).trim().toLowerCase() : null,
      invitedBy: callerUid,
      inviterName,
      status: 'pending',
      expiresAt: Timestamp.fromDate(expiresDate),
      createdAt: FieldValue.serverTimestamp(),
    };

    await adminDb!.collection('organizationInvites').doc(token).set(inviteDoc);

    await adminDb!.collection('auditLogs').add({
      businessId,
      action: 'STAFF_INVITE_CREATED',
      performedByUid: callerUid,
      performedByEmail: callerEmail,
      entityId: token,
      details: {
        role,
        roleTemplateId: template?.id || null,
        invitedEmail: inviteDoc.invitedEmail,
        permissionsCount: delegation.sanitizedPermissions.length,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    const inviteUrl = `${SITE_URL}/join/${token}`;

    return NextResponse.json({
      success: true,
      invite: {
        ...inviteDoc,
        inviteUrl,
      },
    });
  } catch (error: any) {
    console.error('Create invite error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create organization invite' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'REVOKE_STAFF_INVITE',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid: callerUid, email: callerEmail } = authContext!;
    const urlParams = new URL(req.url).searchParams;
    const inviteId = (urlParams.get('inviteId') || urlParams.get('id') || '').trim();
    if (!inviteId) {
      return NextResponse.json({ error: 'Missing inviteId query parameter' }, { status: 400 });
    }

    const inviteRef = adminDb!.collection('organizationInvites').doc(inviteId);
    const snap = await inviteRef.get();
    if (!snap.exists || snap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Invitation not found' }, { status: 404 });
    }
    if (snap.data()?.status !== 'pending') {
      return NextResponse.json({ error: `Invitation is already '${snap.data()?.status}'.` }, { status: 409 });
    }

    await inviteRef.update({
      status: 'revoked',
      revokedByUid: callerUid,
      revokedByEmail: callerEmail,
      revokedAt: FieldValue.serverTimestamp(),
    });

    await adminDb!.collection('auditLogs').add({
      businessId,
      action: 'STAFF_INVITE_REVOKED',
      performedByUid: callerUid,
      performedByEmail: callerEmail,
      entityId: inviteId,
      details: { invitedEmail: snap.data()?.invitedEmail || null, role: snap.data()?.role || 'staff' },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to revoke invite' },
      { status: 500 }
    );
  }
}
