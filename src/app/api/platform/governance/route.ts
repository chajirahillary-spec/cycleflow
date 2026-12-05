import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth, invalidateAuthCache } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  BusinessLifecycleStatus,
  WalletEntitlementRecord,
  normalizeBusinessStatus,
  normalizeWalletEntitlement,
} from '@/lib/governancePure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type OrgGovernanceAction =
  | 'approve_org'
  | 'reject_org'
  | 'suspend_org'
  | 'reactivate_org'
  | 'deactivate_org'
  | 'add_internal_note'
  | 'approve_wallet'
  | 'reject_wallet'
  | 'enable_wallet'
  | 'disable_wallet'
  | 'suspend_wallet'
  | 'reactivate_wallet'
  | 'migrate_legacy';

function toIso(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  const maybeTs = val as { toDate?: () => Date };
  if (typeof maybeTs.toDate === 'function') {
    return maybeTs.toDate().toISOString();
  }
  return null;
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'platform-gov-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const businessId = req.nextUrl.searchParams.get('businessId')?.trim() || '';

  if (businessId) {
    const bizRef = adminDb.collection('businesses').doc(businessId);
    const [bizSnap, membersSnap, historySnap, notesSnap] = await Promise.all([
      bizRef.get(),
      adminDb.collection('businessMembers').where('businessId', '==', businessId).get(),
      bizRef
        .collection('governanceHistory')
        .orderBy('createdAt', 'desc')
        .limit(40)
        .get()
        .catch(() => bizRef.collection('governanceHistory').limit(40).get()),
      bizRef
        .collection('internalAdminNotes')
        .orderBy('createdAt', 'desc')
        .limit(20)
        .get()
        .catch(() => bizRef.collection('internalAdminNotes').limit(20).get()),
    ]);

    if (!bizSnap.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }
    const b = bizSnap.data()!;
    const walletEntitlement = normalizeWalletEntitlement(b as Record<string, unknown>);
    const normalizedStatus = normalizeBusinessStatus(b.status);

    return NextResponse.json({
      success: true,
      organization: {
        id: bizSnap.id,
        ...b,
        normalizedStatus,
        walletEntitlement,
        createdAt: toIso(b.createdAt),
        updatedAt: toIso(b.updatedAt),
        approvedAt: toIso(b.approvedAt),
        rejectedAt: toIso(b.rejectedAt),
        suspendedAt: toIso(b.suspendedAt),
        deactivatedAt: toIso(b.deactivatedAt),
      },
      members: membersSnap.docs.map((m) => ({
        id: m.id,
        userId: m.data().userId,
        userName: m.data().userName || m.data().userEmail || 'Member',
        userEmail: m.data().userEmail || '',
        role: m.data().role || 'staff',
        status: m.data().status || 'active',
        createdAt: toIso(m.data().createdAt),
      })),
      history: historySnap.docs.map((h) => ({
        id: h.id,
        ...h.data(),
        createdAt: toIso(h.data().createdAt),
      })),
      notes: notesSnap.docs.map((n) => ({
        id: n.id,
        ...n.data(),
        createdAt: toIso(n.data().createdAt),
      })),
    });
  }

  // List all organizations with governance metadata, admins, wallet entitlements
  const [bizSnap, membersSnap] = await Promise.all([
    adminDb.collection('businesses').get(),
    adminDb.collection('businessMembers').where('role', '==', 'owner').get().catch(() => ({ docs: [] })),
  ]);

  const ownersByBiz = new Map<string, Array<{ uid: string; email: string; name: string }>>();
  for (const mDoc of membersSnap.docs) {
    const m = mDoc.data();
    const bId = String(m.businessId || '');
    if (!bId) continue;
    const arr = ownersByBiz.get(bId) || [];
    arr.push({
      uid: String(m.userId || ''),
      email: String(m.userEmail || ''),
      name: String(m.userName || m.userEmail || 'Owner'),
    });
    ownersByBiz.set(bId, arr);
  }

  const organizations = bizSnap.docs.map((doc) => {
    const b = doc.data();
    const normalizedStatus = normalizeBusinessStatus(b.status);
    const walletEntitlement = normalizeWalletEntitlement(b as Record<string, unknown>);
    return {
      id: doc.id,
      name: b.name || doc.id,
      slug: b.slug || doc.id,
      codePrefix: b.codePrefix || '',
      email: b.email || '',
      phone: b.phone || '',
      location: b.location || '',
      subscriptionPlan: b.subscriptionPlan || 'starter',
      rawStatus: b.status || 'PENDING_APPROVAL',
      normalizedStatus,
      portalEnabled: Boolean(b.portalEnabled),
      cmsApproved: Boolean(b.cmsApproved || b.settings?.modules?.websiteCms),
      mpesaEnabled: Boolean(b.mpesaEnabled || b.settings?.modules?.mpesaStkPush),
      groupCheckoutEnabled: Boolean(b.groupCheckoutEnabled || b.settings?.modules?.groupCheckout),
      walletEnabled: Boolean(b.walletEnabled || b.settings?.modules?.digitalWallet),
      walletEntitlement,
      owners: ownersByBiz.get(doc.id) || [],
      rejectionReason: b.rejectionReason || null,
      suspensionReason: b.suspensionReason || null,
      deactivationReason: b.deactivationReason || null,
      approvedAt: toIso(b.approvedAt),
      approvedByEmail: b.approvedByEmail || null,
      suspendedAt: toIso(b.suspendedAt),
      createdAt: toIso(b.createdAt),
      updatedAt: toIso(b.updatedAt),
    };
  });

  const summary = organizations.reduce(
    (acc, org) => {
      acc.total++;
      if (org.normalizedStatus === 'PENDING_APPROVAL') acc.pendingApproval++;
      else if (org.normalizedStatus === 'APPROVED') acc.approved++;
      else if (org.normalizedStatus === 'REJECTED') acc.rejected++;
      else if (org.normalizedStatus === 'SUSPENDED') acc.suspended++;
      else if (org.normalizedStatus === 'DEACTIVATED') acc.deactivated++;

      if (org.walletEntitlement.status === 'PENDING_APPROVAL') acc.walletPendingRequests++;
      if (org.walletEntitlement.status === 'APPROVED') acc.walletApproved++;
      if (org.walletEntitlement.status === 'DISABLED') acc.walletDisabled++;
      if (org.walletEntitlement.status === 'SUSPENDED') acc.walletSuspended++;
      return acc;
    },
    {
      total: 0,
      pendingApproval: 0,
      approved: 0,
      rejected: 0,
      suspended: 0,
      deactivated: 0,
      walletPendingRequests: 0,
      walletApproved: 0,
      walletDisabled: 0,
      walletSuspended: 0,
    }
  );

  return NextResponse.json({ success: true, summary, organizations });
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'platform-gov-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const db = adminDb;
  const { uid: actorUid, email: actorEmail } = authContext!;
  const body = await req.json().catch(() => null);
  if (!body || !body.action) {
    return NextResponse.json({ error: 'Missing action' }, { status: 400 });
  }

  const action = String(body.action) as OrgGovernanceAction;

  // Idempotent backfill/migration of legacy organizations to explicit lifecycle + wallet entitlement statuses
  if (action === 'migrate_legacy') {
    const snap = await db.collection('businesses').get();
    let migratedOrgs = 0;
    const batch = db.batch();
    for (const d of snap.docs) {
      const b = d.data();
      const updates: Record<string, unknown> = {};
      if (b.status === 'active') {
        updates.status = 'APPROVED';
        updates.approvedAt = b.approvedAt || b.createdAt || FieldValue.serverTimestamp();
        updates.approvedByUid = b.approvedByUid || 'migration:legacy';
        updates.approvedByEmail = b.approvedByEmail || actorEmail;
      } else if (b.status === 'suspended') {
        updates.status = 'SUSPENDED';
      } else if (!b.status || b.status === 'trial') {
        updates.status = 'PENDING_APPROVAL';
      }

      if (!b.walletEntitlement) {
        const wasWalletEnabled = Boolean(b.walletEnabled || b.settings?.modules?.digitalWallet);
        updates.walletEntitlement = {
          status: wasWalletEnabled ? 'APPROVED' : 'NOT_REQUESTED',
          ...(wasWalletEnabled
            ? {
                approvedAt: new Date().toISOString(),
                enabledAt: new Date().toISOString(),
                approvedByUid: actorUid,
                approvedByEmail: actorEmail,
              }
            : {}),
          lastUpdatedAt: new Date().toISOString(),
          lastUpdatedByUid: actorUid,
          lastUpdatedByEmail: actorEmail,
        };
      }

      if (Object.keys(updates).length > 0) {
        updates.updatedAt = FieldValue.serverTimestamp();
        batch.update(d.ref, updates);
        migratedOrgs++;
      }
    }
    if (migratedOrgs > 0) {
      await batch.commit();
    }
    invalidateAuthCache();
    return NextResponse.json({ success: true, migratedOrgs });
  }

  const businessId = String(body.businessId || '').trim();
  if (!businessId) {
    return NextResponse.json({ error: 'Missing businessId' }, { status: 400 });
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  const bizRef = db.collection('businesses').doc(businessId);
  const bizSnap = await bizRef.get();
  if (!bizSnap.exists) {
    return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }

  const biz = bizSnap.data()!;
  const prevStatus: BusinessLifecycleStatus = normalizeBusinessStatus(biz.status);
  const prevWalletEnt: WalletEntitlementRecord = normalizeWalletEntitlement(
    biz as Record<string, unknown>
  );

  // Reason enforcement on sensitive governance decisions
  const requiresReason: OrgGovernanceAction[] = [
    'reject_org',
    'suspend_org',
    'deactivate_org',
    'reject_wallet',
    'suspend_wallet',
    'add_internal_note',
  ];
  if (requiresReason.includes(action) && reason.length < 5 && notes.length < 5) {
    return NextResponse.json(
      { error: 'Please provide a clear administrative reason or note (min 5 characters).' },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();

  if (action === 'add_internal_note') {
    const noteText = reason || notes;
    const noteRef = bizRef.collection('internalAdminNotes').doc();
    await noteRef.set({
      id: noteRef.id,
      businessId,
      note: noteText.slice(0, 1500),
      authorUid: actorUid,
      authorEmail: actorEmail,
      createdAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({ success: true, noteId: noteRef.id });
  }

  // Organization lifecycle state transitions
  const orgActions: OrgGovernanceAction[] = [
    'approve_org',
    'reject_org',
    'suspend_org',
    'reactivate_org',
    'deactivate_org',
  ];

  if (orgActions.includes(action)) {
    let nextStatus: BusinessLifecycleStatus = prevStatus;
    const updates: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    let notificationTitle = '';
    let notificationMessage = '';

    if (action === 'approve_org' || action === 'reactivate_org') {
      nextStatus = 'APPROVED';
      updates.status = 'APPROVED';
      updates.approvedAt = FieldValue.serverTimestamp();
      updates.approvedByUid = actorUid;
      updates.approvedByEmail = actorEmail;
      updates.rejectionReason = null;
      updates.suspensionReason = null;
      notificationTitle =
        action === 'approve_org' ? 'Organization Approved' : 'Organization Reactivated';
      notificationMessage = `${biz.name || businessId} has been ${
        action === 'approve_org' ? 'approved' : 'reactivated'
      } by Cycleflow Platform Administration.${reason ? ` Note: ${reason}` : ''}`;
    } else if (action === 'reject_org') {
      nextStatus = 'REJECTED';
      updates.status = 'REJECTED';
      updates.rejectedAt = FieldValue.serverTimestamp();
      updates.rejectedByUid = actorUid;
      updates.rejectedByEmail = actorEmail;
      updates.rejectionReason = reason;
      notificationTitle = 'Organization Registration Rejected';
      notificationMessage = `${biz.name || businessId} was not approved. Reason: ${reason}`;
    } else if (action === 'suspend_org') {
      nextStatus = 'SUSPENDED';
      updates.status = 'SUSPENDED';
      updates.suspendedAt = FieldValue.serverTimestamp();
      updates.suspendedByUid = actorUid;
      updates.suspendedByEmail = actorEmail;
      updates.suspensionReason = reason;
      notificationTitle = 'Organization Suspended';
      notificationMessage = `${biz.name || businessId} has been suspended. Reason: ${reason}`;
    } else if (action === 'deactivate_org') {
      nextStatus = 'DEACTIVATED';
      updates.status = 'DEACTIVATED';
      updates.deactivatedAt = FieldValue.serverTimestamp();
      updates.deactivatedByUid = actorUid;
      updates.deactivatedByEmail = actorEmail;
      updates.deactivationReason = reason;
      notificationTitle = 'Organization Deactivated';
      notificationMessage = `${biz.name || businessId} has been deactivated. Reason: ${reason}`;
    }

    await db.runTransaction(async (t) => {
      t.update(bizRef, updates);

      const histRef = bizRef.collection('governanceHistory').doc();
      t.set(histRef, {
        id: histRef.id,
        businessId,
        scope: 'ORGANIZATION',
        action: action.toUpperCase(),
        previousState: { status: prevStatus },
        newState: { status: nextStatus },
        reason: reason || notes || '',
        actorUid,
        actorEmail,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditRef = db.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: `ORG_${action.replace('_org', '').toUpperCase()}`,
        performedByUid: actorUid,
        performedByEmail: actorEmail,
        entityId: businessId,
        details: { previousStatus: prevStatus, newStatus: nextStatus, reason: reason || notes || '' },
        notes: reason || notes || '',
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });

      if (notificationTitle) {
        const notifRef = db.collection('notifications').doc();
        t.set(notifRef, {
          id: notifRef.id,
          businessId,
          type: nextStatus === 'APPROVED' ? 'PAYMENT_PENDING' : 'AVAILABILITY_WARNING',
          priority: nextStatus === 'APPROVED' ? 'SUCCESS' : 'CRITICAL',
          title: notificationTitle,
          message: notificationMessage,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    invalidateAuthCache();
    return NextResponse.json({ success: true, businessId, previousStatus: prevStatus, status: nextStatus });
  }

  // Digital Wallet entitlement transitions (strictly independent from organization approval)
  const walletActions: OrgGovernanceAction[] = [
    'approve_wallet',
    'reject_wallet',
    'enable_wallet',
    'disable_wallet',
    'suspend_wallet',
    'reactivate_wallet',
  ];

  if (walletActions.includes(action)) {
    if (
      (action === 'approve_wallet' || action === 'enable_wallet' || action === 'reactivate_wallet') &&
      prevStatus !== 'APPROVED'
    ) {
      return NextResponse.json(
        {
          error: `Cannot activate Digital Wallet while organization status is '${prevStatus}'. Approve or reactivate the organization first.`,
          code: 'ORG_NOT_APPROVED',
        },
        { status: 409 }
      );
    }

    const nextEnt: WalletEntitlementRecord = {
      ...prevWalletEnt,
      lastUpdatedAt: nowIso,
      lastUpdatedByUid: actorUid,
      lastUpdatedByEmail: actorEmail,
    };
    let nextWalletEnabledBool = false;

    if (action === 'approve_wallet' || action === 'enable_wallet' || action === 'reactivate_wallet') {
      nextEnt.status = 'APPROVED';
      nextEnt.approvedAt = prevWalletEnt.approvedAt || nowIso;
      nextEnt.approvedByUid = prevWalletEnt.approvedByUid || actorUid;
      nextEnt.approvedByEmail = prevWalletEnt.approvedByEmail || actorEmail;
      nextEnt.enabledAt = nowIso;
      nextEnt.suspensionReason = null;
      nextEnt.rejectedReason = null;
      nextWalletEnabledBool = true;
    } else if (action === 'reject_wallet') {
      nextEnt.status = 'REJECTED';
      nextEnt.rejectedAt = nowIso;
      nextEnt.rejectedByUid = actorUid;
      nextEnt.rejectedReason = reason;
      nextWalletEnabledBool = false;
    } else if (action === 'disable_wallet') {
      nextEnt.status = 'DISABLED';
      nextEnt.disabledAt = nowIso;
      nextWalletEnabledBool = false;
    } else if (action === 'suspend_wallet') {
      nextEnt.status = 'SUSPENDED';
      nextEnt.suspendedAt = nowIso;
      nextEnt.suspensionReason = reason;
      nextWalletEnabledBool = false;
    }

    await db.runTransaction(async (t) => {
      // NOTE: Never deletes or alters wallets, walletLedger, walletDeposits, or financialJournals.
      t.update(bizRef, {
        walletEnabled: nextWalletEnabledBool,
        'settings.modules.digitalWallet': nextWalletEnabledBool,
        walletEntitlement: nextEnt,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const histRef = bizRef.collection('governanceHistory').doc();
      t.set(histRef, {
        id: histRef.id,
        businessId,
        scope: 'DIGITAL_WALLET_ENTITLEMENT',
        action: action.toUpperCase(),
        previousState: { walletEntitlement: prevWalletEnt },
        newState: { walletEntitlement: nextEnt },
        reason: reason || notes || '',
        actorUid,
        actorEmail,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditRef = db.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: `WALLET_ENTITLEMENT_${action.replace('_wallet', '').toUpperCase()}`,
        performedByUid: actorUid,
        performedByEmail: actorEmail,
        entityId: businessId,
        details: {
          previousStatus: prevWalletEnt.status,
          newStatus: nextEnt.status,
          walletEnabled: nextWalletEnabledBool,
          reason: reason || notes || '',
        },
        notes: reason || notes || '',
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    invalidateAuthCache();
    return NextResponse.json({
      success: true,
      businessId,
      walletEntitlement: nextEnt,
      walletEnabled: nextWalletEnabledBool,
    });
  }

  return NextResponse.json({ error: `Unsupported action '${action}'` }, { status: 400 });
}
