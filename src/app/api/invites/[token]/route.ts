import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function GET(req: NextRequest, { params }: RouteContext) {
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
    const bizSnap = await adminDb!.collection('businesses').doc(data.businessId).get();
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

    // Atomically create membership and mark invite accepted
    const memberId = `${uid}_${data.businessId}`;
    const memberRef = adminDb!.collection('businessMembers').doc(memberId);

    await adminDb!.runTransaction(async (transaction) => {
      // 1. Create or activate business member doc
      transaction.set(
        memberRef,
        {
          id: memberId,
          userId: uid,
          userEmail: email,
          userName: displayName,
          businessId: data.businessId,
          businessName: data.businessName,
          role: data.role || 'staff',
          roles: Array.isArray(data.roles) && data.roles.length > 0 ? data.roles : [data.role || 'staff'],
          ...(Array.isArray(data.customPermissions) ? { customPermissions: data.customPermissions } : {}),
          useCustomPermissions: Boolean(data.useCustomPermissions),
          status: 'active',
          invitedBy: data.invitedBy,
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
          lastActiveBusinessId: data.businessId,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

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
