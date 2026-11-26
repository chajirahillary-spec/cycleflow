import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { BusinessRole } from '@/lib/types';
import { Permission, checkMemberPermission } from '@/lib/permissions';
import { isSuperAdminEmail } from '@/lib/superAdmins';

export interface AuthenticatedUserContext {
  uid: string;
  email: string;
  businessId: string;
  role: BusinessRole;
  roles?: BusinessRole[];
  customPermissions?: string[];
  useCustomPermissions?: boolean;
  orgRoleOverrides?: Partial<Record<string, string[]>>;
  isPlatformAdmin: boolean;
}

export interface AuthOptions {
  requiredBusinessId?: string;
  requiredRole?: BusinessRole;
  requiredPermission?: Permission;
  allowPlatformAdminOnly?: boolean;
  skipBusinessCheck?: boolean; // For new org registration or self-account calls
}

interface CachedMembershipEntry {
  role: BusinessRole;
  roles?: BusinessRole[];
  customPermissions?: string[];
  useCustomPermissions?: boolean;
  status: string;
}

// Short-lived in-memory cache for verified auth context (15s TTL so staff matrix toggles apply quickly)
const AUTH_CACHE_TTL_MS = 15 * 1000;
const authContextCache = new Map<
  string,
  {
    isPlatformAdmin: boolean;
    memberships: Record<string, CachedMembershipEntry>;
    defaultBusinessId?: string;
    expiresAt: number;
  }
>();

const orgOverridesCache = new Map<
  string,
  { rolePermissions?: Partial<Record<string, string[]>>; expiresAt: number }
>();

export function invalidateAuthCache(uid?: string) {
  if (uid) {
    authContextCache.delete(uid);
  } else {
    authContextCache.clear();
  }
  orgOverridesCache.clear();
}

async function getOrgRoleOverrides(
  businessId: string
): Promise<Partial<Record<string, string[]>> | undefined> {
  if (!adminDb || !businessId) return undefined;
  const now = Date.now();
  const cached = orgOverridesCache.get(businessId);
  if (cached && cached.expiresAt > now) {
    return cached.rolePermissions;
  }
  try {
    const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
    const rolePermissions = bizSnap.exists
      ? (bizSnap.data()?.settings?.rolePermissions as Partial<Record<string, string[]>> | undefined)
      : undefined;
    orgOverridesCache.set(businessId, { rolePermissions, expiresAt: now + AUTH_CACHE_TTL_MS });
    return rolePermissions;
  } catch {
    return undefined;
  }
}

