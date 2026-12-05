'use client';

import React, { useCallback, useEffect, useState } from 'react';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import ModalShell from '@/components/ui/ModalShell';
import { MetricsCardsSkeleton, TableSkeleton } from '@/components/common/Skeleton';
import RecentDepositsTable, { type DepositRowItem } from '@/components/wallet/RecentDepositsTable';
import CustomerWalletDrawer, { type CustomerWalletDrawerData } from '@/components/wallet/CustomerWalletDrawer';
import WalletTermsManager from '@/components/wallet/WalletTermsManager';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import {
  Wallet,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Search,
  Sliders,
  Scale,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  X,
  Users,
  FileText,
} from 'lucide-react';

type AdminTab = 'overview' | 'customers' | 'adjustments' | 'reconciliation' | 'terms' | 'settings';

interface WalletSettingsForm {
  enabled: boolean;
  depositsEnabled: boolean;
  spendingEnabled: boolean;
  minimumDepositKes: number;
  maximumDepositKes: number;
  dailyDepositLimitKes: number;
  monthlyDepositLimitKes: number;
  singleApprovalLimitKes: number;
  requireIndependentApprovalForAllAdjustments: boolean;
}

interface WalletEntitlementInfo {
  status: 'NOT_REQUESTED' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'DISABLED';
  requestedAt?: string | null;
  requestedByEmail?: string | null;
  requestNotes?: string | null;
  approvedAt?: string | null;
  approvedByEmail?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  disabledAt?: string | null;
  disableReason?: string | null;
}

interface OrgOverviewPayload {
  businessStatus?: string;
  walletEntitled: boolean;
  walletEntitlement?: WalletEntitlementInfo;
  platformEnabled: boolean;
  settings: WalletSettingsForm & {
    platformHardMaxDepositKes?: number;
    platformHardMaxDailyKes?: number;
    platformHardMaxMonthlyKes?: number;
  };
  overview: {
    totalMpesaCollectionsKes: number;
    outstandingPrepaidLiabilityKes: number;
    earnedWalletRentalRevenueKes: number;
    netAdjustmentsKes: number;
    journalsBalanced: boolean;
    counts: {
      totalWallets: number;
      activeWallets: number;
      suspendedWallets: number;
      succeededDeposits: number;
      postedDeposits: number;
      pendingDeposits: number;
      failedDeposits: number;
      walletRentalPayments: number;
      openExceptions: number;
      pendingAdjustments: number;
    };
  };
  recentDeposits: DepositRowItem[];
}

interface WalletListItem {
  walletId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  registrationNumber?: string;
  customerStatus?: string;
  status: string;
  hasWalletActivity?: boolean;
  availableBalanceKes: number;
  totalDepositedKes?: number;
  totalSpentKes?: number;
}

interface AdjustmentRow {
  adjustmentId: string;
  customerName: string;
  walletId: string;
  direction: 'CREDIT' | 'DEBIT';
  amountKes: number;
  reason: string;
  evidenceRef: string;
  requestedByEmail: string;
  approvedByEmail?: string | null;
  status: string;
}

interface ReconciliationRunRow {
  runId: string;
  status: string;
  triggeredBy: string;
  createdAt?: string | null;
  summary: {
    walletsScanned: number;
    discrepanciesFound: number;
    autoRetriedPostings: number;
  };
}

interface ReconciliationExceptionRow {
  exceptionId: string;
  category: string;
  severity: string;
  status: string;
  summary: string;
  resolutionNotes?: string | null;
  resolvedBy?: string | null;
  createdAt?: string | null;
}

