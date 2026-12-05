'use client';

import React, { useState } from 'react';
import StatusBadge, { type BadgeTone } from '@/components/ui/StatusBadge';
import ModalShell from '@/components/ui/ModalShell';
import {
  X,
  Lock,
  Unlock,
  ShieldAlert,
  ArrowUpDown,
  AlertTriangle,
  Receipt,
  CreditCard,
  Loader2,
  User,
} from 'lucide-react';

export interface DrawerCustomerIdentity {
  customerId: string;
  name: string;
  phone: string;
  registrationNumber?: string;
  nationalIdMasked?: string;
  status: string;
}

export interface DrawerWalletSummary {
  walletId: string;
  exists: boolean;
  status: string;
  availableBalanceMinor?: number;
  availableBalanceKes: number;
  totalDepositedKes: number;
  totalSpentKes: number;
  updatedAt?: string | null;
}

export interface DrawerDepositItem {
  depositId: string;
  amountKes: number;
  paymentStatus: string;
  postingStatus: string;
  mpesaReceiptNumber?: string | null;
  customerMessage?: string | null;
  createdAt?: string | null;
}

export interface DrawerPaymentItem {
  paymentId: string;
  bookingCode?: string | null;
  amountKes: number;
  status: string;
  receiptNumber?: string | null;
  postedAt?: string | null;
}

export interface DrawerAdjustmentItem {
  adjustmentId: string;
  direction: string;
  amountKes: number;
  reason: string;
  status: string;
  createdAt?: string | null;
}

export interface DrawerExceptionItem {
  exceptionId: string;
  category: string;
  severity: string;
  status: string;
  summary: string;
}

export interface DrawerLedgerItem {
  entryId: string;
  type: string;
  direction: 'CREDIT' | 'DEBIT';
  amountKes: number;
  balanceAfterKes?: number;
  description: string;
  postedAt?: string | null;
}

export interface CustomerWalletDrawerData {
  customer: DrawerCustomerIdentity;
  wallet: DrawerWalletSummary;
  ledger: DrawerLedgerItem[];
  deposits: DrawerDepositItem[];
  payments: DrawerPaymentItem[];
  adjustments: DrawerAdjustmentItem[];
  exceptions: DrawerExceptionItem[];
  latest?: {
    transactionAt?: string | null;
    depositStatus?: string | null;
  };
  permissions?: { canViewTransactions: boolean };
}

type WalletStatusOption = 'ACTIVE' | 'DEPOSITS_SUSPENDED' | 'SPENDING_SUSPENDED' | 'SUSPENDED';

function walletTone(status: string): BadgeTone {
  const s = status.toUpperCase();
  if (s === 'ACTIVE') return 'emerald';
  if (s.includes('SUSPENDED_DEPOSITS') || s === 'DEPOSITS_SUSPENDED' || s === 'SPENDING_SUSPENDED') {
    return 'amber';
  }
  return 'red';
}

