'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  ChevronRight,
  LogIn,
  FileText,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import StatusBadge, { type BadgeTone } from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { MetricsCardsSkeleton, TableSkeleton } from '@/components/common/Skeleton';
import CustomerDepositModal, { type DepositResultPayload } from '@/components/wallet/CustomerDepositModal';
import WalletTermsModal from '@/components/wallet/WalletTermsModal';
import type { WalletTermsDocument } from '@/lib/wallet/terms';

interface WalletApiData {
  needsProfilePhone?: boolean;
  profileError?: string;
  organization: {
    id: string;
    name: string;
    slug: string;
    currency: string;
    supportPhone?: string | null;
    supportEmail?: string | null;
  };
  termsAcceptance?: {
    currentVersion: string;
    accepted: boolean;
    acceptedVersion: string | null;
    acceptedAt: string | null;
  };
  termsDocument?: WalletTermsDocument | null;
  availability: {
    platformEnabled: boolean;
    orgWalletEnabled: boolean;
    depositsEnabled: boolean;
    spendingEnabled: boolean;
    mpesaConfigured: boolean;
    canDeposit: boolean;
    canSpend: boolean;
    depositGateMessage: string | null;
    spendGateMessage: string | null;
  };
  limits: {
    minimumDepositKes: number;
    maximumDepositKes: number;
    dailyDepositLimitKes: number;
    monthlyDepositLimitKes: number;
    dailyUsedKes: number;
    monthlyUsedKes: number;
    termsVersion: string;
  };
  wallet: {
    walletId: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    currency: string;
    status: string;
    suspensionReason: string | null;
    availableBalanceKes: number;
    totalDepositedKes: number;
    totalSpentKes: number;
    loyaltyPoints: number;
  } | null;
  pendingDeposits: Array<{
    depositId: string;
    amountKes: number;
    paymentStatus: string;
    postingStatus: string;
    mpesaReceiptNumber: string | null;
    createdAt: string;
  }>;
  transactions: Array<{
    id: string;
    depositId?: string;
    kind: 'LEDGER' | 'DEPOSIT_ATTEMPT';
    type: string;
    direction: 'CREDIT' | 'DEBIT';
    status: string;
    amountKes: number;
    balanceAfterKes: number | null;
    description: string;
    mpesaReceiptNumber: string | null;
    relatedBookingId: string | null;
    relatedBookingCode: string | null;
    reference: string;
    createdAt: string;
  }>;
  nextCursor: string | null;
  hasMore: boolean;
}

function txTone(status: string): BadgeTone {
  const s = status.toUpperCase();
  if (s === 'POSTED' || s === 'SUCCEEDED') return 'emerald';
  if (['PENDING', 'INITIATING', 'POSTING_PENDING'].includes(s)) return 'blue';
  return 'red';
}

