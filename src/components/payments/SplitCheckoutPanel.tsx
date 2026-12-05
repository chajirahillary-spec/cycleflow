'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Wallet,
  Banknote,
  Smartphone,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { auth } from '@/lib/firebase/client';
import { getFastIdToken } from '@/lib/swrCache';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import { sanitizeMpesaReceipt } from '@/lib/mpesa/receipt';
import type { WalletEligibilityPayload } from './StaffWalletCheckoutCard';

export interface SplitCheckoutPanelProps {
  mode: 'return' | 'payment';
  bookingId: string;
  businessId?: string;
  businessSlug?: string;
  booking: {
    id: string;
    bookingCode: string;
    customerName: string;
    customerPhone: string;
    bookingStatus?: string;
    paymentStatus?: string;
    paidCashAmount?: number | null;
    cashAmountPaid?: number | null;
    loyaltyDiscountAmount?: number | null;
    walletAmountPaid?: number | null;
    cashCollectedAmount?: number | null;
    mpesaAmountPaid?: number | null;
  };
  totalFare: number;
  isMpesaEnabled?: boolean;
  initialWalletKes?: number;
  availablePointsFallback?: number;
  onEnsureBikeReturned?: () => Promise<{ ok: boolean; error?: string }>;
  onSuccess: (info: {
    fullyPaid: boolean;
    paymentMethod: 'wallet' | 'cash' | 'mpesa' | 'loyalty_points' | 'mixed';
    receiptNumber?: string | null;
    mpesaOfficialReceiptNumber?: string | null;
    mpesaReceiptNumber?: string | null;
    allReceipts?: Array<{
      label: string;
      method: string;
      amount: number;
      receiptNumber?: string | null;
      mpesaReceiptNumber?: string | null;
    }>;
    walletKes: number;
    loyaltyAppliedKes: number;
    cashKes: number;
    mpesaKes: number;
    newWalletBalanceKes?: number | null;
    amountPaid?: number;
  }) => void;
  onCancel?: () => void;
}

interface ExtendedEligibility extends WalletEligibilityPayload {
  canSpendWallet?: boolean;
  customerLoyaltyPoints?: number;
  loyaltyConversionRateKesPerPoint?: number;
  loyaltyMinPointsToRedeem?: number;
  eligibleForPartialWallet?: boolean;
}

