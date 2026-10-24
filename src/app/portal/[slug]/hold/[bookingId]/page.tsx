'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Timer,
  Bike as BikeIcon,
  CheckCircle2,
  Clock,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  X,
  Check,
  RotateCcw,
  Calendar,
  Key,
  Search,
  Copy,
  WifiOff,
  Wifi,
} from 'lucide-react';
import { getKenyaDateString } from '@/lib/kenyaTime';
import {
  saveOfflineReservation,
  getOfflineReservation,
  updateOfflineReservationStatus,
} from '@/lib/offlineReservationStorage';

interface BookingData {
  id: string;
  bookingCode: string;
  bikeId: string;
  bikeCode: string;
  bikeName: string;
  rentalType: 'hourly' | 'daily';
  bookingStatus: string;
  reservationExpiresAt: string | null;
  actualStartAt: string | null;
  scheduledDate?: string | null;
  groupRideId?: string | null;
  groupRideTitle?: string | null;
  reservationPin?: string | null;
}

interface AvailableBike {
  id: string;
  bikeCode: string;
  name: string;
  category: string;
  hourlyRate: number;
  dailyRate: number;
  availability: 'AVAILABLE' | 'RENTED' | 'MAINTENANCE';
}

function formatCountdown(totalSecs: number) {
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function HoldCountdownTimer({
  expiryTimestampMs,
  onExpire,
}: {
  expiryTimestampMs: number | null;
  onExpire: () => void;
}) {
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(() => {
    if (!expiryTimestampMs) return null;
    return Math.max(0, Math.floor((expiryTimestampMs - Date.now()) / 1000));
  });
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (!expiryTimestampMs) {
      setSecondsRemaining(null);
      return;
    }

    const sync = () => {
      const diffSecs = Math.max(0, Math.floor((expiryTimestampMs - Date.now()) / 1000));
      setSecondsRemaining(diffSecs);
      if (diffSecs <= 0) {
        onExpireRef.current();
      }
      return diffSecs;
    };

    if (sync() <= 0) return;

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (sync() <= 0) {
        clearInterval(interval);
      }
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
  }, [expiryTimestampMs]);

  return (
    <div className="text-4xl sm:text-5xl font-mono font-bold text-stone-900 tracking-tight">
      {secondsRemaining !== null ? formatCountdown(secondsRemaining) : '25:00'}
    </div>
  );
}

