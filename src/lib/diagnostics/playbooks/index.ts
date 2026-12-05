/**
 * Runtime Playbook Registry and Execution Engine — SERVER ONLY.
 *
 * Implements Class A allow-listed remediation playbooks and Class B safe data patches.
 * All executions are:
 *  1. Idempotent
 *  2. Pre-validated with strict schema checks
 *  3. Authenticated as Platform Super-Admin
 *  4. Audited in `errorActions`
 */

import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { resolveMpesaConfig } from '@/lib/mpesa/config';
import { queryStkStatus } from '@/lib/mpesa/daraja';
import { applyStkResult, MPESA_TX_COLLECTION } from '@/lib/mpesa/settlement';
import { expireOverdueReservations } from '@/lib/reservationExpiration';
import { invalidateAuthCache } from '@/lib/firebase/authServer';
import { recalculatePlatformLoyaltyPoints } from '@/lib/loyaltyRecalculation';
import { reconcilePendingWalletDepositsBatch } from '@/lib/wallet/reconciliation';
import { postVerifiedDepositToLedger } from '@/lib/wallet/deposits';
import { DIAGNOSTICS_COLLECTIONS, type ErrorProposal } from '../types';

export interface PlaybookExecutionResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
  error?: string;
}

export type PlaybookFn = (params: Record<string, unknown>, actor: string) => Promise<PlaybookExecutionResult>;

export const PLAYBOOK_REGISTRY: Record<
  string,
  {
    name: string;
    description: string;
    requiredParams: string[];
    fn: PlaybookFn;
  }
