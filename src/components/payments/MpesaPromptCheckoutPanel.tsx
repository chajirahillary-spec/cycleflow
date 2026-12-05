'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Smartphone,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  WifiOff,
  Lock,
  Pencil,
  Send,
  XCircle,
  Copy,
  Check,
  Sparkles,
  Users,
  Banknote,
  Wallet,
  Layers,
} from 'lucide-react';
import { auth } from '@/lib/firebase/client';
import { getFastIdToken } from '@/lib/swrCache';
import StaffWalletCheckoutCard, { type WalletEligibilityPayload } from '@/components/payments/StaffWalletCheckoutCard';
import SplitCheckoutPanel from '@/components/payments/SplitCheckoutPanel';
import { formatPhoneDisplay, normalizeKenyanPhone } from '@/lib/phoneUtils';
import type { LoyaltyRedemptionResult } from '@/lib/loyaltyMeter';
import {
  MPESA_RECEIPT_REGEX,
  normalizeMpesaReceipt,
  sanitizeMpesaReceipt,
} from '@/lib/mpesa/receipt';

/** Smallest single payment (KES) — mirrors MIN_CONTRIBUTION_KES on the server. */
const MIN_PART_PAYMENT = 1;

interface ContributionView {
  id?: string;
  method?: string;
  amount: number;
  payerName?: string;
  payerPhoneMasked?: string;
  isThirdParty?: boolean;
  reference?: string;
}

export interface MpesaPromptCheckoutPanelProps {
  mode: 'return' | 'payment' | 'pos';
  businessId?: string;
  allowWalletCheckout?: boolean;
  businessSlug: string;
  booking: {
    id: string;
    bookingCode: string;
    customerName: string;
    customerPhone: string;
    bookingStatus?: string;
    paymentStatus?: string;
    paymentMethod?: string | null;
    secondaryPaymentMethod?: string | null;
    latestReceiptNumber?: string | null;
    mpesaCheckoutRequestId?: string | null;
    mpesaPendingCheckoutId?: string | null;
    mpesaPaymentStatus?: string | null;
    mpesaReceiptNumber?: string | null;
    mpesaReceiptPending?: boolean | null;
    paymentReference?: string | null;
    transactionCode?: string | null;
    mpesaPromptPhone?: string | null;
    amountPaid?: number | null;
    loyaltyDiscountAmount?: number | null;
    paymentContributions?: ContributionView[] | null;
  };
  totalFare: number;
  availablePoints?: number;
  loyaltyCalc?: LoyaltyRedemptionResult | null;
  redeemLoyalty?: boolean;
  onToggleRedeemLoyalty?: (redeem: boolean) => void;
  hideLoyalty?: boolean;
  onEnsureBikeReturned?: () => Promise<{ ok: boolean; error?: string }>;
  onEnsurePosSaleCreated?: () => Promise<{
    ok: boolean;
    posSaleId?: string;
    saleCode?: string;
    error?: string;
  }>;
  onCompleteWithLoyaltyOnly?: () => Promise<void>;
  onPaymentConfirmed: (info: {
    mpesaReceiptNumber?: string | null;
    receiptNumber?: string | null;
    paymentMethod?: 'mpesa' | 'cash' | 'wallet' | 'mixed' | 'loyalty_points';
    newWalletBalanceKes?: number;
    amountPaid?: number;
  }) => void;
  onCancel?: () => void;
  onContinueWithoutReceipt?: () => void;
  isSubmittingExternal?: boolean;
}

type StkLifecycleState =
  | 'idle'
  | 'sending'
  | 'waiting'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'timeout';

type FailureCategory =
  | 'WRONG_PIN'
  | 'INSUFFICIENT_FUNDS'
  | 'USER_CANCELLED'
  | 'PHONE_UNREACHABLE'
  | 'SUBSCRIBER_LOCKED'
  | 'INVALID_AMOUNT_OR_ACCOUNT'
  | 'SYSTEM_ERROR';

function getFailureGuidance(
  category: FailureCategory | null,
  state: StkLifecycleState,
  fallbackMessage: string | null
): {
  title: string;
  instruction: string;
  tone: 'amber' | 'rose';
} {
  if (category === 'WRONG_PIN') {
    return {
      title: 'Incorrect M-Pesa PIN',
      instruction: 'Customer entered the wrong PIN. Ask them to try again and click Resend Prompt.',
      tone: 'amber',
    };
  }
  if (category === 'INSUFFICIENT_FUNDS') {
    return {
      title: 'Insufficient M-Pesa Balance',
      instruction: 'Customer does not have enough balance on this line. Top up or change the number below.',
      tone: 'rose',
    };
  }
  if (category === 'USER_CANCELLED' || state === 'cancelled') {
    return {
      title: 'Prompt Cancelled',
      instruction: 'Customer dismissed the M-Pesa prompt on their phone. Click Resend Prompt when ready.',
      tone: 'amber',
    };
  }
  if (category === 'PHONE_UNREACHABLE' || state === 'timeout') {
    return {
      title: 'Phone Unreachable or Timed Out',
      instruction: 'Ask customer to unlock their phone screen and check network signal, then resend.',
      tone: 'amber',
    };
  }
  if (category === 'SUBSCRIBER_LOCKED') {
    return {
      title: 'M-Pesa Menu Busy',
      instruction: 'Another M-Pesa prompt is open on the customer’s phone. Ask them to close it first.',
      tone: 'amber',
    };
  }
  return {
    title: 'Payment Not Completed',
    instruction: fallbackMessage || 'Could not complete M-Pesa prompt. Verify the phone number and resend.',
    tone: 'rose',
  };
}

