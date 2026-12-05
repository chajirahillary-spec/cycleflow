'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Bike as BikeIcon,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { Booking } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { calculateFare } from '@/lib/pricing';
import {
  formatKenyaDateTime,
  formatKenyaTime,
  getKenyaDateString,
  getKenyaTimeString,
  toKenyaISOString,
} from '@/lib/kenyaTime';
import TimeSelector, { getSameDayMinTime, validateTimeValue } from '@/components/common/TimeSelector';
import { getFastIdToken } from '@/lib/swrCache';
import { MPESA_RECEIPT_REGEX, normalizeMpesaReceipt } from '@/lib/mpesa/receipt';

const ACCESSORY_OPTIONS = ['Helmet', 'Lock', 'Lights', 'Reflective Vest', 'Key'];
const CONDITIONS_BY_STATUS: Record<'RETURNED' | 'DAMAGED' | 'INSPECTION', string[]> = {
  RETURNED: ['Good condition', 'Minor wear'],
  INSPECTION: ['Under inspection', 'Requires maintenance', 'Brake / gear check needed'],
  DAMAGED: ['Damaged - Needs Repair', 'Flat tire', 'Chain / Gear issue', 'Frame / wheel damage'],
};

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
  const tz = currentBusiness?.timezone;

  const [returnTime, setReturnTime] = useState(() => getKenyaTimeString(new Date(), tz));
  const [returnStatus, setReturnStatus] = useState<'RETURNED' | 'DAMAGED' | 'INSPECTION'>('RETURNED');
  const [condition, setCondition] = useState('Good condition');
  const [missingAccessories, setMissingAccessories] = useState<string[]>([]);
  const [damageFee, setDamageFee] = useState('0');
  const [notes, setNotes] = useState('');
  const [isPaid, setIsPaid] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mpesa'>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && booking) {
      setReturnTime(getKenyaTimeString(new Date(), tz));
      setReturnStatus('RETURNED');
      setCondition('Good condition');
      setMissingAccessories([]);
      setDamageFee('0');
      setNotes('');
      setIsPaid(false);
      setPaymentMethod('cash');
      setPaymentRef('');
    }
  }, [isOpen, booking, tz]);

  const startDate = useMemo(() => {
    if (!booking) return new Date();
    const ts: any = booking.actualStartAt || booking.scheduledStartAt;
    if (!ts) return new Date();
    if (typeof ts.toDate === 'function') return ts.toDate();
    if (typeof ts.toMillis === 'function') return new Date(ts.toMillis());
    return new Date(ts);
  }, [booking]);

  const minReturnTime = useMemo(() => getSameDayMinTime(startDate, tz), [startDate, tz]);

  const fareCalculation = useMemo(() => {
    if (!booking) return { durationMinutes: 0, totalFare: 0, billableHours: 0, pricingTier: '' };
    try {
      const returnIso = toKenyaISOString(getKenyaDateString(new Date(), tz), returnTime, tz);
      const returnDateObj = new Date(returnIso);
      const isDaily = booking.rentalType === 'daily';
      return calculateFare(startDate, returnDateObj, isDaily);
    } catch {
      return { durationMinutes: 0, totalFare: 0, billableHours: 0, pricingTier: '' };
    }
  }, [booking, startDate, returnTime, tz]);

  const totalPayable = useMemo(() => {
    const base = fareCalculation.totalFare || 0;
    const damage = Math.max(0, Number(damageFee) || 0);
    return Number((base + damage).toFixed(2));
  }, [fareCalculation, damageFee]);

  if (!isOpen || !booking) return null;

  const toggleAccessory = (item: string) => {
    setMissingAccessories((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;
    if (!canReturnGroupBike) {
      showError('Your account does not have permission to check in Group Check-Out bikes.');
      return;
    }

    const timeErr = validateTimeValue(returnTime, {
      kind: 'return',
      min: minReturnTime,
      timezone: tz,
    });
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
      const actualReturnAt = toKenyaISOString(getKenyaDateString(new Date(), tz), returnTime, tz);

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
          returnStatus,
          returnCondition: condition,
          requiresMaintenance: returnStatus !== 'RETURNED',
          missingAccessories,
          returnNotes: notes.trim(),
          damageFee: Number(damageFee) || 0,
          paid: isPaid,
          paymentMethod: isPaid ? paymentMethod : undefined,
          paymentReference: cleanPaymentRef,
          leaderPresentConfirmed: true,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to return bike');
      }

      showSuccess(
        `Bike ${booking.bikeCode} checked in (${returnStatus === 'RETURNED' ? 'Available' : 'Routed to Maintenance'})!`
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      showError(err.message || 'Could not process return');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <BikeIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900">
                Check In Bike — {booking.bikeCode}
              </h3>
              <p className="text-xs text-stone-500">
                {booking.participantName ? `Rider: ${booking.participantName} · ` : ''}
                Group {booking.groupCheckoutCode || booking.groupLeaderName || ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Ride Info Strip */}
          <div className="grid grid-cols-2 gap-3 p-3.5 bg-stone-50 rounded-xl border border-stone-200 text-xs">
            <div>
              <p className="text-stone-500 font-medium">Checked Out</p>
              <p className="font-mono font-bold text-stone-800 mt-0.5">{formatKenyaDateTime(startDate, tz)}</p>
            </div>
            <div>
              <p className="text-stone-500 font-medium">Computed Duration</p>
              <p className="font-mono font-bold text-emerald-700 mt-0.5">
                {Math.floor(fareCalculation.durationMinutes)} min · {formatCurrency(fareCalculation.totalFare)}
              </p>
            </div>
          </div>

          <TimeSelector
            kind="return"
            label="Bike Check-In Time"
            value={returnTime}
            onChange={setReturnTime}
            min={minReturnTime}
            timezone={tz}
            actualStartAt={startDate}
            canAdjust={hasPerm('UPDATE_BOOKING')}
          />

          {/* Return Status */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-stone-600 mb-2">
              Return Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'RETURNED', label: 'Good / Returned', icon: CheckCircle2, cls: 'emerald' },
                { id: 'INSPECTION', label: 'Inspection', icon: Wrench, cls: 'amber' },
                { id: 'DAMAGED', label: 'Damaged', icon: ShieldAlert, cls: 'red' },
              ] as const).map((opt) => {
                const Icon = opt.icon;
                const active = returnStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setReturnStatus(opt.id);
                      setCondition(CONDITIONS_BY_STATUS[opt.id][0]);
                    }}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                      active
                        ? opt.cls === 'emerald'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : opt.cls === 'amber'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-red-600 text-white border-red-600'
                        : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            {returnStatus !== 'RETURNED' && (
              <p className="mt-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Bike will be set to MAINTENANCE and a maintenance ticket will be created automatically.
              </p>
            )}
          </div>

          {/* Condition + Damage Fee */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">Condition Detail</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm outline-none focus:border-[#174A3A]"
              >
                {CONDITIONS_BY_STATUS[returnStatus].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">Damage / Extra Fee (KES)</label>
              <input
                type="number"
                min="0"
                value={damageFee}
                onChange={(e) => setDamageFee(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm font-mono outline-none focus:border-[#174A3A]"
              />
            </div>
          </div>

          {/* Missing Accessories */}
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">
              Missing Accessories (if any)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ACCESSORY_OPTIONS.map((item) => {
                const selected = missingAccessories.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleAccessory(item)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      selected
                        ? 'bg-red-100 text-red-800 border-red-300'
                        : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    {selected ? `Missing: ${item}` : item}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">Check-In Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional condition observations or incident details..."
              className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm outline-none focus:border-[#174A3A]"
            />
          </div>

          {/* Optional Immediate Settlement */}
          <div className="rounded-xl border border-stone-200 p-3.5 bg-stone-50/70 space-y-3">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-stone-800">Record Payment Now</span>
                <p className="text-[11px] text-stone-500">
                  Leave unchecked if paying via Group Payment Dashboard (STK Push / Split / Later).
                </p>
              </div>
              <input
                type="checkbox"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
                className="rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A]"
              />
            </label>

            {isPaid && (
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-stone-200">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'mpesa')}
                    className="w-full px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-semibold"
                  >
                    <option value="cash">Cash</option>
                    <option value="mpesa">M-Pesa Code</option>
                  </select>
                </div>
                {paymentMethod === 'mpesa' ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">M-Pesa Receipt *</label>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value.toUpperCase())}
                      placeholder="UA28K7XYZ1"
                      className="w-full px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-mono uppercase"
                    />
                  </div>
                ) : (
                  <div className="flex items-end">
                    <div className="w-full px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                      <Banknote className="w-3.5 h-3.5" />
                      Collect {formatCurrency(totalPayable)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-stone-200">
            <div>
              <p className="text-[11px] text-stone-500">Total Bike Fare</p>
              <p className="text-lg font-extrabold font-mono text-stone-900">{formatCurrency(totalPayable)}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !canReturnGroupBike}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {submitting ? 'Checking In...' : `Confirm Check-In (${formatKenyaTime(startDate, tz)})`}
              </button>
            </div>
          </div>

          {!canReturnGroupBike && (
            <p className="text-xs text-red-700 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" />
              Missing GROUP_CHECKOUT_RETURN permission.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
