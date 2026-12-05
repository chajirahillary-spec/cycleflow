'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Sparkles,
  Star,
  Check,
  RefreshCw,
  Coins,
  ChevronDown,
  ChevronUp,
  Wrench,
  ArrowRight,
  RotateCcw,
  Zap,
} from 'lucide-react';
import PlatformLogo from '@/components/common/PlatformLogo';
import MpesaPayPanel from '@/components/payments/MpesaPayPanel';
import WalletPayPanel from '@/components/payments/WalletPayPanel';
import { useAuth } from '@/context/AuthContext';
import { getMpesaReceiptUiState } from '@/lib/mpesa/receipt';

export default function EndRideReturnPage() {
  const params = useParams();
  const slug = params.slug as string;
  const bookingId = params.bookingId as string;
  const router = useRouter();

  // Return submission form
  const [returnCondition, setReturnCondition] = useState('Good condition');
  const [returnNotes, setReturnNotes] = useState('');
  const [showIssueReport, setShowIssueReport] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Receipt Result after completing return
  const [receiptResult, setReceiptResult] = useState<any>(null);

  // Prefill phone for M-Pesa STK push: linked profile phone, else the phone saved by the portal
  const { user, userProfile } = useAuth();
  const [payerPhone, setPayerPhone] = useState<string>('');
  useEffect(() => {
    if (userProfile?.phone) {
      setPayerPhone(userProfile.phone);
      return;
    }
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      const parsed = saved ? JSON.parse(saved) : null;
      if (parsed?.phone) setPayerPhone(parsed.phone);
    } catch {
      // ignore
    }
  }, [userProfile?.phone]);

  // Optional review state
  const [starRating, setStarRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Customer loyalty state for self-service redemption
  const [customerPoints, setCustomerPoints] = useState<number | null>(null);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [redeemingPoints, setRedeemingPoints] = useState(false);
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [redemptionMessage, setRedemptionMessage] = useState<string | null>(null);
  const [redemptionError, setRedemptionError] = useState<string | null>(null);

  // Fetch customer loyalty balance
  useEffect(() => {
    if (!payerPhone || !slug) return;
    let isSubscribed = true;
    async function loadLoyalty() {
      setLoadingPoints(true);
      try {
        const res = await fetch(`/api/portal/${slug}/rewards?phone=${encodeURIComponent(payerPhone)}&limit=1`);
        if (res.ok) {
          const data = await res.json();
          if (isSubscribed && typeof data.loyaltyPoints === 'number') {
            setCustomerPoints(data.loyaltyPoints);
          }
        }
      } catch {
        // silent
      } finally {
        if (isSubscribed) setLoadingPoints(false);
      }
    }
    loadLoyalty();
    return () => { isSubscribed = false; };
  }, [payerPhone, slug]);

  const handleRedeemLoyalty = async (pointsToUse?: number, voucherToUse?: string) => {
    if (!slug || !bookingId || !payerPhone) return;
    setRedeemingPoints(true);
    setRedemptionError(null);
    setRedemptionMessage(null);

    try {
      const idToken = user && typeof user.getIdToken === 'function'
        ? await user.getIdToken().catch(() => null)
        : null;
      const res = await fetch(`/api/portal/${slug}/payments/redeem-points`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          bookingId,
          phone: payerPhone,
          points: pointsToUse,
          voucherCode: voucherToUse || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to apply loyalty redemption.');
      }

      setRedemptionMessage(data.message);
      if (typeof data.newPointsBalance === 'number') {
        setCustomerPoints(data.newPointsBalance);
      }

      if (data.isFullyPaid) {
        setReceiptResult((prev: any) => ({
          ...prev,
          paymentStatus: 'PAID',
          remainingDue: 0,
          discount: (prev?.discount || 0) + (data.discountApplied || 0),
          loyaltyPointsRedeemed: (prev?.loyaltyPointsRedeemed || 0) + (data.pointsRedeemed || 0),
          paymentMethod: 'loyalty_points',
        }));
      } else {
        setReceiptResult((prev: any) => ({
          ...prev,
          remainingDue: data.remainingDue,
          discount: (prev?.discount || 0) + (data.discountApplied || 0),
          loyaltyPointsRedeemed: (prev?.loyaltyPointsRedeemed || 0) + (data.pointsRedeemed || 0),
        }));
      }
      setVoucherCodeInput('');
    } catch (err: any) {
      setRedemptionError(err.message || 'Error redeeming loyalty reward');
    } finally {
      setRedeemingPoints(false);
    }
  };

  // Check on mount and poll: if booking was already ended/completed, directly show receipt
  const fetchStatus = async () => {
    if (!slug || !bookingId) return;
    try {
      const res = await fetch(`/api/portal/${slug}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, checkOnly: true }),
      });

      if (res.ok) {
        const data = await res.json();
        const b = data.booking;
        if (b && (b.bookingStatus === 'COMPLETED' || b.bookingStatus === 'PAYMENT_PENDING')) {
          const totalFare = Number(b.totalFare ?? b.amountExpected ?? 0);
          const discount = Number(b.loyaltyDiscountAmount || 0);
          const amountPaid = Number(b.amountPaid || 0);
          const remainingDue = Math.max(0, totalFare - amountPaid);
          setReceiptResult({
            totalFare,
            discount,
            remainingDue: b.paymentStatus === 'PAID' ? 0 : remainingDue,
            loyaltyPointsRedeemed: b.loyaltyPointsRedeemed || 0,
            paymentMethod: b.paymentMethod,
            secondaryPaymentMethod: b.secondaryPaymentMethod || null,
            durationMinutes: b.durationMinutes || 0,
            billableHours: b.billableHours || 1,
            bookingCode: b.bookingCode,
            bikeCode: b.bikeCode,
            bikeName: b.bikeName,
            customerName: b.customerName,
            loyaltyEarned: b.loyaltyPointsEarned || 0,
            pricingTier: b.rentalType === 'daily' ? 'Full Day Flat Rate' : 'Standard Rate',
            paymentStatus: b.paymentStatus || 'PENDING',
            mpesaReceiptNumber: b.mpesaReceiptNumber || null,
            latestReceiptNumber: b.latestReceiptNumber || null,
            paymentReference: b.paymentReference || null,
          });
          try {
            localStorage.removeItem(`cycleflow_active_booking_${slug}`);
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // silent
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [slug, bookingId]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptResult) return;

    setSubmittingReview(true);
    setReviewError(null);

    try {
      const res = await fetch(`/api/portal/${slug}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId,
          rating: starRating,
          comment: reviewComment.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit review');
      }

      setReviewSubmitted(true);
    } catch (err: any) {
      setReviewError(err.message || 'Error submitting review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  // ── Step 2: Trip Receipt & Staff Payment Notice ──────────────────────────
  if (receiptResult) {
    return (
      <div className="max-w-md mx-auto space-y-5 pb-16 animate-in fade-in duration-200">
        <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs text-center space-y-5">
          <div className="flex justify-center mb-1">
            <PlatformLogo
              forcePlatform={true}
              size="md"
              className="w-12 h-12 rounded-2xl bg-white border border-stone-200 p-2 shadow-xs"
            />
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-100">
              Ride Ended
            </span>
            <h1 className="text-xl font-bold font-heading text-stone-900 pt-1">
              Trip Receipt
            </h1>
            <p className="text-xs text-stone-500 font-mono">
              Pass #{receiptResult.bookingCode || bookingId.slice(0, 8)}
            </p>
          </div>

          {/* Fare Summary Breakdown */}
          <div className="p-4 bg-stone-50 rounded-2xl border border-stone-200/80 space-y-2.5 text-left text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-stone-200">
              <span className="text-stone-500">Bicycle</span>
              <span className="font-bold text-stone-800">{receiptResult.bikeName}</span>
            </div>

            <div className="flex items-center justify-between pb-2 border-b border-stone-200">
              <span className="text-stone-500">Ride Duration</span>
              <span className="font-bold font-mono text-stone-800">
                {receiptResult.durationMinutes} mins ({receiptResult.billableHours} hrs)
              </span>
            </div>

            {receiptResult.discount > 0 && (
              <div className="flex items-center justify-between pb-2 border-b border-stone-200 text-emerald-800">
                <span className="font-semibold flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  PedalPoints Discount
                </span>
                <span className="font-bold font-mono text-emerald-700">
                  - KES {receiptResult.discount.toLocaleString()} {receiptResult.loyaltyPointsRedeemed ? `(${receiptResult.loyaltyPointsRedeemed} pts)` : ''}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-bold text-stone-900">
                {receiptResult.paymentStatus === 'PAID' ? 'Total Settled' : 'Total Amount Due'}
              </span>
              <span className="text-2xl font-bold font-mono text-emerald-700">
                KES {(receiptResult.paymentStatus === 'PAID' ? receiptResult.totalFare : (receiptResult.remainingDue ?? receiptResult.totalFare)).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Loyalty Points Earned Badge */}
          {receiptResult.loyaltyEarned > 0 && (
            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center justify-between text-left">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-amber-950">PedalPoints Earned</p>
                  <p className="text-[10px] text-amber-800">Added to your rewards ledger.</p>
                </div>
              </div>
              <span className="text-sm font-bold font-mono text-amber-700 shrink-0">
                +{receiptResult.loyaltyEarned} pts
              </span>
            </div>
          )}

          {/* Payment Status: Paid banner vs M-Pesa STK Push / Station Desk Fallback */}
          {receiptResult.paymentStatus === 'PAID' ? (() => {
            const receiptState = getMpesaReceiptUiState(receiptResult);
            const isWallet = receiptState.kind === 'wallet' || receiptResult.paymentMethod === 'wallet' || receiptResult.secondaryPaymentMethod === 'wallet';
            return (
            <div className={`p-4 rounded-2xl border text-left space-y-1.5 text-xs ${
              isWallet
                ? 'bg-violet-50 border-violet-200 text-violet-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}>
              <div className="flex items-center justify-between font-bold">
                <span className={`flex items-center gap-1.5 ${isWallet ? 'text-violet-800' : 'text-emerald-800'}`}>
                  <CheckCircle2 className={`w-4 h-4 ${isWallet ? 'text-violet-600' : 'text-emerald-600'}`} />
                  <span>Payment Complete</span>
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider ${
                  isWallet
                    ? 'bg-violet-200 text-violet-950'
                    : 'bg-emerald-200 text-emerald-900'
                }`}>
                  {receiptResult.paymentMethod === 'loyalty_points'
                    ? 'Settled via PedalPoints'
                    : isWallet
                    ? 'Settled via Wallet'
                    : receiptResult.paymentMethod === 'mixed'
                    ? 'Settled (Points + Wallet/M-Pesa)'
                    : receiptResult.paymentMethod === 'mpesa'
                    ? 'Settled via M-Pesa'
                    : 'Settled'}
                </span>
              </div>
              {(() => {
                if (receiptState.kind === 'wallet') {
                  return (
                    <div className="flex items-center justify-between pt-1 pb-0.5 text-[11px] font-mono text-violet-900">
                      <span className="font-sans text-violet-700 font-semibold">Digital Wallet Receipt:</span>
                      <span className="font-bold tracking-wider bg-white/90 px-2 py-0.5 rounded border border-violet-200">
                        {receiptState.receipt}
                      </span>
                    </div>
                  );
                }
                if (receiptState.kind === 'genuine') {
                  return (
                    <div className="flex items-center justify-between pt-1 pb-0.5 text-[11px] font-mono text-emerald-900">
                      <span className="font-sans text-emerald-700">M-Pesa Receipt:</span>
                      <span className="font-bold tracking-wider bg-white/80 px-2 py-0.5 rounded border border-emerald-200">
                        {receiptState.receipt}
                      </span>
                    </div>
                  );
                }
                if (receiptState.kind === 'pending_callback') {
                  return (
                    <div className="flex items-center justify-between pt-1 pb-0.5 text-[11px] text-amber-800">
                      <span>M-Pesa Receipt:</span>
                      <span className="font-mono italic bg-amber-100/80 px-2 py-0.5 rounded border border-amber-200">
                        Receipt pending
                      </span>
                    </div>
                  );
                }
                return null;
              })()}
              <p className={`text-[11px] leading-relaxed ${isWallet ? 'text-violet-800' : 'text-emerald-800'}`}>
                {receiptResult.paymentMethod === 'loyalty_points'
                  ? 'This rental pass was 100% settled using your PedalPoints balance. Enjoy your ride history and rewards!'
                  : isWallet
                  ? 'This rental pass was settled directly from your Digital Wallet. Thank you for riding with us!'
                  : 'This rental pass has been marked as fully settled. Thank you for riding with us!'}
              </p>
            </div>
            );
          })() : (
            (() => {
              const due = receiptResult.remainingDue !== undefined ? receiptResult.remainingDue : receiptResult.totalFare;
              const pts = customerPoints ?? 0;
              const canRedeem = pts >= 100;
              const pointsNeededForFull = Math.ceil(due / 50) * 100;
              const canSettle100 = pts >= pointsNeededForFull && due > 0;
              const pointsToOffer = Math.min(Math.floor(pts / 100) * 100, pointsNeededForFull);
              const discountToOffer = Math.min((pointsToOffer / 100) * 50, due);

              return (
                <div className="space-y-3">
                  {/* Loyalty Points Self-Service Redemption Banner */}
                  <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/70 space-y-3 text-left">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                        <Zap className="w-4 h-4 text-amber-600" />
                        <span>Pay with PedalPoints</span>
                      </span>
                      <span className="text-xs font-bold font-mono text-amber-900 bg-white/90 px-2.5 py-0.5 rounded-full border border-amber-200 shadow-2xs">
                        {loadingPoints ? 'Checking…' : `${pts} pts`}
                      </span>
                    </div>

                    {redemptionMessage && (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-800 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{redemptionMessage}</span>
                      </div>
                    )}

                    {redemptionError && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-800 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{redemptionError}</span>
                      </div>
                    )}

                    {canSettle100 ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-amber-900 leading-snug">
                          You have enough points to settle your ride 100%! Pay zero cash or M-Pesa.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleRedeemLoyalty(pointsNeededForFull)}
                          disabled={redeemingPoints}
                          className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                        >
                          {redeemingPoints ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>Settling Ride with Points...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4 text-amber-300" />
                              <span>Settle 100% Ride with {pointsNeededForFull} PedalPoints</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : canRedeem ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-amber-900 leading-snug">
                          Apply {pointsToOffer} points to get a <strong>KES {discountToOffer}</strong> discount on this ride.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleRedeemLoyalty(pointsToOffer)}
                          disabled={redeemingPoints}
                          className="w-full py-2 px-3 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                        >
                          {redeemingPoints ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>Applying Discount...</span>
                            </>
                          ) : (
                            <>
                              <Zap className="w-3.5 h-3.5 text-amber-300" />
                              <span>Apply {pointsToOffer} pts (-KES {discountToOffer})</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-900/80">
                        {pts > 0
                          ? `You have ${pts} PedalPoints. Reach 100 pts to get automatic KES 50 ride discounts!`
                          : 'Complete rides to earn PedalPoints and unlock free rides and discounts!'}
                      </p>
                    )}

                    {/* Voucher Code Claim */}
                    <div className="pt-2 border-t border-amber-200/60">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-amber-950 mb-1">
                        Have a Voucher Code?
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="e.g. REW-1234"
                          value={voucherCodeInput}
                          onChange={(e) => setVoucherCodeInput(e.target.value.toUpperCase())}
                          className="flex-1 px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-mono uppercase focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRedeemLoyalty(undefined, voucherCodeInput)}
                          disabled={redeemingPoints || !voucherCodeInput.trim()}
                          className="px-3 py-1.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-bold disabled:opacity-40 cursor-pointer transition-colors"
                        >
                          Apply
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Wallet Payment Option (All-or-Nothing for Individual Rentals) */}
                  <WalletPayPanel
                    slug={slug}
                    bookingId={bookingId}
                    amountDue={due}
                    onPaid={({ receiptNumber }) => {
                      setReceiptResult((prev: any) => ({
                        ...prev,
                        paymentStatus: 'PAID',
                        paymentMethod: prev?.discount > 0 ? 'mixed' : 'wallet',
                        secondaryPaymentMethod: prev?.discount > 0 ? 'wallet' : null,
                        latestReceiptNumber: receiptNumber,
                        paymentReference: receiptNumber,
                      }));
                      fetchStatus();
                    }}
                  />

                  {/* Remainder / M-Pesa STK Pay Panel */}
                  <MpesaPayPanel
                    slug={slug}
                    bookingId={bookingId}
                    amount={due}
                    defaultPhone={payerPhone}
                    onPaid={({ receiptNumber }) => {
                      setReceiptResult((prev: any) => ({
                        ...prev,
                        paymentStatus: 'PAID',
                        paymentMethod: prev?.discount > 0 ? 'mixed' : 'mpesa',
                        mpesaReceiptNumber: receiptNumber,
                      }));
                      fetchStatus();
                    }}
                    fallback={
                      <div className="p-4 rounded-2xl border bg-amber-50/90 border-amber-200 text-amber-950 text-left space-y-1.5 text-xs">
                        <div className="flex items-center justify-between font-bold">
                          <span className="flex items-center gap-1.5">
                            <Coins className="w-4 h-4 text-amber-700" />
                            <span>Station Payment Pending</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider bg-amber-200 text-amber-900">
                            Awaiting Staff Approval
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-900 leading-relaxed">
                          Please settle <strong>KES {due.toLocaleString()}</strong> at the desk with the attendant via <strong>Cash or M-Pesa</strong>. The attendant will verify your pass and approve your payment on the station terminal.
                        </p>
                      </div>
                    }
                  />
                </div>
              );
            })()
          )}

          {/* Optional Quick Review */}
          <div className="pt-2 border-t border-stone-100 text-left space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-stone-800">
                Rate your experience (optional)
              </h3>
              {!reviewSubmitted && (
                <button
                  type="button"
                  onClick={() => setReviewSubmitted(true)}
                  className="text-[11px] text-stone-400 hover:text-stone-600"
                >
                  Skip
                </button>
              )}
            </div>

            {reviewSubmitted ? (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-800 font-medium">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Thank you for your feedback!</span>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setStarRating(star)}
                      className="p-1 hover:scale-110 active:scale-95 transition-transform cursor-pointer"
                      aria-label={`${star} star`}
                    >
                      <Star
                        className={`w-6 h-6 ${
                          star <= starRating
                            ? 'fill-amber-400 text-amber-400'
                            : 'fill-stone-100 text-stone-300'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="text-xs font-bold text-stone-700 ml-2 font-mono">
                    {starRating} of 5
                  </span>
                </div>

                <textarea
                  rows={2}
                  placeholder="Optional notes or feedback..."
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  className="w-full px-3 py-1.5 border border-stone-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                />

                {reviewError && (
                  <p className="text-[11px] text-rose-600 font-medium">{reviewError}</p>
                )}

                <button
                  type="submit"
                  disabled={submittingReview}
                  className="w-full py-2 bg-stone-900 text-white rounded-xl text-xs font-bold hover:bg-stone-800 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  {submittingReview ? 'Submitting...' : 'Submit Rating'}
                </button>
              </form>
            )}
          </div>

          {/* Navigation Action */}
          <div className="pt-2 border-t border-stone-100 space-y-3">
            <button
              type="button"
              onClick={() => router.push(`/portal/${slug}`)}
              className="w-full py-3 bg-stone-900 hover:bg-stone-800 text-white rounded-2xl text-xs font-bold transition-colors cursor-pointer"
            >
              Done • Back to Station
            </button>
            <div className="flex items-center justify-center gap-1.5 text-[10px] text-stone-400 font-mono">
              <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
              <span>Verified Trip Voucher &bull; Powered by CycleFlow</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Step 1: Awaiting Station Check-In ──────────────────────────────────────
  return (
    <div className="max-w-md mx-auto space-y-5 pb-16">
      <div className="flex items-center justify-between">
        <Link
          href={`/portal/${slug}/ride/${bookingId}`}
          className="text-xs text-stone-600 hover:text-stone-900 flex items-center gap-1 font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Live Ride</span>
        </Link>
      </div>

      <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-5 text-center">
        <div className="w-14 h-14 bg-amber-100 text-amber-700 rounded-2xl flex items-center justify-center mx-auto shadow-2xs">
          <RotateCcw className="w-7 h-7" />
        </div>

        <div className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
            Station Return Pending
          </span>
          <h1 className="text-xl font-bold font-heading text-stone-900 pt-1">
            Return Bicycle to Attendant
          </h1>
          <p className="text-xs text-stone-500 leading-relaxed max-w-sm mx-auto">
            Please hand over your bicycle to the station attendant at the rental desk. The attendant will inspect the bicycle condition and conclude your rental session to finalize the fare.
          </p>
        </div>

        <div className="p-4 bg-emerald-50/70 border border-emerald-100 rounded-2xl space-y-2 text-left">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-950 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Telemetry Active
            </span>
            <button
              type="button"
              onClick={fetchStatus}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Check Status
            </button>
          </div>
          <p className="text-[11px] text-emerald-800 leading-relaxed">
            This screen will automatically display your trip receipt and final fare as soon as staff checks in your bicycle at the desk.
          </p>
        </div>
      </div>
    </div>
  );
}
