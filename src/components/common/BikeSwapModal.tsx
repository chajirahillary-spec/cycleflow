'use client';

import { useState, useEffect, useMemo } from 'react';
import { Booking, Bike } from '@/lib/types';
import { calculateFare } from '@/lib/pricing';
import { auth } from '@/lib/firebase/client';
import { useToast } from '@/context/ToastContext';
import { getKenyaDateString } from '@/lib/kenyaTime';
import { 
  X, 
  RefreshCw, 
  Check, 
  AlertTriangle, 
  Bike as BikeIcon, 
  ShieldAlert,
  Search,
} from 'lucide-react';

interface BikeSwapModalProps {
  isOpen: boolean;
  onClose: () => void;
  booking: Booking | null;
  availableBikes: Bike[];
  businessId: string;
  onSwapSuccess?: (result: any) => void;
}

export default function BikeSwapModal({
  isOpen,
  onClose,
  booking,
  availableBikes,
  businessId,
  onSwapSuccess,
}: BikeSwapModalProps) {
  const { showSuccess, showError } = useToast();
  const [nowTime, setNowTime] = useState(() => Date.now());

  // Form states
  const [selectedReplacementBikeId, setSelectedReplacementBikeId] = useState<string>('');
  const [bikeSearchQuery, setBikeSearchQuery] = useState<string>('');
  const [bikeIsOkay, setBikeIsOkay] = useState<boolean>(false);
  const [defectReason, setDefectReason] = useState<string>('');
  const [swapNotes, setSwapNotes] = useState<string>('');
  const [swapPaid, setSwapPaid] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Live timer tick (10s interval so bike list does not re-render every second)
  useEffect(() => {
    if (!isOpen) return;
    setNowTime(Date.now());
    const timer = setInterval(() => setNowTime(Date.now()), 10000);
    return () => clearInterval(timer);
  }, [isOpen]);

  // Reset form when modal opens with a new booking
  useEffect(() => {
    if (isOpen && booking) {
      setSelectedReplacementBikeId('');
      setBikeSearchQuery('');
      setBikeIsOkay(false);
      setDefectReason('');
      setSwapNotes('');
      setSwapPaid(true);
      setSubmitting(false);
    }
  }, [isOpen, booking]);

  const todayStr = getKenyaDateString();

  // Strict availability filter: strictly AVAILABLE, not currently booked bike, and not reserved for today
  const eligibleReplacementBikes = useMemo(() => {
    if (!booking) return [];
    return availableBikes.filter((b) => {
      if (b.id === booking.bikeId) return false;
      if (b.status !== 'AVAILABLE') return false;
      if (Array.isArray(b.scheduledDates) && b.scheduledDates.includes(todayStr)) return false;
      return true;
    });
  }, [availableBikes, booking?.bikeId, todayStr]);

  const filteredReplacementBikes = useMemo(() => {
    if (!bikeSearchQuery.trim()) return eligibleReplacementBikes;
    const q = bikeSearchQuery.toLowerCase().trim();
    return eligibleReplacementBikes.filter((b) => (
      (b.bikeCode && b.bikeCode.toLowerCase().includes(q)) ||
      (b.name && b.name.toLowerCase().includes(q)) ||
      (b.brand && b.brand.toLowerCase().includes(q)) ||
      (b.category && b.category.toLowerCase().includes(q))
    ));
  }, [eligibleReplacementBikes, bikeSearchQuery]);

  if (!isOpen || !booking) return null;

  // Restriction: A user cannot cancel or swap a second time after the first swap
  const isAlreadySwapped = Boolean(booking.isSwappedBooking);

  const startMs = booking.actualStartAt?.toDate 
    ? booking.actualStartAt.toDate().getTime() 
    : (booking.scheduledStartAt?.toDate ? booking.scheduledStartAt.toDate().getTime() : nowTime);

  const elapsedSec = Math.max(0, Math.floor((nowTime - startMs) / 1000));
  const elapsedMinsFloat = elapsedSec / 60;
  const roundedMins = Math.round(elapsedMinsFloat);
  const isFreeGracePeriod = roundedMins <= 10;
  const cutMinutes = isFreeGracePeriod ? roundedMins : Math.max(1, Math.round(roundedMins / 2));
  const fullFareCalc = calculateFare(new Date(startMs), new Date(nowTime), booking.rentalType === 'daily');
  const halfFare = isFreeGracePeriod ? 0 : Math.max(1, Math.round(fullFareCalc.totalFare / 2));

  const elapsedHrs = Math.floor(elapsedSec / 3600);
  const elapsedRemainMins = Math.floor((elapsedSec % 3600) / 60);
  const elapsedRemainSecs = elapsedSec % 60;
  const timeDisplay = `${String(elapsedHrs).padStart(2, '0')}:${String(elapsedRemainMins).padStart(2, '0')}:${String(elapsedRemainSecs).padStart(2, '0')}`;

  const handleConfirmSwap = async () => {
    if (isAlreadySwapped) return;
    setSubmitting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          action: 'cancel-swap',
          paid: swapPaid,
          swapNotes,
          bikeIsOkay,
          defectReason: defectReason.trim(),
          replacementBikeId: selectedReplacementBikeId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to process bike swap cancellation.');
      }

      const isFree = data.result?.isFree;
      const fare = data.result?.totalFare || 0;
      const repl = data.result?.replacementBooking;

      if (repl) {
        showSuccess(
          `Ride swapped! Swapped to ${repl.bikeCode} (${repl.bookingCode}). ${
            isFree ? 'Free grace period (KES 0)' : `Charged 50% fare KES ${fare}`
          }.`
        );
      } else {
        if (isFree) {
          showSuccess('Ride cancelled under 10-minute grace window. No charge.');
        } else {
          showSuccess(`Ride cancelled with 50% discount: KES ${fare} for ${data.result?.originalMinutes}m (cut to ${data.result?.cutMinutes}m).`);
        }
      }

      onClose();
      if (onSwapSuccess) {
        onSwapSuccess(data.result);
      }
    } catch (err: any) {
      console.error('Swap execution error:', err);
      showError(err.message || 'Failed to complete bike swap.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div 
        className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm" 
        onClick={() => { if (!submitting) onClose(); }}
      />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[94dvh] sm:max-h-[90vh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200 z-10">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shadow-xs">
              <RefreshCw className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900 font-heading">
                Bike Swap &amp; Early Cancel
              </h3>
              <p className="text-xs text-stone-500 font-mono mt-0.5">
                {booking.bookingCode} • {booking.bikeCode} ({booking.customerName})
              </p>
            </div>
          </div>
          <button
            onClick={() => { if (!submitting) onClose(); }}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 custom-scrollbar">
          {/* Policy Guard: Second swap not allowed */}
          {isAlreadySwapped ? (
            <div className="bg-rose-50 border-2 border-rose-200 rounded-xl p-4 text-xs text-rose-950 space-y-2">
              <div className="flex items-center gap-2 font-bold text-rose-900 text-sm">
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
                <span>Second Swap / Cancellation Restricted</span>
              </div>
              <p className="text-rose-800 text-xs leading-relaxed">
                This ride is already a <strong>replacement ride from previous booking {booking.swappedFromBookingCode || ''}</strong>.
                Under platform rules to prevent bike hoarding and revenue loss, <strong>users cannot swap or cancel a second time</strong>.
              </p>
              <p className="text-stone-500 text-[11px] pt-1 border-t border-rose-200">
                Please complete this rental normally using the standard Return process.
              </p>
            </div>
          ) : (
            <>
              {/* Live Time Badge */}
              <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">Elapsed Ride Time</span>
                  <span className="text-xl font-bold font-mono text-stone-900">{timeDisplay}</span>
                  <span className="text-xs text-stone-500 ml-2 font-mono">({roundedMins} min)</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">Pricing Rule</span>
                  <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold ${
                    isFreeGracePeriod ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}>
                    {isFreeGracePeriod ? '≤ 10m Free Window' : '> 10m Half Charge'}
                  </span>
                </div>
              </div>

              {/* Policy Explanation Banner */}
              {isFreeGracePeriod ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-950 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-emerald-900">
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Free Cancellation Window (≤ 10 Minutes)</span>
                  </div>
                  <p className="text-emerald-800 text-[11px] leading-relaxed">
                    Customer returned within 10 minutes ({roundedMins} min elapsed). 
                    <strong> KES 0 will be charged</strong>. Neither the bike's rental counter nor customer stats will be incremented.
                  </p>
                </div>
              ) : (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Time &amp; Pricing Cut in Half (&gt; 10 Minutes)</span>
                  </div>
                  <p className="text-amber-800 text-[11px] leading-relaxed">
                    Customer rode for <strong>{roundedMins} mins</strong>. To prevent lost rental counters and compensate for bike usage, 
                    the recorded initial time is <strong>cut in half to {cutMinutes} mins</strong> and fare is discounted 50%.
                  </p>
                  <div className="bg-white/90 border border-amber-200 rounded-lg p-2.5 space-y-1 font-mono text-[11px]">
                    <div className="flex justify-between text-stone-500">
                      <span>Standard fare ({roundedMins} min):</span>
                      <span>KES {fullFareCalc.totalFare.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-amber-950 text-xs border-t border-amber-200 pt-1">
                      <span>50% Discounted Swap Fare:</span>
                      <span className="text-emerald-800">KES {halfFare.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Station Replacement Bike Picker */}
              <div className="border border-stone-200 rounded-xl p-4 space-y-3 bg-stone-50/50">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                    <BikeIcon className="w-4 h-4 text-emerald-700" />
                    <span>Assign Replacement Bike at Station</span>
                  </label>
                  <span className="text-[10px] font-mono text-stone-500">
                    {eligibleReplacementBikes.length} available
                  </span>
                </div>
                <p className="text-[11px] text-stone-500">
                  Select the bike the customer is taking as replacement. It will be immediately activated for this customer.
                </p>

                {/* Search Bar */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search replacement bike by code, name, category, or brand..."
                    value={bikeSearchQuery}
                    onChange={(e) => setBikeSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700 text-stone-800 placeholder-stone-400"
                  />
                  {bikeSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setBikeSearchQuery('')}
                      className="absolute right-2 top-2 text-stone-400 hover:text-stone-600 text-xs font-bold"
                    >
                      ×
                    </button>
                  )}
                </div>

                {/* Option: Cancel only without replacement */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedReplacementBikeId('')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      !selectedReplacementBikeId
                        ? 'bg-stone-900 text-white shadow-xs'
                        : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-100'
                    }`}
                  >
                    No Replacement (Cancel Ride Only)
                  </button>
                </div>

                {/* Searchable Bike Grid / List */}
                {filteredReplacementBikes.length === 0 ? (
                  <div className="p-4 text-center bg-white border border-stone-200 rounded-xl space-y-1">
                    <p className="text-xs font-bold text-stone-700">No matching bikes found</p>
                    <p className="text-[11px] text-stone-400">
                      {eligibleReplacementBikes.length === 0
                        ? 'All other station bikes are currently rented, reserved, or in maintenance.'
                        : 'Try searching with a different term or clear the filter.'}
                    </p>
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                    {filteredReplacementBikes.map((bike) => {
                      const isSelected = selectedReplacementBikeId === bike.id;
                      return (
                        <button
                          key={bike.id}
                          type="button"
                          onClick={() => setSelectedReplacementBikeId(isSelected ? '' : bike.id)}
                          className={`w-full p-2.5 rounded-xl border text-left cursor-pointer transition-all flex items-center justify-between ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-600/30 shadow-xs'
                              : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50'
                          }`}
                        >
                          <div className="min-w-0 flex-1 pr-2">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-stone-100 text-stone-800 border border-stone-200">
                                {bike.bikeCode}
                              </span>
                              <span className="text-xs font-bold text-stone-900 truncate">{bike.name}</span>
                            </div>
                            <p className="text-[10px] text-stone-500 mt-0.5 truncate">
                              {bike.category} {bike.brand ? `• ${bike.brand}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono font-bold text-emerald-800">
                              KES {bike.hourlyRate}/hr
                            </span>
                            <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              isSelected ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-stone-300 bg-white'
                            }`}>
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedReplacementBikeId && (
                  <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-200 text-emerald-900 text-[11px] flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>
                      Will immediately assign <strong>{eligibleReplacementBikes.find(b => b.id === selectedReplacementBikeId)?.bikeCode}</strong> ({eligibleReplacementBikes.find(b => b.id === selectedReplacementBikeId)?.name}) to {booking.customerName}.
                    </span>
                  </div>
                )}
              </div>

              {/* Defective Status Toggle (Sent to maintenance by default unless bikeIsOkay) */}
              <div className="border border-stone-200 rounded-xl p-4 space-y-2.5 bg-stone-50/50">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-900">
                    Returned Bike Status: {booking.bikeCode}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                    bikeIsOkay ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}>
                    {bikeIsOkay ? 'Will be AVAILABLE' : 'Will be MAINTENANCE'}
                  </span>
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={bikeIsOkay}
                    onChange={(e) => setBikeIsOkay(e.target.checked)}
                    className="mt-0.5 rounded border-stone-300 text-emerald-700 focus:ring-emerald-700 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-bold text-stone-900 block">
                      Bike is okay (Keep as AVAILABLE, do not send to maintenance)
                    </span>
                    <span className="text-[11px] text-stone-500 leading-normal block">
                      {bikeIsOkay
                        ? 'Bike will remain available for other riders.'
                        : 'By default, swapped bikes are routed to maintenance so technicians inspect customer complaints.'}
                    </span>
                  </div>
                </label>

                {!bikeIsOkay && (
                  <div className="pt-1 animate-in fade-in duration-150">
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Customer Defect Complaint / Issue Description *
                    </label>
                    <input
                      type="text"
                      value={defectReason}
                      onChange={(e) => setDefectReason(e.target.value)}
                      placeholder="e.g. Loose chain, gear sticking, brake problem, flat tire..."
                      className="w-full px-3 py-2 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-700"
                    />
                    <p className="text-[10px] text-stone-400 mt-1">
                      ℹ️ An open ticket will be created on the Maintenance page so this bike can be inspected and repaired.
                    </p>
                  </div>
                )}
              </div>

              {/* Payment toggle if >10m */}
              {!isFreeGracePeriod && (
                <label className="flex items-center gap-2 p-3 bg-stone-50 rounded-xl border border-stone-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={swapPaid}
                    onChange={(e) => setSwapPaid(e.target.checked)}
                    className="rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-stone-800">
                    Mark 50% fare (KES {halfFare.toFixed(2)}) as Paid now
                  </span>
                </label>
              )}

              {/* Admin notes */}
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">
                  Swap Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={swapNotes}
                  onChange={(e) => setSwapNotes(e.target.value)}
                  placeholder="Optional notes regarding this swap..."
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
                />
              </div>
            </>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-stone-50 border-t border-stone-100 flex flex-col sm:flex-row gap-2 shrink-0">
          {isAlreadySwapped ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-4 bg-stone-800 text-white rounded-xl text-xs font-bold hover:bg-stone-900 cursor-pointer"
            >
              Close
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmSwap}
                className="flex-1 py-2.5 px-3 bg-[#174A3A] text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-[#123B30] transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
              >
                {submitting ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : selectedReplacementBikeId ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Swap &amp; Assign Replacement Bike</span>
                  </>
                ) : (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel Ride Only (No Replacement)</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="py-2.5 px-4 text-stone-500 hover:text-stone-700 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
