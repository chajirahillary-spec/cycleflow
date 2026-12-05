/**
 * Scheduled detectors — SERVER ONLY.
 *
 * Finds problems that never throw an exception: stuck / orphaned / suspicious M-Pesa state,
 * failure spikes and provider degradation. Invoked by GET|POST /api/cron/diagnostics.
 *
 * Aggregate detectors (one issue per detector) re-ingest on every run while the condition holds and
 * are auto-resolved when it clears. Per-item detectors raise one issue per affected record, once.
 */

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { MPESA_TX_COLLECTION } from '@/lib/mpesa/settlement';
import { computeFingerprint } from './fingerprint';
import { getDiagnosticsSettings, ingestEvent } from './ingest';
import { DIAGNOSTICS_COLLECTIONS, OPEN_ISSUE_STATUSES, type IssueStatus, type RawErrorEvent } from './types';

export interface DetectorRunSummary {
  ranAt: string;
  durationMs: number;
  skipped?: 'disabled';
  findings: Record<string, number>;
  autoResolved: string[];
  errors: string[];
}

const minutesAgo = (m: number) => Timestamp.fromMillis(Date.now() - m * 60_000);
const hoursAgo = (h: number) => minutesAgo(h * 60);
const ageMinutes = (ts: unknown): number => {
  const ms = (ts as Timestamp | undefined)?.toMillis?.();
  return ms ? Math.round((Date.now() - ms) / 60_000) : 0;
};

function detectorFingerprint(e: Pick<RawErrorEvent, 'detectorKey' | 'code' | 'routeKey'>): string {
  return computeFingerprint({ source: 'detector', message: '', detectorKey: e.detectorKey, code: e.code, routeKey: e.routeKey });
}

/** Raises an aggregate finding (re-ingests each run while the condition holds). */
async function raiseAggregate(
  detector: string,
  title: string,
  event: Omit<RawErrorEvent, 'source' | 'detectorKey' | 'routeKey' | 'message'> & { message: string }
): Promise<void> {
  await ingestEvent({
    source: 'detector',
    detectorKey: detector,
    routeKey: `detector.${detector}`,
    errorName: title,
    ...event,
  });
}

/** Raises a per-item finding once (skipped if an issue for the item already exists). */
async function raiseOnce(
  detector: string,
  itemKey: string,
  event: Omit<RawErrorEvent, 'source' | 'detectorKey' | 'routeKey'>
): Promise<boolean> {
  if (!adminDb) return false;
  const base = { detectorKey: `${detector}:${itemKey}`, code: event.code, routeKey: `detector.${detector}` };
  const fp = detectorFingerprint(base);
  const existing = await adminDb.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(fp).get();
  if (existing.exists) return false;
  await ingestEvent({ source: 'detector', ...base, ...event });
  return true;
}