export default function OrgWalletAdminPage() {
  const { user } = useAuth();
  const { currentBusiness, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const hideFinancials = !hasPerm('VIEW_FINANCIAL_METRICS') || !isRevealed;

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [overviewData, setOverviewData] = useState<OrgOverviewPayload | null>(null);

  // Canonical customer directory + cursor pagination state
  const [wallets, setWallets] = useState<WalletListItem[]>([]);
  const [walletsLoading, setWalletsLoading] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [searchTruncated, setSearchTruncated] = useState(false);

  // Customer Wallet Quick-Action Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [drawerData, setDrawerData] = useState<CustomerWalletDrawerData | null>(null);

  // Adjustments & Reconciliation
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>([]);
  const [reconciliation, setReconciliation] = useState<{
    runs: ReconciliationRunRow[];
    exceptions: ReconciliationExceptionRow[];
  }>({ runs: [], exceptions: [] });
  const [runningRecon, setRunningRecon] = useState(false);

  // Adjustment Form
  const [adjWalletId, setAdjWalletId] = useState('');
  const [adjDirection, setAdjDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjAmountKes, setAdjAmountKes] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjEvidenceRef, setAdjEvidenceRef] = useState('');
  const [submittingAdj, setSubmittingAdj] = useState(false);

  // Modal confirmations (replacing window.prompt)
  const [adjDecisionModal, setAdjDecisionModal] = useState<{
    adjustmentId: string;
    decision: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [adjDecisionNote, setAdjDecisionNote] = useState('');
  const [decidingAdj, setDecidingAdj] = useState(false);

  const [resolveExcId, setResolveExcId] = useState<string | null>(null);
  const [resolveNotes, setResolveNotes] = useState('');
  const [resolvingExc, setResolvingExc] = useState(false);

  // Settings & Access Request
  const [settingsForm, setSettingsForm] = useState<WalletSettingsForm | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [requestNotes, setRequestNotes] = useState('');
  const [requestingAccess, setRequestingAccess] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(customerSearch.trim());
      setCursorStack([]);
      setCurrentCursor(null);
    }, 300);
    return () => clearTimeout(t);
  }, [customerSearch]);

  const authHeaders = useCallback(async () => {
    const token = await user?.getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(currentBusiness?.id ? { 'x-business-id': currentBusiness.id } : {}),
    };
  }, [user, currentBusiness]);

  const loadCustomersPage = useCallback(async () => {
    if (!user || !currentBusiness?.id || !hasPerm('VIEW_WALLET_OVERVIEW')) return;
    setWalletsLoading(true);
    try {
      const headers = await authHeaders();
      const sp = new URLSearchParams();
      sp.set('pageSize', String(pageSize));
      if (debouncedSearch) sp.set('q', debouncedSearch);
      else if (currentCursor) sp.set('cursor', currentCursor);

      const res = await fetch(`/api/wallet/customers?${sp.toString()}`, { headers, cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Customer wallets could not be loaded.');
      setWallets(json.wallets || []);
      setNextCursor(json.nextCursor || null);
      setSearchTruncated(Boolean(json.truncated));
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to load customer wallets.');
    } finally {
      setWalletsLoading(false);
    }
  }, [user, currentBusiness, authHeaders, debouncedSearch, currentCursor, pageSize, hasPerm, showError]);

  const loadOverviewAndOps = useCallback(async () => {
    if (!user || !currentBusiness?.id) return;
    await Promise.resolve();
    setLoading(true);
    try {
      const headers = await authHeaders();
      const [ovRes, adjRes, recRes] = await Promise.all([
        fetch('/api/wallet/overview', { headers, cache: 'no-store' }),
        hasPerm('VIEW_WALLET_TRANSACTIONS')
          ? fetch('/api/wallet/adjustments', { headers, cache: 'no-store' })
          : Promise.resolve(null),
        hasPerm('VIEW_WALLET_RECONCILIATION')
          ? fetch('/api/wallet/reconciliation', { headers, cache: 'no-store' })
          : Promise.resolve(null),
      ]);

      if (ovRes.ok) {
        const ovJson = (await ovRes.json()) as OrgOverviewPayload;
        setOverviewData(ovJson);
        setSettingsForm({
          enabled: ovJson.settings.enabled,
          depositsEnabled: ovJson.settings.depositsEnabled,
          spendingEnabled: ovJson.settings.spendingEnabled,
          minimumDepositKes: ovJson.settings.minimumDepositKes,
          maximumDepositKes: ovJson.settings.maximumDepositKes,
          dailyDepositLimitKes: ovJson.settings.dailyDepositLimitKes,
          monthlyDepositLimitKes: ovJson.settings.monthlyDepositLimitKes,
          singleApprovalLimitKes: ovJson.settings.singleApprovalLimitKes,
          requireIndependentApprovalForAllAdjustments:
            ovJson.settings.requireIndependentApprovalForAllAdjustments,
        });
      } else {
        const errJson = await ovRes.json().catch(() => ({}));
        throw new Error(errJson.error || 'Wallet overview could not be retrieved.');
      }

      if (adjRes?.ok) {
        const aJson = await adjRes.json();
        setAdjustments(aJson.adjustments || []);
      }
      if (recRes?.ok) {
        const rJson = await recRes.json();
        setReconciliation({ runs: rJson.runs || [], exceptions: rJson.exceptions || [] });
      }
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to load wallet administration data.');
    } finally {
      setLoading(false);
    }
  }, [user, currentBusiness, authHeaders, hasPerm, showError]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOverviewAndOps();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOverviewAndOps]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCustomersPage();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCustomersPage]);

  const inspectCustomerWallet = async (walletId: string) => {
    setDrawerOpen(true);
    setDrawerLoading(true);
    setDrawerError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/wallet/customers?walletId=${encodeURIComponent(walletId)}`, {
        headers,
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to load customer wallet details.');
      setDrawerData(json as CustomerWalletDrawerData);
    } catch (err: unknown) {
      setDrawerError(
        err instanceof Error
          ? err.message
          : 'Unable to load customer wallet details. No changes were made.'
      );
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleWalletStatusChange = async (
    walletId: string,
    status: 'ACTIVE' | 'DEPOSITS_SUSPENDED' | 'SPENDING_SUSPENDED' | 'SUSPENDED',
    reason: string
  ) => {
    const headers = await authHeaders();
    const res = await fetch(`/api/wallet/customers/${encodeURIComponent(walletId)}/status`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ status, reason }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json.error || 'Unable to update this wallet status. Please try again.';
      showError(msg);
      throw new Error(msg);
    }
    const label =
      status === 'ACTIVE'
        ? 'Wallet operations reactivated successfully.'
        : status === 'DEPOSITS_SUSPENDED'
        ? 'Wallet deposits have been suspended successfully.'
        : status === 'SPENDING_SUSPENDED'
        ? 'Wallet spending has been suspended successfully.'
        : 'Customer wallet suspended successfully.';
    showSuccess(label);
    await Promise.all([loadOverviewAndOps(), loadCustomersPage(), inspectCustomerWallet(walletId)]);
  };

  const handleRequestAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAdj(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/adjustments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          walletId: adjWalletId,
          direction: adjDirection,
          amountKes: adjAmountKes,
          reason: adjReason,
          evidenceRef: adjEvidenceRef,
          idempotencyKey: `adj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to submit adjustment request.');
      showSuccess('Adjustment request submitted for independent approval. Balance is unchanged until approved.');
      setAdjAmountKes('');
      setAdjReason('');
      setAdjEvidenceRef('');
      await loadOverviewAndOps();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to submit adjustment request.');
    } finally {
      setSubmittingAdj(false);
    }
  };

  const handleConfirmDecideAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjDecisionModal) return;
    setDecidingAdj(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(
        `/api/wallet/adjustments/${encodeURIComponent(adjDecisionModal.adjustmentId)}/decide`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            decision: adjDecisionModal.decision,
            decisionNote: adjDecisionNote.trim(),
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to process adjustment decision.');
      showSuccess(
        adjDecisionModal.decision === 'APPROVE'
          ? 'Adjustment approved and posted to the immutable ledger.'
          : 'Adjustment request rejected.'
      );
      setAdjDecisionModal(null);
      setAdjDecisionNote('');
      await Promise.all([loadOverviewAndOps(), loadCustomersPage()]);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to process adjustment decision.');
    } finally {
      setDecidingAdj(false);
    }
  };

  const handleRunReconciliation = async () => {
    setRunningRecon(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/reconciliation', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'run' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reconciliation could not run.');
      showSuccess(
        `Reconciliation complete: ${json.report.summary.discrepanciesFound} discrepancy(ies), ${json.report.summary.autoRetriedPostings} auto-retried.`
      );
      await loadOverviewAndOps();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Reconciliation could not run.');
    } finally {
      setRunningRecon(false);
    }
  };

  const handleConfirmResolveException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveExcId || resolveNotes.trim().length < 5) {
      showError('Please enter resolution notes of at least 5 characters.');
      return;
    }
    setResolvingExc(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/reconciliation', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'resolve_exception',
          exceptionId: resolveExcId,
          status: 'RESOLVED',
          resolutionNotes: resolveNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to resolve exception.');
      showSuccess('Reconciliation exception marked resolved.');
      setResolveExcId(null);
      setResolveNotes('');
      await loadOverviewAndOps();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to resolve exception.');
    } finally {
      setResolvingExc(false);
    }
  };

  const handleRequestWalletAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !currentBusiness?.id) return;
    setRequestingAccess(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/overview', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'request_access',
          notes: requestNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to submit wallet access request');
      showSuccess('Digital Wallet activation request submitted for Platform Super-Admin review.');
      setRequestNotes('');
      await loadOverviewAndOps();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to submit wallet access request');
    } finally {
      setRequestingAccess(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/overview', {
        method: 'PATCH',
        headers,
        body: JSON.stringify(settingsForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save wallet settings');
      showSuccess('Organization wallet settings saved.');
      await loadOverviewAndOps();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to save wallet settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const ov = overviewData?.overview;
  const entStatus =
    overviewData?.walletEntitlement?.status || (overviewData?.walletEntitled ? 'APPROVED' : 'NOT_REQUESTED');

  const formatMoney = (n: number) =>
    !hasPerm('VIEW_FINANCIAL_METRICS') ? 'KES ••••••' : mask(`KES ${n.toLocaleString()}`);

  return (
    <AdminGuard requiredPermission="VIEW_WALLET_OVERVIEW">
      <SidebarLayout>
        <div className="space-y-6 pb-16">
          <PageHeader
            title="Digital Wallet"
            subtitle={`Prepaid customer rental credit, M-Pesa Till collections, liabilities, and reconciliation for ${currentBusiness?.name || 'Organization'}.`}
            badge={
              overviewData ? (
                <StatusBadge
                  label={
                    !overviewData.platformEnabled
                      ? 'Platform Paused'
                      : entStatus === 'SUSPENDED'
                      ? 'Wallet Suspended'
                      : entStatus === 'PENDING_APPROVAL'
                      ? 'Request Pending'
                      : !overviewData.walletEntitled
                      ? `Entitlement: ${entStatus.replace(/_/g, ' ')}`
                      : overviewData.settings.enabled
                      ? 'Wallet Active'
                      : 'Org Wallet Disabled'
                  }
                  tone={
                    overviewData.walletEntitled && overviewData.settings.enabled && overviewData.platformEnabled
                      ? 'emerald'
                      : 'amber'
                  }
                />
              ) : null
            }
            actions={
              <button
                type="button"
                onClick={() => {
                  void loadOverviewAndOps();
                  void loadCustomersPage();
                }}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            }
          />

          {/* Entitlement Banner */}
          {overviewData && !overviewData.walletEntitled && (
            <div className="bg-[#FFF6E3] border border-[#B7791F]/25 rounded-xl p-4 sm:p-5 space-y-3 text-xs">
              <div>
                <div className="text-sm font-bold text-[#17201D]">
                  Digital Wallet Entitlement: {entStatus.replace(/_/g, ' ')}
                </div>
                <p className="text-[#68736F] mt-0.5">
                  {entStatus === 'PENDING_APPROVAL'
                    ? 'Your request is queued for CycleFlow Super-Admin approval. Customers cannot deposit or pay with Wallet until approved.'
                    : entStatus === 'SUSPENDED'
                    ? `Digital Wallet is currently suspended${overviewData.walletEntitlement?.suspensionReason ? `: ${overviewData.walletEntitlement.suspensionReason}` : '.'}`
                    : entStatus === 'REJECTED'
                    ? `Previous request declined${overviewData.walletEntitlement?.rejectionReason ? `: ${overviewData.walletEntitlement.rejectionReason}` : '.'}`
                    : 'Digital Wallet requires independent Platform Super-Admin approval before customers can deposit or pay.'}
                </p>
              </div>
              {(entStatus === 'NOT_REQUESTED' || entStatus === 'REJECTED' || entStatus === 'DISABLED') &&
                hasPerm('MANAGE_WALLET_SETTINGS') && (
                  <form onSubmit={handleRequestWalletAccess} className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={requestNotes}
                      onChange={(e) => setRequestNotes(e.target.value)}
                      placeholder="Optional business justification / M-Pesa Till verification details…"
                      className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-xs"
                    />
                    <button
                      type="submit"
                      disabled={requestingAccess}
                      className="px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {requestingAccess ? 'Submitting…' : 'Request Digital Wallet Access'}
                    </button>
                  </form>
                )}
            </div>
          )}

          {/* Section Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-[#E2E5E2] pb-3">
            {(
              [
                { id: 'overview', label: 'Overview & Deposits', icon: Wallet, visible: true },
                { id: 'customers', label: 'Customer Wallets', icon: Users, visible: hasPerm('VIEW_WALLET_OVERVIEW') },
                { id: 'adjustments', label: 'Adjustments', icon: ArrowUpDown, visible: hasPerm('VIEW_WALLET_TRANSACTIONS') },
                { id: 'reconciliation', label: 'Reconciliation', icon: Scale, visible: hasPerm('VIEW_WALLET_RECONCILIATION') },
                { id: 'terms', label: 'Terms of Service', icon: FileText, visible: hasPerm('VIEW_WALLET_OVERVIEW') || hasPerm('MANAGE_WALLET_SETTINGS') },
                { id: 'settings', label: 'Controls & Limits', icon: Sliders, visible: hasPerm('MANAGE_WALLET_SETTINGS') },
              ] as const
            )
              .filter((t) => t.visible)
              .map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#174A3A] text-white'
                        : 'bg-white border border-[#E2E5E2] text-[#68736F] hover:text-[#17201D]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
          </div>

          {/* Loading Skeleton */}
          {loading && !overviewData && (
            <div className="space-y-6">
              <MetricsCardsSkeleton count={4} />
              <TableSkeleton rows={6} cols={5} />
            </div>
          )}

          {/* TAB: OVERVIEW (2x2 Mobile KPI Grid + Recent M-Pesa Deposits with Customer Names) */}
          {activeTab === 'overview' && ov && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <StatCard
                  label="M-Pesa Collections"
                  value={formatMoney(ov.totalMpesaCollectionsKes)}
                  pillText={`${ov.counts.succeededDeposits} OK`}
                  accent="blue"
                  hint={`${ov.counts.pendingDeposits} pending Till verification`}
                />
                <StatCard
                  label="Prepaid Liability"
                  value={formatMoney(ov.outstandingPrepaidLiabilityKes)}
                  pillText={`${ov.counts.activeWallets} Active`}
                  accent="amber"
                  hint={`${ov.counts.suspendedWallets} suspended wallet(s)`}
                />
                <StatCard
                  label="Wallet Revenue"
                  value={formatMoney(ov.earnedWalletRentalRevenueKes)}
                  pillText={`${ov.counts.walletRentalPayments} Rentals`}
                  accent="emerald"
                  hint="Recognized after checkout settlement"
                />
                <StatCard
                  label="Journals & Checks"
                  value={ov.journalsBalanced ? 'Balanced' : 'Unbalanced'}
                  pillText={`${ov.counts.openExceptions} Open`}
                  accent={ov.journalsBalanced && ov.counts.openExceptions === 0 ? 'emerald' : 'red'}
                  hint={`Net adj: ${formatMoney(ov.netAdjustmentsKes)}`}
                />
              </div>

              <RecentDepositsTable
                deposits={overviewData?.recentDeposits || []}
                failedCount={ov.counts.failedDeposits}
                postedCount={ov.counts.postedDeposits}
                onInspectCustomer={(id) => void inspectCustomerWallet(id)}
              />
            </div>
          )}

          {/* TAB: CUSTOMER WALLETS (Canonical Directory + Cursor Pagination + Side Drawer) */}
          {activeTab === 'customers' && (
            <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
              <div className="p-4 border-b border-[#E2E5E2] bg-[#F8F9F8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-lg">
                  <Search className="w-4 h-4 text-[#68736F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search by customer name, phone (+254 / 07), reg no, or ID…"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    className="w-full pl-9 pr-8 py-2 bg-white border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B]"
                  />
                  {customerSearch && (
                    <button
                      type="button"
                      onClick={() => setCustomerSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#68736F] hover:text-[#17201D] cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {!debouncedSearch && (
                  <div className="flex items-center gap-2 text-xs text-[#68736F]">
                    <span>Rows:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCursorStack([]);
                        setCurrentCursor(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#17201D] font-semibold text-xs"
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                    </select>
                  </div>
                )}
              </div>

              {searchTruncated && (
                <div className="px-4 py-2 bg-[#FFF6E3] border-b border-[#B7791F]/20 text-[11px] text-[#9C6514]">
                  Showing the first 50 matches. Refine your search query (full phone, reg no, or ID) to narrow results.
                </div>
              )}

              {walletsLoading ? (
                <div className="p-4">
                  <TableSkeleton rows={6} cols={4} />
                </div>
              ) : wallets.length === 0 ? (
                <EmptyState
                  icon={<Users className="w-5 h-5" />}
                  title="No customer records found"
                  description={
                    debouncedSearch
                      ? `No customers in ${currentBusiness?.name || 'this organization'} matched "${debouncedSearch}".`
                      : 'Registered customers will appear here automatically once added in Customers or Portal.'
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
                          <th className="py-2.5 px-4 font-semibold">Reg / Ref</th>
                          <th className="py-2.5 px-4 font-semibold">Available Balance</th>
                          <th className="py-2.5 px-4 font-semibold">Wallet Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E5E2]">
                        {wallets.map((w) => (
                          <tr
                            key={w.walletId}
                            onClick={() => void inspectCustomerWallet(w.walletId)}
                            className="hover:bg-[#FDFBF7] cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-bold text-[#17201D]">{w.customerName}</td>
                            <td className="py-3 px-4 font-mono text-[#68736F]">{w.customerPhone || '—'}</td>
                            <td className="py-3 px-4 font-mono text-[#68736F]">{w.registrationNumber || '—'}</td>
                            <td className="py-3 px-4 font-mono font-bold text-[#087F5B]">
                              {!hasPerm('VIEW_FINANCIAL_METRICS')
                                ? 'KES ••••••'
                                : hideFinancials
                                ? mask(`KES ${w.availableBalanceKes}`)
                                : `KES ${w.availableBalanceKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}`}
                            </td>
                            <td className="py-3 px-4">
                              <StatusBadge
                                label={w.hasWalletActivity ? w.status.replace(/_/g, ' ') : 'READY (KES 0)'}
                                tone={
                                  !w.hasWalletActivity
                                    ? 'slate'
                                    : w.status === 'ACTIVE'
                                    ? 'emerald'
                                    : w.status.includes('SUSPENDED_')
                                    ? 'amber'
                                    : 'red'
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden divide-y divide-[#E2E5E2]">
                    {wallets.map((w) => (
                      <div
                        key={w.walletId}
                        onClick={() => void inspectCustomerWallet(w.walletId)}
                        className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#FDFBF7] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#17201D] truncate">{w.customerName}</p>
                          <p className="text-[11px] font-mono text-[#68736F]">
                            {w.customerPhone || '—'}
                            {w.registrationNumber ? ` • ${w.registrationNumber}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <p className="text-xs font-mono font-bold text-[#087F5B]">
                            {!hasPerm('VIEW_FINANCIAL_METRICS')
                              ? 'KES ••••••'
                              : hideFinancials
                              ? mask(`KES ${w.availableBalanceKes}`)
                              : `KES ${w.availableBalanceKes.toLocaleString('en-KE', { minimumFractionDigits: 2 })}`}
                          </p>
                          <StatusBadge
                            label={w.hasWalletActivity ? w.status.replace(/_/g, ' ') : 'READY'}
                            tone={!w.hasWalletActivity ? 'slate' : w.status === 'ACTIVE' ? 'emerald' : 'amber'}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Cursor Pagination Bar */}
                  {!debouncedSearch && (
                    <div className="px-4 py-3 border-t border-[#E2E5E2] bg-[#FDFBF7] flex items-center justify-between text-xs">
                      <span className="text-[#68736F]">
                        Page <strong className="font-mono text-[#17201D]">{cursorStack.length + 1}</strong> •{' '}
                        {wallets.length} customer(s)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={cursorStack.length === 0 || walletsLoading}
                          onClick={() => {
                            const nextStack = [...cursorStack];
                            const prev = nextStack.pop() || null;
                            setCursorStack(nextStack);
                            setCurrentCursor(prev);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" /> Previous
                        </button>
                        <button
                          type="button"
                          disabled={!nextCursor || walletsLoading}
                          onClick={() => {
                            if (!nextCursor) return;
                            setCursorStack((prev) => [...prev, currentCursor || '']);
                            setCurrentCursor(nextCursor);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          Next <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB: ADJUSTMENTS */}
          {activeTab === 'adjustments' && (
            <div className="grid lg:grid-cols-3 gap-5">
              {hasPerm('REQUEST_WALLET_ADJUSTMENT') && (
                <form
                  onSubmit={handleRequestAdjustment}
                  className="bg-white border border-[#E2E5E2] rounded-xl p-5 space-y-3.5"
                >
                  <h3 className="text-sm font-bold text-[#17201D]">Request Compensating Adjustment</h3>
                  <p className="text-[11px] text-[#68736F]">
                    Balances cannot be overwritten directly. Approved adjustments post an immutable ledger entry and balanced journal.
                  </p>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#68736F] mb-1">Customer Wallet</label>
                    <select
                      required
                      value={adjWalletId}
                      onChange={(e) => setAdjWalletId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] text-xs bg-[#FDFBF7]"
                    >
                      <option value="">Select customer from directory…</option>
                      {wallets.map((w) => (
                        <option key={w.walletId} value={w.walletId}>
                          {w.customerName} ({w.customerPhone || w.walletId}) — KES {w.availableBalanceKes}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#68736F] mb-1">Direction</label>
                      <select
                        value={adjDirection}
                        onChange={(e) => setAdjDirection(e.target.value as 'CREDIT' | 'DEBIT')}
                        className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] text-xs bg-[#FDFBF7]"
                      >
                        <option value="CREDIT">Credit (+)</option>
                        <option value="DEBIT">Debit (-)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#68736F] mb-1">Amount (KES)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        required
                        value={adjAmountKes}
                        onChange={(e) => setAdjAmountKes(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] text-xs font-mono bg-[#FDFBF7]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#68736F] mb-1">Supporting Ref / Receipt</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. M-Pesa receipt or dispute ticket ID"
                      value={adjEvidenceRef}
                      onChange={(e) => setAdjEvidenceRef(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] text-xs bg-[#FDFBF7]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#68736F] mb-1">Audit Reason</label>
                    <textarea
                      required
                      rows={3}
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] text-xs bg-[#FDFBF7]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingAdj}
                    className="w-full py-2.5 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {submittingAdj ? 'Submitting…' : 'Submit Adjustment Request'}
                  </button>
                </form>
              )}

              <div className="lg:col-span-2 bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E2E5E2] bg-[#F8F9F8]">
                  <h3 className="text-sm font-bold text-[#17201D]">Adjustment Requests &amp; Audit Trail</h3>
                </div>
                <div className="divide-y divide-[#E2E5E2]">
                  {adjustments.map((a) => (
                    <div
                      key={a.adjustmentId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-[#17201D]">
                            {a.direction === 'CREDIT' ? '+' : '-'}KES {a.amountKes.toLocaleString()}
                          </span>
                          <span className="text-[#68736F]">for {a.customerName}</span>
                          <StatusBadge label={a.status} />
                        </div>
                        <p className="text-[#68736F]">
                          Reason: {a.reason} (Ref: <code className="text-[#17201D]">{a.evidenceRef}</code>)
                        </p>
                        <p className="text-[10px] text-[#68736F]">
                          Requested by {a.requestedByEmail} {a.approvedByEmail ? `• Decided by ${a.approvedByEmail}` : ''}
                        </p>
                      </div>
                      {a.status === 'PENDING_APPROVAL' && hasPerm('APPROVE_WALLET_ADJUSTMENT') && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjDecisionNote('');
                              setAdjDecisionModal({ adjustmentId: a.adjustmentId, decision: 'APPROVE' });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] text-white font-bold cursor-pointer inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjDecisionNote('');
                              setAdjDecisionModal({ adjustmentId: a.adjustmentId, decision: 'REJECT' });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#FDECEC] text-[#C24141] font-bold cursor-pointer inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {adjustments.length === 0 && (
                    <EmptyState
                      title="No adjustment requests"
                      description="Manual credit/debit adjustment requests appear here for dual-control approval."
                      className="border-0 rounded-none"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: RECONCILIATION */}
          {activeTab === 'reconciliation' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#68736F]">
                  Verifies M-Pesa deposits, immutable ledger entries, balanced financial journals, and rental payments.
                </p>
                {hasPerm('RUN_WALLET_RECONCILIATION') && (
                  <button
                    type="button"
                    disabled={runningRecon}
                    onClick={handleRunReconciliation}
                    className="px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    {runningRecon ? 'Running Reconciliation…' : 'Run Organization Reconciliation Now'}
                  </button>
                )}
              </div>

              <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E2E5E2] bg-[#F8F9F8]">
                  <h3 className="text-sm font-bold text-[#17201D]">
                    Traceable Exceptions ({reconciliation.exceptions.length})
                  </h3>
                </div>
                <div className="divide-y divide-[#E2E5E2]">
                  {reconciliation.exceptions.map((ex) => (
                    <div
                      key={ex.exceptionId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusBadge label={`${ex.severity} • ${ex.category}`} tone="red" />
                          <StatusBadge label={ex.status} />
                        </div>
                        <p className="font-semibold text-[#17201D]">{ex.summary}</p>
                        {ex.resolutionNotes && (
                          <p className="text-[11px] text-[#087F5B]">
                            Resolution: {ex.resolutionNotes} (by {ex.resolvedBy})
                          </p>
                        )}
                      </div>
                      {ex.status !== 'RESOLVED' && hasPerm('RESOLVE_WALLET_EXCEPTIONS') && (
                        <button
                          type="button"
                          onClick={() => {
                            setResolveNotes('');
                            setResolveExcId(ex.exceptionId);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] hover:bg-stone-50 font-bold text-[#17201D] cursor-pointer shrink-0"
                        >
                          Resolve Exception
                        </button>
                      )}
                    </div>
                  ))}
                  {reconciliation.exceptions.length === 0 && (
                    <EmptyState
                      title="No reconciliation exceptions"
                      description="All deposits, wallet balances, and rental settlements are aligned."
                      className="border-0 rounded-none"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: TERMS OF SERVICE */}
          {activeTab === 'terms' && (
            <WalletTermsManager
              authHeaders={authHeaders}
              walletEntitled={Boolean(overviewData?.walletEntitled)}
              canManageSettings={hasPerm('MANAGE_WALLET_SETTINGS')}
            />
          )}

          {/* TAB: SETTINGS */}
          {activeTab === 'settings' && settingsForm && (
            <form
              onSubmit={handleSaveSettings}
              className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 max-w-2xl space-y-4"
            >
              <h3 className="text-sm font-bold text-[#17201D]">Organization Wallet Controls &amp; Limits</h3>
              <div className="space-y-2.5 text-xs">
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
                  <span className="font-semibold text-[#17201D]">Enable Digital Wallet for Organization</span>
                  <input
                    type="checkbox"
                    checked={settingsForm.enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, enabled: e.target.checked })}
                    className="accent-[#087F5B]"
                  />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
                  <span className="font-semibold text-[#17201D]">Allow New M-Pesa Deposits</span>
                  <input
                    type="checkbox"
                    checked={settingsForm.depositsEnabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, depositsEnabled: e.target.checked })}
                    className="accent-[#087F5B]"
                  />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
                  <span className="font-semibold text-[#17201D]">Allow Wallet Spending on Rentals</span>
                  <input
                    type="checkbox"
                    checked={settingsForm.spendingEnabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, spendingEnabled: e.target.checked })}
                    className="accent-[#087F5B]"
                  />
                </label>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#68736F] mb-1">Minimum Deposit (KES)</label>
                  <input
                    type="number"
                    value={settingsForm.minimumDepositKes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, minimumDepositKes: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#68736F] mb-1">Maximum Single Deposit (KES)</label>
                  <input
                    type="number"
                    value={settingsForm.maximumDepositKes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, maximumDepositKes: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#68736F] mb-1">Daily Deposit Limit (KES)</label>
                  <input
                    type="number"
                    value={settingsForm.dailyDepositLimitKes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, dailyDepositLimitKes: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#68736F] mb-1">Monthly Deposit Limit (KES)</label>
                  <input
                    type="number"
                    value={settingsForm.monthlyDepositLimitKes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, monthlyDepositLimitKes: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {savingSettings ? 'Saving…' : 'Save Wallet Settings'}
              </button>
            </form>
          )}
        </div>

        {/* Customer Wallet Quick-Action Side Drawer */}
        <CustomerWalletDrawer
          isOpen={drawerOpen}
          loading={drawerLoading}
          errorMessage={drawerError}
          data={drawerData}
          businessName={currentBusiness?.name || 'Organization'}
          hideFinancials={hideFinancials}
          canManageStatus={hasPerm('MANAGE_WALLET_STATUS')}
          canRequestAdjustment={hasPerm('REQUEST_WALLET_ADJUSTMENT')}
          canViewReconciliation={hasPerm('VIEW_WALLET_RECONCILIATION')}
          onClose={() => setDrawerOpen(false)}
          onStatusChange={handleWalletStatusChange}
          onRequestAdjustment={(walletId) => {
            setAdjWalletId(walletId);
            setActiveTab('adjustments');
          }}
          onOpenReconciliation={() => {
            setDrawerOpen(false);
            setActiveTab('reconciliation');
          }}
        />

        {/* Adjustment Decision Modal */}
        <ModalShell
          isOpen={Boolean(adjDecisionModal)}
          onClose={() => !decidingAdj && setAdjDecisionModal(null)}
          title={adjDecisionModal?.decision === 'APPROVE' ? 'Approve Wallet Adjustment' : 'Reject Wallet Adjustment'}
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleConfirmDecideAdjustment} className="space-y-3 text-xs">
            <p className="text-[#68736F]">
              {adjDecisionModal?.decision === 'APPROVE'
                ? 'Approving posts an immutable ledger entry and balanced financial journal.'
                : 'Rejecting closes this request with zero balance changes.'}
            </p>
            <div>
              <label className="block font-semibold text-[#17201D] mb-1">Decision Note (optional)</label>
              <textarea
                rows={3}
                value={adjDecisionNote}
                onChange={(e) => setAdjDecisionNote(e.target.value)}
                placeholder="Audit note for verification log…"
                className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={decidingAdj}
                onClick={() => setAdjDecisionModal(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E2E5E2] font-semibold text-[#68736F] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={decidingAdj}
                className={`px-4 py-2 rounded-lg font-bold text-white cursor-pointer disabled:opacity-50 ${
                  adjDecisionModal?.decision === 'APPROVE'
                    ? 'bg-[#087F5B] hover:bg-[#075E4A]'
                    : 'bg-[#C24141] hover:bg-red-700'
                }`}
              >
                {decidingAdj ? 'Processing…' : 'Confirm'}
              </button>
            </div>
          </form>
        </ModalShell>

        {/* Exception Resolution Modal */}
        <ModalShell
          isOpen={Boolean(resolveExcId)}
          onClose={() => !resolvingExc && setResolveExcId(null)}
          title="Resolve Reconciliation Exception"
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleConfirmResolveException} className="space-y-3 text-xs">
            <p className="text-[#68736F]">
              Record your investigation findings before closing this exception in the audit log.
            </p>
            <div>
              <label className="block font-semibold text-[#17201D] mb-1">Resolution Audit Notes (min 5 chars)</label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={resolveNotes}
                onChange={(e) => setResolveNotes(e.target.value)}
                placeholder="Describe verified cause and corrective action…"
                className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={resolvingExc}
                onClick={() => setResolveExcId(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E2E5E2] font-semibold text-[#68736F] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resolvingExc}
                className="px-4 py-2 rounded-lg bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {resolvingExc ? 'Saving…' : 'Mark Resolved'}
              </button>
            </div>
          </form>
        </ModalShell>
      </SidebarLayout>
    </AdminGuard>
  );
}
