'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Wallet, CheckCircle2, AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import { auth } from '@/lib/firebase/client';
import { getFastIdToken } from '@/lib/swrCache';

export interface WalletEligibilityPayload {
  featureActive: boolean;
  eligible: boolean;
  hasWallet?: boolean;
  walletId?: string;
  customerName?: string;
  walletStatus?: string;
  availableBalanceKes?: number;
  fareDueKes?: number;
  sufficientBalance?: boolean;
  shortfallKes?: number;
  hasConflictingPayment?: boolean;
  message?: string;
}

export default function StaffWalletCheckoutCard({
  mode,
  bookingId,
  bookingStatus,
  customerName,
  totalFare,
  businessId,
  onEnsureBikeReturned,
  onSuccess,
  onSelectAlternative,
  onSwitchToSplit,
  onCancel,
  onEligibilityLoaded,
}: {
  mode: 'return' | 'payment' | 'pos';
  bookingId: string;
  bookingStatus?: string;
  customerName?: string;
  totalFare: number;
  businessId?: string;
  onEnsureBikeReturned?: () => Promise<{ ok: boolean; error?: string }>;
  onSuccess: (info: {
    receiptNumber: string;
    amountKes: number;
    newWalletBalanceKes: number;
  }) => void;
  onSelectAlternative?: () => void;
  onSwitchToSplit?: (prefillWalletKes: number) => void;
  onCancel?: () => void;
  onEligibilityLoaded?: (elig: WalletEligibilityPayload | null) => void;
}) {
  const [loadingElig, setLoadingElig] = useState(true);
  const [elig, setElig] = useState<WalletEligibilityPayload | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>('');

  const fetchEligibility = useCallback(async () => {
    if (!bookingId || mode === 'pos') {
      setLoadingElig(false);
      onEligibilityLoaded?.(null);
      return;
    }
    setLoadingElig(true);
    setErrorMsg(null);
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
      if (!res.ok) {
        setElig(null);
        onEligibilityLoaded?.(null);
        return;
      }
      const json = (await res.json()) as WalletEligibilityPayload;
      setElig(json);
      onEligibilityLoaded?.(json);
    } catch {
      setElig(null);
      onEligibilityLoaded?.(null);
    } finally {
      setLoadingElig(false);
    }
  }, [bookingId, mode, totalFare, businessId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchEligibility();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchEligibility]);

  const handleWalletPay = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `staff_wpay_${bookingId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }
    try {
      // If bike is still active during return checkout, finalize return first so server computes exact fare
      if (mode === 'return' && onEnsureBikeReturned && bookingStatus === 'ACTIVE') {
        const retRes = await onEnsureBikeReturned();
        if (!retRes.ok) {
          setErrorMsg(retRes.error || 'Could not record bicycle return before wallet payment.');
          setSubmitting(false);
          return;
        }
      }

      await (auth as { authStateReady?: () => Promise<void> }).authStateReady?.();
      const token = (await getFastIdToken()) || (await auth.currentUser?.getIdToken()) || '';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (businessId) headers['x-business-id'] = businessId;

      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/wallet-checkout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        if (json.code === 'INSUFFICIENT_WALLET_BALANCE') {
          await fetchEligibility();
        }
        throw new Error(json.error || 'Wallet settlement could not be completed. No amount was deducted.');
      }

      idempotencyKeyRef.current = '';
      onSuccess({
        receiptNumber: json.receiptNumber || json.walletPaymentId,
        amountKes: json.amountKes ?? totalFare,
        newWalletBalanceKes: json.newWalletBalanceKes ?? 0,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to settle with Digital Wallet.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingElig) {
    return (
      <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-center gap-2 text-xs text-stone-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#087F5B]" />
        <span>Verifying customer wallet eligibility &amp; balance…</span>
      </div>
    );
  }

  if (!elig || !elig.featureActive) {
    return (
      <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
        <p className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Digital Wallet Unavailable for Checkout
        </p>
        <p>{elig?.message || 'Digital Wallet spending is not active or this rental is ineligible.'}</p>
        {onSelectAlternative && (
          <button
            type="button"
            onClick={onSelectAlternative}
            className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 font-bold text-amber-950 cursor-pointer"
          >
            Choose M-Pesa or Cash
          </button>
        )}
      </div>
    );
  }

  const availKes = elig.availableBalanceKes ?? 0;
  const dueKes = elig.fareDueKes ?? totalFare;
  const shortfall = Math.max(0, dueKes - availKes);
  const isSufficient = elig.eligible && elig.sufficientBalance && shortfall <= 0;

  return (
    <div className="p-4 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-[#17201D]">Pay with Digital Wallet Balance</p>
            <p className="text-[11px] text-[#68736F]">
              {elig.customerName || customerName || 'Customer'} • Status: {elig.walletStatus || 'ACTIVE'}
            </p>
          </div>
        </div>
        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white border border-[#E2E5E2] text-[#68736F]">
          All-or-nothing
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 bg-white border border-[#E2E5E2] rounded-lg p-3">
        <div>
          <p className="text-[10px] uppercase text-[#68736F]">Available Wallet Credit</p>
          <p className={`text-sm font-mono font-bold mt-0.5 ${isSufficient ? 'text-[#087F5B]' : 'text-[#C24141]'}`}>
            KES {availKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-[#68736F]">Rental Amount Due</p>
          <p className="text-sm font-mono font-bold text-[#17201D] mt-0.5">
            KES {dueKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {!elig.hasWallet || elig.hasConflictingPayment || !isSufficient ? (
        <div className="p-3 rounded-lg bg-[#FDECEC] border border-[#C24141]/25 text-[#C24141] space-y-1.5">
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {!elig.hasWallet
              ? 'No Funded Customer Wallet'
              : elig.hasConflictingPayment
              ? 'Conflicting Payment Recorded'
              : `Insufficient Wallet Balance (Shortfall: KES ${shortfall.toLocaleString()})`}
          </p>
          <p className="text-[11px]">
            {elig.message ||
              'Digital Wallet balance alone cannot cover the full amount. Use Split Checkout to combine Wallet with Cash, M-Pesa, or Loyalty Points.'}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {onSwitchToSplit && availKes >= 1 && (
              <button
                type="button"
                onClick={() => onSwitchToSplit(Math.floor(availKes))}
                className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white font-bold cursor-pointer hover:bg-[#075E4A]"
              >
                Use KES {Math.floor(availKes).toLocaleString()} Wallet + Split Remaining KES {Math.max(0, Math.ceil(shortfall)).toLocaleString()}
              </button>
            )}
            {onSelectAlternative && (
              <button
                type="button"
                onClick={onSelectAlternative}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#C24141]/30 font-bold text-[#17201D] cursor-pointer"
              >
                Switch to M-Pesa or Cash
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-[#FDECEC] border border-[#C24141]/25 text-[#C24141]">
              {errorMsg}
            </div>
          )}

          {!confirmReady ? (
            <div className="flex gap-2">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2.5 rounded-xl border border-[#E2E5E2] bg-white font-semibold text-[#68736F] cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmReady(true)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4" />
                Review &amp; Deduct KES {dueKes.toLocaleString()} from Wallet
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-[#EAF7F2] border border-[#087F5B]/25 space-y-2.5">
              <p className="font-bold text-[#087F5B]">
                Confirm Deduction: KES {dueKes.toLocaleString()} will be settled immediately from{' '}
                {elig.customerName || customerName}&apos;s wallet (remaining balance after checkout: KES{' '}
                {(availKes - dueKes).toLocaleString('en-KE', { minimumFractionDigits: 2 })}).
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmReady(false)}
                  className="px-3 py-2 rounded-lg bg-white border border-[#E2E5E2] font-semibold text-[#68736F] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleWalletPay()}
                  className="flex-1 py-2 px-4 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Settling Wallet Payment…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Confirm Wallet Settlement · KES {dueKes.toLocaleString()}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
