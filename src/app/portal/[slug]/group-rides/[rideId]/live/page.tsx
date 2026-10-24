'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Bike,
  Clock,
  Coins,
  Trophy,
  AlertCircle,
  CheckCircle2,
  Star,
  RefreshCw,
  MessageSquare,
  ShieldCheck,
  X,
  ChevronRight,
} from 'lucide-react';

function formatTimer(totalSec: number) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function GroupRideElapsedTicker({
  startTimestamp,
  onMinuteChange,
  inline = false,
}: {
  startTimestamp: number;
  onMinuteChange?: (mins: number) => void;
  inline?: boolean;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    Math.max(0, Math.floor((Date.now() - startTimestamp) / 1000))
  );
  const lastMinuteRef = useRef<number>(-1);
  const onMinuteChangeRef = useRef(onMinuteChange);
  onMinuteChangeRef.current = onMinuteChange;

  useEffect(() => {
    const sync = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - startTimestamp) / 1000));
      setElapsedSeconds(seconds);
      if (onMinuteChangeRef.current) {
        const mins = Math.floor(seconds / 60);
        if (mins !== lastMinuteRef.current) {
          lastMinuteRef.current = mins;
          onMinuteChangeRef.current(mins);
        }
      }
    };

    sync();

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      sync();
    }, 1000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [startTimestamp]);

  if (inline) {
    return <span>{formatTimer(elapsedSeconds)}</span>;
  }

  return (
    <div className="text-5xl sm:text-6xl font-mono font-bold tracking-tight text-stone-900 select-none">
      {formatTimer(elapsedSeconds)}
    </div>
  );
}

