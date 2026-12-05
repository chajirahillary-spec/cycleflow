'use client';

import React, { useMemo, useState } from 'react';
import StatusBadge, { type BadgeTone } from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { Search, X, AlertTriangle, Wallet } from 'lucide-react';

export interface DepositRowItem {
  depositId: string;
  walletId?: string;
  customerId?: string | null;
  customerName?: string | null;
  customerRegistrationNumber?: string | null;
  customerResolutionStatus?: 'RESOLVED' | 'UNRESOLVED';
  customerPhone?: string;
  phoneNumber: string;
  amountKes: number;
  paymentStatus: string;
  verificationStatus?: string;
  postingStatus: string;
  mpesaReceiptNumber?: string | null;
  checkoutRequestId?: string | null;
  merchantAccountId: string;
  createdAt?: string | null;
  postedAt?: string | null;
}

type DepositStatusFilter = 'ALL' | 'POSTED' | 'PENDING' | 'FAILED' | 'EXCEPTION';

function paymentTone(status: string): BadgeTone {
  const s = status.toUpperCase();
  if (s === 'SUCCEEDED') return 'emerald';
  if (['PENDING', 'INITIATING', 'CREATED'].includes(s)) return 'amber';
  return 'red';
}

function postingTone(status: string): BadgeTone {
  const s = status.toUpperCase();
  if (s === 'POSTED') return 'emerald';
  if (s === 'POSTING_PENDING' || s === 'NOT_POSTED') return 'amber';
  return 'red';
}

function formatPaymentLabel(status: string): string {
  const s = status.toUpperCase();
  if (s === 'INITIATING' || s === 'PENDING' || s === 'CREATED') return 'Pending';
  if (s === 'SUCCEEDED') return 'M-Pesa Paid';
  if (s === 'CANCELLED') return 'Cancelled';
  if (s === 'EXPIRED') return 'Expired';
  return s;
}

function formatPostingLabel(status: string): string {
  const s = status.toUpperCase();
  if (s === 'POSTED') return 'Credited';
  if (s === 'NOT_POSTED') return 'Awaiting M-Pesa';
  if (s === 'POSTING_PENDING') return 'Posting';
  if (s === 'POSTING_FAILED') return 'Post Failed';
  if (s === 'EXCEPTION') return 'Exception';
  return s;
}