export default function CustomerWalletDrawer({
  isOpen,
  loading,
  errorMessage,
  data,
  businessName,
  hideFinancials,
  canManageStatus,
  canRequestAdjustment,
  canViewReconciliation,
  onClose,
  onStatusChange,
  onRequestAdjustment,
  onOpenReconciliation,
}: {
  isOpen: boolean;
  loading: boolean;
  errorMessage: string | null;
  data: CustomerWalletDrawerData | null;
  businessName: string;
  hideFinancials: boolean;
  canManageStatus: boolean;
  canRequestAdjustment: boolean;
  canViewReconciliation: boolean;
  onClose: () => void;
  onStatusChange: (walletId: string, status: WalletStatusOption, reason: string) => Promise<void>;
  onRequestAdjustment: (walletId: string) => void;
  onOpenReconciliation: () => void;
}) {
  const [activityTab, setActivityTab] = useState<'ledger' | 'deposits' | 'payments' | 'adjustments'>('ledger');
  const [pendingAction, setPendingAction] = useState<WalletStatusOption | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const confirmStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction || !data) return;
    setSubmitting(true);
    try {
      await onStatusChange(
        data.customer.customerId,
        pendingAction,
        pendingAction === 'ACTIVE' ? actionReason.trim() || 'Reactivated by administrator' : actionReason.trim()
      );
      setPendingAction(null);
      setActionReason('');
    } finally {
      setSubmitting(false);
    }
  };

  const w = data?.wallet;
  const c = data?.customer;
  const pendingDeposits = (data?.deposits || []).filter(
    (d) => ['PENDING', 'INITIATING', 'CREATED'].includes(d.paymentStatus) || d.postingStatus === 'POSTING_PENDING'
  );
  const failedOrExceptionDeposits = (data?.deposits || []).filter(
    (d) => ['FAILED', 'CANCELLED', 'EXPIRED'].includes(d.paymentStatus) || ['EXCEPTION', 'POSTING_FAILED'].includes(d.postingStatus)
  );
  const unresolvedExceptions = data?.exceptions || [];

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-stone-900/40 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="fixed inset-y-0 right-0 z-50 w-full sm:max-w-lg bg-[#FDFBF7] border-l border-[#E2E5E2] shadow-2xl flex flex-col"
        role="dialog"
        aria-label="Customer Wallet Quick Actions"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#E2E5E2] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#17201D] truncate">
              {c ? c.name : 'Customer Wallet Details'}
            </h2>
            <p className="text-xs text-[#68736F] truncate">
              {businessName} • Organization-locked wallet
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#68736F] hover:text-[#17201D] hover:bg-stone-100 cursor-pointer shrink-0"
            aria-label="Close customer wallet drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-xs text-[#68736F] gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-[#087F5B]" />
              <span>Loading authoritative customer &amp; wallet records…</span>
            </div>
          ) : errorMessage ? (
            <div className="bg-[#FDECEC] border border-[#C24141]/25 rounded-xl p-4 text-xs text-[#C24141]">
              {errorMessage}
            </div>
          ) : !data || !c || !w ? null : (
            <>
              {/* Identity Card */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#68736F] inline-flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#087F5B]" /> Customer Identity
                  </span>
                  <StatusBadge label={c.status} />
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <p className="text-[10px] text-[#68736F] uppercase">Phone Number</p>
                    <p className="font-mono font-semibold text-[#17201D]">{c.phone || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#68736F] uppercase">Reg / Member Ref</p>
                    <p className="font-mono font-semibold text-[#17201D]">
                      {c.registrationNumber || '—'}
                    </p>
                  </div>
                  {c.nationalIdMasked && (
                    <div>
                      <p className="text-[10px] text-[#68736F] uppercase">National ID</p>
                      <p className="font-mono text-[#17201D]">{c.nationalIdMasked}</p>
                    </div>
                  )}
                  <div>
                    <p className="text-[10px] text-[#68736F] uppercase">Customer Record ID</p>
                    <p className="font-mono text-[11px] text-[#68736F] truncate">{c.customerId}</p>
                  </div>
                </div>
              </div>

              {/* Wallet Overview Card */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#68736F]">
                    Wallet Overview
                  </span>
                  <StatusBadge
                    label={w.exists ? w.status.replace(/_/g, ' ') : 'NO DEPOSITS YET'}
                    tone={w.exists ? walletTone(w.status) : 'slate'}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5 bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg p-3">
                  <div>
                    <p className="text-[10px] text-[#68736F] uppercase">Available</p>
                    <p className="text-sm font-mono font-bold text-[#087F5B] mt-0.5">
                      {hideFinancials
                        ? 'KES ••••'
                        : `KES ${w.availableBalanceKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}`}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#68736F] uppercase">Deposited</p>
                    <p className="text-sm font-mono font-bold text-[#17201D] mt-0.5">
                      {hideFinancials ? 'KES ••••' : `KES ${w.totalDepositedKes.toLocaleString()}`}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#68736F] uppercase">Spent</p>
                    <p className="text-sm font-mono font-bold text-[#17201D] mt-0.5">
                      {hideFinancials ? 'KES ••••' : `KES ${w.totalSpentKes.toLocaleString()}`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#68736F] pt-0.5">
                  <span>
                    Last Tx:{' '}
                    <span className="font-mono text-[#17201D]">
                      {data.latest?.transactionAt
                        ? new Date(data.latest.transactionAt).toLocaleDateString('en-KE')
                        : '—'}
                    </span>
                  </span>
                  <span>
                    Latest Deposit:{' '}
                    <span className="font-mono text-[#17201D]">
                      {data.latest?.depositStatus || 'None'}
                    </span>
                  </span>
                </div>
              </div>

              {/* Alerts: Pending deposits or Unresolved Exceptions */}
              {(pendingDeposits.length > 0 || unresolvedExceptions.length > 0 || failedOrExceptionDeposits.length > 0) && (
                <div className="bg-[#FFF6E3] border border-[#B7791F]/25 rounded-xl p-3.5 space-y-1.5 text-xs text-[#9C6514]">
                  {pendingDeposits.length > 0 && (
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {pendingDeposits.length} unresolved pending deposit(s) in verification.
                    </p>
                  )}
                  {unresolvedExceptions.length > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#C24141]">
                        {unresolvedExceptions.length} open payment exception(s) require review.
                      </span>
                      {canViewReconciliation && (
                        <button
                          type="button"
                          onClick={onOpenReconciliation}
                          className="underline font-bold text-[#174A3A] cursor-pointer"
                        >
                          View Exceptions
                        </button>
                      )}
                    </div>
                  )}
                  {failedOrExceptionDeposits.length > 0 && unresolvedExceptions.length === 0 && (
                    <p className="text-[11px]">
                      {failedOrExceptionDeposits.length} recent failed or cancelled deposit attempt(s).
                    </p>
                  )}
                </div>
              )}

              {/* Permission-Gated Quick Actions */}
              {(canManageStatus || canRequestAdjustment) && (
                <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-2.5 text-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#68736F]">
                    Authorized Quick Actions
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {canManageStatus && (
                      <>
                        {w.status === 'ACTIVE' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setPendingAction('DEPOSITS_SUSPENDED')}
                              className="px-3 py-2 rounded-lg border border-[#E2E5E2] hover:bg-stone-50 font-semibold text-[#17201D] flex items-center gap-1.5 cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5 text-[#B7791F]" /> Disable Deposits
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingAction('SPENDING_SUSPENDED')}
                              className="px-3 py-2 rounded-lg border border-[#E2E5E2] hover:bg-stone-50 font-semibold text-[#17201D] flex items-center gap-1.5 cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5 text-[#B7791F]" /> Disable Spending
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingAction('SUSPENDED')}
                              className="px-3 py-2 rounded-lg bg-[#FDECEC] border border-[#C24141]/25 text-[#C24141] font-bold flex items-center gap-1.5 cursor-pointer"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" /> Suspend Wallet
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingAction('ACTIVE')}
                            className="col-span-2 px-3 py-2 rounded-lg bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Unlock className="w-3.5 h-3.5" /> Reactivate Permitted Operations
                          </button>
                        )}
                      </>
                    )}

                    {canRequestAdjustment && (
                      <button
                        type="button"
                        onClick={() => {
                          onRequestAdjustment(c.customerId);
                          onClose();
                        }}
                        className="px-3 py-2 rounded-lg bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" /> Request Adjustment
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Activity Tabs */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
                <div className="flex items-center border-b border-[#E2E5E2] bg-[#F8F9F8] px-3 pt-2 gap-1 text-[11px] font-bold">
                  {(
                    [
                      { id: 'ledger', label: `Ledger (${data.ledger.length})` },
                      { id: 'deposits', label: `Deposits (${data.deposits.length})` },
                      { id: 'payments', label: `Payments (${data.payments.length})` },
                      { id: 'adjustments', label: `Adjustments (${data.adjustments.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActivityTab(t.id)}
                      className={`px-2.5 py-2 border-b-2 transition-colors cursor-pointer ${
                        activityTab === t.id
                          ? 'border-[#087F5B] text-[#087F5B]'
                          : 'border-transparent text-[#68736F] hover:text-[#17201D]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-[#E2E5E2] max-h-72 overflow-y-auto text-xs">
                  {!data.permissions?.canViewTransactions ? (
                    <p className="p-6 text-center text-[#68736F]">
                      You do not have permission to view detailed transaction records.
                    </p>
                  ) : activityTab === 'ledger' ? (
                    data.ledger.length === 0 ? (
                      <p className="p-6 text-center text-[#68736F]">No ledger entries recorded.</p>
                    ) : (
                      data.ledger.map((e) => (
                        <div key={e.entryId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#17201D] truncate">{e.description}</p>
                            <p className="text-[10px] font-mono text-[#68736F]">
                              {e.type} • {e.postedAt ? new Date(e.postedAt).toLocaleString('en-KE') : '—'}
                            </p>
                          </div>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              e.direction === 'CREDIT' ? 'text-[#087F5B]' : 'text-[#17201D]'
                            }`}
                          >
                            {e.direction === 'CREDIT' ? '+' : '-'}KES {e.amountKes.toLocaleString()}
                          </span>
                        </div>
                      ))
                    )
                  ) : activityTab === 'deposits' ? (
                    data.deposits.length === 0 ? (
                      <p className="p-6 text-center text-[#68736F]">No M-Pesa deposits recorded.</p>
                    ) : (
                      data.deposits.map((dep) => (
                        <div key={dep.depositId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#17201D] inline-flex items-center gap-1.5">
                              <CreditCard className="w-3.5 h-3.5 text-[#087F5B]" />
                              KES {dep.amountKes.toLocaleString()}
                              {dep.mpesaReceiptNumber ? ` • ${dep.mpesaReceiptNumber}` : ''}
                            </p>
                            <p className="text-[10px] font-mono text-[#68736F]">
                              {dep.createdAt ? new Date(dep.createdAt).toLocaleString('en-KE') : '—'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <StatusBadge label={dep.paymentStatus} />
                            <StatusBadge label={dep.postingStatus} />
                          </div>
                        </div>
                      ))
                    )
                  ) : activityTab === 'payments' ? (
                    data.payments.length === 0 ? (
                      <p className="p-6 text-center text-[#68736F]">No rental payments settled with wallet.</p>
                    ) : (
                      data.payments.map((p) => (
                        <div key={p.paymentId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#17201D] inline-flex items-center gap-1.5">
                              <Receipt className="w-3.5 h-3.5 text-[#2563A6]" />
                              {p.bookingCode || 'Rental Checkout'}
                              {p.receiptNumber ? ` • ${p.receiptNumber}` : ''}
                            </p>
                            <p className="text-[10px] font-mono text-[#68736F]">
                              {p.postedAt ? new Date(p.postedAt).toLocaleString('en-KE') : '—'}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-[#17201D]">
                            -KES {p.amountKes.toLocaleString()}
                          </span>
                        </div>
                      ))
                    )
                  ) : data.adjustments.length === 0 ? (
                    <p className="p-6 text-center text-[#68736F]">No balance adjustments for this customer.</p>
                  ) : (
                    data.adjustments.map((a) => (
                      <div key={a.adjustmentId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#17201D] truncate">{a.reason}</p>
                          <p className="text-[10px] font-mono text-[#68736F]">
                            {a.direction} KES {a.amountKes.toLocaleString()}
                          </p>
                        </div>
                        <StatusBadge label={a.status} />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Confirmation Modal for Wallet Status Changes */}
      <ModalShell
        isOpen={Boolean(pendingAction)}
        onClose={() => {
          if (!submitting) {
            setPendingAction(null);
            setActionReason('');
          }
        }}
        title={pendingAction === 'ACTIVE' ? 'Reactivate Customer Wallet' : 'Confirm Wallet Restriction'}
        subtitle={c ? `${c.name} (${c.phone})` : undefined}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={confirmStatusSubmit} className="space-y-3 text-xs">
          <p className="text-[#68736F]">
            {pendingAction === 'ACTIVE'
              ? 'This restores permitted deposits and rental checkout spending for this customer wallet.'
              : `This sets wallet status to ${pendingAction?.replace(/_/g, ' ')}. Outstanding prepaid credit remains preserved and auditable.`}
          </p>
          <div>
            <label className="block font-semibold text-[#17201D] mb-1">
              {pendingAction === 'ACTIVE' ? 'Audit Note (optional)' : 'Required Reason (min 4 characters)'}
            </label>
            <textarea
              rows={3}
              required={pendingAction !== 'ACTIVE'}
              minLength={pendingAction !== 'ACTIVE' ? 4 : undefined}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={
                pendingAction === 'ACTIVE'
                  ? 'Reactivated after verification'
                  : 'Explain why this restriction is being applied…'
              }
              className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setPendingAction(null)}
              className="px-3.5 py-2 rounded-lg border border-[#E2E5E2] font-semibold text-[#68736F] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 rounded-lg font-bold text-white cursor-pointer disabled:opacity-50 ${
                pendingAction === 'ACTIVE' ? 'bg-[#087F5B] hover:bg-[#075E4A]' : 'bg-[#C24141] hover:bg-red-700'
              }`}
            >
              {submitting ? 'Applying…' : 'Confirm Change'}
            </button>
          </div>
        </form>
      </ModalShell>
    </>
  );
}