export default function CustomerWalletPage() {
  const params = useParams();
  const slug = params.slug as string;
  const { user, loading: authLoading } = useAuth();

  const [data, setData] = useState<WalletApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<string>('ALL');
  const [loadingMore, setLoadingMore] = useState(false);

  // Deposit Modal State (Single-step simplified STK Push)
  const [depositOpen, setDepositOpen] = useState(false);
  const [amountInput, setAmountInput] = useState('500');
  const [phoneInput, setPhoneInput] = useState('');
  const [depositState, setDepositState] = useState<'idle' | 'initiating' | 'pending' | 'posted' | 'failed'>('idle');
  const [depositMessage, setDepositMessage] = useState<string | null>(null);
  const [activeDepositId, setActiveDepositId] = useState<string | null>(null);
  const [depositResult, setDepositResult] = useState<DepositResultPayload | null>(null);

  // Terms Reader Modal
  const [termsModalOpen, setTermsModalOpen] = useState(false);

  const idempotencyKeyRef = useRef<string>('');
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      fetchAbortRef.current?.abort();
      stopPolling();
    };
  }, [stopPolling]);

  const fetchWallet = useCallback(
    async (cursor?: string | null, append = false) => {
      if (!isMountedRef.current) return;
      if (!user) {
        setLoading(false);
        return;
      }
      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      if (!append) setLoading(true);
      else setLoadingMore(true);
      setError(null);

      try {
        const token = await user.getIdToken();
        if (!isMountedRef.current || controller.signal.aborted) return;

        const q = new URLSearchParams({ limit: '20', type: filterType });
        if (cursor) q.set('cursor', cursor);

        const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/wallet?${q.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        });
        const json = await res.json();
        if (!isMountedRef.current || controller.signal.aborted) return;
        if (!res.ok) throw new Error(json.error || 'Could not load your wallet details.');

        if (append && data) {
          setData({
            ...json,
            transactions: [...data.transactions, ...(json.transactions || [])],
          });
        } else {
          setData(json);
          if (json.wallet?.customerPhone && !phoneInput) {
            setPhoneInput(json.wallet.customerPhone);
          }
          if (json.pendingDeposits?.length > 0 && !activeDepositId) {
            setActiveDepositId(json.pendingDeposits[0].depositId);
          }
        }
      } catch (err: unknown) {
        if (!isMountedRef.current || controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Your wallet balance could not be refreshed. No changes were made.');
      } finally {
        if (isMountedRef.current && !controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [user, slug, filterType] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (!authLoading) {
      const timer = setTimeout(() => {
        void fetchWallet();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [authLoading, user, slug, filterType]); // eslint-disable-line react-hooks/exhaustive-deps

  const pollDepositRef = useRef<((depId: string, force?: boolean) => Promise<void>) | null>(null);

  const pollDeposit = useCallback(
    async (depId: string, force = false) => {
      if (!user || !isMountedRef.current) return;
      try {
        const token = await user.getIdToken();
        if (!isMountedRef.current) return;
        const res = await fetch(
          `/api/portal/${encodeURIComponent(slug)}/wallet/deposits/${encodeURIComponent(depId)}${force ? '?force=1' : ''}`,
          { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
        );
        const d = await res.json();
        if (!res.ok || !isMountedRef.current) return;

        if (d.postingStatus === 'POSTED') {
          stopPolling();
          setDepositState('posted');
          setDepositResult({
            amountKes: d.amountKes,
            mpesaReceiptNumber: d.mpesaReceiptNumber,
            updatedWalletBalanceKes: d.updatedWalletBalanceKes,
            ledgerEntryId: d.ledgerEntryId,
          });
          setDepositMessage(`KES ${Number(d.amountKes).toLocaleString()} credited to your wallet!`);
          idempotencyKeyRef.current = '';
          void fetchWallet();
          return;
        }

        if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(d.paymentStatus)) {
          stopPolling();
          setDepositState('failed');
          setDepositMessage(
            d.customerMessage ||
              `Your M-Pesa deposit was ${d.paymentStatus.toLowerCase()}. No amount was added to your wallet.`
          );
          idempotencyKeyRef.current = '';
          void fetchWallet();
          return;
        }

        if (d.paymentStatus === 'SUCCEEDED' && d.postingStatus === 'EXCEPTION') {
          stopPolling();
          setDepositState('failed');
          setDepositMessage(
            'Your M-Pesa payment was received, but posting requires manual verification. Do not repeat payment — contact organization support with your receipt.'
          );
          void fetchWallet();
          return;
        }

        if (d.paymentStatus === 'SUCCEEDED') {
          setDepositMessage('M-Pesa payment received — verifying receipt and crediting your wallet…');
        }
      } catch {
        // retry on next interval
      }
      if (isMountedRef.current) {
        pollTimerRef.current = setTimeout(() => {
          void pollDepositRef.current?.(depId, false);
        }, 3500);
      }
    },
    [user, slug, stopPolling, fetchWallet]
  );

  useEffect(() => {
    pollDepositRef.current = pollDeposit;
  }, [pollDeposit]);

  const handleAcceptTerms = async (termsVersion: string) => {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/wallet/terms`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ termsVersion }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Could not record terms acceptance.');
    await fetchWallet();
  };

  const handleSendStkPush = async (acceptedTermsVersion: string) => {
    if (!user || !data) return;
    setDepositState('initiating');
    setDepositMessage(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `wdep_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/wallet/deposits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amountKes: amountInput,
          phone: phoneInput,
          idempotencyKey: idempotencyKeyRef.current,
          acceptedTermsVersion,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.existingDepositId) {
          setActiveDepositId(json.existingDepositId);
          setDepositState('pending');
          setDepositMessage(
            json.error || 'Your earlier M-Pesa payment is still being verified. Check its status below.'
          );
          void pollDeposit(json.existingDepositId, true);
          return;
        }
        throw new Error(json.error || 'Unable to send M-Pesa prompt. No amount has been deducted.');
      }

      setActiveDepositId(json.depositId);
      setDepositState('pending');
      setDepositMessage(json.message || 'Check your phone and enter your M-Pesa PIN.');
      void pollDeposit(json.depositId, false);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setDepositState('failed');
      setDepositMessage(err instanceof Error ? err.message : 'Unable to initiate M-Pesa deposit.');
    }
  };

  if (authLoading || (loading && !data)) {
    return (
      <div className="max-w-5xl mx-auto py-6 space-y-6">
        <MetricsCardsSkeleton count={4} />
        <TableSkeleton rows={5} cols={4} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto py-10">
        <div className="bg-white border border-[#E2E5E2] rounded-2xl p-6 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-[var(--brand-primary-soft,#EAF7F2)] text-[var(--brand-primary,#087F5B)] flex items-center justify-center mx-auto">
            <Wallet className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-[#17201D]">Sign In to Access Your Wallet</h1>
          <p className="text-xs text-[#68736F] leading-relaxed">
            Your prepaid rental credit wallet belongs exclusively to this organization. Sign in to view your balance,
            deposit via M-Pesa, and inspect receipts.
          </p>
          <Link
            href={`/login?tenant=${slug}&redirect=${encodeURIComponent(`/portal/${slug}/wallet`)}`}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--brand-primary,#174A3A)] text-white text-xs font-bold transition-colors"
          >
            <LogIn className="w-4 h-4" />
            Sign In to Continue
          </Link>
        </div>
      </div>
    );
  }

  if (data?.needsProfilePhone) {
    return (
      <div className="max-w-lg mx-auto py-10">
        <div className="bg-white border border-[#E2E5E2] rounded-2xl p-6 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF6E3] text-[#B7791F] flex items-center justify-center mx-auto">
            <Smartphone className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-[#17201D]">Link Your Mobile Number</h1>
          <p className="text-xs text-[#68736F] leading-relaxed">
            {data.profileError ||
              'Verify your Kenyan mobile number in your profile before activating your organization wallet.'}
          </p>
          <Link
            href={`/portal/${slug}/profile`}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--brand-primary,#174A3A)] text-white text-xs font-bold"
          >
            Go to My Profile
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  const wallet = data?.wallet;
  const avail = data?.availability;
  const limits = data?.limits;
  const termsAcceptance = data?.termsAcceptance;
  const hasUnresolvedPending = (data?.pendingDeposits?.length || 0) > 0;
  const dailyRemaining = Math.max(0, (limits?.dailyDepositLimitKes || 0) - (limits?.dailyUsedKes || 0));

  return (
    <div className="max-w-5xl mx-auto py-4 pb-16 space-y-6">
      <PageHeader
        title={`${data?.organization.name || 'Station'} Wallet`}
        subtitle={`Prepaid bicycle rental credit strictly for ${data?.organization.name || 'this station'} (${data?.organization.currency || 'KES'}).`}
        badge={
          <StatusBadge
            label={wallet?.status?.replace(/_/g, ' ') || 'ACTIVE'}
            tone={wallet?.status === 'ACTIVE' ? 'emerald' : 'red'}
          />
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTermsModalOpen(true)}
              className="px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              Terms (v{limits?.termsVersion || '2026.11-v1'})
            </button>
            <button
              type="button"
              onClick={() => void fetchWallet()}
              className="px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={!avail?.canDeposit || hasUnresolvedPending}
              onClick={() => {
                setDepositOpen(true);
                setDepositState('idle');
                setDepositMessage(null);
                setDepositResult(null);
              }}
              className="px-4 py-2 rounded-xl bg-[var(--brand-primary,#174A3A)] hover:opacity-95 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-opacity"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              Deposit via M-Pesa
            </button>
          </div>
        }
      />

      {error && (
        <div className="p-3.5 rounded-xl bg-[#FDECEC] border border-[#C24141]/25 text-xs text-[#C24141] font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Terms Version Acceptance Banner */}
      {termsAcceptance && !termsAcceptance.accepted && (
        <div className="p-4 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/25 text-xs text-[#17201D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#087F5B] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Review Digital Wallet Terms of Service (v{termsAcceptance.currentVersion})
              </p>
              <p className="text-[#68736F] mt-0.5">
                Please accept the current Digital Wallet terms before funding or using prepaid rental credit at{' '}
                {data?.organization.name}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTermsModalOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold text-xs cursor-pointer shrink-0"
          >
            Read &amp; Accept Terms
          </button>
        </div>
      )}

      {!avail?.orgWalletEnabled && (
        <div className="p-4 rounded-xl bg-[#FFF6E3] border border-[#B7791F]/25 text-xs text-[#7C5313] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Digital Wallet Not Active</p>
            <p className="mt-0.5">
              {avail?.depositGateMessage ||
                'This organization has not enabled Digital Wallet deposits yet. Existing balances and history remain preserved.'}
            </p>
          </div>
        </div>
      )}

      {hasUnresolvedPending && (
        <div className="p-4 rounded-xl bg-[#EEF4FA] border border-[#2563A6]/25 text-xs text-[#1E4B80] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Deposit Verification In Progress</p>
              <p className="mt-0.5">
                You have {data!.pendingDeposits.length} unresolved deposit(s). Check status before initiating another payment.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const target = data!.pendingDeposits[0].depositId;
              setActiveDepositId(target);
              setDepositOpen(true);
              setDepositState('pending');
              void pollDeposit(target, true);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#2563A6] hover:bg-[#1D4E87] text-white font-bold text-xs cursor-pointer shrink-0"
          >
            Check Deposit Status
          </button>
        </div>
      )}

      {/* 2 x 2 Mobile Summary Grid matching Bookings / Customer Dashboard */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Available Balance"
          value={`KES ${(wallet?.availableBalanceKes || 0).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          pillText={data?.organization.currency || 'KES'}
          accent="emerald"
          hint={`Exclusive to ${data?.organization.name}`}
        />
        <StatCard
          label="Total Deposited"
          value={`KES ${(wallet?.totalDepositedKes || 0).toLocaleString()}`}
          pillText="Verified"
          accent="blue"
          hint="Settled via M-Pesa"
        />
        <StatCard
          label="Rental Spending"
          value={`KES ${(wallet?.totalSpentKes || 0).toLocaleString()}`}
          pillText="Checkouts"
          accent="slate"
          hint="All-or-nothing ride settlement"
        />
        <StatCard
          label="Daily Limit Left"
          value={`KES ${dailyRemaining.toLocaleString()}`}
          pillText={`${Math.round(((limits?.dailyUsedKes || 0) / Math.max(1, limits?.dailyDepositLimitKes || 1)) * 100)}% used`}
          accent="amber"
          hint={`Cap: KES ${(limits?.dailyDepositLimitKes || 0).toLocaleString()}/day`}
        />
      </div>

      {/* Prepaid Credit Disclosure */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 text-xs text-[#68736F] flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-[#087F5B] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-[#17201D]">How Your Organization Wallet Works:</strong> M-Pesa deposits go directly to{' '}
          <strong className="text-[#17201D]">{data?.organization.name}</strong> and are tracked as prepaid bicycle
          rental credit valid only at this station. View the{' '}
          <button
            type="button"
            onClick={() => setTermsModalOpen(true)}
            className="text-[#087F5B] font-semibold underline cursor-pointer"
          >
            Digital Wallet Terms of Service
          </button>
          .
        </p>
      </div>

      {/* Transaction History (Desktop Table + Mobile Card List) */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E5E2] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#F8F9F8]">
          <h2 className="text-sm font-bold text-[#17201D]">Wallet Transaction History</h2>
          <div className="flex flex-wrap gap-1 bg-white border border-[#E2E5E2] rounded-lg p-0.5 text-[11px]">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'DEPOSIT_CREDIT', label: 'Deposits' },
                { id: 'RENTAL_DEBIT', label: 'Rentals' },
                { id: 'ADJUSTMENT_CREDIT', label: 'Adjustments' },
                { id: 'DEPOSIT_ATTEMPT', label: 'Pending / Failed' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterType(opt.id)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  filterType === opt.id
                    ? 'bg-[var(--brand-primary,#174A3A)] text-white'
                    : 'text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {!data?.transactions?.length ? (
          <EmptyState
            icon={<Wallet className="w-5 h-5" />}
            title="No wallet transactions yet"
            description="Deposit via M-Pesa to build prepaid rental credit for faster checkouts."
            className="border-0 rounded-none"
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#FDFBF7] border-b border-[#E2E5E2] text-[#68736F] uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Activity</th>
                    <th className="py-2.5 px-4 font-semibold">Reference / Receipt</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold">Date &amp; Time</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Amount</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5E2]">
                  {data.transactions.map((tx) => {
                    const isCredit = tx.direction === 'CREDIT';
                    return (
                      <tr key={tx.id} className="hover:bg-[#FDFBF7] transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                tx.status !== 'POSTED'
                                  ? 'bg-[#FFF6E3] text-[#B7791F]'
                                  : isCredit
                                  ? 'bg-[#EAF7F2] text-[#087F5B]'
                                  : 'bg-[#EEF4FA] text-[#2563A6]'
                              }`}
                            >
                              {isCredit ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-[#17201D] truncate max-w-xs">{tx.description}</p>
                              <p className="text-[10px] font-mono text-[#68736F]">{tx.type.replace(/_/g, ' ')}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#17201D]">
                          {tx.mpesaReceiptNumber ||
                            (tx.relatedBookingId ? (
                              <Link href={`/portal/${slug}/return/${tx.relatedBookingId}`} className="text-[#087F5B] underline">
                                #{tx.relatedBookingCode || tx.relatedBookingId.slice(0, 6)}
                              </Link>
                            ) : (
                              tx.reference.slice(0, 14)
                            ))}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge label={tx.status} tone={txTone(tx.status)} />
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#68736F] whitespace-nowrap">
                          {new Date(tx.createdAt).toLocaleString('en-KE')}
                        </td>
                        <td
                          className={`py-3 px-4 font-mono font-bold text-right whitespace-nowrap ${
                            tx.status !== 'POSTED'
                              ? 'text-[#68736F]'
                              : isCredit
                              ? 'text-[#087F5B]'
                              : 'text-[#17201D]'
                          }`}
                        >
                          {isCredit ? '+' : '-'}KES {tx.amountKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-[#68736F] whitespace-nowrap">
                          {tx.balanceAfterKes !== null
                            ? `KES ${tx.balanceAfterKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-[#E2E5E2]">
              {data.transactions.map((tx) => {
                const isCredit = tx.direction === 'CREDIT';
                return (
                  <div key={tx.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <p className="font-bold text-[#17201D] truncate">{tx.description}</p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#68736F]">
                        <StatusBadge label={tx.status} tone={txTone(tx.status)} />
                        {tx.mpesaReceiptNumber && (
                          <span className="font-mono bg-stone-100 px-1.5 py-0.5 rounded text-[#17201D]">
                            {tx.mpesaReceiptNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-mono text-[#68736F]">
                        {new Date(tx.createdAt).toLocaleString('en-KE')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-mono font-bold ${
                          tx.status !== 'POSTED'
                            ? 'text-[#68736F]'
                            : isCredit
                            ? 'text-[#087F5B]'
                            : 'text-[#17201D]'
                        }`}
                      >
                        {isCredit ? '+' : '-'}KES {tx.amountKes.toLocaleString()}
                      </p>
                      {tx.balanceAfterKes !== null && (
                        <p className="text-[10px] font-mono text-[#68736F]">
                          Bal {tx.balanceAfterKes.toLocaleString()}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {data?.hasMore && data.nextCursor && (
          <div className="p-3 border-t border-[#E2E5E2] text-center bg-[#F8F9F8]">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void fetchWallet(data.nextCursor, true)}
              className="px-4 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-bold text-[#17201D] hover:bg-stone-50 cursor-pointer"
            >
              {loadingMore ? 'Loading…' : 'Load Older Transactions'}
            </button>
          </div>
        )}
      </div>

      {/* Simplified M-Pesa Deposit Modal */}
      {limits && data && depositOpen && (
        <CustomerDepositModal
          isOpen={depositOpen}
          onClose={() => {
            stopPolling();
            setDepositOpen(false);
          }}
          organizationName={data.organization.name}
          organizationSlug={slug}
          limits={limits}
          termsDocument={data.termsDocument}
          termsAcceptedOnServer={Boolean(termsAcceptance?.accepted)}
          amountInput={amountInput}
          setAmountInput={setAmountInput}
          phoneInput={phoneInput}
          setPhoneInput={setPhoneInput}
          depositState={depositState}
          depositMessage={depositMessage}
          activeDepositId={activeDepositId}
          depositResult={depositResult}
          hasPendingConflict={hasUnresolvedPending && depositState !== 'pending'}
          onSendStkPush={handleSendStkPush}
          onCheckStatusNow={(id) => void pollDeposit(id, true)}
        />
      )}

      {/* Versioned Digital Wallet Terms Modal */}
      {data && termsModalOpen && (
        <WalletTermsModal
          isOpen={termsModalOpen}
          onClose={() => setTermsModalOpen(false)}
          version={termsAcceptance?.currentVersion || limits?.termsVersion || '2026.11-v1'}
          termsDocument={data.termsDocument}
          organizationName={data.organization.name}
          organizationSlug={slug}
          supportPhone={data.organization.supportPhone}
          supportEmail={data.organization.supportEmail}
          alreadyAccepted={Boolean(termsAcceptance?.accepted)}
          acceptedAt={termsAcceptance?.acceptedAt}
          onAccept={handleAcceptTerms}
        />
      )}
    </div>
  );
}