export async function runDetectors(): Promise<DetectorRunSummary> {
  const started = Date.now();
  const summary: DetectorRunSummary = {
    ranAt: new Date().toISOString(),
    durationMs: 0,
    findings: {},
    autoResolved: [],
    errors: [],
  };
  if (!adminDb) {
    summary.errors.push('Firestore Admin SDK not initialized');
    return summary;
  }
  const db = adminDb;

  const settings = await getDiagnosticsSettings();
  if (!settings.enabled) {
    summary.skipped = 'disabled';
    return summary;
  }

  const aggregateActive = new Set<string>();
  const safe = async (name: string, fn: () => Promise<number>) => {
    try {
      summary.findings[name] = await fn();
    } catch (err) {
      summary.errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // 1. Stuck STK pushes ────────────────────────────────────────────────────────
  await safe('stuck_stk', async () => {
    const snap = await db
      .collection(MPESA_TX_COLLECTION)
      .where('status', '==', 'PENDING')
      .where('createdAt', '<', minutesAgo(settings.stuckStkMinutes))
      .orderBy('createdAt', 'asc')
      .limit(50)
      .get();
    if (snap.empty) return 0;
    const oldest = Math.max(...snap.docs.map((d) => ageMinutes(d.data().createdAt)));
    const businesses = Array.from(new Set(snap.docs.map((d) => String(d.data().businessId || '')).filter(Boolean)));
    aggregateActive.add('stuck_stk');
    await raiseAggregate('stuck_stk', 'M-Pesa transactions stuck PENDING', {
      message: `${snap.size} M-Pesa transaction(s) have been PENDING for over ${settings.stuckStkMinutes} min (oldest ${oldest} min). The callback may have been lost and nobody is polling — customers may have paid without being recorded.`,
      severity: oldest >= 30 ? 'P0' : 'P1',
      area: 'mpesa',
      code: 'DETECTOR_STUCK_STK',
      businessId: businesses[0],
      context: {
        count: snap.size,
        oldestMinutes: oldest,
        businessIds: businesses.slice(0, 10),
        sampleCheckoutRequestIds: snap.docs.slice(0, 5).map((d) => d.id),
        suggestedPlaybook: 'mpesa.reconcileStuckBatch',
      },
    });
    return snap.size;
  });

  // 2. Transactions flagged needsReview (overpaid / duplicate / mismatch / missing parent) ───
  await safe('needs_review', async () => {
    const snap = await db.collection(MPESA_TX_COLLECTION).where('needsReview', '==', true).limit(50).get();
    let raised = 0;
    for (const d of snap.docs) {
      const tx = d.data();
      const created = await raiseOnce('needs_review', d.id, {
        message: `M-Pesa payment needs manual review: ${String(tx.reviewReason || 'flagged by settlement')}`,
        errorName: 'Payment needs review',
        severity: 'P1',
        area: 'mpesa',
        code: 'DETECTOR_NEEDS_REVIEW',
        businessId: tx.businessId ? String(tx.businessId) : undefined,
        mpesa: { checkoutRequestId: d.id, txStatus: String(tx.status || ''), resultCode: undefined },
        context: {
          reviewReason: tx.reviewReason ?? null,
          amount: tx.amount ?? null,
          paidAmount: tx.paidAmount ?? null,
          bookingId: tx.bookingId ?? null,
          posSaleId: tx.posSaleId ?? null,
          settledVia: tx.settledVia ?? null,
        },
      });
      if (created) raised += 1;
    }
    return raised;
  });

  // 3. Orphan callbacks (a CheckoutRequestID we never created) in the last 24h ───────
  await safe('orphan_callbacks', async () => {
    const snap = await db
      .collection('mpesaCallbackLogs')
      .where('kind', '==', 'orphan')
      .where('createdAt', '>=', hoursAgo(24))
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get();
    if (snap.empty) return 0;
    aggregateActive.add('orphan_callbacks');
    await raiseAggregate('orphan_callbacks', 'Orphan M-Pesa callbacks', {
      message: `${snap.size} M-Pesa callback(s) arrived for CheckoutRequestIDs we have no record of (last 24h). A payment may have been taken that was never linked to a booking.`,
      severity: 'P1',
      area: 'mpesa',
      code: 'DETECTOR_ORPHAN_CALLBACKS',
      context: {
        count: snap.size,
        sampleCheckoutRequestIds: snap.docs.slice(0, 5).map((d) => String(d.data().checkoutRequestId || '')),
        resultCodes: Array.from(new Set(snap.docs.map((d) => d.data().resultCode))).slice(0, 5),
      },
    });
    return snap.size;
  });

  // 4. Payment succeeded but nothing was recorded against a booking/sale ───────────
  await safe('paid_not_recorded', async () => {
    const snap = await db
      .collection(MPESA_TX_COLLECTION)
      .where('status', '==', 'SUCCESS')
      .where('createdAt', '>=', hoursAgo(48))
      .orderBy('createdAt', 'asc')
      .limit(200)
      .get();
    let raised = 0;
    for (const d of snap.docs) {
      const tx = d.data();
      if (tx.paymentId || tx.needsReview) continue;
      if (ageMinutes(tx.completedAt || tx.updatedAt) < 2) continue; // let in-flight settlements finish
      const created = await raiseOnce('paid_not_recorded', d.id, {
        message: `M-Pesa transaction marked SUCCESS but no payment record exists (receipt ${String(tx.mpesaReceiptNumber || 'unknown')}).`,
        errorName: 'Paid but not recorded',
        severity: 'P0',
        area: 'mpesa',
        code: 'DETECTOR_PAID_NOT_RECORDED',
        businessId: tx.businessId ? String(tx.businessId) : undefined,
        mpesa: { checkoutRequestId: d.id, txStatus: 'SUCCESS' },
        context: { amount: tx.amount ?? null, paidAmount: tx.paidAmount ?? null, bookingId: tx.bookingId ?? null, posSaleId: tx.posSaleId ?? null },
      });
      if (created) raised += 1;
    }
    return raised;
  });

  // 5. Failure spike: unexpected SYSTEM_ERROR outcomes in the last 15 minutes ─────────
  await safe('failure_spike', async () => {
    const snap = await db
      .collection(MPESA_TX_COLLECTION)
      .where('status', 'in', ['FAILED', 'TIMEOUT'])
      .where('createdAt', '>=', minutesAgo(15))
      .limit(200)
      .get();
    const systemErrors = snap.docs.filter((d) => d.data().failureCategory === 'SYSTEM_ERROR');
    if (systemErrors.length < settings.failureSpikeThreshold) return 0;
    aggregateActive.add('failure_spike');
    const codes = Array.from(new Set(systemErrors.map((d) => d.data().resultCode))).slice(0, 8);
    await raiseAggregate('failure_spike', 'M-Pesa SYSTEM_ERROR spike', {
      message: `${systemErrors.length} M-Pesa payment(s) failed with unexpected SYSTEM_ERROR in the last 15 minutes (result codes: ${codes.join(', ') || 'n/a'}). This points to a Daraja or configuration problem, not customer behaviour.`,
      severity: 'P1',
      area: 'mpesa',
      code: 'DETECTOR_FAILURE_SPIKE',
      context: { count: systemErrors.length, resultCodes: codes, sampleResultDescs: systemErrors.slice(0, 3).map((d) => String(d.data().resultDesc || '').slice(0, 120)) },
    });
    return systemErrors.length;
  });

  // 6. Provider degradation (Daraja success rate over the current + previous hour) ──
  await safe('provider_degraded', async () => {
    const hk = (d: Date) => {
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}`;
    };
    const now = new Date();
    const keys = [hk(now), hk(new Date(now.getTime() - 3_600_000))];
    const providers = ['daraja', 'gemini'];
    let degraded = 0;
    for (const provider of providers) {
      const snaps = await db.getAll(...keys.map((k) => db.collection(DIAGNOSTICS_COLLECTIONS.providerMetrics).doc(`${provider}_${k}`)));
      const calls = snaps.reduce((n, s) => n + (Number(s.data()?.calls) || 0), 0);
      const failures = snaps.reduce((n, s) => n + (Number(s.data()?.failures) || 0), 0);
      if (calls >= 5 && failures / calls >= 0.5) {
        degraded += 1;
        aggregateActive.add(`provider_degraded_${provider}`);
        await raiseAggregate(`provider_degraded_${provider}`, `${provider} degraded`, {
          message: `${provider} calls are failing: ${failures}/${calls} failed in the last ~2 hours.`,
          severity: provider === 'daraja' ? 'P0' : 'P2',
          area: provider === 'daraja' ? 'mpesa' : 'other',
          code: 'DETECTOR_PROVIDER_DEGRADED',
          context: { provider, calls, failures },
        });
      }
    }
    return degraded;
  });

  // 7. Financial & data integrity drift detectors (Phase 5) ──────────────────
  await safe('integrity_paid_without_payment', async () => {
    const snap = await db
      .collection('bookings')
      .where('paymentStatus', '==', 'PAID')
      .orderBy('paymentConfirmedAt', 'desc')
      .limit(80)
      .get()
      .catch(() => db.collection('bookings').where('paymentStatus', '==', 'PAID').limit(50).get());

    const missingIds: string[] = [];
    for (const bDoc of snap.docs) {
      const pSnap = await db.collection('payments').where('bookingId', '==', bDoc.id).limit(1).get();
      if (pSnap.empty) missingIds.push(bDoc.data().bookingCode || bDoc.id);
    }

    if (missingIds.length > 0) {
      aggregateActive.add('integrity_paid_without_payment');
      await raiseAggregate('integrity_paid_without_payment', 'PAID bookings without payment ledger rows', {
        message: `${missingIds.length} PAID booking(s) lack linked payment records (${missingIds.slice(0, 5).join(', ')}).`,
        severity: 'P1',
        area: 'mpesa',
        code: 'DETECTOR_PAID_WITHOUT_PAYMENT',
        context: { count: missingIds.length, sample: missingIds.slice(0, 10) },
      });
    }
    return missingIds.length;
  });

  await safe('integrity_payment_without_receipt', async () => {
    const snap = await db
      .collection('payments')
      .where('createdAt', '>=', hoursAgo(24))
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get()
      .catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));

    const missing: string[] = [];
    for (const pDoc of snap.docs) {
      const p = pDoc.data();
      const status = String(p.status || '').toUpperCase();
      const cash = Number(p.cashAmount ?? p.amount ?? 0) || 0;
      if ((status === 'COMPLETED' || status === 'PAID') && cash > 0 && !p.receiptId) {
        missing.push(pDoc.id);
      }
    }

    if (missing.length > 0) {
      aggregateActive.add('integrity_payment_without_receipt');
      await raiseAggregate('integrity_payment_without_receipt', 'Monetary payments missing official receipt', {
        message: `${missing.length} recent monetary payment(s) have no linked receipt in receipts/.`,
        severity: 'P1',
        area: 'mpesa',
        code: 'DETECTOR_PAYMENT_WITHOUT_RECEIPT',
        context: { count: missing.length, sample: missing.slice(0, 10) },
      });
    }
    return missing.length;
  });

  // 8. Wallet financial integrity detectors ───────────────────────────────
  await safe('wallet_unposted_deposits', async () => {
    const snap = await db
      .collectionGroup('walletDeposits')
      .where('postingStatus', 'in', ['POSTING_PENDING', 'POSTING_FAILED'])
      .where('verifiedAt', '<=', minutesAgo(2))
      .limit(25)
      .get()
      .catch(() => ({ empty: true, size: 0, docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));
    if (snap.empty) return 0;
    aggregateActive.add('wallet_unposted_deposits');
    await raiseAggregate('wallet_unposted_deposits', 'Verified wallet deposits pending ledger posting', {
      message: `${snap.size} verified M-Pesa wallet deposit(s) have not been posted to the wallet ledger yet.`,
      severity: 'P0',
      area: 'mpesa',
      code: 'DETECTOR_WALLET_UNPOSTED',
      context: {
        count: snap.size,
        sampleDepositIds: snap.docs.slice(0, 5).map((d) => d.id),
        suggestedPlaybook: 'wallet.reconcilePendingBatch',
      },
    });
    return snap.size;
  });

  await safe('wallet_open_exceptions', async () => {
    const snap = await db
      .collectionGroup('walletExceptions')
      .where('status', '==', 'OPEN')
      .limit(25)
      .get()
      .catch(() => ({ empty: true, size: 0, docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));
    if (snap.empty) return 0;
    aggregateActive.add('wallet_open_exceptions');
    await raiseAggregate('wallet_open_exceptions', 'Open Digital Wallet reconciliation exceptions', {
      message: `${snap.size} open wallet reconciliation exception(s) require investigation.`,
      severity: 'P1',
      area: 'mpesa',
      code: 'DETECTOR_WALLET_EXCEPTIONS',
      context: {
        count: snap.size,
        sampleCategories: snap.docs.slice(0, 5).map((d) => d.data().category),
      },
    });
    return snap.size;
  });

  await safe('wallet_purpose_separation_invariant', async () => {
    const [txSnap, depSnap] = await Promise.all([
      db.collection('mpesaTransactions').orderBy('createdAt', 'desc').limit(80).get().catch(() => db.collection('mpesaTransactions').limit(80).get()),
      db.collectionGroup('walletDeposits').where('postingStatus', '==', 'POSTED').limit(50).get().catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] })),
    ]);

    const breaches: string[] = [];
    const postedCheckoutIds = new Set<string>();
    const postedReceipts = new Map<string, string>();
    for (const d of depSnap.docs) {
      const dep = d.data();
      if (dep.paymentPurpose && dep.paymentPurpose !== 'WALLET_DEPOSIT') {
        breaches.push(`dep:${d.id}:invalidPurpose`);
      }
      if (dep.checkoutRequestId) postedCheckoutIds.add(String(dep.checkoutRequestId));
      if (dep.mpesaReceiptNumber) postedReceipts.set(String(dep.mpesaReceiptNumber), d.id);
    }

    for (const tDoc of txSnap.docs) {
      const tx = tDoc.data();
      const claimsWallet = tx.paymentPurpose === 'WALLET_DEPOSIT' || tx.targetType === 'wallet_deposit';
      const hasCheckoutTarget = Boolean(tx.bookingId || tx.posSaleId || tx.groupCheckoutId || tx.obligationId);
      const hasWalletFields = Boolean(tx.walletDepositId || tx.walletId || tx.walletPostedAt);

      if (claimsWallet && (hasCheckoutTarget || !tx.walletDepositId || !tx.walletId)) {
        breaches.push(`tx:${tDoc.id}:ambiguousWalletTx`);
      }
      if (!claimsWallet && hasWalletFields) {
        breaches.push(`tx:${tDoc.id}:walletFieldsOnNonWalletTx`);
      }
      if (!claimsWallet && postedCheckoutIds.has(tDoc.id)) {
        breaches.push(`tx:${tDoc.id}:nonWalletCheckoutCreditedWallet`);
      }
      const rcp = tx.mpesaReceiptNumber ? String(tx.mpesaReceiptNumber) : '';
      if (!claimsWallet && rcp && postedReceipts.has(rcp)) {
        breaches.push(`tx:${tDoc.id}:receiptSharedWithDeposit(${postedReceipts.get(rcp)})`);
      }
    }

    if (breaches.length > 0) {
      aggregateActive.add('wallet_purpose_separation_invariant');
      await raiseAggregate(
        'wallet_purpose_separation_invariant',
        'CRITICAL: Payment-purpose separation invariant violation detected',
        {
          message: `Detected ${breaches.length} payment-purpose separation anomaly(ies): ${breaches.slice(0, 5).join(', ')}`,
          severity: 'P0',
          area: 'mpesa',
          code: 'DETECTOR_PURPOSE_SEPARATION_BREACH',
          context: { count: breaches.length, sample: breaches.slice(0, 10) },
        }
      );
    }
    return breaches.length;
  });

  // ── Auto-resolve aggregate issues whose condition has cleared ──
  const aggregateNames = [
    'stuck_stk',
    'orphan_callbacks',
    'failure_spike',
    'provider_degraded_daraja',
    'provider_degraded_gemini',
    'integrity_paid_without_payment',
    'integrity_payment_without_receipt',
    'wallet_unposted_deposits',
    'wallet_open_exceptions',
    'wallet_purpose_separation_invariant',
  ];
  for (const name of aggregateNames) {
    if (aggregateActive.has(name)) continue;
    try {
      const codeByName: Record<string, string> = {
        stuck_stk: 'DETECTOR_STUCK_STK',
        orphan_callbacks: 'DETECTOR_ORPHAN_CALLBACKS',
        failure_spike: 'DETECTOR_FAILURE_SPIKE',
        provider_degraded_daraja: 'DETECTOR_PROVIDER_DEGRADED',
        provider_degraded_gemini: 'DETECTOR_PROVIDER_DEGRADED',
        integrity_paid_without_payment: 'DETECTOR_PAID_WITHOUT_PAYMENT',
        integrity_payment_without_receipt: 'DETECTOR_PAYMENT_WITHOUT_RECEIPT',
        wallet_unposted_deposits: 'DETECTOR_WALLET_UNPOSTED',
        wallet_open_exceptions: 'DETECTOR_WALLET_EXCEPTIONS',
        wallet_purpose_separation_invariant: 'DETECTOR_PURPOSE_SEPARATION_BREACH',
      };
      const fp = detectorFingerprint({ detectorKey: name, code: codeByName[name], routeKey: `detector.${name}` });
      const ref = db.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(fp);
      const snap = await ref.get();
      const status = snap.data()?.status as IssueStatus | undefined;
      if (snap.exists && status && OPEN_ISSUE_STATUSES.includes(status) && status !== 'APPLYING') {
        await ref.update({
          status: 'RESOLVED',
          resolvedAt: FieldValue.serverTimestamp(),
          resolution: 'Auto-resolved: detector condition cleared',
          updatedAt: FieldValue.serverTimestamp(),
        });
        await db.collection(DIAGNOSTICS_COLLECTIONS.actions).add({
          issueId: fp,
          actor: 'system:detector',
          action: 'AUTO_RESOLVE',
          before: { status },
          after: { status: 'RESOLVED' },
          ts: FieldValue.serverTimestamp(),
        });
        summary.autoResolved.push(name);
      }
    } catch (err) {
      summary.errors.push(`auto-resolve ${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  summary.durationMs = Date.now() - started;
  try {
    await db
      .collection(DIAGNOSTICS_COLLECTIONS.settings)
      .doc('heartbeat')
      .set({
        lastRunAt: FieldValue.serverTimestamp(),
        durationMs: summary.durationMs,
        findings: summary.findings,
        errors: summary.errors.slice(0, 10),
      });
  } catch {
    /* heartbeat is best-effort */
  }
  return summary;
}