export async function verifyApiAuth(
  req: NextRequest,
  options: AuthOptions = {}
): Promise<{ authContext?: AuthenticatedUserContext; errorResponse?: NextResponse }> {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return {
        errorResponse: NextResponse.json({ error: 'Unauthorized: Missing or invalid authorization header' }, { status: 401 }),
      };
    }

    const token = authHeader.split('Bearer ')[1];
    if (!adminAuth || !adminDb) {
      return {
        errorResponse: NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 }),
      };
    }

    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch (err: any) {
      return {
        errorResponse: NextResponse.json({ error: `Unauthorized: Invalid token: ${err.message}` }, { status: 401 }),
      };
    }

    const uid = decodedToken.uid;
    const email = decodedToken.email || '';

    // Resolve target business ID from options, header, or query upfront so we can batch-read membership
    const headerBusinessId = req.headers.get('x-business-id') || undefined;
    const url = new URL(req.url);
    const queryBusinessId = url.searchParams.get('businessId') || undefined;
    let targetBusinessId: string | undefined =
      options.requiredBusinessId ||
      headerBusinessId ||
      queryBusinessId;

    const now = Date.now();
    let cached = authContextCache.get(uid);
    if (cached && cached.expiresAt <= now) {
      authContextCache.delete(uid);
      cached = undefined;
    }

    let isPlatformAdmin = false;

    if (cached) {
      isPlatformAdmin = cached.isPlatformAdmin;
    } else {
      const superEmail = isSuperAdminEmail(email) || decodedToken.isPlatformAdmin === true || decodedToken.admin === true;
      const userRef = adminDb.collection('users').doc(uid);
      const adminRef = adminDb.collection('admins').doc(uid);

      if (targetBusinessId && !options.skipBusinessCheck) {
        const memRef = adminDb.collection('businessMembers').doc(`${uid}_${targetBusinessId}`);
        const [userSnap, adminSnap, memSnap] = await adminDb.getAll(userRef, adminRef, memRef);
        isPlatformAdmin =
          superEmail ||
          (adminSnap.exists && adminSnap.data()?.active !== false) ||
          (userSnap.exists && userSnap.data()?.isPlatformAdmin === true);

        const memberships: Record<string, CachedMembershipEntry> = {};
        if (memSnap.exists) {
          const mData = memSnap.data()!;
          memberships[targetBusinessId] = {
            role: (mData.role as BusinessRole) || 'staff',
            roles: Array.isArray(mData.roles) ? mData.roles : undefined,
            customPermissions: Array.isArray(mData.customPermissions) ? mData.customPermissions : undefined,
            useCustomPermissions: Boolean(mData.useCustomPermissions),
            status: mData.status || 'active',
          };
        }
        cached = {
          isPlatformAdmin,
          memberships,
          defaultBusinessId: targetBusinessId,
          expiresAt: now + AUTH_CACHE_TTL_MS,
        };
        authContextCache.set(uid, cached);
      } else {
        const [userSnap, adminSnap] = await adminDb.getAll(userRef, adminRef);
        isPlatformAdmin =
          superEmail ||
          (adminSnap.exists && adminSnap.data()?.active !== false) ||
          (userSnap.exists && userSnap.data()?.isPlatformAdmin === true);

        cached = {
          isPlatformAdmin,
          memberships: {},
          expiresAt: now + AUTH_CACHE_TTL_MS,
        };
        authContextCache.set(uid, cached);
      }
    }

    if (options.allowPlatformAdminOnly && !isPlatformAdmin) {
      return {
        errorResponse: NextResponse.json({ error: 'Forbidden: Platform administrator access required' }, { status: 403 }),
      };
    }

    // If endpoint skips business membership check (e.g. creating a new business)
    if (options.skipBusinessCheck) {
      return {
        authContext: {
          uid,
          email,
          businessId: '',
          role: 'owner',
          isPlatformAdmin,
        },
      };
    }

    // 2. Resolve target business ID if not provided in request
    if (!targetBusinessId) {
      if (cached.defaultBusinessId) {
        targetBusinessId = cached.defaultBusinessId;
      } else {
        const memSnap = await adminDb
          .collection('businessMembers')
          .where('userId', '==', uid)
          .where('status', '==', 'active')
          .limit(2)
          .get();

        if (!memSnap.empty) {
          const firstDoc = memSnap.docs[0].data();
          const foundId = firstDoc?.businessId;
          if (typeof foundId === 'string' && foundId.trim()) {
            targetBusinessId = foundId.trim();
            cached.defaultBusinessId = targetBusinessId;
            cached.memberships[targetBusinessId] = {
              role: (firstDoc.role as BusinessRole) || 'staff',
              roles: Array.isArray(firstDoc.roles) ? firstDoc.roles : undefined,
              customPermissions: Array.isArray(firstDoc.customPermissions) ? firstDoc.customPermissions : undefined,
              useCustomPermissions: Boolean(firstDoc.useCustomPermissions),
              status: firstDoc.status || 'active',
            };
          }
        } else if (isPlatformAdmin) {
          targetBusinessId = 'swift-pedals';
          cached.defaultBusinessId = targetBusinessId;
        }
      }

      if (!targetBusinessId) {
        return {
          errorResponse: NextResponse.json(
            { error: 'Bad Request: Missing organization identifier (x-business-id header or query parameter required)' },
            { status: 400 }
          ),
        };
      }
    }

    const resolvedBusinessId: string = targetBusinessId;

    // 3. Check membership in target business
    let userRole: BusinessRole = 'staff';
    let activeMemEntry: CachedMembershipEntry | undefined;
    let isMember = false;

    if (isPlatformAdmin) {
      userRole = 'owner';
      activeMemEntry = { role: 'owner', status: 'active' };
      isMember = true;
    } else {
      let memEntry = cached.memberships[resolvedBusinessId];
      if (!memEntry) {
        const membershipDoc = await adminDb.collection('businessMembers').doc(`${uid}_${resolvedBusinessId}`).get();
        if (membershipDoc.exists) {
          const mData = membershipDoc.data()!;
          memEntry = {
            role: (mData.role as BusinessRole) || 'staff',
            roles: Array.isArray(mData.roles) ? mData.roles : undefined,
            customPermissions: Array.isArray(mData.customPermissions) ? mData.customPermissions : undefined,
            useCustomPermissions: Boolean(mData.useCustomPermissions),
            status: mData.status || 'active',
          };
          cached.memberships[resolvedBusinessId] = memEntry;
        }
      }
      if (memEntry && memEntry.status === 'active') {
        userRole = memEntry.role || 'staff';
        activeMemEntry = memEntry;
        isMember = true;
      }
    }

    if (!isMember) {
      return {
        errorResponse: NextResponse.json(
          { error: `Forbidden: You do not have access to organization '${resolvedBusinessId}'` },
          { status: 403 }
        ),
      };
    }

    // 4. Check permissions / role requirements
    const assignedRoles = activeMemEntry?.roles || [userRole];
    const orgRoleOverrides = !isPlatformAdmin
      ? await getOrgRoleOverrides(resolvedBusinessId)
      : undefined;

    if (
      options.requiredRole &&
      userRole !== 'owner' &&
      userRole !== options.requiredRole &&
      !assignedRoles.includes('owner') &&
      !assignedRoles.includes(options.requiredRole) &&
      !isPlatformAdmin
    ) {
      return {
        errorResponse: NextResponse.json(
          { error: `Forbidden: Requires role '${options.requiredRole}'` },
          { status: 403 }
        ),
      };
    }

    if (
      options.requiredPermission &&
      !isPlatformAdmin &&
      !checkMemberPermission(
        activeMemEntry || { role: userRole, roles: assignedRoles },
        options.requiredPermission,
        orgRoleOverrides
      )
    ) {
      return {
        errorResponse: NextResponse.json(
          { error: `Forbidden: Missing required permission '${options.requiredPermission}'` },
          { status: 403 }
        ),
      };
    }

    return {
      authContext: {
        uid,
        email,
        businessId: resolvedBusinessId,
        role: userRole,
        roles: assignedRoles,
        customPermissions: activeMemEntry?.customPermissions,
        useCustomPermissions: activeMemEntry?.useCustomPermissions,
        orgRoleOverrides,
        isPlatformAdmin,
      },
    };
  } catch (error: any) {
    console.error('Server auth error:', error);
    return {
      errorResponse: NextResponse.json({ error: error.message || 'Authentication error' }, { status: 500 }),
    };
  }
}
