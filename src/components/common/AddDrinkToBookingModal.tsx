'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { collection, query, where, orderBy, limit, onSnapshot, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { Booking, BookingAttachedDrink } from '@/lib/types';
import { useTenant } from '@/context/TenantContext';
import PostRideDrinksPicker from '@/components/common/PostRideDrinksPicker';
import MpesaPromptCheckoutPanel from '@/components/payments/MpesaPromptCheckoutPanel';
import { 
  X, 
  CupSoda, 
  RefreshCw, 
  Check, 
  Banknote, 
  Smartphone, 
  AlertCircle,
  Search,
  User,
} from 'lucide-react';
import { auth } from '@/lib/firebase/client';
import { sanitizeMpesaReceipt } from '@/lib/mpesa/receipt';

interface AddDrinkToBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  booking?: Booking | null;
  businessId: string;
  onSuccess?: () => void;
}

export default function AddDrinkToBookingModal({
  isOpen,
  onClose,
  booking,
  businessId,
  onSuccess,
}: AddDrinkToBookingModalProps) {
  const { currentBusiness } = useTenant();
  const isMpesaOrg = Boolean(currentBusiness?.mpesaEnabled || currentBusiness?.settings?.modules?.mpesaStkPush);
  const businessSlugForMpesa = currentBusiness?.slug || businessId || 'egerton';

  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(booking || null);
  const [recentBookings, setRecentBookings] = useState<Booking[]>([]);
  const [bookingSearch, setBookingSearch] = useState('');
  const [selectedDrinks, setSelectedDrinks] = useState<BookingAttachedDrink[]>([]);
  const [isPaid, setIsPaid] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mpesa'>('mpesa');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDrinkSaleId, setPendingDrinkSaleId] = useState<string | null>(null);

  // Sync prop booking when it changes
  useEffect(() => {
    setSelectedBooking(booking || null);
  }, [booking]);

  // If no booking was passed, fetch recent bookings so attendant can select one
  useEffect(() => {
    if (!isOpen || booking || !businessId) return;

    const q = query(
      collection(db, 'bookings'),
      where('businessId', '==', businessId),
      orderBy('createdAt', 'desc'),
      limit(40)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Booking[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.bookingStatus === 'ACTIVE' || data.bookingStatus === 'COMPLETED') {
            list.push({ id: docSnap.id, ...data } as Booking);
          }
        });
        setRecentBookings(list);
      },
      (err) => {
        console.error('Error fetching bookings for drink modal:', err);
      }
    );

    return () => unsubscribe();
  }, [isOpen, booking, businessId]);

  const filteredRecentBookings = useMemo(() => {
    const q = bookingSearch.toLowerCase().trim();
    if (!q) return recentBookings;
    return recentBookings.filter((b) => (
      b.bookingCode.toLowerCase().includes(q) ||
      b.customerName.toLowerCase().includes(q) ||
      b.customerPhone.toLowerCase().includes(q) ||
      b.bikeCode.toLowerCase().includes(q)
    ));
  }, [recentBookings, bookingSearch]);

  if (!isOpen) return null;

  const activeBooking = selectedBooking;
  const currentFare = activeBooking
    ? (typeof activeBooking.totalFare === 'number'
        ? activeBooking.totalFare
        : (activeBooking.amountExpected || 0))
    : 0;

  const addedDrinksTotal = selectedDrinks.reduce((sum, d) => sum + d.total, 0);
  const newTotalFare = currentFare + addedDrinksTotal;

  const handleClose = () => {
    if (submitting) return;
    setSelectedDrinks([]);
    setPendingDrinkSaleId(null);
    setError(null);
    if (!booking) setSelectedBooking(null);
    onClose();
  };

  const ensureDrinkPosSaleForMpesa = async (): Promise<{
    ok: boolean;
    posSaleId?: string;
    saleCode?: string;
    error?: string;
  }> => {
    if (pendingDrinkSaleId) {
      return { ok: true, posSaleId: pendingDrinkSaleId };
    }
    if (!activeBooking || selectedDrinks.length === 0) {
      return { ok: false, error: 'Select a booking and at least one refreshment first.' };
    }
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication required to initiate M-Pesa checkout.');
      const res = await fetch('/api/pos/sales', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          customerName: activeBooking.customerName || 'Rider',
          customerPhone: activeBooking.customerPhone || '',
          saleType: 'drink',
          isInternal: false,
          items: selectedDrinks.map((d) => ({
            itemId: d.itemId || '',
            name: d.name,
            category: 'drink',
            quantity: d.quantity,
            unitPrice: d.unitPrice,
            total: d.total,
          })),
          discount: 0,
          paymentMethod: 'mpesa',
          paymentStatus: 'PENDING',
          linkedBookingId: activeBooking.id,
          notes: `Refreshments for booking ${activeBooking.bookingCode}`,
          dateStr: new Date().toISOString().slice(0, 10),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error || 'Failed to prepare drink checkout.' };
      }
      setPendingDrinkSaleId(data.id);
      return { ok: true, posSaleId: data.id, saleCode: data.saleCode };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to prepare drink checkout.' };
    }
  };

  const handleSubmit = async (mpesaReceipt?: string | null) => {
    if (!activeBooking) {
      setError('Please select a booking to attach refreshments to.');
      return;
    }

    if (selectedDrinks.length === 0) {
      setError('Please select at least one drink or snack to add.');
      return;
    }

    // If paid via M-Pesa STK on pendingDrinkSaleId, POST /api/pos/sales + settlement already attached
    // drinks to the booking, decremented inventory, and recorded the payment/receipt once.
    if (pendingDrinkSaleId) {
      setSelectedDrinks([]);
      setPendingDrinkSaleId(null);
      if (!booking) setSelectedBooking(null);
      if (onSuccess) onSuccess();
      onClose();
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/bookings/${activeBooking.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          action: 'add-drinks',
          selectedDrinks,
          paid: isPaid,
          paymentMethod: isMpesaOrg ? 'mpesa' : paymentMethod,
          ...(() => {
            const cleanRef = sanitizeMpesaReceipt(mpesaReceipt, activeBooking.bookingCode);
            return cleanRef ? { paymentReference: cleanRef } : {};
          })(),
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to add refreshments to booking.');
      }

      setSelectedDrinks([]);
      setPendingDrinkSaleId(null);
      if (!booking) setSelectedBooking(null);
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error adding drinks to booking:', err);
      setError(err.message || 'Failed to add refreshments.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div 
        className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm" 
        onClick={handleClose}
      />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] sm:max-h-[85vh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <CupSoda className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900 font-heading">
                Add Refreshments to Booking
              </h3>
              <p className="text-xs text-stone-500 font-mono mt-0.5">
                {activeBooking
                  ? `${activeBooking.bookingCode} • ${activeBooking.customerName} (${activeBooking.bikeCode})`
                  : 'Select a customer rental to attach drinks'}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 custom-scrollbar">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Booking Picker if not passed in prop */}
          {!booking && (
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 space-y-2">
              <div className="flex justify-between items-center">
                <label className="text-xs font-bold text-stone-900 uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#174A3A]" /> Select Rider / Booking *
                </label>
                {activeBooking && (
                  <button
                    type="button"
                    onClick={() => setSelectedBooking(null)}
                    className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Change
                  </button>
                )}
              </div>

              {!activeBooking ? (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search rider name, phone, or bike #..."
                      value={bookingSearch}
                      onChange={(e) => setBookingSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-emerald-600 font-mono"
                    />
                  </div>

                  <div className="max-h-36 overflow-y-auto space-y-1 custom-scrollbar border border-stone-200 rounded-lg bg-white p-1">
                    {filteredRecentBookings.length === 0 ? (
                      <p className="text-center text-xs text-stone-400 py-3">No active or completed bookings found.</p>
                    ) : (
                      filteredRecentBookings.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setSelectedBooking(b)}
                          className="w-full text-left p-2 rounded-md hover:bg-emerald-50 transition-colors flex items-center justify-between border border-transparent hover:border-emerald-200 cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-bold text-stone-900">{b.customerName}</p>
                            <p className="text-[10px] text-stone-500 font-mono">
                              {b.bookingCode} • Bike {b.bikeCode} • {b.customerPhone}
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-700">
                              {b.bookingStatus}
                            </span>
                            <p className="text-[10px] font-mono font-bold text-emerald-800 mt-0.5">
                              KES {(b.totalFare || b.amountExpected || 0).toLocaleString()}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-white p-2.5 rounded-lg border border-emerald-300 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-stone-900">{activeBooking.customerName}</p>
                    <p className="text-[10px] text-stone-500 font-mono">
                      {activeBooking.bookingCode} • Bike {activeBooking.bikeCode} • {activeBooking.customerPhone}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    KES {currentFare.toLocaleString()}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Current Booking Status & Previous Refreshments Banner */}
          {activeBooking && (
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 text-xs space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-stone-600 font-medium">Current Booking Fare:</span>
                <span className="font-mono font-bold text-stone-900">
                  KES {currentFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-stone-600 font-medium">Rental Status:</span>
                <span className="font-mono font-bold text-stone-800 uppercase px-2 py-0.5 rounded bg-stone-200/80 text-[10px]">
                  {activeBooking.bookingStatus} • {activeBooking.paymentStatus}
                </span>
              </div>
              {activeBooking.attachedDrinks && activeBooking.attachedDrinks.length > 0 && (
                <div className="pt-2 border-t border-stone-200/80">
                  <span className="text-stone-500 text-[11px] block mb-1">Previously attached drinks:</span>
                  <div className="flex flex-wrap gap-1">
                    {activeBooking.attachedDrinks.map((d, idx) => (
                      <span 
                        key={idx} 
                        className="inline-flex items-center text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md font-mono"
                      >
                        {d.name} ×{d.quantity}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Refreshment Selector */}
          <PostRideDrinksPicker
            businessId={businessId}
            selectedDrinks={selectedDrinks}
            onChange={setSelectedDrinks}
          />

          {/* Updated Total Breakdown Preview */}
          {activeBooking && (
            <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between text-stone-600">
                <span>Existing Fare:</span>
                <span className="font-mono">KES {currentFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between font-semibold text-emerald-800">
                <span>New Refreshments ({selectedDrinks.reduce((sum, d) => sum + d.quantity, 0)} items):</span>
                <span className="font-mono">+ KES {addedDrinksTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-emerald-950 border-t border-emerald-200 pt-2">
                <span>New Booking Total:</span>
                <span className="font-mono">KES {newTotalFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>
          )}

          {/* Payment Handling Options */}
          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-3 p-3 border border-emerald-200 bg-emerald-50/70 rounded-xl cursor-pointer hover:bg-emerald-100/50 transition-colors">
              <input
                type="checkbox"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
                className="w-4 h-4 text-[#174A3A] bg-white border-stone-300 rounded focus:ring-[#174A3A]"
              />
              <div className="flex-1">
                <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  {isMpesaOrg ? 'Prompt Customer via M-Pesa Now' : 'Payment Received for Drinks Now'} <Check className="w-3.5 h-3.5 text-emerald-600 inline" />
                </p>
                <p className="text-[10px] text-emerald-700">
                  {isPaid 
                    ? (isMpesaOrg ? 'Send an STK Push prompt to the rider for these refreshments now.' : 'Customer is settling the refreshments immediately.')
                    : 'Add to customer tab / unpaid. Balance will be settled at ride checkout.'}
                </p>
              </div>
            </label>

            {isPaid && !isMpesaOrg && (
              <div className="flex items-center gap-2 pl-1">
                <span className="text-xs font-semibold text-stone-600">Payment Method:</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('mpesa')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors border ${
                      paymentMethod === 'mpesa'
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <Smartphone className="w-3 h-3" /> M-Pesa
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors border ${
                      paymentMethod === 'cash'
                        ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <Banknote className="w-3 h-3" /> Cash
                  </button>
                </div>
              </div>
            )}

            {isPaid && isMpesaOrg && activeBooking && selectedDrinks.length > 0 && (
              <MpesaPromptCheckoutPanel
                mode="pos"
                businessSlug={businessSlugForMpesa}
                booking={{
                  id: pendingDrinkSaleId || '',
                  bookingCode: activeBooking.bookingCode,
                  customerName: activeBooking.customerName,
                  customerPhone: activeBooking.customerPhone,
                }}
                totalFare={addedDrinksTotal}
                hideLoyalty={true}
                isSubmittingExternal={submitting}
                onEnsurePosSaleCreated={ensureDrinkPosSaleForMpesa}
                onCompleteWithLoyaltyOnly={() => handleSubmit(null)}
                onPaymentConfirmed={({ mpesaReceiptNumber }) => {
                  setTimeout(() => {
                    handleSubmit(mpesaReceiptNumber || null);
                  }, 2400);
                }}
              />
            )}
          </div>
        </div>

        {/* Footer Actions */}
        {!(isPaid && isMpesaOrg && activeBooking && selectedDrinks.length > 0) && (
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-stone-50 border-t border-stone-100 flex gap-3 shrink-0">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="flex-1 px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs sm:text-sm font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSubmit(null)}
              disabled={submitting || !activeBooking || selectedDrinks.length === 0}
              className="flex-1 px-4 py-2.5 bg-[#174A3A] text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-[#123B30] transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Processing...
                </>
              ) : (
                `Add to Booking (${addedDrinksTotal > 0 ? `KES ${addedDrinksTotal.toLocaleString()}` : 'KES 0'})`
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
