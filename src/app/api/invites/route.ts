import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { SITE_URL } from '@/lib/seo';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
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

    const { businessId, uid: callerUid, email: callerEmail } = authContext!;
    const body = await req.json();
    const {
      role = 'staff',
      roles,
      customPermissions,
      useCustomPermissions,
      invitedEmail,
      expiresInDays = 7,
    } = body;

    const validInviteRoles = ['owner', 'staff', 'rider'];

    // Validate role
    if (!validInviteRoles.includes(role)) {
      return NextResponse.json({ error: 'Invalid role specified. Must be owner or staff.' }, { status: 400 });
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
      ...(Array.isArray(customPermissions) ? { customPermissions } : {}),
      useCustomPermissions: Boolean(useCustomPermissions),
      invitedEmail: invitedEmail ? String(invitedEmail).trim().toLowerCase() : null,
      invitedBy: callerUid,
      inviterName,
      status: 'pending',
      expiresAt: Timestamp.fromDate(expiresDate),
      createdAt: FieldValue.serverTimestamp(),
    };

    await adminDb!.collection('organizationInvites').doc(token).set(inviteDoc);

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