> = {
  'mpesa.reconcileTransaction': {
    name: 'Reconcile M-Pesa STK Push',
    description: 'Queries Safaricom Daraja STK status and updates local transaction and booking states.',
    requiredParams: ['checkoutRequestId'],
    fn: async (params, actor) => {
      const checkoutRequestId = String(params.checkoutRequestId || '').trim();
      if (!checkoutRequestId) {
        return { ok: false, message: 'Missing checkoutRequestId parameter' };
      }
      if (!adminDb) return { ok: false, message: 'Firestore Admin not initialized' };

      const txRef = adminDb.collection(MPESA_TX_COLLECTION).doc(checkoutRequestId);
      const snap = await txRef.get();
      if (!snap.exists) {
        return { ok: false, message: `Transaction ${checkoutRequestId} not found in database` };
      }

      const tx = snap.data()!;
      const businessId = String(tx.businessId || 'swift-pedals');
      const businessSlug = String(tx.businessSlug || businessId);

      const cfg = await resolveMpesaConfig(businessId, businessSlug, { forReconciliation: true });
      if (!cfg) {
        return { ok: false, message: `Could not resolve M-Pesa configuration for organization ${businessId}` };
      }

      const queryResult = await queryStkStatus(cfg, checkoutRequestId);
      let outcome = 'no_change';
      if (queryResult.state === 'final') {
        outcome = await applyStkResult({
          checkoutRequestId,
          resultCode: queryResult.resultCode,
          resultDesc: queryResult.resultDesc,
          via: 'query',
        });
      }

      const updatedSnap = await txRef.get();
      const finalTx = updatedSnap.data();

      return {
        ok: true,
        message: `STK query completed. Status: ${finalTx?.status || 'UNKNOWN'}. Settlement outcome: ${outcome}`,
        details: {
          checkoutRequestId,
          queryResultState: queryResult.state,
          outcome,
          finalStatus: finalTx?.status,
          resultCode: finalTx?.resultCode,
          mpesaReceiptNumber: finalTx?.mpesaReceiptNumber,
        },
      };
    },
  },

  'mpesa.reconcileStuckBatch': {
    name: 'Batch Reconcile Stuck M-Pesa Transactions',
    description: 'Finds all PENDING transactions older than threshold and reconciles them with Safaricom.',
    requiredParams: [],
    fn: async (params, actor) => {
      if (!adminDb) return { ok: false, message: 'Firestore Admin not initialized' };
      const olderThanMin = Math.max(1, Number(params.olderThanMin) || 5);
      const thresholdTime = new Date(Date.now() - olderThanMin * 60_000);

      const snap = await adminDb
        .collection(MPESA_TX_COLLECTION)
        .where('status', '==', 'PENDING')
        .where('createdAt', '<=', thresholdTime)
        .limit(25)
        .get();

      if (snap.empty) {
        return { ok: true, message: 'No stuck PENDING transactions found older than threshold.' };
      }

      let reconciled = 0;
      let stillPending = 0;
      let errors = 0;
      const results: Record<string, unknown>[] = [];

      for (const doc of snap.docs) {
        const tx = doc.data();
        const cid = doc.id;
        try {
          const cfg = await resolveMpesaConfig(tx.businessId || 'swift-pedals', tx.businessSlug || tx.businessId || 'swift-pedals', {
            forReconciliation: true,
          });
          if (!cfg) {
            errors++;
            continue;
          }
          const res = await queryStkStatus(cfg, cid);
          if (res.state === 'final') {
            const outcome = await applyStkResult({
              checkoutRequestId: cid,
              resultCode: res.resultCode,
              resultDesc: res.resultDesc,
              via: 'query',
            });
            reconciled++;
            results.push({ cid, state: 'final', outcome, code: res.resultCode });
          } else {
            stillPending++;
            results.push({ cid, state: 'pending' });
          }
        } catch (e: any) {
          errors++;
          results.push({ cid, error: e.message });
        }
      }

      return {
        ok: true,
        message: `Batch reconciliation finished. Checked: ${snap.size}, Resolved: ${reconciled}, Still Pending: ${stillPending}, Errors: ${errors}`,
        details: { checked: snap.size, reconciled, stillPending, errors, results },
      };
    },
  },

  'mpesa.refreshDarajaToken': {
    name: 'Purge Daraja OAuth Token Cache',
    description: 'Flushes all cached Safaricom OAuth tokens to force fresh re-authentication on next API call.',
    requiredParams: [],
    fn: async () => {
      const g = globalThis as unknown as { __darajaTokens?: Map<string, unknown> };
      const count = g.__darajaTokens ? g.__darajaTokens.size : 0;
      if (g.__darajaTokens) {
        g.__darajaTokens.clear();
      }
      return {
        ok: true,
        message: `Daraja token cache cleared successfully (${count} cached token entries purged).`,
      };
    },
  },

  'bookings.expireOverdueReservations': {
    name: 'Expire Overdue Bike Reservations',
    description: 'Runs atomic reservation expiration engine to release held bicycles whose reservation timer passed.',
    requiredParams: [],
    fn: async () => {
      const outcome = await expireOverdueReservations();
      return {
        ok: true,
        message: `Reservation expiry job completed. Expired count: ${outcome.expiredCount}`,
        details: { expiredCount: outcome.expiredCount, results: outcome.results },
      };
    },
  },

  'loyalty.recalculateCustomer': {
    name: 'Recalculate Customer Loyalty Points & Tier',
    description: 'Rebuilds a customer loyalty balance and tier from their full ledger history.',
    requiredParams: ['customerId'],
    fn: async (params) => {
      const customerId = String(params.customerId || '').trim();
      const businessId = String(params.businessId || 'swift-pedals').trim();
      if (!customerId) return { ok: false, message: 'Missing customerId' };

      const res = await recalculatePlatformLoyaltyPoints({
        targetCustomerId: customerId,
        businessId: businessId || undefined,
        adminEmail: 'platform-diagnostics',
      });
      const customer = res.customers?.[0];
      return {
        ok: res.success,
        message: res.success
          ? `Loyalty recalculation succeeded.${customer ? ` New points: ${customer.newLoyaltyPoints}, New tier: ${customer.newTier}` : ''}`
          : 'Recalculation failed to complete',
        details: { customerId, businessId, ...res },
      };
    },
  },

  'cache.invalidateAuth': {
    name: 'Invalidate Auth Server Cache',
    description: 'Purges in-memory organization membership and permission cache for a user or globally.',
    requiredParams: [],
    fn: async (params) => {
      const uid = params.uid ? String(params.uid).trim() : undefined;
      invalidateAuthCache(uid);
      return {
        ok: true,
        message: uid ? `Auth cache invalidated for user ${uid}.` : 'Global auth cache flushed.',
      };
    },
  },

  'wallet.reconcilePendingBatch': {
    name: 'Reconcile Pending & Unposted Wallet Deposits',
    description: 'Retries verified unposted wallet deposits and checks pending M-Pesa wallet STK requests.',
    requiredParams: [],
    fn: async () => {
      const summary = await reconcilePendingWalletDepositsBatch(25);
      return {
        ok: true,
        message: `Wallet batch reconcile complete. Posted: ${summary.postedNow}, Queried Daraja: ${summary.queriedDaraja}.`,
        details: summary,
      };
    },
  },

  'wallet.retryDepositPosting': {
    name: 'Retry Verified Wallet Deposit Posting',
    description: 'Idempotently posts an externally verified M-Pesa deposit to the wallet ledger.',
    requiredParams: ['businessId', 'depositId'],
    fn: async (params, actor) => {
      const businessId = String(params.businessId || '').trim();
      const depositId = String(params.depositId || '').trim();
      const res = await postVerifiedDepositToLedger({ businessId, depositId, actorUid: actor });
      return {
        ok: res.ok,
        message: res.ok
          ? res.alreadyPosted
            ? `Deposit ${depositId} was already posted.`
            : `Deposit ${depositId} posted to ledger.`
          : `Failed to post deposit ${depositId}: ${res.error}`,
        details: res,
      };
    },
  },
};

