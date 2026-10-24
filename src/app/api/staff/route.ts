import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth, invalidateAuthCache } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { isValidStaffRole } from '@/lib/permissions';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    const membersSnap = await adminDb!
      .collection('businessMembers')
      .where('businessId', '==', businessId)
      .get();

    const members = membersSnap.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return NextResponse.json({ success: true, members });
  } catch (error: any) {
    console.error('List staff error:', error);
    return NextResponse.json({ error: error.message || 'Failed to retrieve staff team' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'manage-staff-post' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid: callerUid } = authContext!;
    const body = await req.json();
    const {
      email,
      role,
      roles,
      customPermissions,
      useCustomPermissions,
      displayName,
      temporaryPassword,
    } = body;

    const normalizedRoles: string[] = Array.isArray(roles)
      ? roles.filter((r: string) => isValidStaffRole(r))
      : isValidStaffRole(role)
        ? [role]
        : ['staff'];

    const primaryRole = isValidStaffRole(role) ? role : (normalizedRoles[0] || 'staff');

    if (!email || !primaryRole) {
      return NextResponse.json({ error: 'Missing required fields: email, role' }, { status: 400 });
    }

    const trimmedEmail = email.toLowerCase().trim();
    const finalPassword = temporaryPassword && temporaryPassword.trim().length >= 6 
      ? temporaryPassword.trim() 
      : `TempPass!${Math.floor(100000 + Math.random() * 900000)}`;

    if (finalPassword.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters long.' }, { status: 400 });
    }

    // 1. Find or create Firebase Auth user
    // Security: Do NOT overwrite passwords of existing accounts to prevent Account Takeover (ATO)
    let userRecord;
    let isNewUser = false;
    try {
      userRecord = await adminAuth!.getUserByEmail(trimmedEmail);
    } catch (err: any) {
      if (err.code === 'auth/user-not-found') {
        userRecord = await adminAuth!.createUser({
          email: trimmedEmail,
          password: finalPassword,
          displayName: displayName || trimmedEmail.split('@')[0],
        });
        isNewUser = true;
      } else {
        throw err;
      }
    }

    // 2. Fetch business details for the member snapshot
    const bizSnap = await adminDb!.collection('businesses').doc(businessId).get();
    const businessName = bizSnap.exists ? bizSnap.data()?.name : 'Organization';

    // 3. Ensure user document exists
    const userDocRef = adminDb!.collection('users').doc(userRecord.uid);
    await userDocRef.set({
      uid: userRecord.uid,
      email: trimmedEmail,
      displayName: displayName || userRecord.displayName || trimmedEmail.split('@')[0],
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // 4. Create business membership
    const memberId = `${userRecord.uid}_${businessId}`;
    const memberRef = adminDb!.collection('businessMembers').doc(memberId);
    
    await memberRef.set({
      id: memberId,
      userId: userRecord.uid,
      userEmail: trimmedEmail,
      userName: displayName || userRecord.displayName || trimmedEmail.split('@')[0],
      businessId,
      businessName,
      role: primaryRole,
      roles: normalizedRoles.includes(primaryRole) ? normalizedRoles : [primaryRole, ...normalizedRoles],
      ...(Array.isArray(customPermissions) ? { customPermissions } : {}),
      useCustomPermissions: Boolean(useCustomPermissions),
      status: 'active',
      invitedBy: callerUid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    invalidateAuthCache(userRecord.uid);

    return NextResponse.json({
      success: true,
      memberId,
      user: { uid: userRecord.uid, email: trimmedEmail, role: primaryRole, roles: normalizedRoles },
      isNewUser,
      ...(isNewUser 
        ? { temporaryPassword: finalPassword } 
        : { message: 'Existing account linked to organization. User can sign in with their existing credentials.' }),
    });
  } catch (error: any) {
    console.error('Add staff error:', error);
    return NextResponse.json({ error: error.message || 'Failed to add staff member' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'manage-staff-patch' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    const body = await req.json();

    // Organization-level role permission template update
    if (body.action === 'update_role_permissions') {
      const { rolePermissions } = body;
      if (!rolePermissions || typeof rolePermissions !== 'object') {
        return NextResponse.json({ error: 'Invalid rolePermissions payload' }, { status: 400 });
      }
      await adminDb!.collection('businesses').doc(businessId).set(
        {
          settings: {
            rolePermissions,
            updatedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      invalidateAuthCache();
      return NextResponse.json({ success: true });
    }

    const {
      memberId,
      role,
      roles,
      customPermissions,
      useCustomPermissions,
      status,
      newPassword,
      requestPasswordReset,
    } = body;

    if (!memberId) {
      return NextResponse.json({ error: 'Missing memberId' }, { status: 400 });
    }

    const memberRef = adminDb!.collection('businessMembers').doc(memberId);
    const memberSnap = await memberRef.get();

    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    if (memberSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Member belongs to another organization' }, { status: 403 });
    }

    const updateData: Record<string, any> = { updatedAt: FieldValue.serverTimestamp() };
    if (role && isValidStaffRole(role)) {
      updateData.role = role;
    }
    if (Array.isArray(roles)) {
      const validRoles = roles.filter((r: string) => isValidStaffRole(r));
      if (validRoles.length > 0) {
        updateData.roles = validRoles;
        if (!role || !validRoles.includes(role)) {
          updateData.role = validRoles[0];
        }
      }
    } else if (role && isValidStaffRole(role)) {
      updateData.roles = [role];
    }

    if (Array.isArray(customPermissions)) {
      updateData.customPermissions = customPermissions;
    }
    if (typeof useCustomPermissions === 'boolean') {
      updateData.useCustomPermissions = useCustomPermissions;
    }
    if (status) updateData.status = status;

    if (typeof newPassword === 'string' && newPassword.trim().length >= 6) {
      const targetUid = memberSnap.data()?.userId;
      if (targetUid) {
        await adminAuth!.updateUser(targetUid, { password: newPassword.trim() });
      }
    }

    let resetLink: string | null = null;
    if (requestPasswordReset) {
      const targetEmail = memberSnap.data()?.userEmail;
      if (targetEmail) {
        resetLink = await adminAuth!.generatePasswordResetLink(targetEmail);
      }
    }

    await memberRef.update(updateData);
    invalidateAuthCache(memberSnap.data()?.userId);

    return NextResponse.json({ 
      success: true,
      ...(resetLink ? { passwordResetLink: resetLink } : {}),
    });
  } catch (error: any) {
    console.error('Update staff error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update staff member' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredRole: 'owner',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid: callerUid } = authContext!;
    const url = new URL(req.url);
    const memberId = url.searchParams.get('memberId');

    if (!memberId) {
      return NextResponse.json({ error: 'Missing memberId query parameter' }, { status: 400 });
    }

    const memberRef = adminDb!.collection('businessMembers').doc(memberId);
    const memberSnap = await memberRef.get();

    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    if (memberSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Member belongs to another organization' }, { status: 403 });
    }

    if (memberSnap.data()?.userId === callerUid) {
      return NextResponse.json({ error: 'Cannot remove yourself from organization ownership' }, { status: 400 });
    }

    await memberRef.delete();

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete staff error:', error);
    return NextResponse.json({ error: error.message || 'Failed to remove staff member' }, { status: 500 });
  }
}
