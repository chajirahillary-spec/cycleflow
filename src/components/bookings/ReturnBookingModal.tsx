'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Booking, BookingAttachedDrink } from '@/lib/types';
import { calculateFare as defaultCalculateFare } from '@/lib/pricing';
import { calculateLivePoints, calculateLoyaltyRedemption, LoyaltyRewardRule } from '@/lib/loyaltyMeter';
import { fetchBookingCustomerPoints, fetchBusinessLoyaltyConfig } from '@/lib/customerPointsClient';
import { getKenyaDateString, getKenyaTimeString, toKenyaISOString } from '@/lib/kenyaTime';
import { MPESA_RECEIPT_REGEX, normalizeMpesaReceipt } from '@/lib/mpesa/receipt';
import TimeSelector, { getSameDayMinTime, validateTimeValue } from '@/components/common/TimeSelector';
import MpesaPromptCheckoutPanel from '@/components/payments/MpesaPromptCheckoutPanel';
import StaffWalletCheckoutCard from '@/components/payments/StaffWalletCheckoutCard';
import SplitCheckoutPanel from '@/components/payments/SplitCheckoutPanel';
import { Check, CheckCircle2, RefreshCw, Star, X, Zap } from 'lucide-react';

const PostRideDrinksPicker = dynamic(() => import('@/components/common/PostRideDrinksPicker'), { ssr: false });

export interface ReturnBookingModalProps {
  booking: Booking;
  liveBooking?: Booking;
  businessId: string;
  businessSlug: string;
  timezone?: string;
  isMpesaOrg: boolean;
  canAdjustTime: boolean;
  canWalletCheckout: boolean;
  hourlyRateDefault?: number;
  initialLoyaltyRewards?: LoyaltyRewardRule[];
  calculateFare?: (
    start: Date,
    end: Date,
    isDaily: boolean
  ) => { durationMinutes: number; totalFare: number; pricingTier: string };
  formatCurrency: (amount: number | null | undefined) => string;
  onExecuteBookingAction: (
    bookingId: string,
    action: string,
    additionalArgs?: Record<string, unknown>
  ) => Promise<boolean>;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onClose: () => void;
}

