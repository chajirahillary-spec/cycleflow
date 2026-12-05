'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Booking } from '@/lib/types';
import {
  X,
  Printer,
  ShieldCheck,
  Wallet
} from 'lucide-react';
import { format } from 'date-fns';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import PlatformLogo from '@/components/common/PlatformLogo';
import { extractAllBookingReceiptRefs, getMpesaReceiptUiState } from '@/lib/mpesa/receipt';

interface FetchedReceiptRecord {
  id: string;
  receiptNumber?: string;
  method?: string;
  amount?: number;
  walletAmount?: number;
  cashAmount?: number;
  mpesaAmount?: number;
  loyaltyDiscountAmount?: number;
  mpesaReceiptNumber?: string | null;
}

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
  const [fetchedReceiptsState, setFetchedReceiptsState] = useState<{
    bookingId: string;
    rows: FetchedReceiptRecord[];
  }>({ bookingId: '', rows: [] });

  const receiptIdsKey = Array.isArray(booking?.receiptIds) ? booking.receiptIds.join(',') : '';

  useEffect(() => {
    if (!isOpen || !booking?.id) return;
    const ids = Array.isArray(booking.receiptIds)
      ? Array.from(new Set(booking.receiptIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)))
      : [];
    if (ids.length === 0) return;
    const targetBookingId = booking.id;
    let cancelled = false;
    Promise.all(
      ids.map(async (id) => {
        try {
          const snap = await getDoc(doc(db, 'receipts', id));
          if (!snap.exists()) return null;
          return { id: snap.id, ...(snap.data() as Record<string, unknown>) } as FetchedReceiptRecord;
        } catch {
          return null;
        }
      })
    ).then((rows) => {
      if (!cancelled) {
        setFetchedReceiptsState({
          bookingId: targetBookingId,
          rows: rows.filter((r): r is FetchedReceiptRecord => r !== null),
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, booking?.id, booking?.receiptIds, receiptIdsKey]);

  const combinedReceiptEntries = useMemo(() => {
    if (!booking) return [];
    const fetchedReceipts =
      fetchedReceiptsState.bookingId === booking.id ? fetchedReceiptsState.rows : [];
    const fromBooking = extractAllBookingReceiptRefs(booking);
    const out: Array<{
      key: string;
      methodLabel: string;
      receiptNo: string | null;
      mpesaRef?: string | null;
      amount?: number | null;
      pendingMpesa?: boolean;
    }> = [];
    const seenReceipts = new Set<string>();

    // Prefer rich fetched official receipt docs when available (accurate per-leg amounts + both codes)
    for (const docRec of fetchedReceipts) {
      const rcpNo = typeof docRec.receiptNumber === 'string' && docRec.receiptNumber.trim() ? docRec.receiptNumber.trim() : null;
      const mpesaNo = typeof docRec.mpesaReceiptNumber === 'string' && docRec.mpesaReceiptNumber.trim() ? docRec.mpesaReceiptNumber.trim().toUpperCase() : null;
      if (rcpNo) seenReceipts.add(rcpNo.toUpperCase());
      if (mpesaNo) seenReceipts.add(mpesaNo.toUpperCase());
      const parts: string[] = [];
      if ((docRec.walletAmount ?? 0) > 0) parts.push('Wallet');
      if ((docRec.cashAmount ?? 0) > 0) parts.push('Cash');
      if ((docRec.mpesaAmount ?? 0) > 0) parts.push('M-Pesa');
      if ((docRec.loyaltyDiscountAmount ?? 0) > 0) parts.push('Points');
      const mLabel =
        parts.length > 0
          ? parts.join(' + ')
          : docRec.method === 'wallet'
          ? 'Digital Wallet'
          : docRec.method === 'mpesa'
          ? 'M-Pesa'
          : docRec.method === 'cash'
          ? 'Cash'
          : docRec.method === 'mixed'
          ? 'Split Settlement'
          : String(docRec.method || 'Payment').toUpperCase();
      out.push({
        key: `doc_${docRec.id}`,
        methodLabel: mLabel,
        receiptNo: rcpNo,
        mpesaRef: mpesaNo,
        amount: typeof docRec.amount === 'number' ? docRec.amount : null,
      });
    }

    for (const item of fromBooking.items) {
      if (item.code && seenReceipts.has(item.code.trim().toUpperCase())) continue;
      if (item.secondaryOfficialCode && seenReceipts.has(item.secondaryOfficialCode.trim().toUpperCase())) {
        if (item.kind === 'mpesa' && item.code && !seenReceipts.has(item.code.trim().toUpperCase())) {
          seenReceipts.add(item.code.trim().toUpperCase());
          out.push({
            key: item.key,
            methodLabel: item.methodLabel,
            receiptNo: item.secondaryOfficialCode,
            mpesaRef: item.code,
            amount: item.amount ?? null,
          });
        }
        continue;
      }
      if (item.code) seenReceipts.add(item.code.trim().toUpperCase());
      if (item.secondaryOfficialCode) seenReceipts.add(item.secondaryOfficialCode.trim().toUpperCase());
      out.push({
        key: item.key,
        methodLabel: item.methodLabel,
        receiptNo: item.kind === 'mpesa' ? item.secondaryOfficialCode || null : item.code,
        mpesaRef: item.kind === 'mpesa' ? item.code : null,
        amount: item.amount ?? null,
        pendingMpesa: item.kind === 'pending_mpesa',
      });
    }
    return out;
  }, [booking, fetchedReceiptsState]);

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
  const receiptState = getMpesaReceiptUiState(booking);
  const isSplitPayment =
    booking.paymentMethod === 'mixed' ||
    combinedReceiptEntries.length > 1 ||
    (Array.isArray(booking.receiptIds) && booking.receiptIds.length > 1);
  const isWalletReceipt =
    !isSplitPayment &&
    (receiptState.kind === 'wallet' ||
      booking.paymentMethod === 'wallet' ||
      (typeof booking.latestReceiptNumber === 'string' && booking.latestReceiptNumber.toUpperCase().startsWith('WLT-')));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden bg-stone-900/60 backdrop-blur-sm">
      <div className={`bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[92dvh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border ${isWalletReceipt ? 'border-violet-200' : 'border-stone-200'}`}>
        {/* Header - Screen only */}
        <div className={`px-5 py-3.5 border-b flex items-center justify-between shrink-0 print:hidden ${isWalletReceipt ? 'border-violet-100 bg-violet-50/70' : 'border-stone-100 bg-stone-50'}`}>
          <div className="flex items-center gap-2">
            {isWalletReceipt ? (
              <Wallet className="w-4 h-4 text-violet-700" />
            ) : (
              <Printer className="w-4 h-4 text-[#174A3A]" />
            )}
            <h3 className="text-sm font-bold text-stone-900 font-heading">
              {isSplitPayment
                ? 'Split Payment Receipt'
                : isWalletReceipt
                ? 'Digital Wallet Receipt'
                : 'Rental Receipt'}
            </h3>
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
            className={`border rounded-xl p-5 font-mono text-stone-800 text-xs space-y-3 shadow-inner print:border-none print:shadow-none print:p-2 ${
              isWalletReceipt
                ? 'border-violet-200 bg-violet-50/30'
                : 'border-stone-200 bg-[#FCFCFA]'
            }`}
          >
            {/* Business Brand */}
            <div className={`text-center border-b border-dashed pb-3 ${isWalletReceipt ? 'border-violet-300' : 'border-stone-300'}`}>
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
              <div className={`inline-flex items-center gap-1 mt-2 px-2.5 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase ${
                isWalletReceipt
                  ? 'bg-violet-100 text-violet-800 border border-violet-200'
                  : 'bg-emerald-100 text-emerald-800'
              }`}>
                {isWalletReceipt ? <Wallet className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                <span>{isWalletReceipt ? 'Digital Wallet Voucher' : 'Official Trip Voucher'}</span>
              </div>
            </div>

            {/* Booking Details */}
            <div className="space-y-1.5 py-1 text-[11px]">
              {booking.latestReceiptNumber && (
                <div className="flex justify-between">
                  <span className="text-stone-500">{isWalletReceipt ? 'Wallet Receipt No:' : 'Receipt No:'}</span>
                  <span className={`font-mono font-black ${isWalletReceipt ? 'text-violet-800' : 'text-[#174A3A]'}`}>
                    {booking.latestReceiptNumber}
                  </span>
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
                <span className={`font-black px-2 py-0.5 rounded text-[10px] ${
                  isPaid
                    ? isWalletReceipt
                      ? 'bg-violet-100 text-violet-900 border border-violet-200'
                      : 'bg-emerald-100 text-emerald-800'
                    : 'bg-red-100 text-red-800'
                }`}>
                  {isPaid ? (isWalletReceipt ? 'PAID · DIGITAL WALLET' : 'PAID / SETTLED') : 'UNPAID / PENDING'}
                </span>
              </div>
              {booking.paymentMethod && (
                <div className="flex justify-between text-[10px] text-stone-500">
                  <span>Method:</span>
                  <span className={`uppercase font-bold ${isWalletReceipt ? 'text-violet-800' : ''}`}>
                    {booking.paymentMethod === 'wallet'
                      ? 'Digital Wallet'
                      : booking.paymentMethod === 'mixed'
                      ? 'Split Payment'
                      : booking.paymentMethod}
                  </span>
                </div>
              )}
              {((booking.walletAmountPaid ?? 0) > 0 ||
                (booking.cashCollectedAmount ?? 0) > 0 ||
                (booking.mpesaAmountPaid ?? 0) > 0 ||
                (booking.loyaltyDiscountAmount ?? 0) > 0) && (
                <div className="pt-1.5 mt-1 border-t border-dashed border-stone-200 space-y-1 text-[10px] text-stone-700">
                  <div className="font-bold text-stone-500 uppercase tracking-wider text-[9px]">
                    Payment Breakdown
                  </div>
                  {(booking.walletAmountPaid ?? 0) > 0 && (
                    <div className="flex justify-between text-violet-800">
                      <span>Digital Wallet:</span>
                      <span className="font-mono font-semibold">
                        KES {Number(booking.walletAmountPaid).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                  {(booking.loyaltyDiscountAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-amber-800">
                      <span>
                        Loyalty Points{booking.loyaltyPointsRedeemed ? ` (${booking.loyaltyPointsRedeemed} pts)` : ''}:
                      </span>
                      <span className="font-mono font-semibold">
                        KES {Number(booking.loyaltyDiscountAmount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                  {(booking.cashCollectedAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-stone-700">
                      <span>Cash Paid:</span>
                      <span className="font-mono font-semibold">
                        KES {Number(booking.cashCollectedAmount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                  {(booking.mpesaAmountPaid ?? 0) > 0 && (
                    <div className="flex justify-between text-emerald-800">
                      <span>M-Pesa Paid:</span>
                      <span className="font-mono font-semibold">
                        KES {Number(booking.mpesaAmountPaid).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                </div>
              )}
              {combinedReceiptEntries.length > 1 ? (
                <div className="pt-1.5 mt-1 border-t border-dashed border-stone-200 space-y-1.5 text-[10px]">
                  <div className="font-bold text-stone-500 uppercase tracking-wider text-[9px]">
                    All Payment Receipts ({combinedReceiptEntries.length})
                  </div>
                  {combinedReceiptEntries.map((entry) => (
                    <div key={entry.key} className="rounded-lg bg-white/80 border border-stone-200 px-2 py-1.5 space-y-0.5">
                      <div className="flex justify-between items-center font-semibold text-stone-800">
                        <span>{entry.methodLabel}</span>
                        {typeof entry.amount === 'number' && entry.amount > 0 && (
                          <span className="font-mono">
                            KES {entry.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        )}
                      </div>
                      {entry.receiptNo && (
                        <div className="flex justify-between text-[9px] text-stone-600">
                          <span>Receipt No:</span>
                          <span className="font-mono font-bold text-stone-900">{entry.receiptNo}</span>
                        </div>
                      )}
                      {entry.mpesaRef && (
                        <div className="flex justify-between text-[9px] text-emerald-800">
                          <span>M-Pesa Code:</span>
                          <span className="font-mono font-bold">{entry.mpesaRef}</span>
                        </div>
                      )}
                      {entry.pendingMpesa && (
                        <div className="flex justify-between text-[9px] text-amber-700">
                          <span>M-Pesa Code:</span>
                          <span className="font-mono italic">Syncing…</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (() => {
                if (receiptState.kind === 'wallet') {
                  return (
                    <div className="flex justify-between text-[10px] text-violet-900 font-semibold">
                      <span>Digital Wallet Ref:</span>
                      <span className="font-mono tracking-wider font-bold">{receiptState.receipt}</span>
                    </div>
                  );
                }
                if (receiptState.kind === 'genuine') {
                  return (
                    <div className="flex justify-between text-[10px] text-stone-800 font-semibold">
                      <span>M-Pesa Receipt:</span>
                      <span className="font-mono tracking-wider font-bold">{receiptState.receipt}</span>
                    </div>
                  );
                }
                if (isPaid && receiptState.kind === 'pending_callback') {
                  return (
                    <div className="flex justify-between text-[10px] text-amber-700 font-semibold">
                      <span>M-Pesa Receipt:</span>
                      <span className="font-mono italic">Receipt pending</span>
                    </div>
                  );
                }
                if (isPaid && receiptState.kind === 'missing_historical') {
                  return (
                    <div className="flex justify-between text-[10px] text-stone-600 font-semibold">
                      <span>Settlement:</span>
                      <span>Paid via M-Pesa</span>
                    </div>
                  );
                }
                if (receiptState.kind === 'non_mpesa_ref') {
                  return (
                    <div className="flex justify-between text-[10px] text-stone-800 font-semibold">
                      <span>{booking.paymentMethod === 'cash' ? 'Cash Ref:' : 'Transaction Ref:'}</span>
                      <span className="font-mono tracking-wider font-bold">{receiptState.ref}</span>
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
            className={`flex-1 px-4 py-2.5 text-white rounded-xl text-xs font-bold transition-colors shadow-sm cursor-pointer flex items-center justify-center gap-1.5 ${
              isWalletReceipt
                ? 'bg-violet-700 hover:bg-violet-800'
                : 'bg-[#174A3A] hover:bg-[#123B30]'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            Print Receipt
          </button>
        </div>
      </div>
    </div>
  );
}
