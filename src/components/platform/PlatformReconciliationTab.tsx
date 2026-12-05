'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import {
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  Scale,
  ShieldCheck,
  Wrench,
} from 'lucide-react';

interface BusinessOption {
  id: string;
  name: string;
}

interface ReconciliationRunSummary {
  id: string;
  mode?: string;
  triggeredBy?: string;
  createdAt?: string | { _seconds?: number };
  totalAnomalies?: number;
  classACount?: number;
  appliedCount?: number;
  summary?: {
    scannedBookings?: number;
    anomaliesFound?: number;
    repairedCount?: number;
  };
}

interface IntegrityReport {
  businessId: string;
  counts?: {
    customers?: number;
    wallets?: number;
    walletDeposits?: number;
  };
  issues?: {
    missingStatusCount?: number;
    missingSearchIndexCount?: number;
    missingCanonicalPhoneCount?: number;
    duplicatePhoneGroupsCount?: number;
    unlinkedDepositsCount?: number;
    missingCustomerNameDepositsCount?: number;
  };
}

export default function PlatformReconciliationTab({
  businesses,
}: {
  businesses: BusinessOption[];
}) {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [selectedBizId, setSelectedBizId] = useState<string>(businesses[0]?.id || '');
  const [runsLoading, setRunsLoading] = useState(true);
  const [runs, setRuns] = useState<ReconciliationRunSummary[]>([]);
  const [previewReport, setPreviewReport] = useState<Record<string, unknown> | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);

  const [integrityLoading, setIntegrityLoading] = useState(false);
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);
  const [repairBusy, setRepairBusy] = useState(false);

  const effectiveBizId = selectedBizId || businesses[0]?.id || '';

  const loadRuns = useCallback(async () => {
    if (!user) return;
    setRunsLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/reconciliation', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.runs) {
        setRuns(json.runs);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setRunsLoading(false);
    }
  }, [user]);

  const loadIntegrity = useCallback(
    async (bizId: string) => {
      if (!user || !bizId) return;
      setIntegrityLoading(true);
      try {
        const token = await user.getIdToken();
        const res = await fetch(
          `/api/platform/data-integrity?businessId=${encodeURIComponent(bizId)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }
        );
        const json = await res.json().catch(() => null);
        if (res.ok && json) {
          setIntegrityReport(json as IntegrityReport);
        } else {
          setIntegrityReport(null);
        }
      } catch {
        setIntegrityReport(null);
      } finally {
        setIntegrityLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRuns();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRuns]);

  useEffect(() => {
    if (!effectiveBizId) return;
    const t = setTimeout(() => {
      void loadIntegrity(effectiveBizId);
    }, 0);
    return () => clearTimeout(t);
  }, [effectiveBizId, loadIntegrity]);

  const handlePreviewReconciliation = async () => {
    if (!user) return;
    setPreviewBusy(true);
    try {
      const token = await user.getIdToken();
      const qs = new URLSearchParams({ preview: 'true' });
      if (effectiveBizId) qs.set('businessId', effectiveBizId);
      const res = await fetch(`/api/platform/reconciliation?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'Dry-run reconciliation failed');
      setPreviewReport(json.report || {});
      showSuccess('Dry-run reconciliation scan complete.');
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Dry-run reconciliation failed');
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleApplyClassARepairs = async () => {
    if (!user) return;
    setApplyBusy(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/reconciliation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: 'apply',
          confirmApply: true,
          applyClasses: ['CLASS_A'],
          businessId: effectiveBizId || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'Reconciliation repair failed');
      setPreviewReport(json.report || {});
      setConfirmApplyOpen(false);
      showSuccess('Safe Class-A reconciliation repairs applied and audited.');
      await loadRuns();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to apply repairs');
    } finally {
      setApplyBusy(false);
    }
  };

  const handleDataIntegrityRepair = async (
    action: 'repair_customers' | 'backfill_deposit_names'
  ) => {
    if (!user || !effectiveBizId) return;
    setRepairBusy(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/data-integrity', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, businessId: effectiveBizId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'Integrity repair failed');
      showSuccess(
        action === 'repair_customers'
          ? 'Customer search & canonical phone indexes repaired.'
          : 'Deposit customer names backfilled cleanly.'
      );
      await loadIntegrity(effectiveBizId);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Repair failed');
    } finally {
      setRepairBusy(false);
    }
  };

  const issues = integrityReport?.issues || {};
  const totalDataIssues =
    (issues.missingStatusCount || 0) +
    (issues.missingSearchIndexCount || 0) +
    (issues.missingCanonicalPhoneCount || 0) +
    (issues.missingCustomerNameDepositsCount || 0);

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      <PageHeader
        title="Financial Reconciliation & Data Integrity"
        subtitle="Audit cross-ledger consistency, preview anomalies safely before writing, and repair non-financial search/customer indexes."
        badge={<StatusBadge label="Audit Guarded" tone="emerald" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={effectiveBizId}
              onChange={(e) => setSelectedBizId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#E2E5E2] bg-white text-xs font-semibold text-[#17201D]"
            >
              <option value="">All Organizations</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handlePreviewReconciliation}
              disabled={previewBusy}
              className="px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${previewBusy ? 'animate-spin' : ''}`} />
              <span>Run Dry-Run Scan</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmApplyOpen(true)}
              disabled={applyBusy}
              className="px-3.5 py-2 rounded-xl bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Apply Class-A Repairs</span>
            </button>
          </div>
        }
      />

      {/* Integrity Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Customer Records"
          value={integrityReport?.counts?.customers ?? (integrityLoading ? '...' : 0)}
          accent="slate"
        />
        <StatCard
          label="Wallets Tracked"
          value={integrityReport?.counts?.wallets ?? (integrityLoading ? '...' : 0)}
          accent="blue"
        />
        <StatCard
          label="Index / Phone Gaps"
          value={totalDataIssues}
          accent={totalDataIssues > 0 ? 'amber' : 'emerald'}
          pillText={totalDataIssues === 0 ? 'Clean' : 'Repairable'}
        />
        <StatCard
          label="Recent Audit Runs"
          value={runs.length}
          accent="emerald"
        />
      </div>

      {/* Preview Report Card */}
      {previewReport && (
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#17201D]">
              <Scale className="w-4 h-4 text-[#087F5B]" />
              <span>Dry-Run Reconciliation Preview</span>
            </div>
            <StatusBadge label="Non-Destructive" tone="emerald" />
          </div>
          <pre className="text-[11px] font-mono bg-[#FDFBF7] border border-[#E2E5E2] rounded-xl p-3.5 overflow-x-auto max-h-64 text-[#17201D]">
            {JSON.stringify(previewReport, null, 2)}
          </pre>
        </div>
      )}

      {/* Organization Data Integrity Card */}
      {effectiveBizId && (
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#17201D] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#087F5B]" />
                <span>Customer &amp; Wallet Deposit Integrity</span>
              </h3>
              <p className="text-xs text-[#68736F] mt-0.5">
                Idempotent index rebuilds without altering balances, ledgers, or financial records.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={repairBusy}
                onClick={() => handleDataIntegrityRepair('repair_customers')}
                className="px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] hover:bg-stone-100 text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Wrench className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>Repair Customer Indexes</span>
              </button>
              <button
                type="button"
                disabled={repairBusy}
                onClick={() => handleDataIntegrityRepair('backfill_deposit_names')}
                className="px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] hover:bg-stone-100 text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>Backfill Deposit Names</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
              <span className="text-[10px] uppercase font-bold text-[#68736F] block">Missing Status</span>
              <span className="text-base font-bold font-mono text-[#17201D] mt-1 block">
                {issues.missingStatusCount ?? 0}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
              <span className="text-[10px] uppercase font-bold text-[#68736F] block">Missing Search Index</span>
              <span className="text-base font-bold font-mono text-[#17201D] mt-1 block">
                {issues.missingSearchIndexCount ?? 0}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
              <span className="text-[10px] uppercase font-bold text-[#68736F] block">Unnormalized Phones</span>
              <span className="text-base font-bold font-mono text-[#17201D] mt-1 block">
                {issues.missingCanonicalPhoneCount ?? 0}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
              <span className="text-[10px] uppercase font-bold text-[#68736F] block">Duplicate Phone Sets</span>
              <span className="text-base font-bold font-mono text-amber-700 mt-1 block">
                {issues.duplicatePhoneGroupsCount ?? 0}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
              <span className="text-[10px] uppercase font-bold text-[#68736F] block">Unlinked Deposits</span>
              <span className="text-base font-bold font-mono text-[#17201D] mt-1 block">
                {issues.unlinkedDepositsCount ?? 0}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
              <span className="text-[10px] uppercase font-bold text-[#68736F] block">Missing Deposit Names</span>
              <span className="text-base font-bold font-mono text-[#17201D] mt-1 block">
                {issues.missingCustomerNameDepositsCount ?? 0}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Historical Reconciliation Runs */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E5E2] bg-[#FDFBF7] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[#17201D]">
            <ShieldCheck className="w-4 h-4 text-[#087F5B]" />
            <span>Reconciliation Run History</span>
          </div>
          <button
            type="button"
            onClick={loadRuns}
            className="text-xs font-semibold text-[#174A3A] hover:underline inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${runsLoading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {runs.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No Reconciliation Runs Recorded Yet"
              description="Run a non-destructive dry-run scan above to inspect ledger consistency across organizations."
            />
          </div>
        ) : (
          <div className="divide-y divide-[#E2E5E2]">
            {runs.slice(0, 10).map((run) => (
              <div
                key={run.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#17201D]">{run.id}</span>
                    <StatusBadge
                      label={String(run.mode || 'dry_run').toUpperCase()}
                      tone={run.mode === 'apply' ? 'emerald' : 'slate'}
                    />
                  </div>
                  <p className="text-[#68736F] font-mono truncate">
                    Triggered by {run.triggeredBy || 'system'}
                  </p>
                </div>
                <div className="flex items-center gap-4 font-mono text-[11px] text-[#17201D] shrink-0">
                  <span>Scanned: {run.summary?.scannedBookings ?? '—'}</span>
                  <span>Anomalies: {run.totalAnomalies ?? run.summary?.anomaliesFound ?? 0}</span>
                  <span>Applied: {run.appliedCount ?? run.summary?.repairedCount ?? 0}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirmApplyOpen}
        onClose={() => setConfirmApplyOpen(false)}
        onConfirm={handleApplyClassARepairs}
        title="Apply Safe Class-A Repairs?"
        message="This executes idempotent Class-A synchronization repairs across matched payments and creates an immutable audit record in reconciliationRuns. Continue?"
        confirmLabel="Run Safe Apply"
        loading={applyBusy}
      />
    </div>
  );
}
