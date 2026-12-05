'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bike as BikeIcon,
  ArrowLeft,
  CheckCircle2,
  Clock,
  User,
  Phone,
  Hash,
  AlertCircle,
  Timer,
  ArrowRight,
  ShieldCheck,
  Search,
  Sparkles,
  Check,
  Calendar,
  Copy,
  Wifi,
  WifiOff,
  Key,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { saveOfflineReservation, OfflineReservation } from '@/lib/offlineReservationStorage';
import { addDaysToDateStr, getOrgDateString } from '@/lib/orgTime';

interface BikeItem {
  id: string;
  bikeCode: string;
  name: string;
  category: string;
  hourlyRate: number;
  dailyRate: number;
  imageUrl: string | null;
  availability: 'AVAILABLE' | 'RENTED' | 'MAINTENANCE';
}

interface CustomerMatch {
  id: string;
  name: string;
  phone: string;
  registrationNumber?: string;
  maskedPhone: string;
}

export default function DedicatedReservationPage() {
  const params = useParams();
  const slug = params.slug as string;
  const bikeId = params.bikeId as string;
  const router = useRouter();
  const { user, userProfile } = useAuth();

  const [bike, setBike] = useState<BikeItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [rentalType, setRentalType] = useState<'hourly' | 'daily'>('hourly');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [scheduledDate, setScheduledDate] = useState<string>(''); // YYYY-MM-DD, empty = today
  const [isAdvanceBooking, setIsAdvanceBooking] = useState(false);

  function getAvailableDates() {
    const todayStr = getOrgDateString(new Date());
    const dates = [];
    for (let i = 0; i <= 7; i++) {
      const value = addDaysToDateStr(todayStr, i);
      const [yy, mm, dd] = value.split('-').map(Number);
      const displayDate = new Date(Date.UTC(yy, mm - 1, dd, 12, 0, 0));
      dates.push({
        value,
        label:
          i === 0
            ? 'Today'
            : i === 1
            ? 'Tomorrow'
            : displayDate.toLocaleDateString('en-KE', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                timeZone: 'Africa/Nairobi',
              }),
        isToday: i === 0,
      });
    }
    return dates;
  }

  // Returning Customer Search / Suggestions
  const [suggestions, setSuggestions] = useState<CustomerMatch[]>([]);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [selectedRecognizedCustomer, setSelectedRecognizedCustomer] = useState<CustomerMatch | null>(null);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Submission State
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedReservation, setConfirmedReservation] = useState<OfflineReservation | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);

  // Load Bike Details & Stored Customer Profile
  useEffect(() => {
    if (!slug || !bikeId) return;

    const fetchBike = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/portal/${slug}/bikes/${bikeId}`);
        if (!res.ok) throw new Error('Bike not found or unavailable');
        const data = await res.json();
        setBike(data.bike);
      } catch (err: any) {
        setError(err.message || 'Failed to load bike details');
      } finally {
        setLoading(false);
      }
    };

    fetchBike();

    // Check userProfile first, then fallback to localStorage
    if (userProfile) {
      if (userProfile.displayName) setCustomerName(userProfile.displayName);
      if (userProfile.phone) setCustomerPhone(userProfile.phone);
      if (userProfile.registrationNumber) setRegistrationNumber(userProfile.registrationNumber);
    } else {
      try {
        const saved = localStorage.getItem('cycleflow_customer');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.name) setCustomerName(parsed.name);
          if (parsed.phone) setCustomerPhone(parsed.phone);
          if (parsed.regNum) setRegistrationNumber(parsed.regNum);
        }
      } catch {
        // ignore
      }
    }
  }, [slug, bikeId, userProfile]);

  // Debounced search for returning customer recognition (Section 13)
  const triggerCustomerSearch = (query: string) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    const clean = query.trim();
    if (clean.length < 3) {
      setSuggestions([]);
      setSearchingCustomer(false);
      return;
    }

    setSearchingCustomer(true);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/portal/${slug}/customers/search?q=${encodeURIComponent(clean)}`);
        if (res.ok) {
          const data = await res.json();
          setSuggestions(data.customers || []);
        }
      } catch {
        // ignore search error
      } finally {
        setSearchingCustomer(false);
      }
    }, 350);
  };

  const handlePhoneChange = (val: string) => {
    setCustomerPhone(val);
    setSelectedRecognizedCustomer(null);
    triggerCustomerSearch(val);
  };

  const handleNameChange = (val: string) => {
    setCustomerName(val);
    setSelectedRecognizedCustomer(null);
    triggerCustomerSearch(val);
  };

  const handleSelectCustomer = (cust: CustomerMatch) => {
    setCustomerName(cust.name);
    setCustomerPhone(cust.phone);
    if (cust.registrationNumber) {
      setRegistrationNumber(cust.registrationNumber);
    }
    setSelectedRecognizedCustomer(cust);
    setSuggestions([]);
  };

  const handleConfirmReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bike) return;

    if (!customerName.trim() || !customerPhone.trim()) {
      setSubmitError('Please enter your full name and phone number.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch(`/api/portal/${slug}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bikeId: bike.id,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          registrationNumber: registrationNumber.trim() || undefined,
          rentalType,
          scheduledDate: rentalType === 'daily' ? (scheduledDate || getOrgDateString(new Date())) : undefined,
          isAdvanceBooking: rentalType === 'daily' && isAdvanceBooking,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to complete reservation.');
      }

      // Save customer profile for next time
      try {
        localStorage.setItem(
          'cycleflow_customer',
          JSON.stringify({
            name: customerName.trim(),
            phone: customerPhone.trim(),
            regNum: registrationNumber.trim(),
          })
        );
      } catch {
        // Ignore localStorage quota/access errors
      }

      // Persist full offline-accessible reservation
      const offlineRes = saveOfflineReservation(slug, {
        bookingId: data.bookingId,
        bookingCode: data.bookingCode,
        bikeId: bike.id,
        bikeCode: data.bikeCode || bike.bikeCode,
        bikeName: data.bikeName || bike.name,
        rentalType,
        reservationPin: data.pin,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        registrationNumber: registrationNumber.trim() || undefined,
        scheduledDate: data.scheduledDate || (rentalType === 'daily' ? scheduledDate : undefined),
        scheduledStartAt: data.createdAt || new Date().toISOString(),
        reservationExpiresAt: data.expiresAt,
        expiresAtMillis: data.expiresAtMillis,
        holdWindowMinutes: data.holdWindowMinutes,
        status: data.status || 'PENDING',
      });

      // Show dedicated offline confirmation screen
      setConfirmedReservation(offlineRes);
      setSubmitting(false);
    } catch (err: any) {
      setSubmitError(err.message || 'Error processing reservation.');
      setSubmitting(false);
    }
  };

  if (confirmedReservation) {
    const handleCopyPin = () => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(confirmedReservation.reservationPin);
        setCopiedPin(true);
        setTimeout(() => setCopiedPin(false), 2500);
      }
    };

    return (
      <div className="max-w-xl mx-auto space-y-6 pb-20 animate-in fade-in duration-200">
        {/* Success Header Card */}
        <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 shadow-xs text-center space-y-5">
          <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-xs animate-in zoom-in-75 duration-300">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100">
              <Check className="w-3.5 h-3.5" />
              <span>Reservation Confirmed</span>
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold font-heading text-stone-900 pt-1">
              Bike: {confirmedReservation.bikeCode}
            </h1>
            <p className="text-xs text-stone-500 font-medium">
              {confirmedReservation.bikeName} · Booking #{confirmedReservation.bookingCode}
            </p>
          </div>

          {/* Reservation Window Box */}
          <div className="bg-stone-50 border border-stone-200/80 rounded-2xl p-4 text-center space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 block">
              Reservation Window
            </span>
            <div className="text-lg sm:text-xl font-bold text-stone-900 flex items-center justify-center gap-2">
              <Clock className="w-5 h-5 text-emerald-600" />
              <span>{confirmedReservation.formattedWindow}</span>
            </div>
            <p className="text-[11px] text-stone-500">
              {confirmedReservation.rentalType === 'daily'
                ? 'Your bike is secured for the entire day. Arrive at the station whenever ready.'
                : `Please arrive at the rental station within ${confirmedReservation.holdWindowMinutes || 25} minutes.`}
            </p>
          </div>

          {/* YOUR RESERVATION PIN (Extremely Prominent) */}
          <div className="bg-linear-to-b from-stone-900 to-stone-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl space-y-3 relative overflow-hidden">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-widest text-emerald-400">
              <Key className="w-4 h-4" />
              <span>YOUR RESERVATION PIN</span>
            </div>

            <div className="py-2">
              <div className="text-5xl sm:text-6xl font-mono font-black tracking-widest text-white select-all">
                {confirmedReservation.reservationPin}
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyPin}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-emerald-200 transition-colors cursor-pointer"
              >
                {copiedPin ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPin ? 'PIN Copied!' : 'Copy PIN'}</span>
              </button>
            </div>

            <p className="text-xs text-stone-300 font-medium max-w-sm mx-auto pt-2">
              Present this PIN to the station staff when you arrive.
            </p>

            <p className="text-[11px] text-stone-400">
              Your PIN has been saved for this reservation.
            </p>
          </div>

          {/* Offline Accessibility Guarantee */}
          <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 text-left flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
              <WifiOff className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-xs font-bold text-emerald-950">
                Your reservation PIN is ready &amp; saved offline
              </h4>
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                You can access this PIN from your reservation even if you temporarily lose internet access. Your PIN has been saved on this device.
              </p>
            </div>
          </div>

          {/* Action Navigation Buttons */}
          <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
            <button
              type="button"
              onClick={() => router.push(`/portal/${slug}/hold/${confirmedReservation.bookingId}`)}
              className="w-full sm:flex-1 py-3.5 px-5 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-2xl text-xs font-bold shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>View Station Pass</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => router.push(`/portal/${slug}`)}
              className="w-full sm:w-auto py-3.5 px-5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-2xl text-xs font-bold transition-colors cursor-pointer"
            >
              Back to Fleet
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-24 text-center space-y-3">
        <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs text-stone-500 font-mono">Preparing reservation details...</p>
      </div>
    );
  }

  if (error || !bike) {
    return (
      <div className="max-w-md mx-auto py-12 text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-stone-900">Unable to Reserve</h2>
        <p className="text-xs text-stone-500">{error || 'Bike not found'}</p>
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
    <div className="max-w-2xl mx-auto space-y-6 pb-16">
      {/* Back Navigation */}
      <Link
        href={`/portal/${slug}/bikes/${bike.id}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-900 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to {bike.name}</span>
      </Link>

      {/* Short Clear Instruction (Section 11: Removed bulky disclaimers) */}
      <div className="bg-white border border-stone-200 rounded-3xl p-5 md:p-6 shadow-xs space-y-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <h1 className="text-lg font-bold font-heading text-stone-900">
            Confirm Your Bike Reservation
          </h1>
        </div>
        <p className="text-xs text-stone-600 leading-relaxed">
          Select your rental type, provide your contact details, and confirm your reservation.
        </p>
      </div>

      <form onSubmit={handleConfirmReservation} className="space-y-6">
        {/* Step 1: Rental Type (Section 12: Hourly vs Full Day) */}
        <div className="bg-white border border-stone-200 rounded-3xl p-5 md:p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-stone-800">
            1. Select Rental Type
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Hourly Option */}
            <button
              type="button"
              onClick={() => setRentalType('hourly')}
              className={`p-4 rounded-2xl border text-left cursor-pointer transition-all ${
                rentalType === 'hourly'
                  ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-600 shadow-xs'
                  : 'border-stone-200 hover:border-stone-300 bg-white'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-stone-900">Hourly Rental</span>
                <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  KES {bike.hourlyRate}/hr
                </span>
              </div>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                First hour KES 50, then KES 1/minute. Includes a 25-minute station arrival hold.
              </p>
            </button>

            {/* Full Day Option */}
            <button
              type="button"
              onClick={() => setRentalType('daily')}
              className={`p-4 rounded-2xl border text-left cursor-pointer transition-all ${
                rentalType === 'daily'
                  ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-600 shadow-xs'
                  : 'border-stone-200 hover:border-stone-300 bg-white'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-stone-900">Full Day Pass</span>
                <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  KES {bike.dailyRate} Flat
                </span>
              </div>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                Reserved for you for the entire day. No hourly arrival expiration applied.
              </p>
            </button>
          </div>

          {rentalType === 'daily' && (
            <div className="mt-3 p-4 bg-indigo-50 border border-indigo-200 rounded-2xl space-y-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-700" />
                <h3 className="text-xs font-bold text-indigo-900">Choose Your Riding Day</h3>
              </div>
              <p className="text-[11px] text-indigo-700">Book now, ride later. Your bike is locked for your chosen date.</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {getAvailableDates().map((date) => (
                  <button
                    key={date.value}
                    type="button"
                    onClick={() => {
                      setScheduledDate(date.value);
                      setIsAdvanceBooking(!date.isToday);
                    }}
                    className={`p-2.5 rounded-xl border text-center cursor-pointer transition-all ${
                      scheduledDate === date.value || (date.isToday && !scheduledDate)
                        ? 'border-indigo-600 bg-indigo-600 text-white font-bold'
                        : 'border-indigo-200 bg-white text-stone-700 hover:border-indigo-400'
                    }`}
                  >
                    <p className="text-xs font-bold">{date.label}</p>
                    {date.isToday && <p className="text-[10px] opacity-70">Immediate</p>}
                    {!date.isToday && <p className="text-[10px] opacity-70">{date.value.slice(5).replace('-', '/')}</p>}
                  </button>
                ))}
              </div>
              {isAdvanceBooking && (
                <div className="flex items-start gap-2 p-3 bg-white rounded-xl border border-indigo-100">
                  <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-indigo-800">
                    <strong>Advance booking:</strong> This bike will be reserved exclusively for you on {new Date(scheduledDate + 'T00:00:00').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long' })}. You can cancel up to 2 hours before.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 2: Rider Identification & Autofill (Section 13) */}
        <div className="bg-white border border-stone-200 rounded-3xl p-5 md:p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-stone-800">
              2. Rider Information
            </h2>
            {selectedRecognizedCustomer && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">
                <Check className="w-3 h-3" />
                Returning Rider Recognized
              </span>
            )}
          </div>

          {/* Returning Customer Autofill Suggestions */}
          {suggestions.length > 0 && !selectedRecognizedCustomer && (
            <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2 animate-in fade-in">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                <span>Existing Customer Found:</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((cust) => (
                  <button
                    key={cust.id}
                    type="button"
                    onClick={() => handleSelectCustomer(cust)}
                    className="px-3 py-1.5 bg-white border border-emerald-200 text-stone-800 rounded-xl text-xs font-medium hover:bg-emerald-100/50 transition-colors flex items-center gap-2 cursor-pointer shadow-2xs"
                  >
                    <span className="font-bold text-emerald-800">{cust.name}</span>
                    <span className="font-mono text-stone-500 text-[11px]">{cust.maskedPhone}</span>
                    {cust.registrationNumber && (
                      <span className="text-[10px] bg-stone-100 px-1.5 py-0.5 rounded font-mono text-stone-600">
                        {cust.registrationNumber}
                      </span>
                    )}
                    <span className="text-[10px] font-bold text-emerald-700 underline ml-1">
                      Autofill
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Phone Number (M-Pesa / Contact) *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
                <input
                  type="tel"
                  required
                  placeholder="e.g. 0712345678"
                  value={customerPhone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs font-mono text-stone-900 placeholder-stone-400 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                />
              </div>
              <p className="text-[10px] text-stone-400 mt-1">
                Used for your ride pass and receipt verification.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Full Name *
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  placeholder="e.g. Kelvin Mwangi"
                  value={customerName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs text-stone-900 placeholder-stone-400 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Student or Staff Registration Number (Optional)
              </label>
              <div className="relative">
                <Hash className="w-4 h-4 text-stone-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="e.g. SC211-0042/2022"
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs font-mono uppercase text-stone-900 placeholder-stone-400 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Step 3: Reservation Summary (Section 14) */}
        <div className="bg-stone-50 border border-stone-200/90 rounded-3xl p-5 md:p-6 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-stone-700">
            3. Reservation Summary
          </h2>

          <div className="space-y-2 text-xs divide-y divide-stone-200">
            <div className="flex items-center justify-between pb-2">
              <span className="text-stone-500">Selected Bicycle</span>
              <span className="font-bold text-stone-900">{bike.name}</span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-stone-500">Rental Type</span>
              <span className="font-bold text-emerald-800">
                {rentalType === 'daily' ? 'Full Day Pass' : 'Hourly / Per-Minute'}
              </span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-stone-500">Estimated Rate</span>
              <span className="font-bold font-mono text-stone-900">
                {rentalType === 'daily'
                  ? `KES ${bike.dailyRate} Flat`
                  : `KES 50 1st hour, then KES 1/min`}
              </span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-stone-500">Station Hold Policy</span>
              <span className="text-stone-700 font-medium">
                {rentalType === 'daily'
                  ? 'Held for entire day'
                  : '25-minute arrival hold window'}
              </span>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-stone-500">Rider</span>
              <span className="font-semibold text-stone-900">
                {customerName || '—'} {customerPhone ? `(${customerPhone})` : ''}
              </span>
            </div>
          </div>
        </div>

        {submitError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Submit Action */}
        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3.5 rounded-2xl text-white font-bold text-xs shadow-md hover:opacity-95 active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--brand-primary, #087F5B)' }}
        >
          {submitting ? (
            <>
              <Timer className="w-4 h-4 animate-spin" />
              <span>Securing Your Reservation...</span>
            </>
          ) : isAdvanceBooking ? (
            <>
              <span>Schedule for {new Date((scheduledDate || '') + 'T00:00:00').toLocaleDateString('en-KE', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
              <ArrowRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <span>Confirm & Secure Reservation</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