export default function ReservationHoldPage() {
  const params = useParams();
  const slug = params.slug as string;
  const bookingId = params.bookingId as string;
  const router = useRouter();

  const [booking, setBooking] = useState<BookingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  // Authoritative countdown expiry timestamp (passed to leaf HoldCountdownTimer)
  const [expiryTimestampMs, setExpiryTimestampMs] = useState<number | null>(null);

  // Pre-ride Safety Checklist State (Section 16)
  const [brakesChecked, setBrakesChecked] = useState(false);
  const [gearsChecked, setGearsChecked] = useState(false);
  const [saddleChecked, setSaddleChecked] = useState(false);
  const [tiresChecked, setTiresChecked] = useState(false);
  const [safetyChecked, setSafetyChecked] = useState(false);

  const allInspected = brakesChecked && gearsChecked && saddleChecked && tiresChecked && safetyChecked;

  // Starting Ride State
  const [startingRide, setStartingRide] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Bike Swap Modal State (Section 17 & 18)
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [availableBikes, setAvailableBikes] = useState<AvailableBike[]>([]);
  const [swapSearchQuery, setSwapSearchQuery] = useState('');
  const [loadingBikes, setLoadingBikes] = useState(false);
  const [selectedReplacementId, setSelectedReplacementId] = useState<string | null>(null);
  const [swapping, setSwapping] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);

  const [cancelling, setCancelling] = useState(false);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [copiedPin, setCopiedPin] = useState(false);

  const handleCopyPin = () => {
    if (booking?.reservationPin && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(booking.reservationPin);
      setCopiedPin(true);
      setTimeout(() => setCopiedPin(false), 2500);
    }
  };

  // Fetch Booking Details with Offline Fallback
  const fetchBooking = async () => {
    try {
      const res = await fetch(`/api/portal/${slug}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, checkOnly: true }),
      });

      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'Failed to load booking');
      }

      const data = await res.json();
      const b: BookingData = data.booking;
      setBooking(b);
      setIsOfflineMode(false);
      setError(null);

      // Cache reservation details for offline access
      if (b.reservationPin) {
        saveOfflineReservation(slug, {
          bookingId: b.id,
          bookingCode: b.bookingCode,
          bikeId: b.bikeId,
          bikeCode: b.bikeCode,
          bikeName: b.bikeName,
          rentalType: b.rentalType,
          reservationPin: b.reservationPin,
          scheduledDate: b.scheduledDate,
          reservationExpiresAt: b.reservationExpiresAt,
          status: b.bookingStatus,
        });
      }

      if (b.bookingStatus === 'ACTIVE') {
        router.replace(`/portal/${slug}/ride/${bookingId}`);
        return;
      }

      if (b.bookingStatus === 'CANCELLED' || b.bookingStatus === 'EXPIRED') {
        updateOfflineReservationStatus(slug, bookingId, b.bookingStatus);
        setExpired(true);
        return;
      }

      // Initialize countdown against server timestamp (Section 15)
      if (b.rentalType !== 'daily' && b.reservationExpiresAt) {
        const expMs = new Date(b.reservationExpiresAt).getTime();
        setExpiryTimestampMs(expMs);
        const diffSecs = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
        if (diffSecs <= 0) {
          setExpired(true);
        }
      }
    } catch (err: any) {
      // Offline fallback: load from local client persistence
      const cached = getOfflineReservation(slug, bookingId);
      if (cached) {
        setIsOfflineMode(true);
        setBooking({
          id: cached.bookingId,
          bookingCode: cached.bookingCode,
          bikeId: cached.bikeId,
          bikeCode: cached.bikeCode,
          bikeName: cached.bikeName,
          rentalType: cached.rentalType,
          bookingStatus: cached.status,
          reservationExpiresAt: cached.reservationExpiresAt,
          actualStartAt: null,
          scheduledDate: cached.scheduledDate,
          reservationPin: cached.reservationPin,
        });
        setError(null);

        if (cached.status === 'EXPIRED' || cached.status === 'CANCELLED') {
          setExpired(true);
        } else if (cached.rentalType !== 'daily' && cached.reservationExpiresAt) {
          const expMs = new Date(cached.reservationExpiresAt).getTime();
          setExpiryTimestampMs(expMs);
          const diffSecs = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
          if (diffSecs <= 0) {
            setExpired(true);
          }
        }
      } else {
        setError(err.message || 'Error loading reservation pass.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBooking();

    // Re-verify live booking status when internet is restored or tab becomes visible
    const handleOnline = () => fetchBooking();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchBooking();
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [slug, bookingId]);

  // Handle Direct Start Ride (Section 19: Direct action after confirming bike inspection)
  const handleStartRide = async () => {
    if (!allInspected) {
      setStartError('Please complete all 5 safety inspection checks before starting your ride.');
      return;
    }

    setStartingRide(true);
    setStartError(null);

    try {
      const res = await fetch(`/api/portal/${slug}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId,
          inspectionConfirmed: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to start ride.');
      }

      // Update stored session pointer
      try {
        const storedStr = localStorage.getItem(`cycleflow_active_booking_${slug}`);
        const stored = storedStr ? JSON.parse(storedStr) : {};
        localStorage.setItem(
          `cycleflow_active_booking_${slug}`,
          JSON.stringify({ ...stored, bookingId, status: 'ACTIVE' })
        );
      } catch {
        // ignore
      }

      router.replace(`/portal/${slug}/ride/${bookingId}`);
    } catch (err: any) {
      setStartError(err.message || 'Error starting ride.');
      setStartingRide(false);
    }
  };

  // Open Bike Swap Modal and load available fleet bikes (Section 17 & 18)
  const handleOpenSwapModal = async () => {
    setSwapModalOpen(true);
    setLoadingBikes(true);
    setSwapError(null);
    setSwapSearchQuery('');
    setSelectedReplacementId(null);

    try {
      const dateParam = booking?.scheduledDate ? `?scheduledDate=${encodeURIComponent(booking.scheduledDate)}` : '';
      const res = await fetch(`/api/portal/${slug}/bikes${dateParam}`);
      if (res.ok) {
        const data = await res.json();
        // Show only bikes that are genuinely AVAILABLE and not the currently reserved bike
        const available = (data.bikes || []).filter(
          (b: AvailableBike) => b.availability === 'AVAILABLE' && b.id !== booking?.bikeId
        );
        setAvailableBikes(available);
      }
    } catch (err: any) {
      setSwapError('Could not load available bikes.');
    } finally {
      setLoadingBikes(false);
    }
  };

  // Confirm Bike Swap (Atomic transaction)
  const handleConfirmBikeSwap = async () => {
    if (!selectedReplacementId) return;

    setSwapping(true);
    setSwapError(null);

    try {
      const res = await fetch(`/api/portal/${slug}/swap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId,
          newBikeId: selectedReplacementId,
          pin: booking?.reservationPin,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to swap bike');
      }

      // Refresh booking details
      await fetchBooking();
      setSwapModalOpen(false);

      // Reset safety inspection since it's a new bike
      setBrakesChecked(false);
      setGearsChecked(false);
      setSaddleChecked(false);
      setTiresChecked(false);
      setSafetyChecked(false);
    } catch (err: any) {
      setSwapError(err.message || 'Failed to change bike.');
    } finally {
      setSwapping(false);
    }
  };

  const handleCancelHold = async () => {
    if (!confirm('Cancel this bike reservation? The bicycle will immediately be released for other riders.')) {
      return;
    }

    setCancelling(true);
    try {
      await fetch(`/api/portal/${slug}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, pin: booking?.reservationPin }),
      });

      localStorage.removeItem(`cycleflow_active_booking_${slug}`);
      router.replace(`/portal/${slug}`);
    } catch (err: any) {
      alert(err.message || 'Failed to cancel reservation.');
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 text-center space-y-3">
        <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs text-stone-500 font-mono">Verifying reservation pass...</p>
      </div>
    );
  }

  if (expired) {
    return (
      <div className="max-w-md mx-auto bg-white border border-stone-200 rounded-3xl p-8 shadow-md text-center space-y-5 my-8">
        <div className="w-14 h-14 bg-amber-100 text-amber-700 rounded-2xl flex items-center justify-center mx-auto">
          <Clock className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-stone-900">Station Hold Window Ended</h2>
          <p className="text-xs text-stone-500 leading-relaxed">
            The arrival window for this bicycle has elapsed. The bike was automatically released to maintain fair access for other riders.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            localStorage.removeItem(`cycleflow_active_booking_${slug}`);
            router.push(`/portal/${slug}`);
          }}
          className="w-full py-3 bg-stone-900 text-white rounded-xl text-xs font-bold hover:bg-stone-800 transition-colors"
        >
          Return to Fleet Catalog
        </button>
      </div>
    );
  }

  const isDaily = booking?.rentalType === 'daily';

  return (
    <div className="max-w-xl mx-auto space-y-5 pb-16">
      {/* Offline Mode Alert */}
      {isOfflineMode && (
        <div className="bg-amber-50 border border-amber-200 rounded-3xl p-4.5 flex items-start gap-3.5 text-amber-900 text-xs shadow-xs animate-in fade-in duration-200">
          <div className="p-2 bg-amber-100 text-amber-800 rounded-xl shrink-0 mt-0.5">
            <WifiOff className="w-4 h-4" />
          </div>
          <div className="space-y-0.5 flex-1">
            <span className="font-bold text-amber-950 block">Offline Mode — Showing Saved Reservation Pass</span>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              You are viewing a locally saved pass. Present your 6-digit Station PIN below to the station attendant upon arrival to start your ride.
            </p>
          </div>
        </div>
      )}

      {/* Top Pass Summary */}
      <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-5 text-center">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-100">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>{isDaily ? 'Full Day Pass' : 'Station Hold Active'}</span>
          </span>

          <h1 className="text-xl font-bold font-heading text-stone-900 pt-1">
            {booking?.bikeName || 'Fleet Bicycle'}
          </h1>
          <p className="text-xs text-stone-500 font-mono">
            Reservation Code: <strong className="text-stone-800">{booking?.bookingCode}</strong>
          </p>

          {booking?.scheduledDate && (
            <div className="pt-1">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                <span>
                  Scheduled for {new Date(booking.scheduledDate + 'T00:00:00+03:00').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'short' })}
                </span>
              </span>
            </div>
          )}

          {booking?.groupRideTitle && (
            <p className="text-xs font-semibold text-indigo-700">
              Group Ride: {booking.groupRideTitle}
            </p>
          )}
        </div>

        {/* High-Visibility Station PIN Card */}
        <div className="bg-linear-to-b from-stone-900 to-stone-950 text-white rounded-3xl p-5 sm:p-6 shadow-md text-center space-y-2 relative overflow-hidden">
          <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-emerald-400">
            <Key className="w-3.5 h-3.5" />
            <span>YOUR 4-DIGIT STATION PASS PIN</span>
          </div>
          <div className="text-4xl sm:text-5xl font-mono font-black tracking-widest text-white py-1 select-all">
            {booking?.reservationPin || '••••'}
          </div>
          <div className="flex items-center justify-center gap-2">
            {booking?.reservationPin && (
              <button
                type="button"
                onClick={handleCopyPin}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-emerald-200 transition-colors cursor-pointer"
              >
                {copiedPin ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPin ? 'PIN Copied' : 'Copy PIN'}</span>
              </button>
            )}
          </div>
          <p className="text-[11px] text-stone-300">
            Present this 4-digit PIN to the station staff upon arrival to authorize and start your ride.
          </p>
        </div>

        {/* Pickup Countdown or Full Day Banner (Section 15 & 22) */}
        {isDaily ? (
          <div className="p-4 bg-indigo-50/70 border border-indigo-100 rounded-2xl space-y-1 text-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 block">
              Full-Day Pass Active
            </span>
            <p className="text-sm font-bold text-indigo-950">
              {booking?.scheduledDate && booking.scheduledDate !== getKenyaDateString()
                ? `Upcoming Pass · Scheduled for ${new Date(booking.scheduledDate + 'T00:00:00+03:00').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'short' })}`
                : 'Reserved for your use for the entire day'}
            </p>
            <p className="text-[11px] text-indigo-700">
              {booking?.scheduledDate && booking.scheduledDate !== getKenyaDateString()
                ? `Your bicycle is secured for ${new Date(booking.scheduledDate + 'T00:00:00+03:00').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'short' })}. You can check in at the station on that day!`
                : 'No arrival hold countdown applies. Inspect the bike at the station whenever you are ready!'}
            </p>
          </div>
        ) : (
          <div className="py-4 px-3 bg-stone-50 rounded-2xl border border-stone-200/80 space-y-1">
            <span className="text-[10px] uppercase font-bold text-stone-400 tracking-wider block">
              Station Arrival Window
            </span>
            <HoldCountdownTimer
              expiryTimestampMs={expiryTimestampMs}
              onExpire={() => setExpired(true)}
            />
            <p className="text-[11px] text-stone-500">
              Arrive at the station before the countdown ends to claim your bicycle.
            </p>
          </div>
        )}

        {/* Change Bike Action (Section 17 & 18) */}
        <div className="pt-1 flex items-center justify-center">
          <button
            type="button"
            onClick={handleOpenSwapModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Change Bike Before Ride Starts</span>
          </button>
        </div>
      </div>

      {/* Station Handover Instructions Card (Operational separation: Staff starts the ride) */}
      <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Station Handover & Rental Activation</span>
          </div>
          <p className="text-xs text-stone-500 leading-relaxed">
            Your bicycle is held at the station. Present this pass to the attendant upon arrival to receive your bicycle and begin your ride.
          </p>
        </div>

        {/* 3-Step Handover Guide */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          <div className="p-3 bg-stone-50 border border-stone-100 rounded-2xl space-y-1">
            <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] flex items-center justify-center">1</span>
            <p className="text-xs font-bold text-stone-900">Arrive at Station</p>
            <p className="text-[11px] text-stone-500">Reach the rental desk before the hold window timer ends.</p>
          </div>
          <div className="p-3 bg-stone-50 border border-stone-100 rounded-2xl space-y-1">
            <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] flex items-center justify-center">2</span>
            <p className="text-xs font-bold text-stone-900">Show Station PIN</p>
            <p className="text-[11px] text-stone-500">Give your Station PIN <strong className="text-stone-800 font-mono">{booking?.reservationPin || '••••••'}</strong> to the attendant.</p>
          </div>
          <div className="p-3 bg-stone-50 border border-stone-100 rounded-2xl space-y-1">
            <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] flex items-center justify-center">3</span>
            <p className="text-xs font-bold text-stone-900">Ride Begins</p>
            <p className="text-[11px] text-stone-500">Staff inspects the bike and activates your ride. The rental timer starts then.</p>
          </div>
        </div>

        {/* Live Attendant Handover Notice */}
        <div className="p-3.5 bg-emerald-50/70 border border-emerald-100 rounded-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <div className="text-left">
              <p className="text-xs font-bold text-emerald-950">Awaiting Station Attendant Check-In</p>
              <p className="text-[11px] text-emerald-800">This screen will automatically update as soon as staff hands over your bicycle.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchBooking}
            className="p-2 hover:bg-emerald-100 text-emerald-700 rounded-xl transition-colors cursor-pointer"
            title="Refresh status"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* Cancel Reservation Action */}
        <div className="pt-2 text-center">
          <button
            type="button"
            disabled={cancelling}
            onClick={handleCancelHold}
            className="text-xs text-stone-400 hover:text-rose-600 font-semibold transition-colors underline cursor-pointer"
          >
            {cancelling ? 'Releasing bicycle...' : 'Cancel reservation and release bike'}
          </button>
        </div>
      </div>

      {/* Pre-Ride Bike Swap Modal (Section 17 & 18) */}
      {swapModalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-stone-900">Change Reserved Bicycle</h3>
                <p className="text-xs text-stone-500">
                  Select another ready bicycle from the station fleet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwapModalOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {swapError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{swapError}</span>
              </div>
            )}

            {/* Search replacement bike */}
            {!loadingBikes && availableBikes.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search by bike code, name, or category..."
                  value={swapSearchQuery}
                  onChange={(e) => setSwapSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 text-stone-800 placeholder-stone-400"
                />
                {swapSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setSwapSearchQuery('')}
                    className="absolute right-2.5 top-2 text-stone-400 hover:text-stone-600 text-xs font-bold"
                  >
                    ×
                  </button>
                )}
              </div>
            )}

            {loadingBikes ? (
              <div className="py-12 text-center space-y-2">
                <RefreshCw className="w-6 h-6 animate-spin text-stone-400 mx-auto" />
                <p className="text-xs text-stone-500">Loading available bikes...</p>
              </div>
            ) : availableBikes.length === 0 ? (
              <div className="py-10 text-center text-stone-500 space-y-1">
                <BikeIcon className="w-8 h-8 text-stone-300 mx-auto" />
                <p className="text-xs font-semibold">No alternative bikes available</p>
                <p className="text-[11px] text-stone-400">
                  All other bikes are currently rented, reserved, or in maintenance.
                </p>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                {availableBikes
                  .filter((b) => {
                    if (!swapSearchQuery.trim()) return true;
                    const q = swapSearchQuery.toLowerCase().trim();
                    return (
                      (b.bikeCode && b.bikeCode.toLowerCase().includes(q)) ||
                      (b.name && b.name.toLowerCase().includes(q)) ||
                      (b.category && b.category.toLowerCase().includes(q))
                    );
                  })
                  .map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedReplacementId(b.id)}
                      className={`w-full p-3 rounded-2xl border text-left cursor-pointer transition-all flex items-center justify-between ${
                        selectedReplacementId === b.id
                          ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-600'
                          : 'border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-stone-100 text-stone-800 border border-stone-200">
                            {b.bikeCode}
                          </span>
                          <p className="text-xs font-bold text-stone-900">{b.name}</p>
                        </div>
                        <p className="text-[11px] text-stone-500 mt-0.5">{b.category}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-mono font-bold text-emerald-800 block">
                          KES {b.hourlyRate}/hr
                        </span>
                        <span className="text-[10px] text-stone-400 font-mono">
                          KES {b.dailyRate} day
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            )}

            <div className="pt-2 border-t border-stone-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSwapModalOpen(false)}
                className="px-4 py-2 border border-stone-200 text-stone-600 rounded-xl text-xs font-semibold hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedReplacementId || swapping}
                onClick={handleConfirmBikeSwap}
                className="px-5 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold hover:bg-stone-800 disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {swapping ? 'Updating Reservation...' : 'Confirm Bike Change'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
