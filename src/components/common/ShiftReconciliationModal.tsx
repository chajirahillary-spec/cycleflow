'use client';

import { useState, useMemo } from 'react';
import { Booking } from '@/lib/types';
import { X, DollarSign, CheckCircle2, AlertTriangle, Printer, FileText } from 'lucide-react';
import { formatKenyaDate, getKenyaDateString } from '@/lib/kenyaTime';
import { logAuditEvent } from '@/lib/auditLogger';
import { useAuth } from '@/context/AuthContext';
import PlatformLogo from '@/components/common/PlatformLogo';
import {
  getBookingGrossFare,
  getBookingPaidCashAmount,
  getBookingOutstandingBalance,
} from '@/lib/metrics/definitions';

interface ShiftReconciliationModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookings: Booking[];
  businessName: string;
  businessId: string;
}

export default function ShiftReconciliationModal({
  isOpen,
  onClose,
  bookings,
  businessName,
  businessId,
}: ShiftReconciliationModalProps) {
  const { user } = useAuth();
  const [actualCashCounted, setActualCashCounted] = useState<string>('');
  const [cashierNotes, setCashierNotes] = useState<string>('');
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  const todayStr = getKenyaDateString();

  const { completedToday, totalExpectedRevenue, totalPaidRevenue, cashPaidRevenue, mpesaPaidRevenue, pendingPayments } = useMemo(() => {
    const todaysBookings = bookings.filter((b) => {
      const start = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null;
      const returned = b.actualReturnAt?.toDate ? b.actualReturnAt.toDate() : null;
      const startMatches = start && formatKenyaDate(start, 'iso') === todayStr;
      const returnMatches = returned && formatKenyaDate(returned, 'iso') === todayStr;
      return startMatches || returnMatches;
    });

    const completed = todaysBookings.filter(
      (b) => b.bookingStatus === 'COMPLETED' && b.actualReturnAt
    );

    let expectedRevenue = 0;
    let paidRevenue = 0;
    let cashRevenue = 0;
    let mpesaRevenue = 0;
    let unpaidPending = 0;

    for (const b of completed) {
      const fare = getBookingGrossFare(b);
      expectedRevenue += fare;
      if (b.paymentStatus === 'PAID' || b.paymentStatus === 'PARTIAL') {
        const cashCollected = getBookingPaidCashAmount(b);
        paidRevenue += cashCollected;
        const hasItemizedSplit =
          Number(b.cashCollectedAmount || 0) > 0 ||
          Number(b.mpesaAmountPaid || 0) > 0 ||
          Number(b.walletAmountPaid || 0) > 0;
        if (hasItemizedSplit) {
          cashRevenue += Number(b.cashCollectedAmount || 0);
          mpesaRevenue += Number(b.mpesaAmountPaid || 0);
          // Digital Wallet settlements never enter physical cash drawer
        } else if (b.paymentMethod === 'mpesa') {
          mpesaRevenue += cashCollected;
        } else if (b.paymentMethod === 'wallet') {
          // Digital Wallet only — exclude from physical cash drawer
        } else if (b.paymentMethod === 'mixed') {
          if (b.secondaryPaymentMethod === 'mpesa') mpesaRevenue += cashCollected;
          else if (b.secondaryPaymentMethod !== 'wallet') cashRevenue += cashCollected;
        } else if (b.paymentMethod !== 'loyalty_points') {
          cashRevenue += cashCollected;
        }
      }
      if (b.paymentStatus !== 'PAID') {
        unpaidPending += getBookingOutstandingBalance(b);
      }
    }

    return {
      completedToday: completed,
      totalExpectedRevenue: expectedRevenue,
      totalPaidRevenue: paidRevenue,
      cashPaidRevenue: cashRevenue,
      mpesaPaidRevenue: mpesaRevenue,
      pendingPayments: unpaidPending,
    };
  }, [bookings, todayStr]);

  if (!isOpen) return null;

  const countedCashNumber = Number(actualCashCounted) || 0;
  const cashDiscrepancy = countedCashNumber - cashPaidRevenue;

  const handleSaveCloseout = async () => {
    setSaving(true);
    try {
      if (user) {
        await logAuditEvent({
          businessId,
          action: 'SHIFT_CLOSEOUT',
          performedByUid: user.uid,
          performedByEmail: user.email || 'operator@cycleflow.com',
          entityId: `shift-${todayStr}`,
          details: {
            date: todayStr,
            totalTrips: completedToday.length,
            totalExpectedRevenue,
            totalPaidRevenue,
            cashPaidRevenue,
            mpesaPaidRevenue,
            actualCashCounted: countedCashNumber,
            cashDiscrepancy,
          },
          notes: cashierNotes,
        });
      }
      setIsSaved(true);
    } catch (err) {
      console.error('Failed to log shift closeout audit:', err);
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/70 backdrop-blur-sm print:p-0 print:bg-white">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-stone-200 print:shadow-none print:border-none print:w-full">
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-3">
            <PlatformLogo
              forcePlatform={true}
              size="sm"
              className="w-9 h-9 rounded-lg bg-emerald-100 border border-emerald-200 p-1 flex items-center justify-center text-emerald-800 shrink-0"
            />
            <div>
              <h3 className="text-base font-bold text-stone-900 font-heading">
                Cashier Shift End & Drawer Reconciliation
              </h3>
              <p className="text-xs text-stone-500 font-mono">
                {businessName} • Date: {todayStr}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6">
          {/* Printable Header */}
          <div className="hidden print:block border-b-2 border-stone-900 pb-3 mb-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black font-heading text-stone-900 uppercase">{businessName}</h2>
                <p className="text-xs text-stone-600 font-mono">Daily Operational Cashier Closeout Report — {todayStr}</p>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-stone-900 font-mono">
                <PlatformLogo forcePlatform={true} size="sm" className="w-8 h-8 rounded-lg border border-stone-300 p-1" />
                <span>CYCLEFLOW</span>
              </div>
            </div>
          </div>

          {/* Operational Metrics Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl">
              <p className="text-[10px] uppercase font-bold text-stone-500 tracking-wider">Completed Trips</p>
              <p className="text-xl font-mono font-black text-stone-900 mt-1">{completedToday.length}</p>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
              <p className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">Expected Cash</p>
              <p className="text-xl font-mono font-black text-emerald-950 mt-1">
                KES {cashPaidRevenue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>

            <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl">
              <p className="text-[10px] uppercase font-bold text-teal-800 tracking-wider">M-Pesa Settled</p>
              <p className="text-xl font-mono font-black text-teal-950 mt-1">
                KES {mpesaPaidRevenue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
              <p className="text-[10px] uppercase font-bold text-amber-800 tracking-wider">Unpaid Pending</p>
              <p className="text-xl font-mono font-black text-amber-950 mt-1">
                KES {pendingPayments.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>
          </div>

          {/* Drawer Reconciliation Input */}
          <div className="space-y-4 bg-stone-50/80 p-4 rounded-xl border border-stone-200">
            <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider">Cash Drawer Balancing</h4>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Actual Physical Cash Counted in Drawer (KES) *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-stone-400 font-mono font-bold text-sm">KES</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={actualCashCounted}
                  onChange={(e) => setActualCashCounted(e.target.value)}
                  placeholder="0.00"
                  className="block w-full pl-12 pr-3 py-2 bg-white border border-stone-300 rounded-lg text-lg font-mono font-black text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                />
              </div>
            </div>

            {actualCashCounted !== '' && (
              <div
                className={`p-3 rounded-lg flex items-center justify-between text-xs font-bold font-mono ${
                  cashDiscrepancy === 0
                    ? 'bg-emerald-100/70 text-emerald-900 border border-emerald-300'
                    : cashDiscrepancy > 0
                    ? 'bg-blue-50 text-blue-900 border border-blue-200'
                    : 'bg-red-50 text-red-900 border border-red-200'
                }`}
              >
                <span>
                  {cashDiscrepancy === 0
                    ? '✨ Drawer Perfectly Balanced ($0 Discrepancy)'
                    : cashDiscrepancy > 0
                    ? `Over-collection Surplus: +KES ${cashDiscrepancy.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                    : `Under-collection Shortage: -KES ${Math.abs(cashDiscrepancy).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                </span>
                <span>{cashDiscrepancy === 0 ? 'BALANCED' : cashDiscrepancy > 0 ? 'OVER' : 'SHORT'}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Cashier Remarks / Shift Notes</label>
              <textarea
                rows={2}
                value={cashierNotes}
                onChange={(e) => setCashierNotes(e.target.value)}
                placeholder="Remarks on discounts, damaged bike notes, or handover comments..."
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
              />
            </div>
          </div>

          {/* Printable Footer */}
          <div className="hidden print:flex items-center justify-between border-t border-dashed border-stone-300 pt-3 text-[10px] text-stone-500 font-mono">
            <div className="flex items-center gap-1.5">
              <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
              <span className="font-bold text-stone-700">Verified Shift Report &bull; Powered by CycleFlow</span>
            </div>
            <span>Generated: {todayStr}</span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-stone-50 border-t border-stone-200 flex justify-between items-center print:hidden">
          <button
            onClick={handlePrint}
            className="px-3 py-2 bg-white border border-stone-200 text-stone-700 rounded-lg text-xs font-bold hover:bg-stone-100 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print Shift Summary
          </button>

          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 bg-white border border-stone-200 text-stone-600 rounded-lg text-xs font-semibold hover:bg-stone-100 cursor-pointer"
            >
              Close
            </button>
            <button
              onClick={handleSaveCloseout}
              disabled={saving || isSaved || !actualCashCounted}
              className="px-5 py-2 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-lg text-xs font-bold disabled:opacity-50 flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              {saving ? (
                'Saving...'
              ) : isSaved ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" /> Shift Logged
                </>
              ) : (
                'Confirm & Close Shift'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