export default function MpesaPromptCheckoutPanel({
  mode,
  businessId,
  allowWalletCheckout = false,
  businessSlug,
  booking,
  totalFare,
  availablePoints = 0,
  loyaltyCalc = null,
  redeemLoyalty = false,
  onToggleRedeemLoyalty,
  hideLoyalty = false,
  onEnsureBikeReturned,
  onEnsurePosSaleCreated,
  onCompleteWithLoyaltyOnly,
  onPaymentConfirmed,
  onCancel,
  onContinueWithoutReceipt,
  isSubmittingExternal = false,
}: MpesaPromptCheckoutPanelProps) {
  const onPaymentConfirmedRef = useRef(onPaymentConfirmed);
  useEffect(() => {
    onPaymentConfirmedRef.current = onPaymentConfirmed;
  }, [onPaymentConfirmed]);
  const defaultPhone = booking.mpesaPromptPhone || booking.customerPhone || '';
  const [phoneInput, setPhoneInput] = useState<string>(defaultPhone);
  const [isEditingPhone, setIsEditingPhone] = useState<boolean>(!defaultPhone);
  const [phoneConfirmedByAdmin, setPhoneConfirmedByAdmin] = useState<boolean>(true);
  const [activePosSaleId, setActivePosSaleId] = useState<string | null>(
    mode === 'pos' && booking.id ? booking.id : null
  );

  const initialCheckoutId = booking.mpesaPendingCheckoutId || booking.mpesaCheckoutRequestId || null;

  const [stkState, setStkState] = useState<StkLifecycleState>(() => {
    if (booking.paymentStatus === 'PAID' || booking.mpesaPaymentStatus === 'completed') {
      return 'paid';
    }
    if (initialCheckoutId && (booking.mpesaPaymentStatus === 'pending' || booking.mpesaPendingCheckoutId)) {
      return 'waiting';
    }
    return 'idle';
  });

  const initialPaidMethod: 'mpesa' | 'cash' | 'wallet' | null =
    booking.paymentStatus === 'PAID' || booking.mpesaPaymentStatus === 'completed'
      ? booking.paymentMethod === 'wallet' ||
        booking.secondaryPaymentMethod === 'wallet' ||
        (typeof (booking.latestReceiptNumber || booking.paymentReference) === 'string' &&
          String(booking.latestReceiptNumber || booking.paymentReference).toUpperCase().startsWith('WLT-'))
        ? 'wallet'
        : booking.paymentMethod === 'cash'
        ? 'cash'
        : 'mpesa'
      : null;

  const [confirmedMethod, setConfirmedMethod] = useState<'mpesa' | 'cash' | 'wallet' | null>(
    initialPaidMethod
  );
  const [walletNewBalanceKes, setWalletNewBalanceKes] = useState<number | null>(null);

  const [checkoutRequestId, setCheckoutRequestId] = useState<string | null>(initialCheckoutId);
  const [splitAllReceipts, setSplitAllReceipts] = useState<Array<{
    label: string;
    method: string;
    amount: number;
    receiptNumber?: string | null;
    mpesaReceiptNumber?: string | null;
  }>>([]);
  const [officialReceiptNumber, setOfficialReceiptNumber] = useState<string | null>(() =>
    typeof booking.latestReceiptNumber === 'string' && booking.latestReceiptNumber.trim()
      ? booking.latestReceiptNumber.trim()
      : null
  );
  const [receiptNumber, setReceiptNumber] = useState<string | null>(() => {
    if (initialPaidMethod === 'wallet' || initialPaidMethod === 'cash') {
      const ref = booking.latestReceiptNumber || booking.paymentReference || booking.transactionCode;
      return typeof ref === 'string' && ref.trim() ? ref.trim() : null;
    }
    return sanitizeMpesaReceipt(
      booking.mpesaReceiptNumber || booking.transactionCode || booking.paymentReference,
      booking.bookingCode
    );
  });
  const [manualReceiptInput, setManualReceiptInput] = useState<string>('');
  const [manualReceiptSaving, setManualReceiptSaving] = useState<boolean>(false);
  const [manualReceiptError, setManualReceiptError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [failureCategory, setFailureCategory] = useState<FailureCategory | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isPollingNow, setIsPollingNow] = useState<boolean>(false);
  const [copiedRef, setCopiedRef] = useState<boolean>(false);

  // ── Split / friend-pays state ──
  const [splitOpen, setSplitOpen] = useState<boolean>(false);
  const [payerMode, setPayerMode] = useState<'rider' | 'other'>('rider');
  const [payerName, setPayerName] = useState<string>('');
  const [amountMode, setAmountMode] = useState<'full' | 'half' | 'custom'>('full');
  const [customAmount, setCustomAmount] = useState<string>('');
  const [paidLocal, setPaidLocal] = useState<number>(0);
  const [localContribs, setLocalContribs] = useState<ContributionView[]>([]);
  const [lastContribution, setLastContribution] = useState<ContributionView | null>(null);
  const [cashOpen, setCashOpen] = useState<boolean>(false);
  const [walletOpen, setWalletOpen] = useState<boolean>(false);
  const [multiMethodOpen, setMultiMethodOpen] = useState<boolean>(false);
  const [splitPrefillWalletKes, setSplitPrefillWalletKes] = useState<number>(0);
  const [walletElig, setWalletElig] = useState<WalletEligibilityPayload | null>(null);
  const [cashAmount, setCashAmount] = useState<string>('');
  const [cashSubmitting, setCashSubmitting] = useState<boolean>(false);

  const canShowWalletTab = Boolean(allowWalletCheckout && mode !== 'pos');

  // Silent pre-flight eligibility check for Digital Wallet badge hints
  useEffect(() => {
    if (!allowWalletCheckout || mode === 'pos' || !booking.id) {
      const t = setTimeout(() => setWalletElig(null), 0);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    (async () => {
      try {
        await (auth as { authStateReady?: () => Promise<void> }).authStateReady?.();
        const token = (await getFastIdToken()) || (await auth.currentUser?.getIdToken()) || '';
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (businessId) headers['x-business-id'] = businessId;
        const res = await fetch(
          `/api/wallet/checkout-eligibility?bookingId=${encodeURIComponent(booking.id)}&previewFareKes=${encodeURIComponent(String(totalFare))}`,
          { headers, cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as WalletEligibilityPayload;
        if (!cancelled) setWalletElig(json);
      } catch {
        // ignore silently
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allowWalletCheckout, mode, booking.id, businessId, totalFare]);

  const confirmedCallbackFiredRef = useRef<boolean>(false);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  /** Checkout IDs whose outcome has already been applied — stops stale props re-triggering them. */
  const handledCheckoutIdsRef = useRef<Set<string>>(new Set());
  const cashKeyRef = useRef<string>('');

  // Sync phone input if booking/customer phone changes while idle
  useEffect(() => {
    const nextPhone = booking.mpesaPromptPhone || booking.customerPhone || '';
    if (nextPhone && stkState === 'idle' && !isEditingPhone) {
      const t = setTimeout(() => setPhoneInput(nextPhone), 0);
      return () => clearTimeout(t);
    }
  }, [booking.id, booking.customerPhone, booking.mpesaPromptPhone, stkState, isEditingPhone]);

  // ── Amounts ──
  // Contributions already confirmed against this record (cash/M-Pesa from any payer) and any
  // loyalty discount already applied. Once either exists the PedalPoints toggle is locked.
  const existingDiscount = Number(booking.loyaltyDiscountAmount) || 0;
  const paidFromRecord = Math.max(0, (Number(booking.amountPaid) || 0) - existingDiscount);
  const paidSoFar = Math.max(paidLocal, paidFromRecord);
  const loyaltyLocked = existingDiscount > 0 || paidSoFar > 0;

  const canRedeem = Boolean(loyaltyCalc?.canRedeem) && !loyaltyLocked;
  const isApplyingPoints = Boolean(redeemLoyalty && canRedeem && loyaltyCalc);
  const discountAmount = loyaltyLocked
    ? existingDiscount
    : isApplyingPoints && loyaltyCalc
    ? loyaltyCalc.discountToApply
    : 0;
  const pointsToRedeem = isApplyingPoints && loyaltyCalc ? loyaltyCalc.pointsToRedeem : 0;
  /** Everything still owed on this record. */
  const balanceDue = Math.max(0, Math.round(totalFare - discountAmount - paidSoFar));
  const isFullyCoveredByPoints = Boolean(
    isApplyingPoints && loyaltyCalc?.isFullyCovered && balanceDue === 0
  );
  const canSplit = balanceDue >= MIN_PART_PAYMENT * 2;

  /** What THIS prompt will charge (the full balance unless a part-payment is chosen). */
  const parsedCustom = Math.ceil(Number(customAmount) || 0);
  const chargeAmount = !canSplit || amountMode === 'full'
    ? balanceDue
    : amountMode === 'half'
    ? Math.min(balanceDue, Math.max(MIN_PART_PAYMENT, Math.ceil(balanceDue / 2)))
    : parsedCustom;
  const customAmountError =
    canSplit && amountMode === 'custom' && customAmount !== ''
      ? parsedCustom > balanceDue
        ? `Maximum is KES ${balanceDue.toLocaleString()}`
        : parsedCustom < MIN_PART_PAYMENT && parsedCustom !== balanceDue
        ? `Minimum is KES ${MIN_PART_PAYMENT}`
        : null
      : null;
  const isPartPayment = chargeAmount > 0 && chargeAmount < balanceDue;
  /** Used by existing labels: the amount this prompt charges. */
  const amountDue = chargeAmount;
  const contribList: ContributionView[] =
    (booking.paymentContributions?.length ?? 0) >= localContribs.length
      ? booking.paymentContributions || []
      : localContribs;
  const showSplitControls = canSplit && (splitOpen || payerMode === 'other' || amountMode !== 'full');

  // React to real-time Firestore updates on the parent booking prop
  useEffect(() => {
    const t = setTimeout(() => {
      if (booking.paymentStatus === 'PAID' || booking.mpesaPaymentStatus === 'completed') {
        const isWalletPaid =
          booking.paymentMethod === 'wallet' ||
          booking.secondaryPaymentMethod === 'wallet' ||
          confirmedMethod === 'wallet' ||
          (typeof (booking.latestReceiptNumber || booking.paymentReference) === 'string' &&
            String(booking.latestReceiptNumber || booking.paymentReference).toUpperCase().startsWith('WLT-'));
        const isCashPaid = !isWalletPaid && (booking.paymentMethod === 'cash' || confirmedMethod === 'cash');

        if (isWalletPaid || isCashPaid) {
          const nextMethod: 'wallet' | 'cash' = isWalletPaid ? 'wallet' : 'cash';
          const rawRef =
            booking.latestReceiptNumber ||
            booking.paymentReference ||
            booking.transactionCode ||
            receiptNumber;
          const nonMpesaRef = typeof rawRef === 'string' && rawRef.trim() ? rawRef.trim() : null;
          setConfirmedMethod(nextMethod);
          setStkState('paid');
          if (nonMpesaRef) setReceiptNumber(nonMpesaRef);
          if (!confirmedCallbackFiredRef.current) {
            confirmedCallbackFiredRef.current = true;
            onPaymentConfirmed({
              paymentMethod: nextMethod,
              receiptNumber: nonMpesaRef,
              amountPaid: booking.amountPaid ?? amountDue,
            });
          }
          return;
        }

        const resolvedRef = sanitizeMpesaReceipt(
          booking.mpesaReceiptNumber ||
            booking.transactionCode ||
            booking.paymentReference ||
            receiptNumber,
          booking.bookingCode
        );
        setConfirmedMethod('mpesa');
        setStkState('paid');
        if (resolvedRef) setReceiptNumber(resolvedRef);
        if (!confirmedCallbackFiredRef.current) {
          confirmedCallbackFiredRef.current = true;
          onPaymentConfirmed({
            paymentMethod: 'mpesa',
            mpesaReceiptNumber: resolvedRef,
            receiptNumber: resolvedRef,
            amountPaid: booking.amountPaid ?? amountDue,
          });
        }
      } else {
        const nextCid = booking.mpesaPendingCheckoutId || booking.mpesaCheckoutRequestId;
        if (nextCid && !checkoutRequestId && !handledCheckoutIdsRef.current.has(nextCid)) {
          setCheckoutRequestId(nextCid);
          if ((booking.mpesaPaymentStatus === 'pending' || booking.mpesaPendingCheckoutId) && stkState === 'idle') {
            setStkState('waiting');
          }
        }
      }
    }, 0);
    return () => clearTimeout(t);
  }, [
    booking.paymentStatus,
    booking.paymentMethod,
    booking.secondaryPaymentMethod,
    booking.latestReceiptNumber,
    booking.mpesaPaymentStatus,
    booking.mpesaReceiptNumber,
    booking.transactionCode,
    booking.paymentReference,
    booking.mpesaCheckoutRequestId,
    booking.mpesaPendingCheckoutId,
  ]);

  // Recover in-flight pending checkout on mount / refresh for bookings
  useEffect(() => {
    if (mode === 'pos' || !booking.id || !businessSlug || checkoutRequestId || stkState !== 'idle') {
      return;
    }
    let cancelled = false;
    fetch(
      `/api/portal/${encodeURIComponent(businessSlug)}/payments/mpesa?bookingId=${encodeURIComponent(booking.id)}`,
      { cache: 'no-store' }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.bookingPaymentStatus === 'PAID') {
          const resolvedRef = sanitizeMpesaReceipt(data.mpesaReceiptNumber, booking.bookingCode);
          const serverOfficial =
            typeof data.officialReceiptNumber === 'string' && data.officialReceiptNumber.trim()
              ? data.officialReceiptNumber.trim()
              : null;
          if (serverOfficial) setOfficialReceiptNumber(serverOfficial);
          if (resolvedRef) setReceiptNumber(resolvedRef);
          setConfirmedMethod('mpesa');
          setStkState('paid');
          if (!confirmedCallbackFiredRef.current) {
            confirmedCallbackFiredRef.current = true;
            onPaymentConfirmed({
              paymentMethod: 'mpesa',
              mpesaReceiptNumber: resolvedRef,
              receiptNumber: resolvedRef || serverOfficial || null,
              amountPaid: amountDue,
            });
          }
        } else if (data.pendingCheckoutId) {
          setCheckoutRequestId(data.pendingCheckoutId);
          if (data.pendingPhone) setPhoneInput(data.pendingPhone);
          setStkState('waiting');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode, booking.id, businessSlug]);

  // Background poll when paid via M-Pesa but waiting for Safaricom callback receipt code (~60s window)
  useEffect(() => {
    const validRef = sanitizeMpesaReceipt(receiptNumber, booking.bookingCode);
    if (
      stkState !== 'paid' ||
      confirmedMethod === 'wallet' ||
      confirmedMethod === 'cash' ||
      validRef ||
      !checkoutRequestId ||
      !businessSlug
    ) {
      return;
    }
    let cancelled = false;
    let attempts = 0;
    const interval = setInterval(async () => {
      if (cancelled || attempts >= 24) {
        clearInterval(interval);
        return;
      }
      attempts += 1;
      try {
        const useForce = attempts === 1 || attempts % 4 === 1;
        const res = await fetch(
          `/api/portal/${encodeURIComponent(businessSlug)}/payments/mpesa/${encodeURIComponent(checkoutRequestId)}${useForce ? '?force=1' : ''}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        const serverOfficial =
          typeof data?.officialReceiptNumber === 'string' && data.officialReceiptNumber.trim()
            ? data.officialReceiptNumber.trim()
            : null;
        if (!cancelled && serverOfficial) {
          setOfficialReceiptNumber(serverOfficial);
        }
        const freshRef = sanitizeMpesaReceipt(
          data?.receipt || data?.receiptNumber || data?.mpesaReceiptNumber,
          booking.bookingCode
        );
        if (!cancelled && freshRef) {
          setReceiptNumber(freshRef);
          onPaymentConfirmedRef.current({
            paymentMethod: 'mpesa',
            mpesaReceiptNumber: freshRef,
            receiptNumber: freshRef,
            amountPaid: typeof data?.amountPaidTotal === 'number' ? data.amountPaidTotal : booking.amountPaid ?? amountDue,
          });
          clearInterval(interval);
        }
      } catch {
        // silent
      }
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [stkState, confirmedMethod, receiptNumber, checkoutRequestId, businessSlug, booking.bookingCode, booking.amountPaid, amountDue]);

  const handleSaveManualReceipt = async () => {
    if (!checkoutRequestId || !businessSlug) return;
    const normalized = normalizeMpesaReceipt(manualReceiptInput);
    if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
      setManualReceiptError('Enter a valid 10-character M-Pesa code (e.g. UA28K7XYZ1).');
      return;
    }
    setManualReceiptSaving(true);
    setManualReceiptError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(
        `/api/portal/${encodeURIComponent(businessSlug)}/payments/mpesa/${encodeURIComponent(checkoutRequestId)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ receipt: normalized, mpesaReceiptNumber: normalized }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setManualReceiptError(data.error || 'Could not save M-Pesa receipt code.');
        return;
      }
      const savedRef = sanitizeMpesaReceipt(
        data.receipt || data.receiptNumber || data.mpesaReceiptNumber || normalized,
        booking.bookingCode
      );
      setReceiptNumber(savedRef || normalized);
      setManualReceiptInput('');
      onPaymentConfirmedRef.current({
        mpesaReceiptNumber: savedRef || normalized,
        amountPaid: booking.amountPaid ?? amountDue,
      });
    } catch {
      setManualReceiptError('Network error while saving M-Pesa receipt code.');
    } finally {
      setManualReceiptSaving(false);
    }
  };

  // Online / Offline detection
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initTimer = setTimeout(() => setIsOnline(navigator.onLine), 0);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      clearTimeout(initTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Elapsed timer while waiting for PIN
  useEffect(() => {
    if (stkState !== 'waiting') {
      const resetTimer = setTimeout(() => setElapsedSeconds(0), 0);
      return () => clearTimeout(resetTimer);
    }
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [stkState]);

  // Poll payment status from backend
  const pollTransactionStatus = useCallback(
    async (manualTrigger = false) => {
      if (!checkoutRequestId || !businessSlug) return;
      if (manualTrigger) setIsPollingNow(true);

      try {
        const querySuffix = manualTrigger ? '?force=1' : '';
        const res = await fetch(
          `/api/portal/${encodeURIComponent(businessSlug)}/payments/mpesa/${encodeURIComponent(checkoutRequestId)}${querySuffix}`,
          { method: 'GET', cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        const normalizedStatus = String(data.status || '').toUpperCase();

        if (
          normalizedStatus === 'SUCCESS' ||
          normalizedStatus === 'COMPLETED' ||
          data.paymentStatus === 'PAID'
        ) {
          const serverOfficial =
            typeof data.officialReceiptNumber === 'string' && data.officialReceiptNumber.trim()
              ? data.officialReceiptNumber.trim()
              : null;
          if (serverOfficial) setOfficialReceiptNumber(serverOfficial);

          const resolvedRef = sanitizeMpesaReceipt(
            data.receiptNumber ||
              data.mpesaReceiptNumber ||
              data.transactionCode ||
              booking.mpesaReceiptNumber,
            booking.bookingCode
          );

          // Already handled earlier (e.g. settled via query first): still allow late/manual Safaricom receipt update
          if (handledCheckoutIdsRef.current.has(checkoutRequestId)) {
            if (resolvedRef && !sanitizeMpesaReceipt(receiptNumber, booking.bookingCode)) {
              setReceiptNumber(resolvedRef);
              onPaymentConfirmedRef.current({
                paymentMethod: 'mpesa',
                mpesaReceiptNumber: resolvedRef,
                receiptNumber: resolvedRef,
                amountPaid: typeof data.amountPaidTotal === 'number' ? data.amountPaidTotal : Number(data.amount) || amountDue,
              });
            }
            return;
          }
          handledCheckoutIdsRef.current.add(checkoutRequestId);
          const receivedAmount = Number(data.amount) || chargeAmount;

          // A PART-payment succeeded but the balance is not cleared yet: record it, stay open.
          if (data.fullyPaid === false && Number(data.balanceRemaining) > 0) {
            const entry: ContributionView = {
              id: checkoutRequestId,
              method: 'mpesa',
              amount: receivedAmount,
              payerName: payerMode === 'other' ? payerName.trim() || 'Friend' : booking.customerName,
              isThirdParty: payerMode === 'other',
              reference: resolvedRef || 'Receipt pending',
            };
            setPaidLocal(
              typeof data.amountPaidTotal === 'number' ? data.amountPaidTotal : paidSoFar + receivedAmount
            );
            setLocalContribs((prev) => [...prev, entry]);
            setLastContribution(entry);
            setCheckoutRequestId(null);
            setStkState('idle');
            setStatusMessage(null);
            setFailureCategory(null);
            setAmountMode('full');
            setCustomAmount('');
            return;
          }

          setConfirmedMethod('mpesa');
          setStkState('paid');
          setReceiptNumber(resolvedRef);
          setStatusMessage(null);
          setFailureCategory(null);
          if (!confirmedCallbackFiredRef.current) {
            confirmedCallbackFiredRef.current = true;
            onPaymentConfirmed({
              paymentMethod: 'mpesa',
              mpesaReceiptNumber: resolvedRef,
              receiptNumber: resolvedRef || serverOfficial || null,
              amountPaid: typeof data.amountPaidTotal === 'number' ? data.amountPaidTotal : receivedAmount || amountDue,
            });
          }
        } else if (normalizedStatus === 'CANCELLED') {
          setStkState('cancelled');
          setFailureCategory((data.failureCategory as FailureCategory) || 'USER_CANCELLED');
          setStatusMessage(
            data.message || data.resultDesc || 'Customer cancelled the M-Pesa prompt on their phone.'
          );
        } else if (normalizedStatus === 'TIMEOUT') {
          setStkState('timeout');
          setFailureCategory((data.failureCategory as FailureCategory) || 'PHONE_UNREACHABLE');
          setStatusMessage(
            data.message || data.resultDesc || 'The M-Pesa prompt timed out on the customer’s phone.'
          );
        } else if (normalizedStatus === 'FAILED') {
          setStkState('failed');
          setFailureCategory((data.failureCategory as FailureCategory) || null);
          setStatusMessage(
            data.message || data.resultDesc || 'M-Pesa payment could not be completed.'
          );
        }
      } catch {
        // Network error — keep waiting and retry on next tick
      } finally {
        if (manualTrigger) setIsPollingNow(false);
      }
    },
    [
      checkoutRequestId,
      businessSlug,
      booking.mpesaReceiptNumber,
      booking.bookingCode,
      booking.customerName,
      amountDue,
      chargeAmount,
      paidSoFar,
      payerMode,
      payerName,
      receiptNumber,
      onPaymentConfirmed,
    ]
  );

  // Automatic polling while waiting
  useEffect(() => {
    if (stkState !== 'waiting' || !checkoutRequestId || !isOnline) return;
    const initPoll = setTimeout(() => {
      void pollTransactionStatus(false);
    }, 0);
    const interval = setInterval(() => {
      void pollTransactionStatus(false);
    }, 3000);
    return () => {
      clearTimeout(initPoll);
      clearInterval(interval);
    };
  }, [stkState, checkoutRequestId, isOnline, pollTransactionStatus]);

  // Send M-Pesa STK Push Prompt
  const handleSendStkPrompt = async () => {
    setStatusMessage(null);
    setFailureCategory(null);

    if (isFullyCoveredByPoints && onCompleteWithLoyaltyOnly) {
      await onCompleteWithLoyaltyOnly();
      return;
    }

    const cleanPhone = phoneInput.trim();
    const parsedPhone = normalizeKenyanPhone(cleanPhone);
    if (!parsedPhone.isValid) {
      setStatusMessage('Enter a valid Kenyan mobile number (e.g. 0712 345 678).');
      return;
    }

    if (!phoneConfirmedByAdmin) {
      setStatusMessage('Confirm the phone number with the customer before sending.');
      return;
    }

    if (balanceDue <= 0) {
      setStatusMessage('Nothing left to pay. Complete with PedalPoints instead.');
      return;
    }
    if (amountMode === 'custom' && canSplit) {
      if (!parsedCustom || customAmountError) {
        setStatusMessage(customAmountError || 'Enter the amount to charge for this prompt.');
        return;
      }
    }
    if (amountDue <= 0) {
      setStatusMessage('Amount due is KES 0. Complete with PedalPoints instead.');
      return;
    }

    setStkState('sending');
    setLastContribution(null);

    try {
      // Step 1A: If bike is still ACTIVE in return modal, record return (unpaid) first
      if (mode === 'return' && onEnsureBikeReturned && booking.bookingStatus === 'ACTIVE') {
        const returnCheck = await onEnsureBikeReturned();
        if (!returnCheck.ok) {
          setStkState('failed');
          setStatusMessage(returnCheck.error || 'Could not record bicycle return before payment.');
          return;
        }
      }

      // Step 1B: If POS mode and sale hasn't been created in Firestore yet, create it as PENDING
      let resolvedPosSaleId = activePosSaleId;
      if (mode === 'pos' && !resolvedPosSaleId && onEnsurePosSaleCreated) {
        const posCheck = await onEnsurePosSaleCreated();
        if (!posCheck.ok || !posCheck.posSaleId) {
          setStkState('failed');
          setStatusMessage(posCheck.error || 'Could not prepare POS order before sending M-Pesa prompt.');
          return;
        }
        resolvedPosSaleId = posCheck.posSaleId;
        setActivePosSaleId(resolvedPosSaleId);
      }

      // Step 2: Dispatch Daraja STK Push via /api/portal/[slug]/payments/mpesa (staff-authenticated)
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(
        `/api/portal/${encodeURIComponent(businessSlug)}/payments/mpesa`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            ...(mode === 'pos'
              ? { posSaleId: resolvedPosSaleId || booking.id }
              : { bookingId: booking.id }),
            phone: cleanPhone,
            // Only send an explicit amount for a part-payment; otherwise the server charges the full balance.
            ...(isPartPayment ? { amount: chargeAmount } : {}),
            ...(payerMode === 'other' ? { payerName: payerName.trim() } : {}),
            redeemLoyalty: isApplyingPoints,
            pointsToRedeem,
            loyaltyDiscountAmount: discountAmount,
          }),
        }
      );

      // Parse defensively: an empty / non-JSON body (e.g. 405, proxy error) must not crash the panel
      const rawText = await res.text();
      let data: {
        success?: boolean;
        checkoutRequestId?: string;
        error?: string;
      } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as typeof data) : {};
      } catch {
        data = {};
      }

      if (!res.ok || !data.success) {
        if (data.checkoutRequestId) {
          setCheckoutRequestId(data.checkoutRequestId);
          setStkState('waiting');
          return;
        }
        setStkState('failed');
        setStatusMessage(
          data.error ||
            (!res.ok
              ? `M-Pesa service returned an unexpected response (HTTP ${res.status}). Please try again.`
              : 'Failed to initiate M-Pesa STK Push. Please try again.')
        );
        return;
      }

      setCheckoutRequestId(data.checkoutRequestId ?? null);
      setStkState('waiting');
      setIsEditingPhone(false);
    } catch (err: unknown) {
      setStkState('failed');
      setStatusMessage(
        err instanceof Error ? err.message : 'Network error while sending M-Pesa prompt.'
      );
    }
  };

  const handleCopyRef = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 1800);
  };

  const handleCashPayment = async () => {
    setStatusMessage(null);
    const amountNum = chargeAmount;
    if (amountNum <= 0 || amountNum > balanceDue) {
      setStatusMessage(`Enter an amount between KES 1 and KES ${balanceDue.toLocaleString()}`);
      return;
    }

    setCashSubmitting(true);
    try {
      // Step 1A: If bike is still ACTIVE in return modal, record return (unpaid) first
      if (mode === 'return' && onEnsureBikeReturned && booking.bookingStatus === 'ACTIVE') {
        const returnCheck = await onEnsureBikeReturned();
        if (!returnCheck.ok) {
          setStatusMessage(returnCheck.error || 'Could not record bicycle return before payment.');
          setCashSubmitting(false);
          return;
        }
      }

      if (!cashKeyRef.current) {
        cashKeyRef.current = `cash_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      }
      const token = await auth.currentUser?.getIdToken();
      let resolvedPosSaleId = activePosSaleId;
      if (mode === 'pos' && !resolvedPosSaleId && onEnsurePosSaleCreated) {
        const posCheck = await onEnsurePosSaleCreated();
        if (!posCheck.ok || !posCheck.posSaleId) {
          setStatusMessage(posCheck.error || 'Could not prepare POS order before recording cash.');
          setCashSubmitting(false);
          return;
        }
        resolvedPosSaleId = posCheck.posSaleId;
        setActivePosSaleId(resolvedPosSaleId);
      }

      const res = await fetch(`/api/portal/${encodeURIComponent(businessSlug)}/payments/cash`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          ...(mode === 'pos'
            ? { posSaleId: resolvedPosSaleId || booking.id }
            : { bookingId: booking.id }),
          amount: amountNum,
          payerName: payerMode === 'other' ? payerName.trim() || 'Friend' : booking.customerName,
          payerPhone: phoneInput.trim(),
          idempotencyKey: cashKeyRef.current,
        }),
      });

      const raw = await res.text();
      let data: {
        success?: boolean;
        reference?: string;
        amount?: number;
        fullyPaid?: boolean;
        error?: string;
      } = {};
      try {
        data = raw ? (JSON.parse(raw) as typeof data) : {};
      } catch {
        data = {};
      }

      if (!res.ok || !data.success) {
        setStatusMessage(data.error || 'Failed to record cash payment.');
        setCashSubmitting(false);
        return;
      }

      cashKeyRef.current = '';
      const reference = typeof data.reference === 'string' ? data.reference : '';
      const paidAmount = typeof data.amount === 'number' ? data.amount : Number(data.amount ?? 0);
      const entry: ContributionView = {
        id: reference,
        method: 'cash',
        amount: paidAmount,
        payerName: payerMode === 'other' ? payerName.trim() || 'Friend' : booking.customerName,
        isThirdParty: payerMode === 'other',
        reference,
      };

      if (data.fullyPaid) {
        setConfirmedMethod('cash');
        setStkState('paid');
        setReceiptNumber(reference);
        if (!confirmedCallbackFiredRef.current) {
          confirmedCallbackFiredRef.current = true;
          onPaymentConfirmed({
            paymentMethod: 'cash',
            receiptNumber: reference,
            amountPaid: (booking.amountPaid ?? 0) + paidAmount,
          });
        }
      } else {
        setPaidLocal((prev) => prev + paidAmount);
        setLocalContribs((prev) => [...prev, entry]);
        setLastContribution(entry);
        setAmountMode('full');
        setCustomAmount('');
        setStatusMessage(null);
      }
    } catch (err: unknown) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Error recording cash payment.'
      );
    } finally {
      setCashSubmitting(false);
    }
  };

  const formattedDisplayPhone = formatPhoneDisplay(phoneInput);

  // ─── 1. CONFIRMED PAYMENT ANIMATION STATE ──────────────────────────────
  if (stkState === 'paid') {
    if (confirmedMethod === 'wallet') {
      const walletRef =
        (typeof receiptNumber === 'string' && receiptNumber.trim()) ||
        (typeof booking.latestReceiptNumber === 'string' && booking.latestReceiptNumber.trim()) ||
        (typeof booking.paymentReference === 'string' && booking.paymentReference.trim()) ||
        (typeof booking.transactionCode === 'string' && booking.transactionCode.trim()) ||
        null;

      return (
        <div className="mpesa-success-pop rounded-2xl border border-violet-200 bg-violet-50/70 p-5 text-center space-y-3">
          <div className="relative w-14 h-14 mx-auto flex items-center justify-center">
            <div className="mpesa-ring-ripple absolute inset-0 rounded-full border-2 border-violet-500" />
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
              <circle
                className="mpesa-check-circle"
                cx="28"
                cy="28"
                r="25"
                stroke="#6D28D9"
                strokeWidth="3"
                fill="#f5f3ff"
              />
              <path
                className="mpesa-check-mark"
                d="M18 28.5L24.5 35L38 21.5"
                stroke="#6D28D9"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-200 text-[10px] font-bold uppercase tracking-wider mb-1.5">
              <Wallet className="w-3 h-3" />
              <span>Digital Wallet Settlement</span>
            </div>
            <h4 className="text-base font-bold text-stone-900">Digital Wallet Payment Confirmed</h4>
            <p className="text-xs text-stone-600 mt-0.5">
              KES {(booking.amountPaid ?? amountDue).toLocaleString()} settled from{' '}
              {booking.customerName || 'Customer'}&rsquo;s wallet
            </p>
            {walletNewBalanceKes !== null && (
              <p className="text-[11px] font-semibold text-violet-800 mt-1">
                Remaining Wallet Balance: KES{' '}
                {walletNewBalanceKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}
              </p>
            )}
          </div>

          {walletRef && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-violet-200 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-violet-600">
                Wallet Receipt
              </span>
              <span className="text-xs font-mono font-bold text-violet-900 tracking-wider">
                {walletRef}
              </span>
              <button
                type="button"
                onClick={() => handleCopyRef(walletRef)}
                className="text-violet-400 hover:text-violet-700 cursor-pointer"
                title="Copy Digital Wallet receipt reference"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5 text-violet-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          <div className="w-full h-1 bg-violet-200/80 rounded-full overflow-hidden mt-2">
            <div className="mpesa-progress-bar h-full bg-violet-600 rounded-full" />
          </div>
        </div>
      );
    }

    if (confirmedMethod === 'cash') {
      const cashRef =
        (typeof receiptNumber === 'string' && receiptNumber.trim()) ||
        (typeof booking.latestReceiptNumber === 'string' && booking.latestReceiptNumber.trim()) ||
        (typeof booking.paymentReference === 'string' && booking.paymentReference.trim()) ||
        null;

      return (
        <div className="mpesa-success-pop rounded-2xl border border-stone-300 bg-stone-50/90 p-5 text-center space-y-3">
          <div className="relative w-14 h-14 mx-auto flex items-center justify-center">
            <div className="mpesa-ring-ripple absolute inset-0 rounded-full border-2 border-stone-500" />
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
              <circle
                className="mpesa-check-circle"
                cx="28"
                cy="28"
                r="25"
                stroke="#44403C"
                strokeWidth="3"
                fill="#f5f5f4"
              />
              <path
                className="mpesa-check-mark"
                d="M18 28.5L24.5 35L38 21.5"
                stroke="#44403C"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-stone-200/80 text-stone-800 border border-stone-300 text-[10px] font-bold uppercase tracking-wider mb-1.5">
              <Banknote className="w-3 h-3" />
              <span>Cash Payment</span>
            </div>
            <h4 className="text-base font-bold text-stone-900">Cash Payment Confirmed</h4>
            <p className="text-xs text-stone-600 mt-0.5">
              KES {(booking.amountPaid ?? amountDue).toLocaleString()} received from{' '}
              {booking.customerName || 'Customer'}
            </p>
          </div>

          {cashRef && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-stone-300 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                Cash Receipt
              </span>
              <span className="text-xs font-mono font-bold text-stone-900 tracking-wider">
                {cashRef}
              </span>
              <button
                type="button"
                onClick={() => handleCopyRef(cashRef)}
                className="text-stone-400 hover:text-stone-700 cursor-pointer"
                title="Copy Cash receipt number"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5 text-stone-700" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          <div className="w-full h-1 bg-stone-200 rounded-full overflow-hidden mt-2">
            <div className="mpesa-progress-bar h-full bg-stone-700 rounded-full" />
          </div>
        </div>
      );
    }

    const validRef = sanitizeMpesaReceipt(receiptNumber, booking.bookingCode);
    const instantOfficialRef =
      officialReceiptNumber ||
      (typeof booking.latestReceiptNumber === 'string' && booking.latestReceiptNumber.trim()
        ? booking.latestReceiptNumber.trim()
        : null);
    const showMultiReceipts = splitAllReceipts.length > 1;
    return (
      <div className="mpesa-success-pop rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 text-center space-y-3">
        <div className="relative w-14 h-14 mx-auto flex items-center justify-center">
          <div className="mpesa-ring-ripple absolute inset-0 rounded-full border-2 border-emerald-500" />
          <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
            <circle
              className="mpesa-check-circle"
              cx="28"
              cy="28"
              r="25"
              stroke="#059669"
              strokeWidth="3"
              fill="#ecfdf5"
            />
            <path
              className="mpesa-check-mark"
              d="M18 28.5L24.5 35L38 21.5"
              stroke="#059669"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div>
          <h4 className="text-base font-bold text-stone-900">
            {showMultiReceipts ? 'Split Payment Confirmed' : 'Payment Confirmed'}
          </h4>
          <p className="text-xs text-stone-600 mt-0.5">
            KES {(booking.amountPaid ?? amountDue).toLocaleString()} received from{' '}
            {booking.customerName || 'Customer'}
          </p>
        </div>

        {showMultiReceipts ? (
          <div className="space-y-1.5 text-left max-w-xs mx-auto">
            {splitAllReceipts.map((leg, i) => (
              <div key={`${leg.label}_${i}`} className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs shadow-2xs">
                <div className="min-w-0">
                  <p className="font-semibold text-stone-800 truncate">{leg.label}</p>
                  <p className="text-[10px] font-mono text-stone-500">KES {leg.amount.toLocaleString()}</p>
                </div>
                <div className="flex flex-col items-end gap-0.5 shrink-0">
                  {leg.receiptNumber && (
                    <span className="font-mono font-bold text-stone-800 text-[11px]">{leg.receiptNumber}</span>
                  )}
                  {leg.mpesaReceiptNumber && (
                    <span className="font-mono font-bold text-emerald-800 text-[11px]">{leg.mpesaReceiptNumber}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {instantOfficialRef && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-stone-200 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                Receipt
              </span>
              <span className="text-xs font-mono font-bold text-stone-800 tracking-wider">
                {instantOfficialRef}
              </span>
              <button
                type="button"
                onClick={() => handleCopyRef(instantOfficialRef)}
                className="text-stone-400 hover:text-stone-700 cursor-pointer"
                title="Copy official receipt number"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          {validRef && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-emerald-200 shadow-2xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                M-Pesa Receipt
              </span>
              <span className="text-xs font-mono font-bold text-emerald-800 tracking-wider">
                {validRef}
              </span>
              <button
                type="button"
                onClick={() => handleCopyRef(validRef)}
                className="text-stone-400 hover:text-emerald-700 cursor-pointer"
                title="Copy M-Pesa receipt code"
              >
                {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </div>
        )}

        {!validRef &&
          (!showMultiReceipts || splitAllReceipts.some((l) => l.method === 'mpesa' && !l.mpesaReceiptNumber)) && (
          <div className="max-w-xs mx-auto rounded-xl bg-white/90 border border-amber-200 p-3 text-left space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-amber-600" />
                <span>Syncing Safaricom M-Pesa code…</span>
              </div>
              {checkoutRequestId && (
                <button
                  type="button"
                  disabled={isPollingNow}
                  onClick={() => pollTransactionStatus(true)}
                  className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 underline cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isPollingNow ? 'Checking…' : 'Check Now'}
                </button>
              )}
            </div>
            {checkoutRequestId && auth.currentUser && (
              <div className="space-y-1.5 pt-1.5 border-t border-amber-100">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
                  Enter M-Pesa Code from SMS (optional)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={manualReceiptInput}
                    onChange={(e) => {
                      setManualReceiptInput(e.target.value.toUpperCase());
                      setManualReceiptError(null);
                    }}
                    placeholder="e.g. UA28K7XYZ1"
                    maxLength={10}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs font-mono uppercase text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    disabled={manualReceiptSaving || !manualReceiptInput.trim()}
                    onClick={handleSaveManualReceipt}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    {manualReceiptSaving ? 'Saving…' : 'Save'}
                  </button>
                </div>
            {manualReceiptError && (
              <p className="text-[10px] text-rose-600 font-medium">{manualReceiptError}</p>
            )}
          </div>
        )}
        {(onContinueWithoutReceipt || onCancel) && (
          <button
            type="button"
            onClick={onContinueWithoutReceipt || onCancel}
            className="w-full py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-[11px] font-semibold cursor-pointer"
          >
            Done for now
          </button>
        )}
      </div>
    )}

    {validRef && (
      <div className="w-full h-1 bg-emerald-200/70 rounded-full overflow-hidden mt-2">
        <div className="mpesa-progress-bar h-full bg-emerald-600 rounded-full" />
      </div>
    )}
      </div>
    );
  }

  // ─── 2. MAIN MINIMALIST CHECKOUT PANEL ─────────────────────────────────
  return (
    <div className="space-y-3">
      {/* Offline Banner */}
      {!isOnline && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-900">
          <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Offline — payment verification will resume automatically when reconnected.</span>
        </div>
      )}

      {/* ── WAITING FOR CUSTOMER PIN ──────────────────────────────── */}
      {stkState === 'waiting' ? (
        <div className="p-4 rounded-xl bg-stone-50 border border-emerald-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4 animate-spin" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-stone-900 truncate">
                  Waiting for M-Pesa PIN…
                </p>
                <p className="text-[11px] text-stone-500 font-mono truncate">
                  {formattedDisplayPhone} · KES {amountDue.toLocaleString()}
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-white border border-stone-200 text-stone-700 font-mono text-xs font-bold shrink-0">
              {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => pollTransactionStatus(true)}
              disabled={isPollingNow || !isOnline}
              className="flex-1 min-w-[120px] py-2 px-3 bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isPollingNow ? 'animate-spin' : ''}`} />
              <span>{isPollingNow ? 'Checking…' : 'Verify Status'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setStkState('idle');
                setStatusMessage(null);
              }}
              className="flex-1 min-w-[120px] py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              Change / Resend
            </button>
          </div>
        </div>
      ) : (
        /* ── IDLE / RETRY STATE ─────────────────────────────────── */
        <>
          {/* Failure / Wrong PIN Callout */}
          {(stkState === 'failed' || stkState === 'cancelled' || stkState === 'timeout') &&
            (() => {
              const guidance = getFailureGuidance(failureCategory, stkState, statusMessage);
              const isAmber = guidance.tone === 'amber';
              return (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                    isAmber
                      ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                      : 'bg-rose-50/90 border-rose-200 text-rose-950'
                  }`}
                >
                  {failureCategory === 'WRONG_PIN' ? (
                    <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : stkState === 'cancelled' ? (
                    <XCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        isAmber ? 'text-amber-600' : 'text-rose-600'
                      }`}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{guidance.title}</p>
                    <p className="text-[11px] opacity-85 mt-0.5 leading-snug">
                      {guidance.instruction}
                    </p>
                  </div>
                </div>
              );
            })()}

          {/* Validation error message */}
          {statusMessage && stkState === 'idle' && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              {statusMessage}
            </div>
          )}

          {/* Inline alert for successful partial contribution */}
          {lastContribution && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Received <strong>KES {lastContribution.amount.toLocaleString()}</strong> from{' '}
                  <strong>{lastContribution.payerName}</strong> ({lastContribution.reference}). Balance left:{' '}
                  <strong>KES {balanceDue.toLocaleString()}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLastContribution(null)}
                className="text-emerald-700 hover:text-emerald-900 font-bold px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
          )}

          {/* Payment Progress & Contributions Summary */}
          {(paidSoFar > 0 || contribList.length > 0) && (
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2 text-xs">
              <div className="flex justify-between items-center font-semibold text-stone-700">
                <span>Payments Received ({contribList.length || 1})</span>
                <span className="font-mono text-emerald-700 font-bold">
                  KES {paidSoFar.toLocaleString()} of {totalFare.toLocaleString()}
                </span>
              </div>
              <div className="w-full bg-stone-200 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-600 h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((paidSoFar / Math.max(1, totalFare)) * 100))}%`,
                  }}
                />
              </div>
              {contribList.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {contribList.map((c, i) => (
                    <span
                      key={c.id || i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-stone-200 font-mono text-[10px] text-stone-600"
                    >
                      <strong>KES {c.amount}</strong> · {c.payerName || 'Payer'} ({c.method?.toUpperCase() || 'PAY'})
                    </span>
                  ))}
                </div>
              )}
              <div className="flex justify-between items-center pt-1 border-t border-stone-200 text-stone-900 font-bold">
                <span>Balance Remaining</span>
                <span className="font-mono text-[#087F5B]">KES {balanceDue.toLocaleString()}</span>
              </div>
            </div>
          )}

          {/* Payer Selection Segmented Control */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-stone-600 block">Who is paying?</label>
            <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-semibold gap-1">
              <button
                type="button"
                onClick={() => {
                  setPayerMode('rider');
                  setPayerName('');
                  const defaultP = booking.mpesaPromptPhone || booking.customerPhone || '';
                  setPhoneInput(defaultP);
                  setIsEditingPhone(!defaultP);
                }}
                className={`flex-1 py-1.5 rounded-lg text-center transition-all cursor-pointer ${
                  payerMode === 'rider'
                    ? 'bg-white text-stone-900 shadow-2xs font-bold'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Rider ({booking.customerName || 'Customer'})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayerMode('other');
                  if (payerMode === 'rider') {
                    setPhoneInput('');
                    setIsEditingPhone(true);
                  }
                }}
                className={`flex-1 py-1.5 rounded-lg text-center transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  payerMode === 'other'
                    ? 'bg-white text-stone-900 shadow-2xs font-bold'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Friend / Sponsor</span>
              </button>
            </div>
          </div>

          {/* Friend / Sponsor Name Field */}
          {payerMode === 'other' && (
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
              <label className="block text-[11px] font-semibold text-stone-700">
                Friend / Sponsor Name
              </label>
              <input
                type="text"
                placeholder="e.g. Kelvin, Sarah"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
          )}

          {/* Amount Split Options (when canSplit is true) */}
          {canSplit && (
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-[11px] font-semibold text-stone-700">Payment Amount</span>
                <span className="text-[11px] font-mono text-stone-500">
                  Due: KES {balanceDue.toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAmountMode('full');
                    setCustomAmount('');
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                    amountMode === 'full'
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                      : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  Full (KES {balanceDue})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAmountMode('half');
                    setCustomAmount('');
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                    amountMode === 'half'
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                      : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  Half (KES {Math.ceil(balanceDue / 2)})
                </button>
                <button
                  type="button"
                  onClick={() => setAmountMode('custom')}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                    amountMode === 'custom'
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                      : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  Custom
                </button>
              </div>
              {amountMode === 'custom' && (
                <div className="pt-1 space-y-1">
                  <input
                    type="number"
                    min={1}
                    max={balanceDue}
                    placeholder={`Enter KES (1 - ${balanceDue})`}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs font-mono font-bold text-stone-900 focus:outline-none focus:border-emerald-600"
                  />
                  {customAmountError && (
                    <p className="text-[10px] text-rose-600 font-semibold">{customAmountError}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Payment Method Tabs (M-Pesa STK Prompt vs Cash vs Digital Wallet) */}
          <div className="flex flex-wrap gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setCashOpen(false);
                setWalletOpen(false);
                setMultiMethodOpen(false);
              }}
              className={`flex-1 min-w-[110px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                !cashOpen && !walletOpen && !multiMethodOpen
                  ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                  : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>M-Pesa Prompt</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCashOpen(true);
                setWalletOpen(false);
                setMultiMethodOpen(false);
              }}
              className={`flex-1 min-w-[110px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                cashOpen && !walletOpen && !multiMethodOpen
                  ? 'bg-[#17201D] text-white border-[#17201D] shadow-2xs'
                  : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>Cash Payment</span>
            </button>
            {canShowWalletTab && (
              <button
                type="button"
                onClick={() => {
                  setWalletOpen(true);
                  setCashOpen(false);
                  setMultiMethodOpen(false);
                }}
                className={`flex-1 min-w-[120px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                  walletOpen && !multiMethodOpen
                    ? 'bg-violet-700 text-white border-violet-700 shadow-2xs'
                    : 'bg-violet-50 border-violet-200 text-violet-900 hover:bg-violet-100/75'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Digital Wallet</span>
                {walletElig?.hasWallet && typeof walletElig.availableBalanceKes === 'number' && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                      walletOpen && !multiMethodOpen
                        ? 'bg-white/20 text-white'
                        : walletElig.sufficientBalance
                        ? 'bg-violet-100 text-violet-800'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    KES {walletElig.availableBalanceKes.toLocaleString()}
                  </span>
                )}
              </button>
            )}
            {mode !== 'pos' && (
              <button
                type="button"
                onClick={() => {
                  setMultiMethodOpen(true);
                  setWalletOpen(false);
                  setCashOpen(false);
                }}
                className={`flex-1 min-w-[120px] py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer border transition-all ${
                  multiMethodOpen
                    ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-2xs'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/75'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Split / Combine</span>
              </button>
            )}
          </div>

          {/* Multi-Method Split Checkout Section */}
          {multiMethodOpen && mode !== 'pos' ? (
            <SplitCheckoutPanel
              mode={mode}
              bookingId={booking.id}
              businessId={businessId}
              businessSlug={businessSlug}
              booking={{
                id: booking.id,
                bookingCode: booking.bookingCode,
                customerName: booking.customerName,
                customerPhone: booking.customerPhone,
                bookingStatus: booking.bookingStatus,
                paymentStatus: booking.paymentStatus,
                paidCashAmount: booking.amountPaid ? Math.max(0, Number(booking.amountPaid) - (Number(booking.loyaltyDiscountAmount) || 0)) : undefined,
                loyaltyDiscountAmount: booking.loyaltyDiscountAmount,
              }}
              totalFare={totalFare}
              isMpesaEnabled={true}
              initialWalletKes={splitPrefillWalletKes}
              availablePointsFallback={availablePoints}
              onEnsureBikeReturned={onEnsureBikeReturned}
              onCancel={() => {
                setMultiMethodOpen(false);
              }}
              onSuccess={(info) => {
                setConfirmedMethod(
                  info.paymentMethod === 'wallet'
                    ? 'wallet'
                    : info.paymentMethod === 'cash'
                    ? 'cash'
                    : 'mpesa'
                );
                if (Array.isArray(info.allReceipts) && info.allReceipts.length > 0) {
                  setSplitAllReceipts(info.allReceipts);
                }
                if (typeof info.newWalletBalanceKes === 'number') {
                  setWalletNewBalanceKes(info.newWalletBalanceKes);
                }
                if (info.mpesaOfficialReceiptNumber || info.receiptNumber) {
                  setOfficialReceiptNumber(info.mpesaOfficialReceiptNumber || info.receiptNumber || null);
                }
                if (info.mpesaReceiptNumber) {
                  setReceiptNumber(info.mpesaReceiptNumber);
                }
                setStkState('paid');
                if (!confirmedCallbackFiredRef.current || info.mpesaReceiptNumber) {
                  confirmedCallbackFiredRef.current = true;
                  onPaymentConfirmed({
                    paymentMethod: info.paymentMethod,
                    receiptNumber: info.receiptNumber || undefined,
                    mpesaReceiptNumber: info.mpesaReceiptNumber || undefined,
                    newWalletBalanceKes: info.newWalletBalanceKes ?? undefined,
                    amountPaid: info.amountPaid,
                  });
                }
              }}
            />
          ) : walletOpen ? (
            <StaffWalletCheckoutCard
              mode={mode}
              bookingId={booking.id}
              bookingStatus={booking.bookingStatus}
              customerName={booking.customerName}
              totalFare={totalFare}
              businessId={businessId}
              onEnsureBikeReturned={onEnsureBikeReturned}
              onSelectAlternative={() => {
                setWalletOpen(false);
                setCashOpen(false);
              }}
              onSwitchToSplit={(prefillKes) => {
                setSplitPrefillWalletKes(prefillKes);
                setWalletOpen(false);
                setCashOpen(false);
                setMultiMethodOpen(true);
              }}
              onCancel={onCancel}
              onSuccess={(info) => {
                setConfirmedMethod('wallet');
                setWalletNewBalanceKes(info.newWalletBalanceKes);
                setReceiptNumber(info.receiptNumber);
                setStkState('paid');
                if (!confirmedCallbackFiredRef.current) {
                  confirmedCallbackFiredRef.current = true;
                  onPaymentConfirmed({
                    paymentMethod: 'wallet',
                    receiptNumber: info.receiptNumber,
                    newWalletBalanceKes: info.newWalletBalanceKes,
                    amountPaid: info.amountKes,
                  });
                }
              }}
            />
          ) : cashOpen ? (
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex justify-between items-center text-xs">
                <span className="text-stone-600 font-semibold">Cash Amount to Collect:</span>
                <span className="font-mono font-bold text-base text-[#17201D]">
                  KES {chargeAmount.toLocaleString()}
                </span>
              </div>
              <p className="text-[11px] text-stone-500">
                Payer: <strong>{payerMode === 'other' ? payerName || 'Friend' : booking.customerName}</strong>
                {isPartPayment && ` (partial contribution, KES ${balanceDue - chargeAmount} will remain)`}
              </p>
              <div className="flex gap-2">
                {onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    disabled={cashSubmitting}
                    className="px-4 py-2 bg-white hover:bg-stone-50 text-stone-600 border border-stone-200 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCashPayment}
                  disabled={cashSubmitting || chargeAmount <= 0}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold text-white transition-all cursor-pointer flex items-center justify-center gap-1.5 bg-[#17201D] hover:bg-[#25332F] disabled:opacity-50"
                >
                  {cashSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Recording Cash…</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>Record Cash Payment · KES {chargeAmount.toLocaleString()}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Customer / Friend M-Pesa Phone Verification Card */}
              {!isFullyCoveredByPoints && (
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/90 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-stone-700">
                      {payerMode === 'other' ? "Friend's M-Pesa Phone Number" : 'M-Pesa Phone Number'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !isEditingPhone;
                        setIsEditingPhone(next);
                        if (next) {
                          setTimeout(() => phoneInputRef.current?.focus(), 40);
                        }
                      }}
                      className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{isEditingPhone ? 'Done' : 'Change number'}</span>
                    </button>
                  </div>

                  <div
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg bg-white border transition-all ${
                      isEditingPhone
                        ? 'border-emerald-600 ring-2 ring-emerald-500/15'
                        : 'border-stone-200'
                    }`}
                  >
                    <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                    <input
                      ref={phoneInputRef}
                      type="tel"
                      value={isEditingPhone ? phoneInput : phoneInput ? formattedDisplayPhone : ''}
                      readOnly={!isEditingPhone}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        setStatusMessage(null);
                      }}
                      placeholder="0712 345 678"
                      className="w-full bg-transparent border-none text-sm sm:text-base font-mono font-bold text-stone-900 focus:outline-none"
                    />
                    {!isEditingPhone && phoneInput && (
                      <span className="text-[10px] font-medium text-stone-400 bg-stone-100 px-2 py-0.5 rounded shrink-0">
                        {payerMode === 'other' ? 'Friend' : mode === 'pos' ? 'Verified' : 'Check-in'}
                      </span>
                    )}
                  </div>

                  <label className="flex items-center gap-2 pt-0.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={phoneConfirmedByAdmin}
                      onChange={(e) => {
                        setPhoneConfirmedByAdmin(e.target.checked);
                        setStatusMessage(null);
                      }}
                      className="w-4 h-4 rounded accent-emerald-700 cursor-pointer shrink-0"
                    />
                    <span className="text-xs text-stone-700 truncate">
                      Confirmed number with{' '}
                      <strong className="text-stone-900">
                        {payerMode === 'other' ? payerName || "Customer's Friend" : booking.customerName || 'Customer'}
                      </strong>
                    </span>
                  </label>
                </div>
              )}

              {/* Single-Line PedalPoints Toggle (Only shown when loyalty is applicable & not locked) */}
              {!hideLoyalty && loyaltyCalc && (
                canRedeem ? (
                  <label
                    className={`flex items-center justify-between gap-2 p-3 rounded-xl border cursor-pointer transition-colors text-xs ${
                      redeemLoyalty
                        ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={redeemLoyalty}
                        onChange={(e) => onToggleRedeemLoyalty?.(e.target.checked)}
                        className="w-4 h-4 rounded accent-amber-600 cursor-pointer shrink-0"
                      />
                      <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="font-semibold truncate">
                        Use {loyaltyCalc.pointsToRedeem} PedalPoints ({loyaltyCalc.rewardLabel})
                      </span>
                    </div>
                    <span className="font-mono font-bold text-amber-800 shrink-0">
                      -KES {loyaltyCalc.discountToApply.toLocaleString()}
                    </span>
                  </label>
                ) : (
                  <div className="flex items-center justify-between px-1 text-[11px] text-stone-400">
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-500" />
                      PedalPoints: <strong className="text-stone-600 font-mono">{availablePoints} pts</strong>
                    </span>
                    <span>Min {loyaltyCalc.minPointsRequired} pts to redeem</span>
                  </div>
                )
              )}

              {/* Action Buttons Row */}
              <div className="flex items-center gap-2 pt-1">
                {onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    disabled={stkState === 'sending' || isSubmittingExternal}
                    className="px-4 py-2.5 bg-white hover:bg-stone-50 text-stone-600 border border-stone-200 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSendStkPrompt}
                  disabled={
                    stkState === 'sending' ||
                    isSubmittingExternal ||
                    (!isFullyCoveredByPoints && (!phoneConfirmedByAdmin || !isOnline))
                  }
                  className={`flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold text-white transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                    isFullyCoveredByPoints
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#087F5B] hover:bg-[#075E4A]'
                  }`}
                >
                  {stkState === 'sending' || isSubmittingExternal ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Sending…</span>
                    </>
                  ) : isFullyCoveredByPoints ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Complete with Points (KES 0)</span>
                    </>
                  ) : stkState === 'failed' || stkState === 'cancelled' || stkState === 'timeout' ? (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Resend Prompt · KES {amountDue.toLocaleString()}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        Send Prompt · KES {amountDue.toLocaleString()}
                        {isPartPayment && ' (Partial)'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
