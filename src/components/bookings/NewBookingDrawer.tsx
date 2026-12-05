'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  Bike as BikeIcon,
  CheckCircle2,
  Loader2,
  Phone,
  Search,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { Bike } from '@/lib/types';
import { getFastIdToken } from '@/lib/swrCache';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import { getKenyaDateString, getKenyaTimeString, toKenyaISOString } from '@/lib/kenyaTime';
import TimeSelector, { validateTimeValue } from '@/components/common/TimeSelector';
import { isGroupCheckoutEnabled, resolveGroupCheckoutConfig } from '@/lib/groupCheckout';
import CustomerAllocationCard from '@/components/bookings/CustomerAllocationCard';

const GroupCheckoutForm = dynamic(() => import('@/components/bookings/GroupCheckoutForm'), {
  ssr: false,
});

interface NewBookingDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional pre-selected bike ID (e.g., from Fleet Rotation Tip). */
  initialBikeId?: string;
  /** Optional callback after booking or group checkout succeeds. */
  onSuccess?: (info: { type: 'single' | 'group'; code: string }) => void;
}

export default function NewBookingDrawer({
  isOpen,
  onClose,
  initialBikeId = '',
  onSuccess,
}: NewBookingDrawerProps) {
  const { user } = useAuth();
  const { currentBusiness, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const { bikes, applyOptimisticBikePatch } = useOperationalData();

  const businessId = currentBusiness?.id || '';
  const tz = currentBusiness?.timezone;
  const hourlyRate = currentBusiness?.settings?.pricing?.hourlyRate || 50;
  const groupEnabled = isGroupCheckoutEnabled(currentBusiness) && hasPerm('GROUP_CHECKOUT_DISPATCH');
  const groupConfig = useMemo(() => resolveGroupCheckoutConfig(currentBusiness), [currentBusiness]);

  const [mode, setMode] = useState<'single' | 'group'>('single');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [selectedBikeId, setSelectedBikeId] = useState(initialBikeId);
  const [rentalType, setRentalType] = useState<'hourly' | 'daily'>('hourly');
  const [startTime, setStartTime] = useState(() => getKenyaTimeString(new Date(), tz));
  const [hasExpectedReturn, setHasExpectedReturn] = useState(false);
  const [expectedReturnTime, setExpectedReturnTime] = useState('');
  const [notes, setNotes] = useState('');

  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [recognizedCustomer, setRecognizedCustomer] = useState<{
    name: string;
    loyaltyPoints?: number;
    totalRentals?: number;
  } | null>(null);
  const lastLookedUpRef = useRef('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allocationOverrideReason, setAllocationOverrideReason] = useState('');

  const availableBikes = useMemo(
    () =>
      bikes.filter(
        (b: Bike) => String(b.status || '').toUpperCase() === 'AVAILABLE'
      ),
    [bikes]
  );

  // Sync defaults whenever drawer opens
  useEffect(() => {
    if (isOpen) {
      setMode('single');
      setError(null);
      setStartTime(getKenyaTimeString(new Date(), tz));
      setHasExpectedReturn(false);
      setExpectedReturnTime('');
      setSelectedBikeId(initialBikeId || availableBikes[0]?.id || '');
    }
  }, [isOpen, initialBikeId, tz]);

  // Returning customer phone auto-lookup
  useEffect(() => {
    if (!isOpen || !businessId) return;
    const norm = normalizeKenyanPhone(customerPhone);
    if (!norm.isValid) {
      setRecognizedCustomer(null);
      lastLookedUpRef.current = '';
      return;
    }
    if (lastLookedUpRef.current === norm.local) return;

    const controller = new AbortController();
    setSearchingCustomer(true);
    (async () => {
      try {
        const token = user ? await getFastIdToken(user).catch(() => null) : null;
        const headers: Record<string, string> = { 'x-business-id': businessId };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(
          `/api/customers/lookup?${new URLSearchParams({
            businessId,
            phone: norm.local,
          }).toString()}`,
          { headers, signal: controller.signal }
        );
        if (!res.ok) return;
        const data = await res.json();
        lastLookedUpRef.current = norm.local;
        if (data?.found && data.customer) {
          setRecognizedCustomer({
            name: data.customer.name,
            loyaltyPoints: data.customer.loyaltyPoints,
            totalRentals: data.customer.totalRentals,
          });
          if (!customerName.trim() && data.customer.name) setCustomerName(data.customer.name);
          if (!customerEmail.trim() && data.customer.email) setCustomerEmail(data.customer.email);
          if (!registrationNumber.trim() && data.customer.registrationNumber) {
            setRegistrationNumber(data.customer.registrationNumber);
          }
        } else {
          setRecognizedCustomer(null);
        }
      } catch {
        // Ignore abort/network errors during typing
      } finally {
        setSearchingCustomer(false);
      }
    })();

    return () => controller.abort();
  }, [customerPhone, businessId, isOpen, user, customerName, customerEmail, registrationNumber]);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setCustomerPhone('');
    setCustomerName('');
    setCustomerEmail('');
    setRegistrationNumber('');
    setNotes('');
    setRecognizedCustomer(null);
    setError(null);
    onClose();
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!customerName.trim() || !customerPhone.trim() || !selectedBikeId || !startTime) {
      setError('Please fill in customer name, phone, bike, and start time.');
      return;
    }
    if (!user) {
      setError('Authentication required. Please sign in again.');
      return;
    }

    const startErr = validateTimeValue(startTime, { timezone: tz });
    if (startErr) {
      setError(startErr);
      return;
    }

    if (hasExpectedReturn && expectedReturnTime) {
      const expErr = validateTimeValue(expectedReturnTime, {
        kind: 'return',
        min: startTime,
        timezone: tz,
        allowFuture: true,
      });
      if (expErr) {
        setError(expErr);
        return;
      }
    }

    setSubmitting(true);
    const rollbackBike = applyOptimisticBikePatch(selectedBikeId, { status: 'RENTED' });

    try {
      const token = await getFastIdToken(user);
      const today = getKenyaDateString(new Date(), tz);
      const scheduledStartAt = toKenyaISOString(today, startTime, tz);
      const expectedReturnAt =
        hasExpectedReturn && expectedReturnTime
          ? toKenyaISOString(today, expectedReturnTime, tz)
          : undefined;
      const parsedPhone = normalizeKenyanPhone(customerPhone);
      const normalizedPhone = parsedPhone.isValid ? parsedPhone.local : customerPhone.trim();

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: normalizedPhone,
          customerEmail: customerEmail.trim() || null,
          registrationNumber: registrationNumber.trim() || null,
          customerRegNumber: registrationNumber.trim() || null,
          bikeId: selectedBikeId,
          scheduledStartAt,
          expectedReturnAt,
          rentalType,
          allocationOverrideReason: allocationOverrideReason.trim() || undefined,
          notes: notes.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create booking.');
      }

      showSuccess(`Booking ${data.bookingCode || ''} created and bike dispatched!`);
      onSuccess?.({ type: 'single', code: data.bookingCode || '' });
      resetAndClose();
    } catch (err: any) {
      rollbackBike();
      setError(err.message || 'Could not dispatch booking.');
      showError(err.message || 'Could not dispatch booking.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-stone-200 flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-[#FDFBF7] shrink-0">
          <div>
            <h2 className="text-base font-bold text-stone-900">Quick Booking Dispatch</h2>
            <p className="text-xs text-stone-500">
              Dispatch a single ride or multi-bike group right from the dashboard.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-2 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single / Group Switcher */}
        {groupEnabled && (
          <div className="px-6 pt-4 pb-2 border-b border-stone-100 bg-white shrink-0">
            <div className="grid grid-cols-2 gap-2 p-1 bg-stone-100 rounded-xl">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${
                  mode === 'single'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                Single Booking
              </button>
              <button
                type="button"
                onClick={() => setMode('group')}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${
                  mode === 'group'
                    ? 'bg-white text-emerald-900 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Group Check-Out ({availableBikes.length} ready)
              </button>
            </div>
          </div>
        )}

        {/* Drawer Body */}
        {mode === 'group' && groupEnabled ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <GroupCheckoutForm
              businessId={businessId}
              bikes={availableBikes}
              config={groupConfig}
              onSuccess={(info) => {
                showSuccess(`Group ${info.groupCode} dispatched (${info.bikeCount} bikes)!`);
                onSuccess?.({ type: 'group', code: info.groupCode });
                resetAndClose();
              }}
              onCancel={resetAndClose}
            />
          </div>
        ) : (
          <form onSubmit={handleSingleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Customer Phone & Auto Lookup */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Customer Phone *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="0712 345 678"
                    className="w-full pl-9 pr-9 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm font-mono outline-none focus:border-[#174A3A] focus:bg-white"
                  />
                  {searchingCustomer && (
                    <Loader2 className="w-4 h-4 text-emerald-700 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                {recognizedCustomer && (
                  <p className="mt-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Returning rider: {recognizedCustomer.name} ({recognizedCustomer.totalRentals || 0} rides ·{' '}
                    {recognizedCustomer.loyaltyPoints || 0} pts)
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Customer full name"
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm outline-none focus:border-[#174A3A] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    ID / Student Reg # (Optional)
                  </label>
                  <input
                    type="text"
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="Optional ID or Reg No."
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm font-mono outline-none focus:border-[#174A3A] focus:bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Bike Selector */}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Select Available Bike ({availableBikes.length} ready) *
              </label>
              <div className="relative">
                <BikeIcon className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <select
                  required
                  value={selectedBikeId}
                  onChange={(e) => setSelectedBikeId(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm font-medium outline-none focus:border-[#174A3A] focus:bg-white"
                >
                  <option value="">-- Choose a bike --</option>
                  {availableBikes.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bikeCode} — {b.name} (KES {b.hourlyRate || hourlyRate}/hr)
                    </option>
                  ))}
                </select>
              </div>
              {availableBikes.length === 0 && (
                <p className="mt-1 text-xs text-amber-700 font-semibold">
                  No bikes are currently AVAILABLE in the fleet.
                </p>
              )}
            </div>

            <CustomerAllocationCard
              businessId={businessId}
              customerPhone={customerPhone}
              bikeIds={selectedBikeId ? [selectedBikeId] : []}
              overrideReason={allocationOverrideReason}
              onOverrideReasonChange={setAllocationOverrideReason}
              onSelectRecommendedBike={(bId) => setSelectedBikeId(bId)}
            />

            {/* Pricing Tier */}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Rental Rate *</label>
              <div className="grid grid-cols-2 gap-2.5">
                {(['hourly', 'daily'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setRentalType(t)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      rentalType === t
                        ? 'border-[#174A3A] bg-emerald-50 ring-1 ring-[#174A3A]/20'
                        : 'border-stone-200 bg-white hover:border-stone-300'
                    }`}
                  >
                    <p className="text-xs font-bold text-stone-900">
                      {t === 'hourly' ? 'Hourly / Per-Minute' : 'Daily Flat Rate'}
                    </p>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      {t === 'hourly' ? `KES ${hourlyRate} 1hr · +KES 1/min` : 'KES 300 flat day'}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Start Time */}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Start Time *</label>
              <TimeSelector
                kind="start"
                value={startTime}
                onChange={setStartTime}
                timezone={tz}
                canAdjust={hasPerm('UPDATE_BOOKING')}
                showPresets={false}
              />
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Notes (Optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any remarks or special requests..."
                className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm outline-none focus:border-[#174A3A] focus:bg-white"
              />
            </div>

            {/* Actions */}
            <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-stone-200">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !selectedBikeId || availableBikes.length === 0}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-50 shadow-xs"
              >
                <Search className="w-3.5 h-3.5 hidden" />
                {submitting ? 'Dispatching...' : 'Dispatch Ride Now'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
