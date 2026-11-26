'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Banknote, Bike as BikeIcon, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { Booking } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { calculateFare } from '@/lib/pricing';
import { getKenyaTimeString, getKenyaDateString, formatKenyaDateTime, formatKenyaTime, toKenyaISOString } from '@/lib/kenyaTime';
import TimeSelector, { getSameDayMinTime, validateTimeValue } from '@/components/common/TimeSelector';
import { getFastIdToken } from '@/lib/swrCache';
import { MPESA_RECEIPT_REGEX, normalizeMpesaReceipt } from '@/lib/mpesa/receipt';

interface SingleGroupBikeReturnModalProps {
  booking: Booking | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function SingleGroupBikeReturnModal({
  booking,
  isOpen,
  onClose,
  onSuccess,
}: SingleGroupBikeReturnModalProps) {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const canReturnGroupBike = hasPerm('GROUP_CHECKOUT_RETURN');

  const [returnTime, setReturnTime] = useState(() => getKenyaTimeString());
  const [condition, setCondition] = useState('Good condition');
  const [damageFee, setDamageFee] = useState('0');
  const [notes, setNotes] = useState('');
  const [isPaid, setIsPaid] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mpesa'>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReturnTime(getKenyaTimeString());
      setCondition('Good condition');
      setDamageFee('0');
      setNotes('');
      setIsPaid(true);
      setPaymentMethod('cash');
      setPaymentRef('');
    }
  }, [isOpen, booking]);

  const startDate = useMemo(() => {
    if (!booking) return new Date();
    const ts: any = booking.actualStartAt || booking.scheduledStartAt;
    if (!ts) return new Date();
    if (typeof ts.toDate === 'function') return ts.toDate();
    if (typeof ts.toMillis === 'function') return new Date(ts.toMillis());
    return new Date(ts);
  }, [booking]);

  const minReturnTime = useMemo(() => getSameDayMinTime(startDate), [startDate]);

  // Compute live duration and fare based on returnTime
  const fareCalculation = useMemo(() => {
    if (!booking) return { durationMinutes: 0, totalFare: 0, billableHours: 0 };
    try {
      const returnIso = toKenyaISOString(getKenyaDateString(), returnTime);
      const returnDateObj = new Date(returnIso);
      const isDaily = booking.rentalType === 'daily';
      return calculateFare(startDate, returnDateObj, isDaily);
    } catch {
      return { durationMinutes: 0, totalFare: 0, billableHours: 0 };
    }
  }, [booking, startDate, returnTime]);

  const totalPayable = useMemo(() => {
    const base = fareCalculation.totalFare || 0;
    const damage = Math.max(0, Number(damageFee) || 0);
    return Number((base + damage).toFixed(2));
  }, [fareCalculation, damageFee]);

  if (!isOpen || !booking) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;
    if (!canReturnGroupBike) {
      showError('Your account does not have permission to check in Group Check-Out bikes.');
      return;
    }

    const timeErr = validateTimeValue(returnTime, { min: minReturnTime });
    if (timeErr) {
      showError(timeErr);
      return;
    }

    let cleanPaymentRef: string | undefined = undefined;
    if (isPaid && paymentMethod === 'mpesa') {
      const normalized = normalizeMpesaReceipt(paymentRef);
      if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
        showError('Enter the exact 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1).');
        return;
      }
      cleanPaymentRef = normalized;
    }

    setSubmitting(true);
    try {
      const token = await getFastIdToken(user);
      const actualReturnAt = toKenyaISOString(getKenyaDateString(), returnTime);

      const res = await fetch(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': booking.businessId || currentBusiness?.id || '',
        },
        body: JSON.stringify({
          action: 'return-bike',
          actualReturnAt,
          returnCondition: condition,
          returnNotes: notes,
          damageFee: Number(damageFee) || 0,
          paid: isPaid,
          paymentMethod: isPaid ? paymentMethod : undefined,
          paymentReference: cleanPaymentRef,
          leaderPresentConfirmed: true,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to complete bike return.');
      }

      showSuccess(`Bike ${booking.bikeCode} returned successfully and is now AVAILABLE in fleet!`);
      onSuccess();
      onClose();
    } catch (err: any) {
      showError(err.message || 'Error returning bike.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 bg-stone-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-[#174A3A] border border-emerald-100">
              <BikeIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-stone-900 font-heading">
                Return Group Bike: <span className="font-mono text-[#174A3A]">{booking.bikeCode}</span>
              </h3>
              <p className="text-[11px] text-stone-500">
                {booking.bikeName} • Group {booking.groupCheckoutCode || 'Ride'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Group Leader Reference Banner */}
          <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 text-xs text-indigo-900 flex items-center justify-between">
            <div>
              <span className="font-bold text-[11px] uppercase tracking-wider text-indigo-700 block">
                Responsible Group Leader
              </span>
              <span className="font-bold">{booking.groupLeaderName || booking.customerName}</span>
              <span className="font-mono text-indigo-600 text-[11px] ml-1.5">({booking.customerPhone})</span>
            </div>
            <span className="text-[10px] font-mono font-bold bg-white px-2 py-0.5 rounded border border-indigo-200 text-indigo-800">
              {booking.groupCheckoutCode}
            </span>
          </div>

          {/* Ride Duration & Timestamps */}
          <div className="grid grid-cols-2 gap-3 text-xs p-3 rounded-xl bg-stone-50 border border-stone-200">
            <div>
              <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">Started At</span>
              <span className="font-mono font-semibold text-stone-800">{formatKenyaTime(startDate)}</span>
              <span className="text-[10px] text-stone-500 block">{formatKenyaDateTime(startDate).split(',')[0]}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">Duration</span>
              <span className="font-mono font-bold text-[#174A3A] text-sm">
                {Math.floor(fareCalculation.durationMinutes / 60)}h {fareCalculation.durationMinutes % 60}m
              </span>
              <span className="text-[10px] text-stone-500 block">{fareCalculation.billableHours} billable hr(s)</span>
            </div>
          </div>

          {/* Return Time Input with Simplified Stepper + Dropdown */}
          <div>
            <label className="block text-xs font-bold text-stone-700 mb-1">Return Time</label>
            <TimeSelector
              kind="return"
              value={returnTime}
              onChange={setReturnTime}
              min={minReturnTime}
            />
          </div>

          {/* Condition & Damage Fee */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">Return Condition</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className="w-full h-9 px-3 bg-stone-50 border border-stone-200 rounded-lg text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A]"
              >
                <option value="Good condition">Good condition</option>
                <option value="Minor scratches">Minor scratches (No fee)</option>
                <option value="Chain / Gear issue">Chain / Gear issue</option>
                <option value="Flat tire">Flat tire</option>
                <option value="Damaged - Repair required">Damaged - Repair required</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">Damage Fee (KES)</label>
              <input
                type="number"
                min="0"
                step="10"
                value={damageFee}
                onChange={(e) => setDamageFee(e.target.value)}
                className="w-full h-9 px-3 bg-stone-50 border border-stone-200 rounded-lg text-xs font-mono text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A]"
                placeholder="0"
              />
            </div>
          </div>

          {/* Payment Confirmation Section */}
          <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/60 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-stone-800 block">Rental Fare Due</span>
                <span className="text-[10px] text-stone-500">
                  Base KES {fareCalculation.totalFare} + Damage KES {Number(damageFee) || 0}
                </span>
              </div>
              <span className="font-mono text-lg font-bold text-[#174A3A]">
                {formatCurrency ? formatCurrency(totalPayable) : `KES ${totalPayable}`}
              </span>
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
                className="w-4 h-4 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer"
              />
              <span className="text-xs font-bold text-stone-800">
                Confirm payment received for this bicycle
              </span>
            </label>

            {isPaid && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[10px] font-bold text-stone-500 uppercase mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                    className="w-full h-8 px-2.5 bg-white border border-stone-300 rounded-lg text-xs font-semibold text-stone-800"
                  >
                    <option value="cash">Cash Payment</option>
                    <option value="mpesa">M-Pesa</option>
                  </select>
                </div>
                {paymentMethod === 'mpesa' && (
                  <div>
                    <label className="block text-[10px] font-bold text-stone-500 uppercase mb-1">M-Pesa Receipt Code</label>
                    <input
                      type="text"
                      required
                      maxLength={10}
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                      placeholder="10-char SMS code e.g. UA28K7XYZ1"
                      className="w-full h-8 px-2.5 bg-white border border-stone-300 rounded-lg text-xs font-mono font-bold uppercase text-stone-800"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Fleet Availability Notice */}
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Confirming this return will immediately update bike <strong>{booking.bikeCode}</strong> to{' '}
              <strong>AVAILABLE</strong> in the fleet for immediate re-rental.
            </span>
          </div>

          {/* Action Buttons */}
          {!canReturnGroupBike && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Your account does not have permission to check in Group Check-Out bikes.
            </p>
          )}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !canReturnGroupBike}
              className="px-5 py-2.5 rounded-xl bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {submitting ? 'Returning & Freeing Bike...' : 'Confirm Return & Make Available'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