export default function SplitCheckoutPanel({
  mode,
  bookingId,
  businessId,
  businessSlug,
  booking,
  totalFare,
  isMpesaEnabled = true,
  initialWalletKes = 0,
  availablePointsFallback = 0,
  onEnsureBikeReturned,
  onSuccess,
  onCancel,
}: SplitCheckoutPanelProps) {
  const [loading, setLoading] = useState(true);
  const [elig, setElig] = useState<ExtendedEligibility | null>(null);

  const alreadyPaidMonetary = Math.max(0, Number(booking.paidCashAmount ?? booking.cashAmountPaid ?? 0) || 0);
  const alreadyDiscounted = Math.max(0, Number(booking.loyaltyDiscountAmount ?? 0) || 0);
  const remainingTargetKes = Math.max(0, Math.round(totalFare - alreadyPaidMonetary - alreadyDiscounted));

  const [walletInput, setWalletInput] = useState<string>(() =>
    initialWalletKes > 0 ? String(Math.floor(initialWalletKes)) : '0'
  );
  const [loyaltyKesInput, setLoyaltyKesInput] = useState<string>('0');
  const [cashInput, setCashInput] = useState<string>('0');
  const [mpesaInput, setMpesaInput] = useState<string>('0');
  const [mpesaPhone, setMpesaPhone] = useState<string>(() => booking.customerPhone || '');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Post-submit / STK Polling states
  const [committedResult, setCommittedResult] = useState<{
    receiptNumber?: string | null;
    walletKes: number;
    loyaltyAppliedKes: number;
    loyaltyPointsUsed: number;
    cashKes: number;
    mpesaKes: number;
    newWalletBalanceKes?: number | null;
  } | null>(null);
  const [checkoutRequestId, setCheckoutRequestId] = useState<string | null>(null);
  const [stkStatus, setStkStatus] = useState<'idle' | 'waiting' | 'confirmed' | 'failed'>('idle');
  const [stkMessage, setStkMessage] = useState<string | null>(null);
  const [mpesaOfficialReceipt, setMpesaOfficialReceipt] = useState<string | null>(null);
  const [mpesaReceiptCode, setMpesaReceiptCode] = useState<string | null>(null);
  const [checkingMpesaNow, setCheckingMpesaNow] = useState(false);

  const idempotencyKeyRef = useRef<string>('');
  const confirmedOnceRef = useRef(false);
  const mpesaReceiptBackfillAttemptsRef = useRef(0);

  const loadEligibility = useCallback(async () => {
    if (!bookingId) return;
    setLoading(true);
    try {
      await (auth as { authStateReady?: () => Promise<void> }).authStateReady?.();
      const token = (await getFastIdToken()) || (await auth.currentUser?.getIdToken()) || '';
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (businessId) headers['x-business-id'] = businessId;
      const res = await fetch(
        `/api/wallet/checkout-eligibility?bookingId=${encodeURIComponent(bookingId)}&previewFareKes=${encodeURIComponent(String(totalFare))}`,
        { headers, cache: 'no-store' }
      );
      if (res.ok) {
        const json = (await res.json()) as ExtendedEligibility;
        setElig(json);
        if (initialWalletKes > 0 && json.availableBalanceKes !== undefined) {
          const capped = Math.min(Math.floor(json.availableBalanceKes), remainingTargetKes);
          setWalletInput(String(Math.max(0, capped)));
        }
      }
    } catch {
      // Ignore fetch failure — defaults apply
    } finally {
      setLoading(false);
    }
  }, [bookingId, businessId, totalFare, initialWalletKes, remainingTargetKes]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadEligibility();
    }, 0);
    return () => clearTimeout(t);
  }, [loadEligibility]);

  // Reset idempotency key whenever allocation values change so retries use a fresh key for new amounts
  useEffect(() => {
    idempotencyKeyRef.current = '';
  }, [walletInput, loyaltyKesInput, cashInput, mpesaInput, mpesaPhone]);

  const parseIntField = (raw: string): number => {
    const clean = raw.trim();
    if (!clean) return 0;
    const n = Number(clean);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.floor(n);
  };

  const walletAvailableFloor = Math.max(0, Math.floor(elig?.availableBalanceKes ?? 0));
  const canUseWallet = Boolean(elig?.featureActive && elig?.canSpendWallet !== false && elig?.hasWallet && walletAvailableFloor >= 1);

  const availablePoints = Math.max(0, Math.floor(elig?.customerLoyaltyPoints ?? availablePointsFallback ?? 0));
  const kesPerPoint = Math.max(0.01, Number(elig?.loyaltyConversionRateKesPerPoint ?? 0.5));
  const maxLoyaltyDiscountKes = Math.min(remainingTargetKes, Math.floor(availablePoints * kesPerPoint));

  const walletKes = parseIntField(walletInput);
  const loyaltyKes = parseIntField(loyaltyKesInput);
  const cashKes = parseIntField(cashInput);
  const mpesaKes = parseIntField(mpesaInput);

  const loyaltyPointsNeeded = loyaltyKes > 0 ? Math.max(1, Math.round(loyaltyKes / kesPerPoint)) : 0;
  const totalAllocated = walletKes + loyaltyKes + cashKes + mpesaKes;
  const remainingUnallocated = remainingTargetKes - totalAllocated;

  const validationError = useMemo(() => {
    if (remainingTargetKes <= 0) return 'No outstanding balance remaining.';
    if (walletKes > 0 && !canUseWallet) return 'Digital Wallet cannot be used for this customer/organization.';
    if (walletKes > walletAvailableFloor) {
      return `Wallet allocation (KES ${walletKes}) exceeds available balance (KES ${walletAvailableFloor}).`;
    }
    if (loyaltyKes > maxLoyaltyDiscountKes || loyaltyPointsNeeded > availablePoints) {
      return `Loyalty discount (KES ${loyaltyKes}) exceeds available points balance (${availablePoints} pts = max KES ${maxLoyaltyDiscountKes}).`;
    }
    if (mpesaKes > 0 && !isMpesaEnabled) {
      return 'M-Pesa STK Push is not configured for this organization. Use Cash, Wallet, or Loyalty instead.';
    }
    if (mpesaKes > 0 && !normalizeKenyanPhone(mpesaPhone).isValid) {
      return 'Enter a valid Kenyan phone number (07XX or 01XX) for the M-Pesa STK prompt.';
    }
    if (totalAllocated > remainingTargetKes) {
      return `Over-allocated by KES ${totalAllocated - remainingTargetKes}. Reduce one of the methods.`;
    }
    if (totalAllocated < remainingTargetKes) {
      return `Allocate remaining KES ${remainingTargetKes - totalAllocated} to match total due.`;
    }
    return null;
  }, [
    remainingTargetKes,
    walletKes,
    canUseWallet,
    walletAvailableFloor,
    loyaltyKes,
    maxLoyaltyDiscountKes,
    loyaltyPointsNeeded,
    availablePoints,
    mpesaKes,
    isMpesaEnabled,
    mpesaPhone,
    totalAllocated,
  ]);

  const fillRemainingInto = (target: 'wallet' | 'loyalty' | 'cash' | 'mpesa') => {
    const others =
      (target === 'wallet' ? 0 : walletKes) +
      (target === 'loyalty' ? 0 : loyaltyKes) +
      (target === 'cash' ? 0 : cashKes) +
      (target === 'mpesa' ? 0 : mpesaKes);
    const needed = Math.max(0, remainingTargetKes - others);
    if (target === 'wallet') {
      setWalletInput(String(Math.min(needed, walletAvailableFloor)));
    } else if (target === 'loyalty') {
      setLoyaltyKesInput(String(Math.min(needed, maxLoyaltyDiscountKes)));
    } else if (target === 'cash') {
      setCashInput(String(needed));
    } else {
      setMpesaInput(String(needed));
    }
  };

  // Poll M-Pesa STK Push leg if initiated
  const pollStkStatus = useCallback(async (force = false) => {
    if (!checkoutRequestId || !businessSlug) return;
    if (force) setCheckingMpesaNow(true);
    try {
      const token = (await getFastIdToken()) || (await auth.currentUser?.getIdToken()) || '';
      const res = await fetch(
        `/api/portal/${encodeURIComponent(businessSlug)}/payments/mpesa/${encodeURIComponent(checkoutRequestId)}${force ? '?force=1' : ''}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        }
      );
      if (!res.ok) return;
      const data = await res.json();
      const normStatus = String(data.status || '').toUpperCase();
      if (normStatus === 'SUCCESS' || normStatus === 'COMPLETED' || data.paymentStatus === 'PAID') {
        const officialRcp =
          typeof data.officialReceiptNumber === 'string' && data.officialReceiptNumber.trim()
            ? data.officialReceiptNumber.trim()
            : null;
        const mpesaCode = sanitizeMpesaReceipt(
          data.mpesaReceiptNumber || data.receiptNumber || data.transactionCode,
          booking.bookingCode
        );
        if (officialRcp) setMpesaOfficialReceipt(officialRcp);
        if (mpesaCode) setMpesaReceiptCode(mpesaCode);
        setStkStatus('confirmed');
        setStkMessage(
          mpesaCode
            ? `M-Pesa confirmed (${mpesaCode}). Full split payment settled!`
            : officialRcp
            ? `M-Pesa confirmed (Receipt ${officialRcp}). Full split payment settled!`
            : 'M-Pesa confirmed. Full split payment settled!'
        );
        const wAmt = committedResult?.walletKes ?? walletKes;
        const lAmt = committedResult?.loyaltyAppliedKes ?? loyaltyKes;
        const cAmt = committedResult?.cashKes ?? cashKes;
        const mAmt = committedResult?.mpesaKes ?? mpesaKes;
        const legReceipts: Array<{
          label: string;
          method: string;
          amount: number;
          receiptNumber?: string | null;
          mpesaReceiptNumber?: string | null;
        }> = [];
        if (wAmt + cAmt + lAmt > 0) {
          const syncParts: string[] = [];
          if (wAmt > 0) syncParts.push('Wallet');
          if (cAmt > 0) syncParts.push('Cash');
          if (lAmt > 0) syncParts.push('Loyalty');
          legReceipts.push({
            label: syncParts.join(' + '),
            method: wAmt > 0 && cAmt === 0 && lAmt === 0 ? 'wallet' : 'mixed',
            amount: wAmt + cAmt + lAmt,
            receiptNumber: committedResult?.receiptNumber || null,
          });
        }
        if (mAmt > 0) {
          legReceipts.push({
            label: 'M-Pesa STK',
            method: 'mpesa',
            amount: mAmt,
            receiptNumber: officialRcp,
            mpesaReceiptNumber: mpesaCode,
          });
        }
        if (!confirmedOnceRef.current || (mpesaCode && !mpesaReceiptCode)) {
          confirmedOnceRef.current = true;
          onSuccess({
            fullyPaid: true,
            paymentMethod: 'mixed',
            receiptNumber: committedResult?.receiptNumber || officialRcp || mpesaCode || null,
            mpesaOfficialReceiptNumber: officialRcp,
            mpesaReceiptNumber: mpesaCode,
            allReceipts: legReceipts,
            walletKes: wAmt,
            loyaltyAppliedKes: lAmt,
            cashKes: cAmt,
            mpesaKes: mAmt,
            newWalletBalanceKes: committedResult?.newWalletBalanceKes ?? null,
            amountPaid: remainingTargetKes,
          });
        }
      } else if (normStatus === 'FAILED' || normStatus === 'CANCELLED' || normStatus === 'TIMEOUT') {
        setStkStatus('failed');
        setStkMessage(data.message || data.resultDesc || 'M-Pesa payment prompt failed or timed out.');
      }
    } catch {
      // Keep polling next tick
    } finally {
      if (force) setCheckingMpesaNow(false);
    }
  }, [checkoutRequestId, businessSlug, booking.bookingCode, onSuccess, committedResult, walletKes, loyaltyKes, cashKes, mpesaKes, remainingTargetKes, mpesaReceiptCode]);

  useEffect(() => {
    if (!checkoutRequestId) return;
    if (stkStatus === 'waiting') {
      const t0 = setTimeout(() => void pollStkStatus(false), 1500);
      const interval = setInterval(() => void pollStkStatus(false), 2500);
      return () => {
        clearTimeout(t0);
        clearInterval(interval);
      };
    }
    if (stkStatus === 'confirmed' && (committedResult?.mpesaKes ?? mpesaKes) > 0 && !mpesaReceiptCode) {
      mpesaReceiptBackfillAttemptsRef.current = 0;
      const interval = setInterval(() => {
        if (mpesaReceiptBackfillAttemptsRef.current >= 24) {
          clearInterval(interval);
          return;
        }
        mpesaReceiptBackfillAttemptsRef.current += 1;
        const useForce = mpesaReceiptBackfillAttemptsRef.current === 1 || mpesaReceiptBackfillAttemptsRef.current % 4 === 1;
        void pollStkStatus(useForce);
      }, 2500);
      return () => clearInterval(interval);
    }
  }, [stkStatus, checkoutRequestId, committedResult?.mpesaKes, mpesaKes, mpesaReceiptCode, pollStkStatus]);

  const handleSubmitSplit = async () => {
    if (validationError || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      // Ensure bike return is saved before charging when invoked from ReturnBookingModal
      if (mode === 'return' && onEnsureBikeReturned && booking.bookingStatus === 'ACTIVE') {
        const ret = await onEnsureBikeReturned();
        if (!ret.ok) {
          setSubmitError(ret.error || 'Could not save bike return before processing payment.');
          setSubmitting(false);
          return;
        }
      }

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `split_${bookingId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      }

      const token = (await getFastIdToken()) || (await auth.currentUser?.getIdToken()) || '';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(businessId ? { 'x-business-id': businessId } : {}),
      };

      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/split-checkout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          idempotencyKey: idempotencyKeyRef.current,
          walletKes,
          loyaltyKes,
          cashKes,
          mpesaKes,
          mpesaPhone: mpesaKes > 0 ? normalizeKenyanPhone(mpesaPhone).digitsOnly : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        idempotencyKeyRef.current = '';
        setSubmitError(data.error || 'Split checkout failed.');
        setSubmitting(false);
        return;
      }

      setCommittedResult(data);

      if (data.fullyPaid && !data.stkInitiated) {
        setStkStatus('confirmed');
        const activeMethods = [
          data.walletKes > 0,
          data.loyaltyAppliedKes > 0,
          data.cashKes > 0,
          data.mpesaKes > 0,
        ].filter(Boolean).length;
        const resolvedMethod =
          activeMethods > 1
            ? 'mixed'
            : data.walletKes > 0
            ? 'wallet'
            : data.cashKes > 0
            ? 'cash'
            : data.loyaltyAppliedKes > 0
            ? 'loyalty_points'
            : 'mpesa';

        if (!confirmedOnceRef.current) {
          confirmedOnceRef.current = true;
          const syncReceipts: Array<{
            label: string;
            method: string;
            amount: number;
            receiptNumber?: string | null;
            mpesaReceiptNumber?: string | null;
          }> = [];
          if (data.walletKes > 0) {
            syncReceipts.push({
              label: 'Digital Wallet',
              method: 'wallet',
              amount: data.walletKes,
              receiptNumber: data.receiptNumber || null,
            });
          }
          if (data.cashKes > 0) {
            syncReceipts.push({
              label: 'Cash',
              method: 'cash',
              amount: data.cashKes,
              receiptNumber: data.receiptNumber || null,
            });
          }
          if (data.loyaltyAppliedKes > 0) {
            syncReceipts.push({
              label: 'Loyalty Points',
              method: 'loyalty_points',
              amount: data.loyaltyAppliedKes,
              receiptNumber: data.receiptNumber || null,
            });
          }
          onSuccess({
            fullyPaid: true,
            paymentMethod: resolvedMethod,
            receiptNumber: data.receiptNumber || null,
            allReceipts: syncReceipts,
            walletKes: data.walletKes || 0,
            loyaltyAppliedKes: data.loyaltyAppliedKes || 0,
            cashKes: data.cashKes || 0,
            mpesaKes: data.mpesaKes || 0,
            newWalletBalanceKes: data.newWalletBalanceKes ?? null,
            amountPaid: (data.walletKes || 0) + (data.cashKes || 0) + (data.loyaltyAppliedKes || 0),
          });
        }
      } else if (data.stkInitiated && data.checkoutRequestId) {
        setCheckoutRequestId(data.checkoutRequestId);
        setStkStatus('waiting');
        setStkMessage(data.stkMessage || `M-Pesa prompt for KES ${data.mpesaKes} sent.`);
      } else if (data.mpesaKes > 0 && !data.stkInitiated) {
        // Synchronous portions committed, STK prompt failed -> allow safe retry ONLY for remaining M-Pesa!
        setStkStatus('failed');
        setStkMessage(data.stkError || 'M-Pesa prompt failed. Synchronous allocations were safely recorded.');
        setWalletInput('0');
        setLoyaltyKesInput('0');
        setCashInput('0');
        setMpesaInput(String(data.outstandingBalance ?? data.mpesaKes));
        idempotencyKeyRef.current = '';
      }
    } catch {
      idempotencyKeyRef.current = '';
      setSubmitError('Network error communicating with checkout server.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 flex items-center gap-2 text-xs text-stone-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#174A3A]" />
        Loading customer Wallet & Loyalty balances...
      </div>
    );
  }

  // Active STK wait / confirmation view after synchronous legs commit
  if (stkStatus === 'waiting' || stkStatus === 'confirmed') {
    return (
      <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/60 space-y-3 text-xs">
        <div className="flex items-start gap-2.5">
          {stkStatus === 'waiting' ? (
            <Loader2 className="w-5 h-5 text-emerald-700 animate-spin shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 space-y-1">
            <p className="font-bold text-stone-900">
              {stkStatus === 'waiting' ? 'Awaiting M-Pesa STK Confirmation...' : 'Split Payment Settled!'}
            </p>
            <p className="text-stone-600">{stkMessage}</p>
            {committedResult && (
              <div className="pt-2 space-y-1.5 text-[11px] font-mono text-stone-700">
                {committedResult.walletKes > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>✓ Digital Wallet: KES {committedResult.walletKes.toLocaleString()}</span>
                    {committedResult.receiptNumber && (
                      <span className="px-1.5 py-0.5 rounded bg-white border border-violet-200 text-violet-800 font-bold text-[10px]">
                        {committedResult.receiptNumber}
                      </span>
                    )}
                  </div>
                )}
                {committedResult.loyaltyAppliedKes > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      ✓ Loyalty Points: {committedResult.loyaltyPointsUsed} pts (KES{' '}
                      {committedResult.loyaltyAppliedKes.toLocaleString()})
                    </span>
                    {committedResult.receiptNumber &&
                      committedResult.walletKes === 0 &&
                      committedResult.cashKes === 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-white border border-amber-200 text-amber-800 font-bold text-[10px]">
                          {committedResult.receiptNumber}
                        </span>
                      )}
                  </div>
                )}
                {committedResult.cashKes > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>✓ Cash: KES {committedResult.cashKes.toLocaleString()}</span>
                    {committedResult.receiptNumber && (
                      <span className="px-1.5 py-0.5 rounded bg-white border border-stone-200 text-stone-800 font-bold text-[10px]">
                        {committedResult.receiptNumber}
                      </span>
                    )}
                  </div>
                )}
                {committedResult.mpesaKes > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span>
                        {stkStatus === 'confirmed' ? '✓' : '⏳'} M-Pesa STK: KES{' '}
                        {committedResult.mpesaKes.toLocaleString()}
                      </span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {mpesaOfficialReceipt && (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-stone-200 text-stone-800 font-bold text-[10px]">
                            {mpesaOfficialReceipt}
                          </span>
                        )}
                        {mpesaReceiptCode ? (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-emerald-800 font-bold text-[10px]">
                            {mpesaReceiptCode}
                          </span>
                        ) : stkStatus === 'confirmed' ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 italic text-[10px]">
                            Syncing code…
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {(stkStatus === 'waiting' || (stkStatus === 'confirmed' && committedResult && committedResult.mpesaKes > 0 && !mpesaReceiptCode)) && (
          <button
            type="button"
            disabled={checkingMpesaNow}
            onClick={() => void pollStkStatus(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingMpesaNow ? 'animate-spin' : ''}`} />
            {checkingMpesaNow ? 'Checking M-Pesa…' : 'Check M-Pesa Status Now'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="p-3.5 sm:p-4 rounded-xl bg-[#FDFBF7] border border-stone-200 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-stone-200">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-stone-900">Split Payment Allocation</p>
            <p className="text-[10px] text-stone-500">Combine Digital Wallet, Loyalty Points, Cash & M-Pesa</p>
          </div>
        </div>
        <div className="text-right font-mono">
          <p className="text-[10px] uppercase text-stone-400">Due Now</p>
          <p className="text-sm font-bold text-stone-900">KES {remainingTargetKes.toLocaleString()}</p>
        </div>
      </div>

      {/* Already committed notice when retrying M-Pesa after partial commit */}
      {stkStatus === 'failed' && committedResult && (
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {stkMessage || 'M-Pesa prompt did not complete.'}
          </p>
          <p className="text-[11px]">
            Synchronous deductions (Wallet KES {committedResult.walletKes}, Cash KES {committedResult.cashKes}) are already saved. Allocate the remaining KES {remainingTargetKes} to Cash or retry M-Pesa below.
          </p>
        </div>
      )}

      {/* Allocation Rows */}
      <div className="space-y-2">
        {/* 1. Digital Wallet */}
        <div className="p-2.5 rounded-lg bg-white border border-stone-200 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-violet-700 shrink-0" />
              <span className="font-bold text-stone-800">Digital Wallet</span>
              <span className="text-[10px] font-mono text-violet-800 bg-violet-50 px-1.5 py-0.5 rounded border border-violet-200">
                Avail: KES {walletAvailableFloor.toLocaleString()}
              </span>
            </div>
            {!canUseWallet && (
              <p className="text-[10px] text-stone-400 mt-0.5">
                {elig?.hasWallet ? elig?.message || 'Wallet unavailable' : 'No active customer wallet'}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {canUseWallet && (
              <button
                type="button"
                onClick={() => fillRemainingInto('wallet')}
                className="px-2 py-1 rounded bg-violet-50 text-violet-800 border border-violet-200 text-[10px] font-bold hover:bg-violet-100 cursor-pointer"
              >
                Use Max
              </button>
            )}
            <input
              type="number"
              min={0}
              max={Math.min(walletAvailableFloor, remainingTargetKes)}
              step={1}
              disabled={!canUseWallet}
              value={walletInput}
              onChange={(e) => setWalletInput(e.target.value)}
              className="w-24 px-2 py-1.5 border border-stone-300 rounded-lg font-mono text-right font-bold text-stone-900 disabled:bg-stone-100 disabled:text-stone-400"
            />
          </div>
        </div>

        {/* 2. Loyalty Points */}
        <div className="p-2.5 rounded-lg bg-white border border-stone-200 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="font-bold text-stone-800">Loyalty Discount (KES)</span>
              <span className="text-[10px] font-mono text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                {availablePoints} pts (Max KES {maxLoyaltyDiscountKes})
              </span>
            </div>
            <p className="text-[10px] text-stone-500 mt-0.5 font-mono">
              Rate: 1 pt = KES {kesPerPoint} {loyaltyKes > 0 ? `· Deducts ${loyaltyPointsNeeded} pts` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {maxLoyaltyDiscountKes >= 1 && (
              <button
                type="button"
                onClick={() => fillRemainingInto('loyalty')}
                className="px-2 py-1 rounded bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-bold hover:bg-amber-100 cursor-pointer"
              >
                Use Max
              </button>
            )}
            <input
              type="number"
              min={0}
              max={maxLoyaltyDiscountKes}
              step={1}
              disabled={maxLoyaltyDiscountKes < 1}
              value={loyaltyKesInput}
              onChange={(e) => setLoyaltyKesInput(e.target.value)}
              className="w-24 px-2 py-1.5 border border-stone-300 rounded-lg font-mono text-right font-bold text-stone-900 disabled:bg-stone-100 disabled:text-stone-400"
            />
          </div>
        </div>

        {/* 3. Cash */}
        <div className="p-2.5 rounded-lg bg-white border border-stone-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Banknote className="w-3.5 h-3.5 text-stone-700 shrink-0" />
            <span className="font-bold text-stone-800">Cash in Hand</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fillRemainingInto('cash')}
              className="px-2 py-1 rounded bg-stone-100 text-stone-800 border border-stone-200 text-[10px] font-bold hover:bg-stone-200 cursor-pointer"
            >
              Fill Rest
            </button>
            <input
              type="number"
              min={0}
              max={remainingTargetKes}
              step={1}
              value={cashInput}
              onChange={(e) => setCashInput(e.target.value)}
              className="w-24 px-2 py-1.5 border border-stone-300 rounded-lg font-mono text-right font-bold text-stone-900"
            />
          </div>
        </div>

        {/* 4. M-Pesa STK Push */}
        <div className="p-2.5 rounded-lg bg-white border border-stone-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="font-bold text-stone-800">M-Pesa STK Push</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isMpesaEnabled && (
                <button
                  type="button"
                  onClick={() => fillRemainingInto('mpesa')}
                  className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100 cursor-pointer"
                >
                  Fill Rest
                </button>
              )}
              <input
                type="number"
                min={0}
                max={remainingTargetKes}
                step={1}
                disabled={!isMpesaEnabled}
                value={mpesaInput}
                onChange={(e) => setMpesaInput(e.target.value)}
                className="w-24 px-2 py-1.5 border border-stone-300 rounded-lg font-mono text-right font-bold text-stone-900 disabled:bg-stone-100 disabled:text-stone-400"
              />
            </div>
          </div>
          {mpesaKes > 0 && isMpesaEnabled && (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-[10px] font-semibold text-stone-500 whitespace-nowrap">STK Phone:</span>
              <input
                type="tel"
                value={mpesaPhone}
                onChange={(e) => setMpesaPhone(e.target.value)}
                placeholder="0712 345 678"
                className="flex-1 px-2.5 py-1 border border-stone-300 rounded-lg font-mono text-xs text-stone-900"
              />
            </div>
          )}
        </div>
      </div>

      {/* Allocation Live Total Bar */}
      <div className="p-2.5 rounded-lg bg-stone-100 border border-stone-200 flex items-center justify-between text-[11px] font-mono">
        <span className="text-stone-600">
          Allocated: <strong className="text-stone-900">KES {totalAllocated.toLocaleString()}</strong> /{' '}
          {remainingTargetKes.toLocaleString()}
        </span>
        <span
          className={`font-bold ${
            remainingUnallocated === 0
              ? 'text-emerald-700'
              : remainingUnallocated > 0
              ? 'text-amber-700'
              : 'text-rose-700'
          }`}
        >
          {remainingUnallocated === 0
            ? '✓ Exact Match'
            : remainingUnallocated > 0
            ? `Remaining: KES ${remainingUnallocated.toLocaleString()}`
            : `Over by: KES ${Math.abs(remainingUnallocated).toLocaleString()}`}
        </span>
      </div>

      {(validationError || submitError) && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{submitError || validationError}</span>
        </div>
      )}

      <div className="flex items-center gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-stone-700 font-bold cursor-pointer hover:bg-stone-50"
          >
            Back
          </button>
        )}
        <button
          type="button"
          disabled={Boolean(validationError) || submitting}
          onClick={() => void handleSubmitSplit()}
          className="flex-1 py-2.5 px-4 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer shadow-xs"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Processing Split Checkout...
            </>
          ) : mpesaKes > 0 ? (
            <>
              Confirm Split &amp; Prompt M-Pesa (KES {mpesaKes})
              <ArrowRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4" />
              Confirm Split Payment (KES {totalAllocated.toLocaleString()})
            </>
          )}
        </button>
      </div>
    </div>
  );
}