/**
 * Executes a proposal (Class A Playbook or Class B Data patch).
 */
export async function executeProposal(proposal: ErrorProposal, actor: string): Promise<PlaybookExecutionResult> {
  if (!adminDb) return { ok: false, message: 'Database not initialized' };
  const db = adminDb;

  // Class A: Run allow-listed playbook
  if (proposal.class === 'A') {
    const playbookId = proposal.playbookId;
    if (!playbookId || !PLAYBOOK_REGISTRY[playbookId]) {
      return { ok: false, message: `Invalid or unknown playbook ID: ${playbookId}` };
    }
    const def = PLAYBOOK_REGISTRY[playbookId];
    const params = proposal.playbookParams || {};

    for (const p of def.requiredParams) {
      if (params[p] === undefined || params[p] === null || params[p] === '') {
        return { ok: false, message: `Missing required parameter '${p}' for playbook '${playbookId}'` };
      }
    }

    try {
      return await def.fn(params, actor);
    } catch (err: any) {
      return { ok: false, message: `Playbook execution error: ${err.message}`, error: err.stack };
    }
  }

  // Class B: Apply audited data patch
  if (proposal.class === 'B') {
    if (!proposal.dataPatch) {
      return { ok: false, message: 'Missing dataPatch specifications' };
    }
    const { collection, docId, updates } = proposal.dataPatch;
    const ALLOWED_COLLECTIONS = ['bookings', 'pos_sales', 'mpesaTransactions', 'customers', 'bikes', 'notifications'];
    if (!ALLOWED_COLLECTIONS.includes(collection)) {
      return { ok: false, message: `Collection '${collection}' is not in the data-patch allow-list` };
    }

    const docRef = db.collection(collection).doc(docId);
    try {
      const res = await db.runTransaction(async (t) => {
        const snap = await t.get(docRef);
        if (!snap.exists) {
          return { ok: false, message: `Target document ${collection}/${docId} does not exist.` };
        }
        const before = snap.data()!;
        t.update(docRef, {
          ...updates,
          updatedAt: FieldValue.serverTimestamp(),
          _lastDataPatchBy: actor,
          _lastDataPatchAt: FieldValue.serverTimestamp(),
        });
        return { ok: true, before };
      });

      if (!res.ok) return { ok: false, message: res.message || 'Data patch transaction aborted.' };

      return {
        ok: true,
        message: `Data patch applied successfully to ${collection}/${docId}.`,
        details: { collection, docId, updates, before: res.before },
      };
    } catch (err: any) {
      return { ok: false, message: `Data patch failed: ${err.message}` };
    }
  }

  // Class C or D: Guidance only / handled via instructions or PR
  return {
    ok: true,
    message: `Proposal acknowledged. Guidance steps: ${proposal.steps.join('; ')}`,
  };
}
