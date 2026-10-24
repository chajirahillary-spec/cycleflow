'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bike as BikeIcon,
  RotateCcw,
  Sparkles,
  ArrowRight,
  ShieldAlert,
  Clock,
  CheckCircle2,
  RefreshCw,
  Star,
} from 'lucide-react';
import { calculateFareFromMinutes } from '@/lib/pricing';
import { calculateLivePoints } from '@/lib/loyaltyMeter';

interface BookingRecord {
  id: string;
  bookingCode: string;
  bikeId: string;
  bikeCode: string;
  bikeName: string;
  rentalType: 'hourly' | 'daily';
  bookingStatus: string;
  actualStartAt: string | null;
}

function RideDurationTicker({
  startTimeMs,
  onMinuteChange,
}: {
  startTimeMs: number | null;
  onMinuteChange: (mins: number) => void;
}) {
  const [diffSecs, setDiffSecs] = useState<number>(() => {
    if (!startTimeMs) return 0;
    return Math.max(0, Math.floor((Date.now() - startTimeMs) / 1000));
  });
  const lastMinuteRef = useRef<number>(-1);
  const onMinuteChangeRef = useRef(onMinuteChange);
  onMinuteChangeRef.current = onMinuteChange;

  useEffect(() => {
    if (!startTimeMs) {
      setDiffSecs(0);
      return;
    }

    const sync = () => {
      const secs = Math.max(0, Math.floor((Date.now() - startTimeMs) / 1000));
      setDiffSecs(secs);
      const mins = Math.floor(secs / 60);
      if (mins !== lastMinuteRef.current) {
        lastMinuteRef.current = mins;
        onMinuteChangeRef.current(mins);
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
  }, [startTimeMs]);

  const elapsedMinutes = Math.floor(diffSecs / 60);
  const hours = Math.floor(elapsedMinutes / 60);
  const mins = elapsedMinutes % 60;
  const secs = diffSecs % 60;
  const display =
    hours > 0
      ? `${hours}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`
      : `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;

  return (
    <div className="text-4xl sm:text-5xl font-mono font-bold text-stone-900 tracking-tight">
      {display}
    </div>
  );
}

export default function LiveRidePage() {
  const params = useParams();
  const slug = params.slug as string;
  const bookingId = params.bookingId as string;
  const router = useRouter();

  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Authoritative elapsed time (Section 20) — parent only tracks minutes so fare/loyalty meters don't re-render every second
  const [elapsedMinutes, setElapsedMinutes] = useState<number>(0);
  const [startTimeMs, setStartTimeMs] = useState<number | null>(null);

  // Load server-authoritative booking details
  const fetchBooking = async () => {
    if (!slug || !bookingId) return;
    try {
      const res = await fetch(`/api/portal/${slug}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, checkOnly: true }),
      });

      if (!res.ok) throw new Error('Could not load active ride.');
      const data = await res.json();
      const b: BookingRecord = data.booking;

      if (b.bookingStatus === 'COMPLETED' || b.bookingStatus === 'PAYMENT_PENDING') {
        router.replace(`/portal/${slug}/return/${bookingId}`);
        return;
      }

      setBooking(b);

      // Derive start time authoritatively from server timestamp
      const startIso = b.actualStartAt || new Date().toISOString();
      const startMs = new Date(startIso).getTime();
      setStartTimeMs(startMs);

      const diffSecs = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      setElapsedMinutes(Math.floor(diffSecs / 60));
    } catch (err: any) {
      setError(err.message || 'Failed to load trip information.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBooking();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchBooking();
    }, 10000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchBooking();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [slug, bookingId, router]);

  // Live Fare calculation using centralized Cycleflow pricing engine (Section 21 & 22)
  const isDaily = booking?.rentalType === 'daily';
  const fareInfo = calculateFareFromMinutes(elapsedMinutes, isDaily);
  // Live Loyalty Points meter — mirrors fare meter
  const livePoints = calculateLivePoints(elapsedMinutes, isDaily);

  if (loading) {
    return (
      <div className="py-24 text-center space-y-3">
        <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs text-stone-500 font-mono">Syncing live ride telemetry...</p>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="max-w-md mx-auto py-12 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-stone-900">Trip Not Found</h2>
        <p className="text-xs text-stone-500">{error || 'Active ride session could not be found'}</p>
        <Link
          href={`/portal/${slug}`}
          className="inline-block px-4 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold"
        >
          Return to Fleet
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-5 pb-16">
      {/* Active Trip Header Card */}
      <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-6 text-center">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-100">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
            Ride in Progress
          </span>

          <h1 className="text-xl font-bold font-heading text-stone-900 pt-2">
            {booking.bikeName}
          </h1>
          <p className="text-xs text-stone-500 font-mono">
            Pass #{booking.bookingCode} • {isDaily ? 'Full Day Pass' : 'Hourly Rental'}
          </p>
        </div>

        {/* Live Trip Duration Ticker (Section 20: Server-authoritative) */}
        <div className="py-5 bg-stone-50 rounded-2xl border border-stone-200/80 space-y-1">
          <span className="text-[10px] uppercase font-bold text-stone-400 tracking-wider block">
            Trip Duration
          </span>
          <RideDurationTicker
            startTimeMs={startTimeMs}
            onMinuteChange={setElapsedMinutes}
          />
          {booking.actualStartAt && (
            <p className="text-[11px] text-stone-500">
              Started at{' '}
              {new Date(booking.actualStartAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          )}
        </div>

        {/* Live Fare Meter (Section 21: Centralized Cycleflow fare engine) */}
        <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between">
          <div className="text-left space-y-0.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              Live Fare Meter
            </span>
            <p className="text-xs text-emerald-950 font-medium">
              {isDaily ? 'Full Day Flat Rate' : fareInfo.pricingTier}
            </p>
          </div>
          <div className="text-right">
            <span className="text-2xl font-mono font-bold text-emerald-700">
              KES {fareInfo.totalFare}
            </span>
          </div>
        </div>

        {/* Live Loyalty Points Meter (real-time, mirrors fare engine) */}
        <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Star className="w-4 h-4 text-amber-600" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
                Live PedalPoints Meter
              </span>
            </div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full font-mono ${
              livePoints.isCapped
                ? 'bg-amber-500 text-white'
                : livePoints.pointsEarned > 0
                ? 'bg-amber-100 text-amber-900'
                : 'bg-stone-100 text-stone-600'
            }`}>
              {livePoints.isCapped ? 'MAX' : `+${livePoints.pointsEarned} pts`}
            </span>
          </div>

          <div className="flex items-end justify-between">
            <div>
              <p className="text-3xl font-mono font-bold text-amber-700 leading-none">
                {livePoints.pointsEarned}
                <span className="text-sm font-normal text-amber-600 ml-1">pts</span>
              </p>
              <p className="text-[11px] text-amber-800/80 mt-1">
                {livePoints.label}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-amber-700 font-semibold">Goal</p>
              <p className="text-lg font-mono font-bold text-amber-900">100 pts</p>
              <p className="text-[10px] text-amber-600">= 1 free hour</p>
            </div>
          </div>

          {/* Progress bar toward 100-pt free-ride reward */}
          <div className="w-full bg-amber-100 rounded-full h-1.5 overflow-hidden">
            <div
              className="h-1.5 rounded-full bg-amber-500 transition-all duration-1000"
              style={{ width: `${Math.min(100, livePoints.pointsEarned)}%` }}
            />
          </div>

          {!isDaily && !livePoints.isCapped && livePoints.minutesToNextMilestone !== null && (
            <p className="text-[11px] text-amber-700/80 text-center font-mono">
              ⏱ Next +10 pts in <strong>{livePoints.minutesToNextMilestone} min</strong>
            </p>
          )}
          {livePoints.isCapped && (
            <p className="text-[11px] text-amber-800 text-center font-semibold">
              🎉 Maximum points earned for this ride!
            </p>
          )}
        </div>

        {/* Return Instructions Card (Operational separation: Attendant ends ride at station) */}
        <div className="p-4 bg-stone-50 border border-stone-200/90 rounded-2xl text-left space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
              <RotateCcw className="w-4 h-4 text-emerald-600" />
              <span>Conclude Ride at Station</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Active
            </span>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">
            When finished riding, please return the bicycle to the station attendant. The attendant will inspect the bicycle condition and conclude your rental on the station terminal to finalize the billing.
          </p>
          <div className="flex items-center justify-between text-[11px] text-stone-500 pt-2 border-t border-stone-200/80">
            <span>Pass Code: <strong className="font-mono text-stone-800">{booking.bookingCode}</strong></span>
            <button
              type="button"
              onClick={fetchBooking}
              className="text-emerald-700 hover:text-emerald-800 font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3 h-3" /> Check Status
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