export default function RecentDepositsTable({
  deposits,
  failedCount,
  postedCount,
  onInspectCustomer,
}: {
  deposits: DepositRowItem[];
  failedCount: number;
  postedCount: number;
  onInspectCustomer?: (walletId: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<DepositStatusFilter>('ALL');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deposits.filter((d) => {
      if (statusFilter === 'POSTED' && d.postingStatus !== 'POSTED') return false;
      if (
        statusFilter === 'PENDING' &&
        !['INITIATING', 'PENDING', 'CREATED'].includes(d.paymentStatus) &&
        d.postingStatus !== 'POSTING_PENDING'
      ) {
        return false;
      }
      if (statusFilter === 'FAILED' && !['FAILED', 'CANCELLED', 'EXPIRED'].includes(d.paymentStatus)) {
        return false;
      }
      if (
        statusFilter === 'EXCEPTION' &&
        d.postingStatus !== 'EXCEPTION' &&
        d.postingStatus !== 'POSTING_FAILED' &&
        d.customerResolutionStatus !== 'UNRESOLVED'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        String(d.customerName || '').toLowerCase().includes(q) ||
        String(d.customerRegistrationNumber || '').toLowerCase().includes(q) ||
        String(d.customerPhone || '').toLowerCase().includes(q) ||
        String(d.phoneNumber || '').toLowerCase().includes(q) ||
        String(d.mpesaReceiptNumber || '').toLowerCase().includes(q)
      );
    });
  }, [deposits, statusFilter, search]);

  return (
    <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E5E2] bg-[#F8F9F8] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-bold text-[#17201D]">Recent M-Pesa Wallet Deposits</h2>
          <p className="text-[11px] text-[#68736F] font-mono mt-0.5">
            Credited: {postedCount} • Failed/Cancelled: {failedCount}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#68736F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, receipt…"
              className="w-full pl-8 pr-7 py-1.5 bg-white border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#68736F] hover:text-[#17201D]"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 bg-white border border-[#E2E5E2] rounded-lg p-0.5 text-[11px]">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'POSTED', label: 'Credited' },
                { id: 'PENDING', label: 'Pending' },
                { id: 'FAILED', label: 'Failed' },
                { id: 'EXCEPTION', label: 'Exceptions' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#174A3A] text-white'
                    : 'text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Wallet className="w-5 h-5" />}
          title="No wallet deposits match this view"
          description={
            deposits.length === 0
              ? 'Customer M-Pesa deposits into your organization will appear here once initiated.'
              : 'Try adjusting your search or deposit status filter.'
          }
          className="border-0 rounded-none"
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FDFBF7] border-b border-[#E2E5E2] text-[#68736F] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Customer</th>
                  <th className="py-2.5 px-4 font-semibold">Phone</th>
                  <th className="py-2.5 px-4 font-semibold">Amount</th>
                  <th className="py-2.5 px-4 font-semibold">M-Pesa Status</th>
                  <th className="py-2.5 px-4 font-semibold">Posting</th>
                  <th className="py-2.5 px-4 font-semibold">Receipt</th>
                  <th className="py-2.5 px-4 font-semibold">Date &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E2]">
                {filtered.map((d) => {
                  const targetWalletId = d.walletId || d.customerId;
                  const unresolved = !d.customerName || d.customerResolutionStatus === 'UNRESOLVED';
                  return (
                    <tr
                      key={d.depositId}
                      onClick={() => targetWalletId && onInspectCustomer?.(targetWalletId)}
                      className={`transition-colors ${
                        targetWalletId && onInspectCustomer ? 'hover:bg-[#FDFBF7] cursor-pointer' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        {unresolved ? (
                          <span className="inline-flex items-center gap-1 text-[#B7791F] font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Unresolved Customer</span>
                          </span>
                        ) : (
                          <div>
                            <p className="font-semibold text-[#17201D]">{d.customerName}</p>
                            {d.customerRegistrationNumber && (
                              <p className="text-[10px] font-mono text-[#68736F]">
                                {d.customerRegistrationNumber}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#17201D]">
                        {d.customerPhone || d.phoneNumber}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-bold text-[#17201D]">
                        KES {d.amountKes.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge
                          label={formatPaymentLabel(d.paymentStatus)}
                          tone={paymentTone(d.paymentStatus)}
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge
                          label={formatPostingLabel(d.postingStatus)}
                          tone={postingTone(d.postingStatus)}
                        />
                      </td>
                      <td className="py-2.5 px-4 font-mono font-bold text-[#087F5B]">
                        {d.mpesaReceiptNumber || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-[#68736F] whitespace-nowrap">
                        {d.createdAt ? new Date(d.createdAt).toLocaleString('en-KE') : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-[#E2E5E2]">
            {filtered.map((d) => {
              const targetWalletId = d.walletId || d.customerId;
              const unresolved = !d.customerName || d.customerResolutionStatus === 'UNRESOLVED';
              return (
                <div
                  key={d.depositId}
                  onClick={() => targetWalletId && onInspectCustomer?.(targetWalletId)}
                  className="p-3.5 space-y-2 hover:bg-[#FDFBF7] transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {unresolved ? (
                        <p className="text-xs font-semibold text-[#B7791F] inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> Unresolved Customer
                        </p>
                      ) : (
                        <p className="text-xs font-bold text-[#17201D] truncate">{d.customerName}</p>
                      )}
                      <p className="text-[11px] font-mono text-[#68736F]">
                        {d.customerPhone || d.phoneNumber}
                        {d.customerRegistrationNumber ? ` • ${d.customerRegistrationNumber}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-mono font-bold text-[#17201D]">
                        KES {d.amountKes.toLocaleString()}
                      </p>
                      {d.mpesaReceiptNumber && (
                        <p className="text-[10px] font-mono font-semibold text-[#087F5B]">
                          {d.mpesaReceiptNumber}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <StatusBadge
                        label={formatPaymentLabel(d.paymentStatus)}
                        tone={paymentTone(d.paymentStatus)}
                      />
                      <StatusBadge
                        label={formatPostingLabel(d.postingStatus)}
                        tone={postingTone(d.postingStatus)}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-[#68736F]">
                      {d.createdAt ? new Date(d.createdAt).toLocaleDateString('en-KE') : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
