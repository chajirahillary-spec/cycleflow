'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import StatCard from '@/components/ui/StatCard';
import PageHeader from '@/components/ui/PageHeader';
import ModalShell from '@/components/ui/ModalShell';
import {
  Wallet,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  Play,
  XCircle,
  PauseCircle,
  PlayCircle,
  Clock,
} from 'lucide-react';

interface WalletEntitlementSummary {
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

interface PlatformOrgWalletRow {
  businessId: string;
  name: string;
  normalizedOrgStatus?: string;
  mpesaEnabled?: boolean;
  walletEnabled?: boolean;
  walletEntitlement?: WalletEntitlementSummary;
  overview: {
    totalMpesaCollectionsKes: number;
    outstandingPrepaidLiabilityKes: number;
    earnedWalletRentalRevenueKes: number;
    counts: {
      totalWallets: number;
      openExceptions: number;
    };
  };
}

interface PlatformWalletPayload {
  platformConfig?: {
    platformEnabled?: boolean;
  };
  platformTotals?: {
    totalMpesaCollectionsKes: number;
    outstandingPrepaidLiabilityKes: number;
    totalRentalCreditConsumedKes: number;
    totalWallets: number;
    openExceptions: number;
  };
  orgCounts?: {
    approvedForWallet: number;
    walletEnabled: number;
    walletDisabled: number;
    walletSuspended: number;
    pendingRequests: number;
    orgsWithReconciliationIssues: number;
  };
  organizations?: PlatformOrgWalletRow[];
}

type WalletGovernanceAction =
  | 'approve_wallet'
  | 'reject_wallet'
  | 'enable_wallet'
  | 'disable_wallet'
  | 'suspend_wallet'
  | 'reactivate_wallet';

const ENTITLEMENT_BADGE: Record<string, string> = {
  NOT_REQUESTED: 'bg-stone-100 text-stone-700 border-stone-200',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-[#EAF7F2] text-[#087F5B] border-[#087F5B]/30',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  SUSPENDED: 'bg-red-50 text-red-700 border-red-200',
  DISABLED: 'bg-stone-200 text-stone-700 border-stone-300',
};

export default function PlatformWalletTab() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PlatformWalletPayload | null>(null);
  const [updatingOrgId, setUpdatingOrgId] = useState<string | null>(null);
  const [togglingGlobal, setTogglingGlobal] = useState(false);

  const [modalAction, setModalAction] = useState<{
    org: PlatformOrgWalletRow;
    action: WalletGovernanceAction;
    title: string;
    requireReason: boolean;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [submittingModal, setSubmittingModal] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    await Promise.resolve();
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/wallet', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load platform wallet metrics');
      setData(json as PlatformWalletPayload);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to load platform wallet metrics');
    } finally {
      setLoading(false);
    }
  }, [user, showError]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const handleTogglePlatform = async () => {
    if (!user || !data) return;
    setTogglingGlobal(true);
    try {
      const token = await user.getIdToken();
      const nextVal = !data.platformConfig?.platformEnabled;
      const res = await fetch('/api/platform/wallet', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ platformEnabled: nextVal }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update platform flag');
      showSuccess(`Digital Wallet ${nextVal ? 'enabled' : 'paused'} platform-wide.`);
      await load();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to update platform flag');
    } finally {
      setTogglingGlobal(false);
    }
  };

  const runWalletGovernance = async (org: PlatformOrgWalletRow, action: WalletGovernanceAction, reason?: string) => {
    if (!user) return;
    setUpdatingOrgId(org.businessId);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/governance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action,
          businessId: org.businessId,
          reason: reason?.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update wallet entitlement');
      showSuccess(`Digital Wallet entitlement updated for ${org.name}.`);
      await load();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to update wallet entitlement');
    } finally {
      setUpdatingOrgId(null);
    }
  };

  const handleConfirmModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalAction) return;
    if (modalAction.requireReason && reasonInput.trim().length < 4) {
      showError('Please enter a valid audit reason (min 4 characters).');
      return;
    }
    setSubmittingModal(true);
    try {
      await runWalletGovernance(modalAction.org, modalAction.action, reasonInput);
      setModalAction(null);
      setReasonInput('');
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleReconcileOrg = async (businessId: string) => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/wallet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ businessId, action: 'reconcile-org' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reconciliation failed');
      showSuccess(
        `Reconciled ${businessId}: ${json.report.summary.discrepanciesFound} discrepancy(ies), ${json.report.summary.autoRetriedPostings} retried.`
      );
      await load();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Reconciliation failed');
    }
  };

  if (loading && !data) {
    return (
      <div className="py-12 text-center text-xs text-[#68736F]">
        Loading platform-wide Digital Wallet health…
      </div>
    );
  }

  const totals = data?.platformTotals;
  const orgCounts = data?.orgCounts;
  const platEnabled = Boolean(data?.platformConfig?.platformEnabled);
  const allOrgs = data?.organizations || [];
  const pendingWalletRequests = allOrgs.filter(
    (o) => o.walletEntitlement?.status === 'PENDING_APPROVAL'
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      <PageHeader
        title="Digital Wallet Platform Oversight"
        subtitle="Platform-wide kill-switch, independent entitlement approvals, liabilities vs revenue, and reconciliation."
        actions={
          <button
            type="button"
            onClick={() => load()}
            className="px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* Platform Kill Switch */}
      <div className="p-5 rounded-xl bg-[#0E2E25] text-white border border-[#21634D] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <span className="text-sm font-bold">Platform-Wide Digital Wallet Transactions</span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                platEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {platEnabled ? 'ACTIVE' : 'PAUSED'}
            </span>
          </div>
          <p className="text-xs text-[#DCEBE4]/80 font-mono">
            Disabling stops new deposits and wallet spending across all organizations while preserving existing balances and ledgers.
          </p>
        </div>
        <button
          type="button"
          disabled={togglingGlobal}
          onClick={handleTogglePlatform}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0 ${
            platEnabled
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          }`}
        >
          {togglingGlobal ? 'Updating…' : platEnabled ? 'Pause Platform Wallet' : 'Enable Platform Wallet'}
        </button>
      </div>

      {totals && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Platform Wallet Collections"
            value={`KES ${totals.totalMpesaCollectionsKes.toLocaleString()}`}
            accent="blue"
            hint="Verified M-Pesa deposits to org Tills"
          />
          <StatCard
            label="Outstanding Prepaid Liability"
            value={`KES ${totals.outstandingPrepaidLiabilityKes.toLocaleString()}`}
            accent="amber"
            hint={`${totals.totalWallets} total customer wallets`}
          />
          <StatCard
            label="Wallet Rental Consumption"
            value={`KES ${totals.totalRentalCreditConsumedKes.toLocaleString()}`}
            accent="emerald"
            hint="Settled rental service revenue"
          />
          <StatCard
            label="Open Wallet Exceptions"
            value={totals.openExceptions}
            accent={totals.openExceptions === 0 ? 'emerald' : 'red'}
            hint={`${orgCounts?.orgsWithReconciliationIssues ?? 0} org(s) with issues`}
          />
        </div>
      )}

      {orgCounts && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3">
            <div className="text-[10px] font-mono uppercase text-[#68736F]">Approved / Active</div>
            <div className="text-lg font-bold font-mono text-[#087F5B] mt-0.5">{orgCounts.walletEnabled}</div>
          </div>
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3">
            <div className="text-[10px] font-mono uppercase text-[#68736F]">Pending Requests</div>
            <div className="text-lg font-bold font-mono text-amber-700 mt-0.5">{orgCounts.pendingRequests}</div>
          </div>
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3">
            <div className="text-[10px] font-mono uppercase text-[#68736F]">Suspended Wallets</div>
            <div className="text-lg font-bold font-mono text-rose-700 mt-0.5">{orgCounts.walletSuspended}</div>
          </div>
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3">
            <div className="text-[10px] font-mono uppercase text-[#68736F]">Disabled</div>
            <div className="text-lg font-bold font-mono text-stone-700 mt-0.5">{orgCounts.walletDisabled}</div>
          </div>
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3">
            <div className="text-[10px] font-mono uppercase text-[#68736F]">Recon Alerts</div>
            <div className="text-lg font-bold font-mono text-red-700 mt-0.5">{orgCounts.orgsWithReconciliationIssues}</div>
          </div>
        </div>
      )}

      {/* Pending Digital Wallet Access Requests */}
      {pendingWalletRequests.length > 0 && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
            <Clock className="w-4 h-4 text-amber-700" />
            <span>{pendingWalletRequests.length} Organization Digital Wallet Access Request(s) Pending Review</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {pendingWalletRequests.map((org) => (
              <div
                key={`wreq-${org.businessId}`}
                className="bg-white border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="font-bold text-[#17201D]">{org.name}</div>
                  <div className="font-mono text-[10px] text-[#68736F]">
                    Requested by {org.walletEntitlement?.requestedByEmail || 'Org Owner'}
                  </div>
                  {org.walletEntitlement?.requestNotes && (
                    <div className="text-[11px] text-stone-700">{org.walletEntitlement.requestNotes}</div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={updatingOrgId === org.businessId}
                    onClick={() => runWalletGovernance(org, 'approve_wallet')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#087F5B] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    disabled={updatingOrgId === org.businessId}
                    onClick={() =>
                      setModalAction({
                        org,
                        action: 'reject_wallet',
                        title: 'Reject Digital Wallet Access Request',
                        requireReason: true,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Organization Controls */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E5E2] bg-[#F8F9F8]">
          <h3 className="text-sm font-bold text-[#17201D]">Organization Wallet Entitlements &amp; Financial Health</h3>
        </div>
        <div className="divide-y divide-[#E2E5E2]">
          {allOrgs.map((org: PlatformOrgWalletRow) => {
            const ov = org.overview;
            const ent = org.walletEntitlement?.status || (org.walletEnabled ? 'APPROVED' : 'NOT_REQUESTED');
            const isUpdating = updatingOrgId === org.businessId;
            return (
              <div
                key={org.businessId}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-[#17201D]">{org.name}</span>
                    <span className="font-mono text-[10px] text-[#68736F]">({org.businessId})</span>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${
                        ENTITLEMENT_BADGE[ent] || 'bg-stone-100 text-stone-700 border-stone-200'
                      }`}
                    >
                      Wallet: {ent}
                    </span>
                    {org.normalizedOrgStatus && org.normalizedOrgStatus !== 'APPROVED' && (
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold">
                        Org: {org.normalizedOrgStatus}
                      </span>
                    )}
                    {!org.mpesaEnabled && (
                      <span className="px-2 py-0.5 rounded bg-[#FFF6E3] text-[#B7791F] text-[10px] font-bold">
                        M-Pesa Disabled
                      </span>
                    )}
                    {ov.counts.openExceptions > 0 ? (
                      <span className="px-2 py-0.5 rounded bg-[#FDECEC] text-[#C24141] text-[10px] font-bold inline-flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" /> {ov.counts.openExceptions} Exception(s)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-[#EAF7F2] text-[#087F5B] text-[10px] font-bold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Reconciled
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-[#68736F] font-mono">
                    <span>Collections: KES {ov.totalMpesaCollectionsKes.toLocaleString()}</span>
                    <span>Liability: KES {ov.outstandingPrepaidLiabilityKes.toLocaleString()}</span>
                    <span>Consumed: KES {ov.earnedWalletRentalRevenueKes.toLocaleString()}</span>
                    <span>Wallets: {ov.counts.totalWallets}</span>
                    {org.walletEntitlement?.approvedByEmail && (
                      <span>Approved by {org.walletEntitlement.approvedByEmail}</span>
                    )}
                  </div>
                  {(org.walletEntitlement?.suspensionReason || org.walletEntitlement?.rejectionReason || org.walletEntitlement?.disableReason) && (
                    <div className="text-[11px] text-rose-700">
                      Note:{' '}
                      {org.walletEntitlement.suspensionReason ||
                        org.walletEntitlement.rejectionReason ||
                        org.walletEntitlement.disableReason}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleReconcileOrg(org.businessId)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] hover:bg-stone-50 font-semibold text-[#17201D] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3 text-[#087F5B]" /> Reconcile
                  </button>

                  {ent === 'PENDING_APPROVAL' && (
                    <>
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => runWalletGovernance(org, 'approve_wallet')}
                        className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white font-bold cursor-pointer"
                      >
                        Approve Wallet
                      </button>
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() =>
                          setModalAction({
                            org,
                            action: 'reject_wallet',
                            title: 'Reject Wallet Request',
                            requireReason: true,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {(ent === 'NOT_REQUESTED' || ent === 'REJECTED' || ent === 'DISABLED') && (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => runWalletGovernance(org, 'enable_wallet')}
                      className="px-3 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 font-bold cursor-pointer"
                    >
                      Enable Wallet
                    </button>
                  )}

                  {ent === 'APPROVED' && (
                    <>
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() =>
                          setModalAction({
                            org,
                            action: 'suspend_wallet',
                            title: 'Suspend Digital Wallet Feature',
                            requireReason: true,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <PauseCircle className="w-3 h-3" /> Suspend Wallet
                      </button>
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() =>
                          setModalAction({
                            org,
                            action: 'disable_wallet',
                            title: 'Disable Digital Wallet Feature',
                            requireReason: true,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-stone-100 text-stone-700 border border-stone-300 font-semibold cursor-pointer"
                      >
                        Disable
                      </button>
                    </>
                  )}

                  {ent === 'SUSPENDED' && (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => runWalletGovernance(org, 'reactivate_wallet')}
                      className="px-3 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <PlayCircle className="w-3 h-3" /> Reactivate Wallet
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Audit Reason Modal */}
      <ModalShell
        isOpen={Boolean(modalAction)}
        onClose={() => setModalAction(null)}
        title={modalAction?.title || ''}
        subtitle={modalAction?.org.name}
        maxWidthClass="max-w-md"
      >
        {modalAction && (
          <form onSubmit={handleConfirmModal} className="space-y-4">
            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-[#17201D]">Audit Reason *</label>
              <textarea
                rows={3}
                required
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="State compliance, risk, or operational reason..."
                className="w-full px-3 py-2 rounded-xl border border-[#E2E5E2] text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingModal}
                className="px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {submittingModal ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}