export default function GroupRideLiveExperiencePage() {
  const params = useParams();
  const slug = params.slug as string;
  const rideId = params.rideId as string;
  const router = useRouter();

  const [customerPhone, setCustomerPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rideData, setRideData] = useState<any>(null);
  const [memberData, setMemberData] = useState<any>(null);
  const [bookingData, setBookingData] = useState<any>(null);
  const [businessHourlyRate, setBusinessHourlyRate] = useState<number>(50);
  const [rideStarted, setRideStarted] = useState<boolean>(false);
  const [startingRide, setStartingRide] = useState<boolean>(false);

  // Live timer states — parent only tracks minutes so the page doesn't re-render every second
  const [startTimestamp, setStartTimestamp] = useState<number>(Date.now());
  const [elapsedMinutes, setElapsedMinutes] = useState<number>(0);

  // End Ride Modal & Checkout states
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [endingRide, setEndingRide] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<{
    finalFare: number;
    durationMinutes: number;
    loyaltyPointsAwarded: number;
    bikeCode: string | null;
    bikeName: string | null;
  } | null>(null);

  // Review states
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.phone) setCustomerPhone(parsed.phone);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadRideAndBooking = async () => {
    setLoading(true);
    setError(null);
    try {
      const url = customerPhone
        ? `/api/portal/${slug}/group-rides/${rideId}?phone=${encodeURIComponent(customerPhone)}`
        : `/api/portal/${slug}/group-rides/${rideId}`;

      const res = await fetch(url);
      if (!res.ok) throw new Error('Could not load group ride.');
      const data = await res.json();
      setRideData(data.ride);

      if (data.currentUser?.membership) {
        setMemberData(data.currentUser.membership);
        if (data.currentUser.membership.bikeHourlyRate) {
          setBusinessHourlyRate(data.currentUser.membership.bikeHourlyRate);
        }
        
        // Fetch booking to check if participant ride is active
        if (data.currentUser.membership.bookingId) {
          const bRes = await fetch(`/api/portal/${slug}/bookings/${data.currentUser.membership.bookingId}?phone=${encodeURIComponent(customerPhone)}`);
          if (bRes.ok) {
            const bData = await bRes.json();
            setBookingData(bData);
            if (bData.booking?.bookingStatus === 'ACTIVE') {
              setRideStarted(true);
              const startMs = new Date(bData.booking.actualStartAt || bData.booking.createdAt).getTime();
              setStartTimestamp(startMs);
              setElapsedMinutes(Math.max(0, Math.floor((Date.now() - startMs) / 60000)));
            }
          }
        }
      }

      const configRes = await fetch(`/api/portal/${slug}/config`);
      if (configRes.ok) {
        const configData = await configRes.json();
        const rate = configData.settings?.pricing?.hourlyRate || configData.hourlyRate || 50;
        setBusinessHourlyRate(rate);
      }

      // If ride is already started for participant, use that. Otherwise use ride startedAt.
      if (!rideStarted) {
        const scheduledMs = new Date(data.ride?.scheduledAt || Date.now()).getTime();
        const actualStartMs = data.ride?.startedAt
          ? new Date(data.ride.startedAt).getTime()
          : Math.min(Date.now(), scheduledMs);
        setStartTimestamp(actualStartMs);
        setElapsedMinutes(Math.max(0, Math.floor((Date.now() - actualStartMs) / 60000)));
      }
    } catch (err: any) {
      setError(err.message || 'Error loading live ride details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (slug && rideId) {
      loadRideAndBooking();
    }
  }, [slug, rideId, customerPhone]);

  // Centralized Fare Calculation (Section 49)
  const hourlyRate = memberData?.bikeHourlyRate || businessHourlyRate || 50;
  const billableHours = Math.max(0.5, elapsedMinutes / 60); // at least 30 mins
  const liveFare = Math.ceil(billableHours * hourlyRate);

  // Live Loyalty Estimation (Section 50)
  const estimatedLoyalty = (rideData?.basePointsReward || 10) + (rideData?.distancePointsReward || 2);

  const handleStartRideClick = async () => {
    setStartingRide(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/start-participant-ride`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerPhone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start ride');
      
      setRideStarted(true);
      if (data.actualStartAt) {
        const startMs = new Date(data.actualStartAt).getTime();
        setStartTimestamp(startMs);
        setElapsedMinutes(Math.max(0, Math.floor((Date.now() - startMs) / 60000)));
      } else {
        setStartTimestamp(Date.now());
        setElapsedMinutes(0);
      }
    } catch (err: any) {
      setError(err.message || 'Error starting ride');
    } finally {
      setStartingRide(false);
    }
  };

  const handleEndRideClick = () => {
    setConfirmModalOpen(true);
  };

  const handleSubmitReview = async () => {
    try {
      await fetch(`/api/portal/${slug}/group-rides/${rideId}/end-participant-ride`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerPhone, rating: reviewRating, comment: reviewComment }),
      });
      setReviewSubmitted(true);
    } catch {
      setReviewSubmitted(true);
    }
  };

  const handleConfirmEndRide = async () => {
    setEndingRide(true);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/end-participant-ride`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerPhone,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to complete group ride');

      const currentElapsedSecs = Math.max(0, Math.floor((Date.now() - startTimestamp) / 1000));
      setCompletedSummary({
        finalFare: data.finalFare || liveFare,
        durationMinutes: data.durationMinutes || Math.round(currentElapsedSecs / 60),
        loyaltyPointsAwarded: data.loyaltyPointsAwarded || estimatedLoyalty,
        bikeCode: data.bikeCode,
        bikeName: data.bikeName,
      });
      setConfirmModalOpen(false);
    } catch (err: any) {
      alert(err.message || 'Error ending group ride');
    } finally {
      setEndingRide(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-6 pb-16">
      {/* Back Link */}
      <Link
        href={`/portal/${slug}/group-rides/${rideId}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Ride Details</span>
      </Link>

      {/* Completion Checkout View (Section 52, 53, 54) */}
      {completedSummary ? (
        <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 space-y-6 shadow-md animate-in fade-in">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-center mx-auto text-emerald-700">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h1 className="text-xl font-bold font-heading text-stone-900">
              Ride Complete!
            </h1>
            <p className="text-xs text-stone-500">
              Thank you for riding with the community in {rideData?.title}.
            </p>
          </div>

          {/* Fare & Points Summary Card */}
          <div className="bg-stone-50 border border-stone-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs pb-2 border-b border-stone-200/60">
              <span className="text-stone-500">Bicycle</span>
              <span className="font-bold text-stone-900">
                {completedSummary.bikeName || 'Cycleflow Bike'} ({completedSummary.bikeCode || 'CF'})
              </span>
            </div>

            <div className="flex items-center justify-between text-xs pb-2 border-b border-stone-200/60">
              <span className="text-stone-500">Total Duration</span>
              <span className="font-bold text-stone-900">
                {Math.floor(completedSummary.durationMinutes / 60)}h{' '}
                {completedSummary.durationMinutes % 60}m
              </span>
            </div>

            <div className="flex items-center justify-between text-xs pb-2 border-b border-stone-200/60">
              <span className="text-stone-500">Total Fare</span>
              <span className="text-base font-bold font-mono text-stone-900">
                KES {completedSummary.finalFare.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-500">PedalPoints Awarded</span>
              <span className="font-bold font-mono text-emerald-700">
                +{completedSummary.loyaltyPointsAwarded} pts
              </span>
            </div>
          </div>

          {/* Pending Station Payment Banner (Section 54) */}
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-1.5">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
              <Coins className="w-4 h-4 text-amber-700" />
              <span>Settle Payment at Station Desk</span>
            </div>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              Amount due: <strong>KES {completedSummary.finalFare.toLocaleString()}</strong>. Pay via Cash or M-Pesa at the desk. Your attendant will confirm receipt — your ride record updates automatically.
            </p>
          </div>

          {/* Optional post-ride review */}
          {!reviewSubmitted && (
            <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-3">
              <h3 className="text-xs font-bold text-stone-800">Rate your ride (optional)</h3>
              <div className="flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    type="button"
                    key={star}
                    onClick={() => setReviewRating(star)}
                    className="p-1 cursor-pointer transition-transform hover:scale-110"
                  >
                    <Star className={`w-6 h-6 ${star <= reviewRating ? 'text-amber-400 fill-amber-400' : 'text-stone-200'}`} />
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Optional feedback..."
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setReviewSubmitted(true)}
                  className="text-xs text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={handleSubmitReview}
                  className="flex-1 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold hover:bg-stone-800 transition-colors cursor-pointer"
                >
                  Submit Review
                </button>
              </div>
            </div>
          )}
          {reviewSubmitted && (
            <p className="text-center text-xs text-stone-400">★ Thanks for your feedback!</p>
          )}

          {/* Actions */}
          <div className="flex gap-2">
            <Link
              href={`/portal/${slug}/bookings`}
              className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold text-center transition-colors shadow-xs"
            >
              View in Booking History
            </Link>
            <Link
              href={`/portal/${slug}/group-rides`}
              className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-xl text-xs font-bold text-center transition-colors"
            >
              Back to Group Rides
            </Link>
          </div>
        </div>
      ) : (
        /* Active Live Experience Screen (Section 47, 48, 49, 50, 51) */
        <div className="space-y-6">
          <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 space-y-6 shadow-md text-center">
            {/* Title & Badge */}
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Live Ride In Progress</span>
              </span>
              <h1 className="text-xl sm:text-2xl font-bold font-heading text-stone-900 mt-2">
                {rideData?.title || 'Group Ride'}
              </h1>
              <p className="text-xs text-stone-500">
                {rideData?.routeName || 'Campus & Countryside Route'}
              </p>
            </div>

            {rideStarted ? (
              <>
                {/* Authoritative Live Timer (Section 48) */}
                <div className="py-4 space-y-1">
                  <p className="text-[10px] uppercase font-bold text-stone-400 tracking-wider">
                    Elapsed Ride Time
                  </p>
                  <GroupRideElapsedTicker
                    startTimestamp={startTimestamp}
                    onMinuteChange={setElapsedMinutes}
                  />
                </div>

                {/* Live Metrics Grid (Fare & Loyalty) */}
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 text-center space-y-0.5">
                    <p className="text-[10px] uppercase font-bold text-stone-400">Current Fare</p>
                    <p className="text-xl font-mono font-bold text-stone-900">
                      KES {hourlyRate}/hr &times; <GroupRideElapsedTicker startTimestamp={startTimestamp} inline /> = KES {liveFare}
                    </p>
                    <p className="text-[9px] text-stone-400">KES {hourlyRate}/hr meter</p>
                  </div>

                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 text-center space-y-0.5">
                    <p className="text-[10px] uppercase font-bold text-emerald-800">Estimated Loyalty</p>
                    <p className="text-xl font-mono font-bold text-emerald-700">
                      +{estimatedLoyalty} pts
                    </p>
                    <p className="text-[9px] text-emerald-600">Pending ride completion</p>
                  </div>
                </div>

                {/* End Ride Button (Section 51) */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleEndRideClick}
                    className="w-full py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-98"
                  >
                    End Group Ride
                  </button>
                </div>
              </>
            ) : (
              <div className="py-6 space-y-4">
                <p className="text-sm text-stone-600">You have a reserved bike for this group ride. Start your ride when you are ready to depart.</p>
                <button
                  type="button"
                  onClick={handleStartRideClick}
                  disabled={startingRide}
                  className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-2xl text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-98 disabled:opacity-50"
                >
                  {startingRide ? 'Starting...' : 'Start My Ride'}
                </button>
              </div>
            )}
          </div>

          {/* Group Chat Shortcut (Section 80) */}
          <div className="bg-white border border-stone-200 rounded-2xl p-4 flex items-center justify-between shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-stone-900">Group Ride Chat</p>
                <p className="text-[10px] text-stone-500">Chat with fellow riders on this route</p>
              </div>
            </div>
            <Link
              href={`/portal/${slug}/group-rides/${rideId}/chat`}
              className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors"
            >
              <span>Open Chat</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* End Ride Confirmation & Review Modal (Section 51 & 53) */}
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-stone-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-heading text-stone-900">
                End Your Ride?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-stone-600 leading-relaxed">
              Your fare: **KES {liveFare}** for {elapsedMinutes} min. Settle payment at the station desk.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="flex-1 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Keep Riding
              </button>
              <button
                type="button"
                onClick={handleConfirmEndRide}
                disabled={endingRide}
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs disabled:opacity-50"
              >
                {endingRide ? 'Finalizing...' : 'End Ride'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