export default function ReturnBookingModal({
  booking,
  liveBooking,
  businessId,
  businessSlug,
  timezone,
  isMpesaOrg,
  canAdjustTime,
  canWalletCheckout,
  hourlyRateDefault = 50,
  initialLoyaltyRewards = [],
  calculateFare = defaultCalculateFare,
  formatCurrency,
  onExecuteBookingAction,
  onSuccess,
  onError,
  onClose,
}: ReturnBookingModalProps) {
  const [returnCondition, setReturnCondition] = useState('Good condition');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnTime, setReturnTime] = useState(() => getKenyaTimeString(new Date(), timezone));
  const [isPaid, setIsPaid] = useState(false);
  const [additionalFee, setAdditionalFee] = useState<string>('0');
  const [customFare, setCustomFare] = useState<string>('');
  const [manualFareOverridden, setManualFareOverridden] = useState(false);
  const [selectedDrinks, setSelectedDrinks] = useState<BookingAttachedDrink[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Damage Incident Attribution Fields
  const [damageCategory, setDamageCategory] = useState('Brake / Gear / Chain Issue');
  const [damageSeverity, setDamageSeverity] = useState<
    'NON_CUSTOMER' | 'MINOR_ACCIDENTAL' | 'SIGNIFICANT' | 'SEVERE'
  >('MINOR_ACCIDENTAL');
  const [preExistingSuspected, setPreExistingSuspected] = useState(false);
  const [customerRelatedSuspected, setCustomerRelatedSuspected] = useState(false);

  // Payment & Loyalty Redemption States
  const [returnPaymentMethod, setReturnPaymentMethod] = useState<'cash' | 'mpesa' | 'loyalty_points' | 'wallet' | 'split'>(
    'cash'
  );
  const [returnRemainderMethod, setReturnRemainderMethod] = useState<'cash' | 'mpesa'>('cash');
  const [returnPaymentRef, setReturnPaymentRef] = useState('');
  const [returnCustomerPoints, setReturnCustomerPoints] = useState<number | null>(null);
  const [returnLoadingPoints, setReturnLoadingPoints] = useState(Boolean(businessId));
  const [returnRedeemPoints, setReturnRedeemPoints] = useState(false);
  const [loyaltyRewards, setLoyaltyRewards] = useState<LoyaltyRewardRule[]>(initialLoyaltyRewards);

  // Load customer loyalty points and admin reward rules for this booking
  useEffect(() => {
    if (!businessId) return;
    let isSubscribed = true;

    Promise.all([
      fetchBookingCustomerPoints(booking, businessId),
      fetchBusinessLoyaltyConfig(businessId),
    ])
      .then(([pts, cfg]) => {
        if (!isSubscribed) return;
        setReturnCustomerPoints(pts);
        if (Array.isArray(cfg?.rewards) && cfg.rewards.length > 0) {
          setLoyaltyRewards(cfg.rewards);
        }
      })
      .catch((err) => {
        console.error('Failed to load customer points for return modal:', err);
        if (isSubscribed) setReturnCustomerPoints(0);
      })
      .finally(() => {
        if (isSubscribed) setReturnLoadingPoints(false);
      });

    return () => {
      isSubscribed = false;
    };
  }, [booking, businessId]);

  const start = booking.actualStartAt?.toDate ? booking.actualStartAt.toDate() : booking.scheduledStartAt.toDate();
  const todayStr = getKenyaDateString(new Date(), timezone);
  const returnDate = new Date(toKenyaISOString(todayStr, returnTime, timezone));
  const isDaily = booking.rentalType === 'daily';
  const fareResult = calculateFare(start, returnDate, isDaily);
  const diffMin = fareResult.durationMinutes;
  const estimatedBase = fareResult.totalFare;
  const fee = Number(additionalFee) || 0;
  const drinksSum = selectedDrinks.reduce((sum, d) => sum + d.total, 0);
  const autoTotal = Number((estimatedBase + fee + drinksSum).toFixed(2));
  const hrs = Math.floor(diffMin / 60);
  const mins = Math.round(diffMin % 60);
  const displayFare = manualFareOverridden ? customFare : String(autoTotal);
  const livePoints = calculateLivePoints(diffMin, isDaily);

  const currentReturnFare = manualFareOverridden && customFare !== '' ? Number(customFare) || 0 : autoTotal;
  const baseRentalFare =
    manualFareOverridden && customFare !== '' ? Math.max(0, currentReturnFare - fee - drinksSum) : estimatedBase;

  const returnAvailablePoints = returnCustomerPoints || 0;
  const isPayingWithReturnPoints = returnPaymentMethod === 'loyalty_points' || returnRedeemPoints;
  const returnRedemptionCalc = calculateLoyaltyRedemption({
    availablePoints: returnAvailablePoints,
    totalFare: currentReturnFare,
    baseRentalFare,
    durationMinutes: diffMin,
    rentalType: booking.rentalType || 'hourly',
    hourlyRate: Number(booking.hourlyRate || hourlyRateDefault),
    rewards: loyaltyRewards,
    redeemActive: isPayingWithReturnPoints,
  });

  const canRedeemReturn = returnRedemptionCalc.canRedeem;
  const minReturnPointsRequired = returnRedemptionCalc.minPointsRequired;
  const returnDiscountToApply = isPayingWithReturnPoints ? returnRedemptionCalc.discountToApply : 0;
  const returnPointsToUse = isPayingWithReturnPoints ? returnRedemptionCalc.pointsToUse : 0;
  const returnCashRemaining = isPayingWithReturnPoints ? returnRedemptionCalc.cashRemaining : currentReturnFare;
  const isReturn100PercentPoints = isPayingWithReturnPoints && returnRedemptionCalc.isFullyCovered;
  const finalReturnPaymentMethod =
    returnPaymentMethod === 'loyalty_points'
      ? isReturn100PercentPoints
        ? 'loyalty_points'
        : returnRemainderMethod
      : returnPaymentMethod;

  const buildReturnPayload = (paidFlag: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> => {
    const tzDate = getKenyaDateString(new Date(), timezone);
    const actualReturnAt = toKenyaISOString(tzDate, returnTime, timezone);
    return {
      returnCondition,
      returnNotes,
      actualReturnAt,
      returnAt: actualReturnAt,
      paid: paidFlag,
      damageFee: Number(additionalFee) || 0,
      ...(returnCondition !== 'Good condition'
        ? {
            damageCategory,
            damageSeverity,
            preExistingSuspected,
            customerRelatedSuspected,
            reportDamageIncident: true,
          }
        : {}),
      customFare: manualFareOverridden && customFare !== '' ? Number(customFare) : undefined,
      finalFare: manualFareOverridden && customFare !== '' ? Number(customFare) : undefined,
      selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
      isDaily: booking.rentalType === 'daily',
      rentalType: booking.rentalType,
      ...extra,
    };
  };

  const handleSubmitReturn = async () => {
    const returnTimeError = validateTimeValue(returnTime, {
      min: getSameDayMinTime(
        booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.(),
        timezone
      ),
    });
    if (returnTimeError) {
      onError(returnTimeError);
      return;
    }

    const returnUsesMpesa = isPaid && finalReturnPaymentMethod === 'mpesa';
    let cleanReturnRef = '';
    if (returnUsesMpesa && returnPaymentRef.trim()) {
      const normalized = normalizeMpesaReceipt(returnPaymentRef);
      if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
        onError('Enter a valid 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1) or leave blank.');
        return;
      }
      cleanReturnRef = normalized;
    }

    setSubmitting(true);
    const ok = await onExecuteBookingAction(
      booking.id,
      'return-bike',
      buildReturnPayload(isPaid, {
        ...(isPaid
          ? {
              paymentMethod: finalReturnPaymentMethod,
              paymentReference: returnUsesMpesa ? cleanReturnRef : returnPaymentRef.trim(),
              redeemLoyalty: isPayingWithReturnPoints && returnPointsToUse > 0,
              pointsToRedeem: returnPointsToUse,
              loyaltyDiscountAmount: returnDiscountToApply,
            }
          : {}),
      })
    );
    setSubmitting(false);
    if (!ok) return;

    onSuccess('Bike returned successfully.');
    onClose();
  };

  const activeBookingSnapshot = liveBooking || booking;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div
        className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] sm:max-h-[85vh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-stone-900 font-heading">Return Bicycle</h3>
            <p className="text-xs text-stone-500 font-mono mt-0.5">
              {booking.bookingCode} • {booking.bikeCode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!submitting) onClose();
            }}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 custom-scrollbar">
          {/* Fare Estimate Banner + Editable Total */}
          <div className="space-y-3">
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-stone-500">Duration ({fareResult.pricingTier}):</span>
                <span className="font-mono font-bold text-stone-900">
                  {hrs}h {mins}m ({Math.round(diffMin)} mins)
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-stone-500">Base Rental:</span>
                <span className="font-mono text-stone-700">KES {estimatedBase.toLocaleString()}</span>
              </div>
              {drinksSum > 0 && (
                <div className="flex justify-between items-center text-emerald-800 font-semibold">
                  <span>Refreshments ({selectedDrinks.reduce((acc, d) => acc + d.quantity, 0)}):</span>
                  <span className="font-mono">+ KES {drinksSum.toLocaleString()}</span>
                </div>
              )}
              {fee > 0 && (
                <div className="flex justify-between items-center text-amber-700 font-semibold">
                  <span>Damage / Extra Fee:</span>
                  <span className="font-mono">+ KES {fee.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-stone-200">
                <span className="text-stone-500 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-amber-500" /> PedalPoints Earned:
                </span>
                <span className="font-mono font-bold text-amber-700">+{livePoints.pointsEarned} pts</span>
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-xl p-3.5">
              <div className="flex justify-between items-center mb-1.5">
                <label className="block text-xs font-semibold text-stone-700">Total Fare to Charge (KES)</label>
                {manualFareOverridden && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualFareOverridden(false);
                      setCustomFare(String(autoTotal));
                    }}
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
                  >
                    Reset ({autoTotal})
                  </button>
                )}
              </div>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-stone-400 font-mono font-bold text-sm">KES</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={displayFare}
                  onChange={(e) => {
                    setCustomFare(e.target.value);
                    setManualFareOverridden(true);
                  }}
                  className="block w-full pl-12 pr-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-base font-mono font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  placeholder="0"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Return Time *</label>
            <TimeSelector
              kind="return"
              value={returnTime}
              onChange={setReturnTime}
              timezone={timezone}
              canAdjust={canAdjustTime}
              actualStartAt={booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.()}
              min={getSameDayMinTime(
                booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.(),
                timezone
              )}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">
              Additional / Damage Fee (KES, Optional)
            </label>
            <input
              type="number"
              min="0"
              value={additionalFee}
              onChange={(e) => setAdditionalFee(e.target.value)}
              className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] font-mono transition-all"
              placeholder="0"
            />
            <p className="text-[10px] text-stone-400 mt-1">
              Added to final fare if repair or late penalty is charged.
            </p>
          </div>

          <PostRideDrinksPicker
            businessId={businessId || 'swift-pedals'}
            selectedDrinks={selectedDrinks}
            onChange={setSelectedDrinks}
            currencyFormatter={formatCurrency}
          />

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">Bike Condition upon Return</label>
            <select
              value={returnCondition}
              onChange={(e) => setReturnCondition(e.target.value)}
              className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all"
            >
              <option>Good condition</option>
              <option>Minor issue</option>
              <option>Requires maintenance</option>
              <option>Damaged</option>
            </select>
          </div>

          {returnCondition !== 'Good condition' && (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Condition Notes *</label>
                <textarea
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                  required
                  rows={2}
                  className="block w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all"
                  placeholder="Describe the issue..."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    Damage / Issue Category
                  </label>
                  <select
                    value={damageCategory}
                    onChange={(e) => setDamageCategory(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs"
                  >
                    <option value="Brake / Gear / Chain Issue">Brake / Gear / Chain Issue</option>
                    <option value="Flat Tire / Puncture">Flat Tire / Puncture</option>
                    <option value="Wheel / Rim Damage">Wheel / Rim Damage</option>
                    <option value="Frame / Fork Damage">Frame / Fork Damage</option>
                    <option value="Saddle / Handlebar / Pedal Damage">Saddle / Handlebar / Pedal</option>
                    <option value="Missing Accessory">Missing Accessory</option>
                    <option value="Normal Wear & Tear">Normal Wear &amp; Tear</option>
                    <option value="Pre-Existing Condition">Pre-Existing Condition</option>
                    <option value="Mechanical Failure">Mechanical Failure</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">Suspected Severity</label>
                  <select
                    value={damageSeverity}
                    onChange={(e) => setDamageSeverity(e.target.value as typeof damageSeverity)}
                    className="w-full px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs"
                  >
                    <option value="NON_CUSTOMER">Wear / Mechanical (No Penalty)</option>
                    <option value="MINOR_ACCIDENTAL">Minor Accidental</option>
                    <option value="SIGNIFICANT">Significant Damage</option>
                    <option value="SEVERE">Severe Damage</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-stone-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={preExistingSuspected}
                    onChange={(e) => setPreExistingSuspected(e.target.checked)}
                    className="rounded border-stone-300"
                  />
                  <span>Pre-existing damage suspected</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customerRelatedSuspected}
                    onChange={(e) => setCustomerRelatedSuspected(e.target.checked)}
                    className="rounded border-stone-300"
                  />
                  <span>Customer impact suspected</span>
                </label>
              </div>
            </div>
          )}

          {isMpesaOrg ? (
            <div className="pt-2 space-y-3">
              <MpesaPromptCheckoutPanel
                mode="return"
                businessId={businessId}
                allowWalletCheckout={canWalletCheckout}
                businessSlug={businessSlug}
                booking={activeBookingSnapshot}
                totalFare={currentReturnFare}
                availablePoints={returnAvailablePoints}
                loyaltyCalc={returnRedemptionCalc}
                redeemLoyalty={isPayingWithReturnPoints}
                onToggleRedeemLoyalty={(val) => {
                  setReturnRedeemPoints(val);
                  setReturnPaymentMethod(val && returnRedemptionCalc.isFullyCovered ? 'loyalty_points' : 'mpesa');
                }}
                isSubmittingExternal={submitting}
                onEnsureBikeReturned={async () => {
                  const returnTimeError = validateTimeValue(returnTime, {
                    min: getSameDayMinTime(
                      booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.(),
                      timezone
                    ),
                  });
                  if (returnTimeError) {
                    return { ok: false, error: returnTimeError };
                  }
                  setSubmitting(true);
                  const ok = await onExecuteBookingAction(booking.id, 'return-bike', buildReturnPayload(false));
                  setSubmitting(false);
                  return { ok, error: ok ? undefined : 'Could not record bicycle return.' };
                }}
                onCompleteWithLoyaltyOnly={async () => {
                  setSubmitting(true);
                  let ok = false;
                  if (
                    activeBookingSnapshot.bookingStatus === 'PAYMENT_PENDING' ||
                    activeBookingSnapshot.bookingStatus === 'COMPLETED'
                  ) {
                    ok = await onExecuteBookingAction(booking.id, 'confirm-payment', {
                      paymentMethod: 'loyalty_points',
                      amountReceived: 0,
                      redeemLoyalty: true,
                      pointsToRedeem: returnRedemptionCalc.pointsToRedeem,
                      loyaltyDiscountAmount: returnRedemptionCalc.discountToApply,
                    });
                  } else {
                    ok = await onExecuteBookingAction(
                      booking.id,
                      'return-bike',
                      buildReturnPayload(true, {
                        paymentMethod: 'loyalty_points',
                        redeemLoyalty: true,
                        pointsToRedeem: returnRedemptionCalc.pointsToRedeem,
                        loyaltyDiscountAmount: returnRedemptionCalc.discountToApply,
                      })
                    );
                  }
                  setSubmitting(false);
                  if (!ok) return;
                  onSuccess('Bike returned & settled 100% with PedalPoints!');
                  onClose();
                }}
                onPaymentConfirmed={({ mpesaReceiptNumber, receiptNumber, paymentMethod }) => {
                  const ref = receiptNumber ?? mpesaReceiptNumber ?? null;
                  if (paymentMethod === 'mixed') {
                    onSuccess(
                      ref
                        ? `Split payment confirmed (Receipt: ${ref})! Bicycle return completed.`
                        : 'Split payment confirmed! Bicycle return completed.'
                    );
                    setTimeout(() => {
                      onClose();
                    }, 2400);
                    return;
                  }
                  if (paymentMethod === 'wallet') {
                    onSuccess(
                      ref
                        ? `Digital Wallet payment confirmed (Receipt: ${ref})! Bicycle return completed.`
                        : 'Digital Wallet payment confirmed! Bicycle return completed.'
                    );
                    setTimeout(() => {
                      onClose();
                    }, 2400);
                    return;
                  }
                  if (paymentMethod === 'cash') {
                    onSuccess(
                      ref
                        ? `Cash payment confirmed (Receipt: ${ref})! Bicycle return completed.`
                        : 'Cash payment confirmed! Bicycle return completed.'
                    );
                    setTimeout(() => {
                      onClose();
                    }, 2400);
                    return;
                  }
                  onSuccess(
                    mpesaReceiptNumber
                      ? `M-Pesa payment confirmed (Ref: ${mpesaReceiptNumber})! Bicycle return completed.`
                      : 'M-Pesa payment confirmed! Bicycle return completed.'
                  );
                  if (!mpesaReceiptNumber) return;
                  setTimeout(() => {
                    onClose();
                  }, 2400);
                }}
                onCancel={onClose}
              />

              {activeBookingSnapshot.bookingStatus === 'ACTIVE' && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      setSubmitting(true);
                      const ok = await onExecuteBookingAction(booking.id, 'return-bike', buildReturnPayload(false));
                      setSubmitting(false);
                      if (!ok) return;
                      onSuccess('Bike returned as Payment Pending. You can collect payment anytime from the list.');
                      onClose();
                    }}
                    className="text-[11px] font-semibold text-stone-500 hover:text-stone-800 underline cursor-pointer"
                  >
                    Or return bicycle now &amp; send M-Pesa prompt later
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="pt-2 space-y-3">
              <label className="flex items-center gap-3 p-3 border border-emerald-200 bg-emerald-50 rounded-lg cursor-pointer hover:bg-emerald-100/50 transition-colors">
                <input
                  type="checkbox"
                  checked={isPaid}
                  onChange={(e) => setIsPaid(e.target.checked)}
                  className="w-4 h-4 text-[#174A3A] bg-white border-stone-300 rounded focus:ring-[#174A3A]"
                />
                <div>
                  <p className="text-sm font-bold text-emerald-900 flex items-center gap-1.5">
                    Payment Received (Paid) <Check className="w-3.5 h-3.5 text-emerald-600 inline" />
                  </p>
                  <p className="text-[10px] text-emerald-700">
                    Check this if customer is paying now via Cash, M-Pesa, PedalPoints, or Digital Wallet.
                  </p>
                </div>
              </label>

              {isPaid && (
                <div className="p-3.5 bg-stone-50 rounded-xl border border-stone-200 space-y-3">
                  {/* Customer PedalPoints Balance Info */}
                  <div className="p-3 bg-white rounded-lg border border-stone-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        Customer PedalPoints Balance
                      </span>
                      <span className="text-xs font-bold font-mono text-stone-800">
                        {returnLoadingPoints ? 'Checking…' : `${returnAvailablePoints} pts`}
                        {canRedeemReturn && (
                          <span className="text-[10px] text-emerald-700 font-normal ml-1">
                            (Covers KES {returnRedemptionCalc.discountToApply})
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-stone-500">
                      <span>Rule: {returnRedemptionCalc.ruleSummary}</span>
                      {canRedeemReturn && (
                        <span className="font-semibold text-emerald-700">{returnRedemptionCalc.rewardLabel}</span>
                      )}
                    </div>

                    {!canRedeemReturn && !returnLoadingPoints && (
                      <p className="text-[10px] text-stone-400">
                        {returnAvailablePoints > 0
                          ? `Minimum ${minReturnPointsRequired} pts needed to redeem (${Math.max(
                              0,
                              minReturnPointsRequired - returnAvailablePoints
                            )} more needed).`
                          : 'Customer has no loyalty points yet.'}
                      </p>
                    )}
                  </div>

                  {/* Payment Method Selector: Cash | M-Pesa | Points | Wallet */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-700">Choose Payment Method:</span>
                      <span className="font-bold text-stone-900 font-mono">
                        Total Fare: KES{' '}
                        {currentReturnFare.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReturnPaymentMethod('cash');
                          setReturnRedeemPoints(false);
                        }}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                          returnPaymentMethod === 'cash'
                            ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                            : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <span>💵 Cash</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReturnPaymentMethod('mpesa');
                          setReturnRedeemPoints(false);
                        }}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                          returnPaymentMethod === 'mpesa'
                            ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                            : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <span>📱 M-Pesa</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReturnPaymentMethod('loyalty_points');
                          if (canRedeemReturn) setReturnRedeemPoints(true);
                        }}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                          returnPaymentMethod === 'loyalty_points'
                            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                            : canRedeemReturn
                            ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100/70'
                            : 'bg-stone-50 text-stone-400 border-stone-200 cursor-not-allowed opacity-60'
                        }`}
                      >
                        <span>🎁 Points</span>
                      </button>

                      {canWalletCheckout && (
                        <button
                          type="button"
                          onClick={() => {
                            setReturnPaymentMethod('wallet');
                            setReturnRedeemPoints(false);
                          }}
                          className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                            returnPaymentMethod === 'wallet'
                              ? 'bg-violet-700 text-white border-violet-700 shadow-xs'
                              : 'bg-violet-50 text-violet-900 border-violet-200 hover:bg-violet-100/75'
                          }`}
                        >
                          <span>💳 Wallet</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setReturnPaymentMethod('split');
                          setReturnRedeemPoints(false);
                        }}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                          returnPaymentMethod === 'split'
                            ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                            : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100/75'
                        }`}
                      >
                        <span>🧩 Split Pay</span>
                      </button>
                    </div>

                    {returnPaymentMethod === 'split' && (
                      <div className="pt-2">
                        <SplitCheckoutPanel
                          mode="return"
                          bookingId={booking.id}
                          businessId={businessId}
                          businessSlug={businessSlug}
                          booking={activeBookingSnapshot}
                          totalFare={currentReturnFare}
                          isMpesaEnabled={false}
                          availablePointsFallback={returnAvailablePoints}
                          onEnsureBikeReturned={async () => {
                            const returnTimeError = validateTimeValue(returnTime, {
                              min: getSameDayMinTime(
                                booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.(),
                                timezone
                              ),
                            });
                            if (returnTimeError) {
                              return { ok: false, error: returnTimeError };
                            }
                            const ok = await onExecuteBookingAction(
                              booking.id,
                              'return-bike',
                              buildReturnPayload(false)
                            );
                            return { ok, error: ok ? undefined : 'Could not record bicycle return.' };
                          }}
                          onCancel={() => setReturnPaymentMethod('cash')}
                          onSuccess={(info) => {
                            onSuccess(
                              info.receiptNumber
                                ? `Split payment settled (Receipt: ${info.receiptNumber})!`
                                : 'Split payment settled!'
                            );
                            onClose();
                          }}
                        />
                      </div>
                    )}

                    {returnPaymentMethod === 'wallet' && (
                      <div className="pt-2">
                        <StaffWalletCheckoutCard
                          mode="return"
                          bookingId={booking.id}
                          bookingStatus={activeBookingSnapshot.bookingStatus}
                          customerName={booking.customerName}
                          totalFare={currentReturnFare}
                          businessId={businessId}
                          onSelectAlternative={() => setReturnPaymentMethod('cash')}
                          onSwitchToSplit={() => setReturnPaymentMethod('split')}
                          onEnsureBikeReturned={async () => {
                            const returnTimeError = validateTimeValue(returnTime, {
                              min: getSameDayMinTime(
                                booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.(),
                                timezone
                              ),
                            });
                            if (returnTimeError) {
                              return { ok: false, error: returnTimeError };
                            }
                            const ok = await onExecuteBookingAction(
                              booking.id,
                              'return-bike',
                              buildReturnPayload(false)
                            );
                            return { ok, error: ok ? undefined : 'Could not record bicycle return.' };
                          }}
                          onSuccess={(info) => {
                            onSuccess(
                              `Settled KES ${info.amountKes.toLocaleString()} from Digital Wallet (Ref: ${info.receiptNumber}).`
                            );
                            onClose();
                          }}
                        />
                      </div>
                    )}

                    {/* Cash / M-Pesa: Optional Loyalty Discount */}
                    {(returnPaymentMethod === 'cash' || returnPaymentMethod === 'mpesa') && canRedeemReturn && (
                      <div className="pt-1">
                        <label className="flex items-center gap-2 p-2.5 bg-amber-50/60 border border-amber-200 rounded-lg cursor-pointer hover:bg-amber-50 transition-colors">
                          <input
                            type="checkbox"
                            checked={returnRedeemPoints}
                            onChange={(e) => setReturnRedeemPoints(e.target.checked)}
                            className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                          />
                          <div className="flex-1 text-xs">
                            <span className="font-bold text-amber-900">
                              Also apply loyalty discount: Redeem {returnRedemptionCalc.pointsToRedeem} pts (
                              {returnRedemptionCalc.rewardLabel} · Save KES {returnRedemptionCalc.discountToApply})
                            </span>
                            {returnRedeemPoints && (
                              <p className="text-[10px] text-amber-800 font-mono mt-0.5">
                                Remaining {returnPaymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash'} due:{' '}
                                <strong>KES {returnCashRemaining.toLocaleString()}</strong>
                              </p>
                            )}
                          </div>
                        </label>
                      </div>
                    )}

                    {/* Loyalty Points Selected */}
                    {returnPaymentMethod === 'loyalty_points' && (
                      <div className="space-y-2.5 pt-1">
                        {!canRedeemReturn ? (
                          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                            <p className="font-bold">Insufficient Points to Redeem</p>
                            <p className="text-[11px] text-amber-800">
                              Customer has <strong>{returnAvailablePoints} pts</strong> ({minReturnPointsRequired} pts
                              required for {returnRedemptionCalc.ruleSummary}). Select <strong>Cash</strong> or{' '}
                              <strong>M-Pesa</strong> above.
                            </p>
                          </div>
                        ) : isReturn100PercentPoints ? (
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-bold text-xs flex items-center gap-2.5">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                            <div>
                              <p className="font-bold text-emerald-900">
                                100% Covered — {returnRedemptionCalc.appliedRewardLabel}
                              </p>
                              <p className="text-[11px] font-normal text-emerald-700">
                                KES 0.00 cash or M-Pesa collection required from customer.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2.5 text-xs">
                            <div className="flex items-center justify-between text-amber-950 font-bold">
                              <span>
                                Redeeming {returnPointsToUse} pts ({returnRedemptionCalc.rewardLabel}):
                              </span>
                              <span>- KES {returnDiscountToApply.toLocaleString()}</span>
                            </div>
                            <div className="flex items-center justify-between border-t border-amber-200/80 pt-2 text-stone-900 font-bold">
                              <span>Remaining Balance Due:</span>
                              <span className="font-mono text-sm">KES {returnCashRemaining.toLocaleString()}</span>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-700 mb-1.5">
                                How will the customer pay the remaining KES {returnCashRemaining.toLocaleString()}?
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                {(['cash', 'mpesa'] as const).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => setReturnRemainderMethod(m)}
                                    className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                                      returnRemainderMethod === m
                                        ? m === 'mpesa'
                                          ? 'bg-emerald-700 text-white border-emerald-700'
                                          : 'bg-stone-900 text-white border-stone-900'
                                        : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                                    }`}
                                  >
                                    {m === 'cash' ? '💵 Cash' : '📱 M-Pesa'}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* M-Pesa Reference Input */}
                    {(returnPaymentMethod === 'mpesa' ||
                      (returnPaymentMethod === 'loyalty_points' &&
                        canRedeemReturn &&
                        !isReturn100PercentPoints &&
                        returnRemainderMethod === 'mpesa')) && (
                      <div className="pt-1">
                        <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                          M-Pesa Receipt Code from SMS (Optional)
                        </label>
                        <input
                          type="text"
                          value={returnPaymentRef}
                          maxLength={10}
                          onChange={(e) => setReturnPaymentRef(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                          placeholder="10-char code e.g. UA28K7XYZ1"
                          className="w-full px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs font-mono uppercase focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {!isMpesaOrg && !(isPaid && (returnPaymentMethod === 'wallet' || returnPaymentMethod === 'split')) && (
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-stone-50 border-t border-stone-100 flex gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs sm:text-sm font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmitReturn()}
              disabled={submitting || (isPaid && returnPaymentMethod === 'loyalty_points' && !canRedeemReturn)}
              className="flex-1 px-4 py-2.5 bg-[#174A3A] text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-[#123B30] transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Processing...
                </>
              ) : (
                'Complete Return'
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
