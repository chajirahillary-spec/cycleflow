'use client';

import React, { useRef } from 'react';
import { Booking } from '@/lib/types';
import { 
  X, 
  Printer, 
  CheckCircle2, 
  Bike as BikeIcon, 
  Calendar, 
  Clock, 
  DollarSign, 
  User, 
  Phone, 
  FileText,
  ShieldCheck
} from 'lucide-react';
import { format } from 'date-fns';
import PlatformLogo from '@/components/common/PlatformLogo';
import { getMpesaReceiptUiState } from '@/lib/mpesa/receipt';

interface ReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  booking: Booking | null;
  businessName: string;
  businessPhone?: string;
  businessLocation?: string;
}

export default function ReceiptModal({
  isOpen,
  onClose,
  booking,
  businessName,
  businessPhone,
  businessLocation,
}: ReceiptModalProps) {
  const receiptRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !booking) return null;

  const handlePrint = () => {
    window.print();
  };

  const start = booking.actualStartAt?.toDate ? booking.actualStartAt.toDate() : booking.scheduledStartAt.toDate();
  const end = booking.actualReturnAt?.toDate ? booking.actualReturnAt.toDate() : new Date();
  const durationMin = Math.round(booking.durationMinutes || Math.max(0, (end.getTime() - start.getTime()) / 60000));
  const hrs = Math.floor(durationMin / 60);
  const mins = durationMin % 60;
  const fare = booking.totalFare ?? booking.amountExpected ?? 0;
  const isPaid = booking.paymentStatus === 'PAID';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden bg-stone-900/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[92dvh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
        {/* Header - Screen only */}
        <div className="px-5 py-3.5 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-[#174A3A]" />
            <h3 className="text-sm font-bold text-stone-900 font-heading">Rental Receipt</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Receipt Content Body - Printable */}
        <div className="p-6 overflow-y-auto flex-1 custom-scrollbar bg-white print:p-0">
          <div 
            ref={receiptRef}
            className="border border-stone-200 rounded-xl p-5 bg-[#FCFCFA] font-mono text-stone-800 text-xs space-y-3 shadow-inner print:border-none print:shadow-none print:p-2"
          >
            {/* Business Brand */}
            <div className="text-center border-b border-dashed border-stone-300 pb-3">
              <div className="flex items-center justify-center mb-2">
                <PlatformLogo
                  forcePlatform={true}
                  size="md"
                  className="w-10 h-10 rounded-xl bg-stone-100 border border-stone-200 p-1 flex items-center justify-center overflow-hidden shrink-0 print:border-stone-400 print:bg-white"
                />
              </div>
              <h2 className="text-base font-black text-stone-950 uppercase tracking-wider">{businessName}</h2>
              <p className="text-[10px] text-stone-500 mt-0.5">{businessLocation || 'Campus Bicycle Hub'}</p>
              {businessPhone && <p className="text-[10px] text-stone-500">{businessPhone}</p>}
              <div className="inline-flex items-center gap-1 mt-2 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-bold tracking-wider uppercase">
                <ShieldCheck className="w-3 h-3" />
                <span>Official Trip Voucher</span>
              </div>
            </div>

            {/* Booking Details */}
            <div className="space-y-1.5 py-1 text-[11px]">
              {booking.latestReceiptNumber && (
                <div className="flex justify-between">
                  <span className="text-stone-500">Receipt No:</span>
                  <span className="font-mono font-black text-[#174A3A]">{booking.latestReceiptNumber}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-stone-500">Booking Ref:</span>
                <span className="font-bold text-stone-950">{booking.bookingCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Bicycle:</span>
                <span className="font-bold text-stone-950">{booking.bikeCode} ({booking.bikeName})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Rider:</span>
                <span className="font-bold text-stone-950">{booking.customerName}</span>
              </div>
              {(booking.registrationNumber || booking.customerRegNumber) && (
                <div className="flex justify-between">
                  <span className="text-stone-500">Univ Reg No:</span>
                  <span className="font-bold text-indigo-700">{booking.registrationNumber || booking.customerRegNumber}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-stone-500">Phone:</span>
                <span>{booking.customerPhone}</span>
              </div>
            </div>

            {/* Timestamps */}
            <div className="border-t border-dashed border-stone-300 pt-2 space-y-1 text-[10px]">
              <div className="flex justify-between">
                <span className="text-stone-500">Checkout:</span>
                <span>{format(start, 'dd/MM/yyyy HH:mm')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Check-in:</span>
                <span>{format(end, 'dd/MM/yyyy HH:mm')}</span>
              </div>
              <div className="flex justify-between font-bold text-stone-900">
                <span>Duration:</span>
                <span>{hrs > 0 ? `${hrs}h ${mins}m` : `${mins} mins`}</span>
              </div>
            </div>

            {/* Attached Drinks / Refreshments */}
            {booking.attachedDrinks && booking.attachedDrinks.length > 0 && (
              <div className="border-t border-dashed border-stone-300 pt-2 space-y-1 text-[10px]">
                <div className="flex justify-between font-bold text-stone-700">
                  <span>POST-RIDE REFRESHMENTS:</span>
                  <span>TOTAL</span>
                </div>
                {booking.attachedDrinks.map((drink, idx) => (
                  <div key={idx} className="flex justify-between text-stone-600">
                    <span className="truncate max-w-[170px]">{drink.name} (x{drink.quantity})</span>
                    <span className="font-mono">KES {drink.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Financial Summary */}
            <div className="border-t-2 border-stone-900 pt-2.5 space-y-1.5">
              {booking.attachedDrinks && booking.attachedDrinks.length > 0 && (
                <div className="space-y-1 pb-1 text-[10px] text-stone-600">
                  {booking.baseRentalFare !== undefined && booking.baseRentalFare !== null && (
                    <div className="flex justify-between">
                      <span className="text-stone-500">Bike Rental:</span>
                      <span className="font-mono">KES {booking.baseRentalFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  )}
                  {booking.drinksTotal !== undefined && booking.drinksTotal !== null && (
                    <div className="flex justify-between font-semibold text-emerald-800">
                      <span>Refreshments:</span>
                      <span className="font-mono">+ KES {booking.drinksTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  )}
                  {Boolean(booking.additionalFee) && (
                    <div className="flex justify-between text-amber-800">
                      <span>Extra / Damage:</span>
                      <span className="font-mono">+ KES {(booking.additionalFee || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-between text-xs font-bold text-stone-950 pt-0.5 border-t border-dashed border-stone-200">
                <span>TOTAL FARE:</span>
                <span className="font-mono">KES {fare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between text-[11px] items-center">
                <span className="text-stone-600">Payment Status:</span>
                <span className={`font-black px-2 py-0.5 rounded text-[10px] ${isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                  {isPaid ? 'PAID / SETTLED' : 'UNPAID / PENDING'}
                </span>
              </div>
              {booking.paymentMethod && (
                <div className="flex justify-between text-[10px] text-stone-500">
                  <span>Method:</span>
                  <span className="uppercase">{booking.paymentMethod}</span>
                </div>
              )}
              {(() => {
                const state = getMpesaReceiptUiState(booking);
                if (state.kind === 'genuine') {
                  return (
                    <div className="flex justify-between text-[10px] text-stone-800 font-semibold">
                      <span>M-Pesa Receipt:</span>
                      <span className="font-mono tracking-wider font-bold">{state.receipt}</span>
                    </div>
                  );
                }
                if (isPaid && state.kind === 'pending_callback') {
                  return (
                    <div className="flex justify-between text-[10px] text-amber-700 font-semibold">
                      <span>M-Pesa Receipt:</span>
                      <span className="font-mono italic">Receipt pending</span>
                    </div>
                  );
                }
                if (isPaid && state.kind === 'missing_historical') {
                  return (
                    <div className="flex justify-between text-[10px] text-stone-600 font-semibold">
                      <span>Settlement:</span>
                      <span>Paid via M-Pesa</span>
                    </div>
                  );
                }
                if (state.kind === 'non_mpesa_ref') {
                  return (
                    <div className="flex justify-between text-[10px] text-stone-800 font-semibold">
                      <span>Transaction Ref:</span>
                      <span className="font-mono tracking-wider font-bold">{state.ref}</span>
                    </div>
                  );
                }
                return null;
              })()}
              {Boolean(booking.loyaltyDiscountAmount && booking.loyaltyDiscountAmount > 0) && (
                <div className="flex justify-between text-[10px] text-amber-800 font-semibold">
                  <span>PedalPoints Discount:</span>
                  <span className="font-mono">- KES {booking.loyaltyDiscountAmount?.toLocaleString()}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-dashed border-stone-300 pt-3 text-center text-[9px] text-stone-500 space-y-1">
              <div className="flex items-center justify-center gap-1.5 pb-0.5">
                <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
                <span className="font-bold text-stone-700">Powered by CycleFlow</span>
              </div>
              <p className="font-semibold text-stone-700">Thank you for riding with us!</p>
              <p>Safe cycling • Campus mobility platform</p>
            </div>
          </div>
        </div>

        {/* Footer Actions - Screen only */}
        <div className="px-5 py-3.5 bg-stone-50 border-t border-stone-200 flex gap-3 shrink-0 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 px-4 py-2.5 bg-[#174A3A] text-white rounded-xl text-xs font-bold hover:bg-[#123B30] transition-colors shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Receipt
          </button>
        </div>
      </div>
    </div>
  );
}
