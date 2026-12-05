import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { toCanonicalPhone } from '@/lib/phoneUtils';
import { getOrgWalletConfigBundle } from './config';
import { readWalletInTxOrDefault, walletDocRef } from './accounts';
import {
  InsufficientWalletBalanceError,
  accountCodeFor,
  commitLedgerAndJournalInTx,
  prepareLedgerPostingInTx,
} from './ledger';
import {
  SUPPORTED_WALLET_CURRENCY,
  buildIdempotencyLockId,
  buildPostingReference,
  minorToKes,
  parseKesToMinor,
} from './money';
import type { LedgerDirection, WalletAdjustment } from './types';

export function adjustmentsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletAdjustments');
}

export async function requestWalletAdjustment(params: {
  businessId: string;
  walletId: string;
  direction: LedgerDirection;
  amountKes: unknown;
  reason: string;
  evidenceRef: string;
  requesterUid: string;
  requesterEmail: string;
  idempotencyKey: string;
}): Promise<{ ok: true; duplicate: boolean; adjustment: WalletAdjustment } | { ok: false; status: number; error: string }> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const db = adminDb;

  if (!params.walletId || !/^[A-Za-z0-9_-]{1,128}$/.test(params.walletId.trim())) {
    return { ok: false, status: 400, error: 'A valid customer wallet reference is required.' };
  }
  if (!params.reason?.trim() || params.reason.trim().length < 5) {
    return { ok: false, status: 400, error: 'Provide a clear audit reason (min 5 characters).' };
  }
  if (!params.evidenceRef?.trim()) {
    return { ok: false, status: 400, error: 'Provide a supporting reference or evidence ticket/receipt ID.' };
  }
  if (!params.idempotencyKey || params.idempotencyKey.trim().length < 8) {
    return { ok: false, status: 400, error: 'Valid idempotencyKey required.' };
  }

  let amountMinor: number;
  try {
    amountMinor = parseKesToMinor(params.amountKes);
  } catch (err: unknown) {
    return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Invalid adjustment amount.' };
  }

  const bundle = await getOrgWalletConfigBundle(params.businessId);
  if (!bundle.businessExists) {
    return { ok: false, status: 404, error: 'Organization not found.' };
  }
  if (!bundle.platformConfig.platformEnabled) {
    return { ok: false, status: 403, error: 'Digital Wallet adjustments are paused at platform level.' };
  }
  if (bundle.businessStatus !== 'APPROVED' || !bundle.walletEntitled) {
    return { ok: false, status: 403, error: 'Digital Wallet entitlement is not active for this organization.' };
  }
  if (amountMinor > bundle.platformConfig.hardMaxDepositMinor) {
    return {
      ok: false,
      status: 400,
      error: `Adjustment exceeds platform maximum limit (KES ${minorToKes(bundle.platformConfig.hardMaxDepositMinor).toLocaleString()}).`,
    };
  }

  // Count independent approvers in org (owner + org role overrides + custom permissions)
  const [membersSnap, bizDocSnap] = await Promise.all([
    db
      .collection('businessMembers')
      .where('businessId', '==', params.businessId)
      .where('status', '==', 'active')
      .get(),
    db.collection('businesses').doc(params.businessId).get(),
  ]);
  const roleOverrides = bizDocSnap.data()?.settings?.rolePermissions as Partial<Record<string, string[]>> | undefined;
  const staffDefaultHasApprove =
    Array.isArray(roleOverrides?.staff) && roleOverrides!.staff!.includes('APPROVE_WALLET_ADJUSTMENT');
  const approverCount = membersSnap.docs.filter((d) => {
    const m = d.data();
    const isOwner = m.role === 'owner' || (Array.isArray(m.roles) && m.roles.includes('owner'));
    if (isOwner) return true;
    if (m.useCustomPermissions && Array.isArray(m.customPermissions)) {
      return m.customPermissions.includes('APPROVE_WALLET_ADJUSTMENT');
    }
    return staffDefaultHasApprove || (Array.isArray(m.customPermissions) && m.customPermissions.includes('APPROVE_WALLET_ADJUSTMENT'));
  }).length;

  const requiresIndependentApproval =
    bundle.orgSettings.requireIndependentApprovalForAllAdjustments ||
    amountMinor > bundle.orgSettings.singleApprovalLimitMinor ||
    approverCount >= 2;

  const lockId = buildIdempotencyLockId('adj_req', params.businessId, params.idempotencyKey);
  const lockRef = db.collection('walletIdempotencyLocks').doc(lockId);
  const adjRef = adjustmentsCollectionRef(params.businessId).doc();
  const custRef = db.collection('customers').doc(params.walletId);

  const res = await db.runTransaction(async (t) => {
    const [lockSnap, custSnap] = await Promise.all([t.get(lockRef), t.get(custRef)]);
    if (lockSnap.exists && lockSnap.data()?.adjustmentId) {
      const prevSnap = await t.get(adjustmentsCollectionRef(params.businessId).doc(String(lockSnap.data()!.adjustmentId)));
      if (prevSnap.exists) {
        return { duplicate: true, adjustment: prevSnap.data() as WalletAdjustment };
      }
    }

    if (!custSnap.exists || custSnap.data()?.businessId !== params.businessId) {
      throw new Error('NOT_FOUND:Customer wallet not found in this organization.');
    }
    const c = custSnap.data()!;
    const adjDoc: WalletAdjustment = {
      adjustmentId: adjRef.id,
      businessId: params.businessId,
      walletId: params.walletId,
      customerId: params.walletId,
      customerName: String(c.name || 'Customer'),
      customerPhone: String(c.phone || ''),
      direction: params.direction,
      amountMinor,
      currency: SUPPORTED_WALLET_CURRENCY,
      reason: params.reason.trim().slice(0, 500),
      evidenceRef: params.evidenceRef.trim().slice(0, 120),
      requestedByUid: params.requesterUid,
      requestedByEmail: params.requesterEmail,
      approvedByUid: null,
      approvedByEmail: null,
      requiresIndependentApproval,
      status: 'PENDING_APPROVAL',
      decisionNote: null,
      postingReference: buildPostingReference('adjustment', adjRef.id),
      ledgerEntryId: null,
      journalId: null,
      idempotencyKey: params.idempotencyKey.trim(),
    };

    t.set(adjRef, {
      ...adjDoc,
      createdAt: FieldValue.serverTimestamp(),
    });
    t.set(lockRef, {
      lockId,
      scope: 'adj_req',
      businessId: params.businessId,
      adjustmentId: adjRef.id,
      createdAt: FieldValue.serverTimestamp(),
    });

    const auditRef = db.collection('auditLogs').doc();
    t.set(auditRef, {
      id: auditRef.id,
      businessId: params.businessId,
      action: 'WALLET_ADJUSTMENT_REQUESTED',
      performedByUid: params.requesterUid,
      performedByEmail: params.requesterEmail,
      entityId: adjRef.id,
      details: {
        walletId: params.walletId,
        direction: params.direction,
        amountMinor,
        reason: adjDoc.reason,
        evidenceRef: adjDoc.evidenceRef,
        requiresIndependentApproval,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return { duplicate: false, adjustment: adjDoc };
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('NOT_FOUND:')) {
      return { error: msg.replace('NOT_FOUND:', ''), status: 404 };
    }
    throw err;
  });

  if ('error' in res) {
    return { ok: false, status: res.status, error: res.error };
  }
  return { ok: true, duplicate: res.duplicate, adjustment: res.adjustment };
}

export async function decideWalletAdjustment(params: {
  businessId: string;
  adjustmentId: string;
  decision: 'APPROVE' | 'REJECT';
  decisionNote?: string;
  approverUid: string;
  approverEmail: string;
  isPlatformAdmin?: boolean;
}): Promise<
  | { ok: true; status: string; ledgerEntryId?: string | null; journalId?: string | null; newBalanceKes?: number }
  | { ok: false; status: number; error: string }
> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const db = adminDb;

  const adjRef = adjustmentsCollectionRef(params.businessId).doc(params.adjustmentId);
  const preSnap = await adjRef.get();
  if (!preSnap.exists) return { ok: false, status: 404, error: 'Adjustment request not found.' };
  const preAdj = preSnap.data() as WalletAdjustment;
  if (preAdj.businessId !== params.businessId) {
    return { ok: false, status: 403, error: 'Forbidden: Tenant mismatch.' };
  }

  if (params.decision === 'APPROVE') {
    const bundle = await getOrgWalletConfigBundle(params.businessId);
    if (!bundle.platformConfig.platformEnabled) {
      return { ok: false, status: 403, error: 'Digital Wallet adjustments are paused at platform level.' };
    }
    if (bundle.businessStatus !== 'APPROVED' || !bundle.walletEntitled) {
      return { ok: false, status: 403, error: 'Digital Wallet entitlement is not active for this organization.' };
    }
  }

  // Separation of duties enforcement
  if (
    params.decision === 'APPROVE' &&
    preAdj.requestedByUid === params.approverUid &&
    !params.isPlatformAdmin &&
    preAdj.requiresIndependentApproval
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Separation of duties violation: You cannot approve your own wallet adjustment request.',
    };
  }

  const wRef = walletDocRef(params.businessId, preAdj.walletId);
  const cRef = db.collection('customers').doc(preAdj.customerId);

  try {
    return await db.runTransaction(async (t) => {
      const [adjSnap, wSnap, cSnap, prepared] = await Promise.all([
        t.get(adjRef),
        t.get(wRef),
        t.get(cRef),
        prepareLedgerPostingInTx(t, params.businessId, preAdj.postingReference),
      ]);

      const adj = adjSnap.data() as WalletAdjustment;
      if (adj.status === 'POSTED' || adj.status === 'REJECTED') {
        return {
          ok: true as const,
          status: adj.status,
          ledgerEntryId: adj.ledgerEntryId,
          journalId: adj.journalId,
        };
      }
      if (adj.status !== 'PENDING_APPROVAL') {
        return { ok: false as const, status: 409, error: `Adjustment is already in state '${adj.status}'.` };
      }

      if (params.decision === 'REJECT') {
        t.update(adjRef, {
          status: 'REJECTED',
          approvedByUid: params.approverUid,
          approvedByEmail: params.approverEmail,
          decisionNote: (params.decisionNote || 'Rejected').trim().slice(0, 300),
          decidedAt: FieldValue.serverTimestamp(),
        });
        const auditRef = db.collection('auditLogs').doc();
        t.set(auditRef, {
          id: auditRef.id,
          businessId: params.businessId,
          action: 'WALLET_ADJUSTMENT_DECIDED',
          performedByUid: params.approverUid,
          performedByEmail: params.approverEmail,
          entityId: params.adjustmentId,
          details: { decision: 'REJECT', walletId: adj.walletId, amountMinor: adj.amountMinor },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
        return { ok: true as const, status: 'REJECTED' };
      }

      // APPROVE -> Post immutable ledger & balanced journal atomically
      const cData = cSnap.exists ? cSnap.data()! : null;
      const { exists: walletExists, account: wallet } = readWalletInTxOrDefault(wSnap, {
        businessId: params.businessId,
        customerId: adj.customerId,
        userId: cData?.userId || null,
        customerName: adj.customerName,
        customerPhone: adj.customerPhone,
        canonicalPhone: cData?.canonicalPhone || toCanonicalPhone(adj.customerPhone),
      });

      const isCredit = adj.direction === 'CREDIT';
      const journalLines = isCredit
        ? [
            {
              accountType: 'WALLET_ADJUSTMENT_EXPENSE' as const,
              accountCode: accountCodeFor(params.businessId, 'WALLET_ADJUSTMENT_EXPENSE'),
              direction: 'DEBIT' as const,
              amountMinor: adj.amountMinor,
            },
            {
              accountType: 'CUSTOMER_PREPAID_LIABILITY' as const,
              accountCode: accountCodeFor(params.businessId, 'CUSTOMER_PREPAID_LIABILITY'),
              direction: 'CREDIT' as const,
              amountMinor: adj.amountMinor,
            },
          ]
        : [
            {
              accountType: 'CUSTOMER_PREPAID_LIABILITY' as const,
              accountCode: accountCodeFor(params.businessId, 'CUSTOMER_PREPAID_LIABILITY'),
              direction: 'DEBIT' as const,
              amountMinor: adj.amountMinor,
            },
            {
              accountType: 'ORG_REFUND_CLEARING' as const,
              accountCode: accountCodeFor(params.businessId, 'ORG_REFUND_CLEARING'),
              direction: 'CREDIT' as const,
              amountMinor: adj.amountMinor,
            },
          ];

      const posted = commitLedgerAndJournalInTx(t, {
        businessId: params.businessId,
        wallet,
        walletExists,
        walletRef: wRef,
        customerRef: cRef,
        customerExists: cSnap.exists,
        prepared,
        type: isCredit ? 'ADJUSTMENT_CREDIT' : 'ADJUSTMENT_DEBIT',
        direction: adj.direction,
        amountMinor: adj.amountMinor,
        sourceType: 'ADJUSTMENT',
        sourceId: adj.adjustmentId,
        postingReference: adj.postingReference,
        journalLines,
        description: `Authorized adjustment (${adj.evidenceRef}): ${adj.reason}`,
        actorUid: params.approverUid,
        actorType: 'staff',
      });

      t.update(adjRef, {
        status: 'POSTED',
        approvedByUid: params.approverUid,
        approvedByEmail: params.approverEmail,
        decisionNote: (params.decisionNote || 'Approved & posted').trim().slice(0, 300),
        ledgerEntryId: posted.ledgerEntryId,
        journalId: posted.journalId,
        decidedAt: FieldValue.serverTimestamp(),
        postedAt: FieldValue.serverTimestamp(),
      });

      const auditRef = db.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId: params.businessId,
        action: 'WALLET_ADJUSTMENT_DECIDED',
        performedByUid: params.approverUid,
        performedByEmail: params.approverEmail,
        entityId: params.adjustmentId,
        details: {
          decision: 'APPROVE',
          walletId: adj.walletId,
          direction: adj.direction,
          amountMinor: adj.amountMinor,
          ledgerEntryId: posted.ledgerEntryId,
          journalId: posted.journalId,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        ok: true as const,
        status: 'POSTED',
        ledgerEntryId: posted.ledgerEntryId,
        journalId: posted.journalId,
        newBalanceKes: minorToKes(posted.balanceAfterMinor),
      };
    });
  } catch (err: unknown) {
    if (err instanceof InsufficientWalletBalanceError) {
      return { ok: false, status: 409, error: err.message };
    }
    console.error('[WalletAdjustment] Decision failed:', err);
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : 'Failed to process adjustment decision.',
    };
  }
}
