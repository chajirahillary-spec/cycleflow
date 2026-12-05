'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import FilterToolbar from '@/components/ui/FilterToolbar';
import StatusPillTabs from '@/components/ui/StatusPillTabs';
import StatusBadge from '@/components/ui/StatusBadge';
import ModalShell from '@/components/ui/ModalShell';
import EmptyState from '@/components/ui/EmptyState';
import {
  CheckCircle2,
  XCircle,
  PauseCircle,
  PlayCircle,
  PowerOff,
  Clock,
  Building2,
  ShieldAlert,
  Wallet,
  Eye,
  FileText,
  RefreshCw,
} from 'lucide-react';

export interface GovernanceOrgSummary {
  id: string;
  businessId?: string;
  name: string;
  slug: string;
  codePrefix?: string;
  email?: string;
  phone?: string;
  location?: string;
  normalizedStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'DEACTIVATED';
  rawStatus: string;
  portalEnabled: boolean;
  mpesaEnabled: boolean;
  cmsApproved: boolean;
  walletEnabled: boolean;
  walletEntitlement: {
    status: string;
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
  };
  submittedAt?: string | null;
  approvedAt?: string | null;
  approvedByEmail?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  deactivatedAt?: string | null;
  deactivationReason?: string | null;
  owners?: Array<{ uid: string; email?: string; name?: string; displayName?: string }>;
}

interface GovernanceHistoryRow {
  id: string;
  action: string;
  actorEmail?: string;
  performedByEmail?: string;
  reason?: string | null;
  notes?: string | null;
  note?: string | null;
  fromStatus?: string | null;
  toStatus?: string | null;
  createdAt?: string | null;
}

interface InternalNoteRow {
  id: string;
  note: string;
  authorEmail?: string;
  createdAt?: string | null;
}

function getOrgStatusTone(st: string): 'emerald' | 'amber' | 'red' | 'slate' {
  if (st === 'APPROVED') return 'emerald';
  if (st === 'PENDING_APPROVAL') return 'amber';
  if (st === 'REJECTED' || st === 'SUSPENDED') return 'red';
  return 'slate';
}

type GovernanceActionType =
  | 'approve_org'
  | 'reject_org'
  | 'suspend_org'
  | 'reactivate_org'
  | 'deactivate_org';

export default function PlatformGovernancePanel({
  onUpdated,
}: {
  onUpdated?: () => Promise<void> | void;
}) {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [loading, setLoading] = useState(true);
  const [orgs, setOrgs] = useState<GovernanceOrgSummary[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const [pendingAction, setPendingAction] = useState<{
    org: GovernanceOrgSummary;
    action: GovernanceActionType;
    title: string;
    requireReason: boolean;
    confirmText?: string;
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [confirmInput, setConfirmInput] = useState('');

  const [detailOrgId, setDetailOrgId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailHistory, setDetailHistory] = useState<GovernanceHistoryRow[]>([]);
  const [detailNotes, setDetailNotes] = useState<InternalNoteRow[]>([]);
  const [newInternalNote, setNewInternalNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const loadGovernance = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/governance', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load governance queue');
      const normalized = Array.isArray(json.organizations)
        ? json.organizations.map((o: GovernanceOrgSummary) => ({
            ...o,
            id: o.id || o.businessId || '',
          }))
        : [];
      setOrgs(normalized);
      setCounts(json.summary || json.counts || {});
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to load organization governance');
    } finally {
      setLoading(false);
    }
  }, [user, showError]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadGovernance();
    }, 0);
    return () => clearTimeout(t);
  }, [loadGovernance]);

  const loadOrgDetail = async (businessId: string) => {
    if (!user) return;
    setDetailOrgId(businessId);
    setDetailLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/platform/governance?businessId=${encodeURIComponent(businessId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load org details');
      setDetailHistory(json.history || json.governanceHistory || []);
      setDetailNotes(json.notes || json.internalNotes || []);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to load organization governance history');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !pendingAction) return;
    if (pendingAction.requireReason && actionReason.trim().length < 5) {
      showError('Please provide a clear audit reason (minimum 5 characters).');
      return;
    }
    if (pendingAction.confirmText && confirmInput.trim() !== pendingAction.confirmText) {
      showError(`Please type "${pendingAction.confirmText}" to confirm.`);
      return;
    }

    setBusyAction(true);
    try {
      const token = await user.getIdToken();
      const targetId = pendingAction.org.id || pendingAction.org.businessId || '';
      const res = await fetch('/api/platform/governance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: pendingAction.action,
          businessId: targetId,
          reason: actionReason.trim() || undefined,
          notes: actionNote.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Governance action failed');
      showSuccess(`${pendingAction.org.name} updated (${pendingAction.title}).`);
      setPendingAction(null);
      setActionReason('');
      setActionNote('');
      setConfirmInput('');
      await loadGovernance();
      if (detailOrgId === targetId) {
        await loadOrgDetail(detailOrgId);
      }
      if (onUpdated) await onUpdated();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Governance action failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !detailOrgId || newInternalNote.trim().length < 5) {
      showError('Compliance note must be at least 5 characters.');
      return;
    }
    setSavingNote(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/governance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'add_internal_note',
          businessId: detailOrgId,
          notes: newInternalNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save note');
      setNewInternalNote('');
      showSuccess('Internal governance note recorded.');
      await loadOrgDetail(detailOrgId);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to save internal note');
    } finally {
      setSavingNote(false);
    }
  };

  const handleMigrateLegacy = async () => {
    if (!user) return;
    setBusyAction(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/governance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'migrate_legacy' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Migration failed');
      showSuccess(
        `Legacy status normalization complete (${json.migratedOrgs ?? 0} organization(s) updated).`
      );
      await loadGovernance();
      if (onUpdated) await onUpdated();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Legacy normalization failed');
    } finally {
      setBusyAction(false);
    }
  };

  const filteredOrgs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orgs.filter((o) => {
      if (statusFilter !== 'ALL' && o.normalizedStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        (o.email || '').toLowerCase().includes(q)
      );
    });
  }, [orgs, statusFilter, searchTerm]);

  const pendingOrgs = useMemo(
    () => orgs.filter((o) => o.normalizedStatus === 'PENDING_APPROVAL'),
    [orgs]
  );

  const selectedDetailOrg = useMemo(
    () => orgs.find((o) => o.id === detailOrgId) || null,
    [orgs, detailOrgId]
  );

  const renderOrgActions = (org: GovernanceOrgSummary) => {
    const st = org.normalizedStatus;
    return (
      <div className="inline-flex flex-wrap justify-end gap-1.5">
        {st === 'PENDING_APPROVAL' && (
          <>
            <button
              type="button"
              onClick={() =>
                setPendingAction({
                  org,
                  action: 'approve_org',
                  title: 'Approve Organization',
                  requireReason: false,
                })
              }
              className="px-2.5 py-1 rounded-lg bg-[#087F5B] text-white font-semibold cursor-pointer text-xs"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() =>
                setPendingAction({
                  org,
                  action: 'reject_org',
                  title: 'Reject Organization',
                  requireReason: true,
                })
              }
              className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold cursor-pointer text-xs"
            >
              Reject
            </button>
          </>
        )}
        {st === 'APPROVED' && (
          <button
            type="button"
            onClick={() =>
              setPendingAction({
                org,
                action: 'suspend_org',
                title: 'Suspend Organization',
                requireReason: true,
              })
            }
            className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold inline-flex items-center gap-1 cursor-pointer text-xs"
          >
            <PauseCircle className="w-3 h-3" /> Suspend
          </button>
        )}
        {(st === 'SUSPENDED' || st === 'REJECTED' || st === 'DEACTIVATED') && (
          <button
            type="button"
            onClick={() =>
              setPendingAction({
                org,
                action: 'reactivate_org',
                title: 'Reactivate / Approve Organization',
                requireReason: false,
              })
            }
            className="px-2.5 py-1 rounded-lg bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 font-semibold inline-flex items-center gap-1 cursor-pointer text-xs"
          >
            <PlayCircle className="w-3 h-3" /> Reactivate
          </button>
        )}
        {st !== 'DEACTIVATED' && (
          <button
            type="button"
            onClick={() =>
              setPendingAction({
                org,
                action: 'deactivate_org',
                title: 'Deactivate Organization',
                requireReason: true,
                confirmText: org.slug || org.id,
              })
            }
            className="px-2.5 py-1 rounded-lg bg-stone-100 text-stone-700 border border-stone-300 font-semibold inline-flex items-center gap-1 cursor-pointer text-xs"
          >
            <PowerOff className="w-3 h-3" /> Deactivate
          </button>
        )}
        <button
          type="button"
          onClick={() => loadOrgDetail(org.id)}
          className="px-2.5 py-1 rounded-lg bg-white text-[#17201D] border border-[#E2E5E2] font-semibold inline-flex items-center gap-1 cursor-pointer text-xs"
        >
          <Eye className="w-3 h-3" /> Audit &amp; Notes
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#087F5B]" />
              <h3 className="text-sm font-bold text-[#17201D]">
                Organization Approval Queue &amp; Lifecycle Governance
              </h3>
            </div>
            <p className="text-xs text-[#68736F] mt-0.5">
              Review registrations, approve or suspend tenant operations, and inspect immutable governance history.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={handleMigrateLegacy}
              className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold border border-stone-200 cursor-pointer"
            >
              Normalize Legacy Orgs
            </button>
            <button
              type="button"
              onClick={() => loadGovernance()}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold border border-[#E2E5E2] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync Queue
            </button>
          </div>
        </div>

        {/* Status Pills + Search Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <StatusPillTabs
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { id: 'ALL', label: 'All', count: counts.total ?? orgs.length },
              { id: 'PENDING_APPROVAL', label: 'Pending', count: counts.pendingApproval ?? 0 },
              { id: 'APPROVED', label: 'Approved', count: counts.approved ?? 0 },
              { id: 'SUSPENDED', label: 'Suspended', count: counts.suspended ?? 0 },
              { id: 'REJECTED', label: 'Rejected', count: counts.rejected ?? 0 },
              { id: 'DEACTIVATED', label: 'Deactivated', count: counts.deactivated ?? 0 },
            ]}
          />
          <FilterToolbar
            search={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Search org name, ID, slug, email..."
            className="w-full lg:w-72 p-0! border-none! shadow-none!"
          />
        </div>

        {/* Highlight Pending Approvals */}
        {pendingOrgs.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Clock className="w-4 h-4 text-amber-700" />
              <span>{pendingOrgs.length} Organization(s) Awaiting Initial Approval</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pendingOrgs.map((org) => (
                <div
                  key={`pending-${org.id}`}
                  className="bg-white border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-[#17201D] truncate">{org.name}</div>
                    <div className="font-mono text-[11px] text-[#68736F] truncate">
                      /{org.slug} • {org.email || 'no email'} • {org.location || 'N/A'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({
                          org,
                          action: 'approve_org',
                          title: 'Approve Organization',
                          requireReason: false,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#087F5B] hover:bg-[#06694B] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({
                          org,
                          action: 'reject_org',
                          title: 'Reject Organization Application',
                          requireReason: true,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Mobile Cards View */}
        <div className="md:hidden space-y-3">
          {filteredOrgs.length === 0 ? (
            <EmptyState
              title={loading ? 'Loading governance queue...' : 'No organizations found'}
              description="Try clearing the status filter or search query."
            />
          ) : (
            filteredOrgs.map((org) => (
              <div
                key={`mob-${org.id}`}
                className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#17201D] truncate">{org.name}</div>
                    <div className="text-[11px] font-mono text-[#68736F] truncate">
                      {org.id} • {org.owners?.[0]?.email || org.email || '—'}
                    </div>
                  </div>
                  <StatusBadge label={org.normalizedStatus} tone={getOrgStatusTone(org.normalizedStatus)} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#68736F]">
                  <span>Wallet: {org.walletEntitlement.status}</span>
                  <span>•</span>
                  <span>M-Pesa: {org.mpesaEnabled ? 'ON' : 'OFF'}</span>
                  <span>•</span>
                  <span>Portal: {org.portalEnabled ? 'ON' : 'OFF'}</span>
                </div>
                <div className="pt-2 border-t border-[#E2E5E2] flex justify-end">
                  {renderOrgActions(org)}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto border border-[#E2E5E2] rounded-xl">
          <table className="min-w-full divide-y divide-[#E2E5E2] text-xs">
            <thead className="bg-[#FDFBF7] text-[#68736F] uppercase font-mono text-[10px]">
              <tr>
                <th className="px-4 py-3 text-left">Organization</th>
                <th className="px-4 py-3 text-left">Lifecycle Status</th>
                <th className="px-4 py-3 text-left">Wallet Entitlement</th>
                <th className="px-4 py-3 text-left">Modules</th>
                <th className="px-4 py-3 text-right">Governance Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5E2] bg-white">
              {filteredOrgs.map((org) => {
                const st = org.normalizedStatus;
                return (
                  <tr key={org.id} className="hover:bg-[#FDFBF7]">
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#17201D]">{org.name}</div>
                      <div className="font-mono text-[11px] text-[#68736F]">
                        {org.id} • {org.owners?.[0]?.email || org.email || '—'}
                      </div>
                      {org.suspensionReason && st === 'SUSPENDED' && (
                        <div className="text-[11px] text-rose-700 mt-0.5">
                          Suspended: {org.suspensionReason}
                        </div>
                      )}
                      {org.rejectionReason && st === 'REJECTED' && (
                        <div className="text-[11px] text-rose-700 mt-0.5">
                          Rejected: {org.rejectionReason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge label={st} tone={getOrgStatusTone(st)} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-stone-100 border border-stone-200 font-mono text-[10px] font-semibold">
                        <Wallet className="w-3 h-3 text-[#087F5B]" />
                        {org.walletEntitlement.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[10px] text-[#68736F]">
                      <div>Portal: {org.portalEnabled ? 'ON' : 'OFF'}</div>
                      <div>
                        M-Pesa: {org.mpesaEnabled ? 'ON' : 'OFF'} • CMS:{' '}
                        {org.cmsApproved ? 'ON' : 'OFF'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">{renderOrgActions(org)}</td>
                  </tr>
                );
              })}
              {filteredOrgs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#68736F]">
                    {loading
                      ? 'Loading governance queue…'
                      : 'No organizations match the current filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation & Audit Reason Modal */}
      <ModalShell
        isOpen={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title={pendingAction?.title || ''}
        subtitle={pendingAction?.org.name}
        maxWidthClass="max-w-md"
      >
        {pendingAction && (
          <form onSubmit={handleSubmitAction} className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>All governance state changes are permanently recorded in the audit log.</span>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-[#17201D]">
                {pendingAction.requireReason
                  ? 'Audit Reason (Required, min 5 chars) *'
                  : 'Decision Reason (Optional)'}
              </label>
              <textarea
                rows={3}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                required={pendingAction.requireReason}
                placeholder="Explain the verification finding or administrative reason..."
                className="w-full px-3 py-2 rounded-xl border border-[#E2E5E2] text-xs"
              />
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="font-semibold text-[#68736F]">
                Internal Super-Admin Note (Optional)
              </label>
              <input
                type="text"
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder="Internal compliance note (not shown to public)"
                className="w-full px-3 py-2 rounded-xl border border-[#E2E5E2] text-xs"
              />
            </div>

            {pendingAction.confirmText && (
              <div className="space-y-1.5 text-xs">
                <label className="font-semibold text-rose-700">
                  Type <span className="font-mono">{pendingAction.confirmText}</span> to confirm:
                </label>
                <input
                  type="text"
                  value={confirmInput}
                  onChange={(e) => setConfirmInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-rose-300 text-xs font-mono"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {busyAction ? 'Applying…' : 'Confirm Action'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Governance History & Internal Notes Modal */}
      <ModalShell
        isOpen={Boolean(selectedDetailOrg)}
        onClose={() => setDetailOrgId(null)}
        title={selectedDetailOrg ? `${selectedDetailOrg.name} — Governance Audit` : ''}
        subtitle={
          selectedDetailOrg
            ? `ID: ${selectedDetailOrg.id} • Status: ${selectedDetailOrg.normalizedStatus} • Wallet: ${selectedDetailOrg.walletEntitlement.status}`
            : ''
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedDetailOrg && (
          <div className="space-y-4">
            <form onSubmit={handleAddInternalNote} className="flex gap-2">
              <input
                type="text"
                value={newInternalNote}
                onChange={(e) => setNewInternalNote(e.target.value)}
                placeholder="Add internal Super-Admin compliance note (min 5 chars)..."
                className="flex-1 px-3 py-2 rounded-xl border border-[#E2E5E2] text-xs"
              />
              <button
                type="submit"
                disabled={savingNote || newInternalNote.trim().length < 5}
                className="px-3.5 py-2 rounded-xl bg-[#087F5B] text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
              >
                {savingNote ? 'Saving…' : 'Add Note'}
              </button>
            </form>

            {detailLoading ? (
              <div className="py-8 text-center text-xs text-[#68736F]">
                Loading governance trail…
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2">
                  <div className="font-bold text-[#17201D] flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#087F5B]" /> Immutable Governance History
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {detailHistory.map((h) => (
                      <div
                        key={h.id}
                        className="p-2.5 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] space-y-0.5"
                      >
                        <div className="font-mono font-bold text-[11px] text-[#17201D]">
                          {h.action}
                        </div>
                        <div className="text-[11px] text-[#68736F]">
                          By {h.actorEmail || h.performedByEmail || 'system'} •{' '}
                          {h.createdAt ? new Date(h.createdAt).toLocaleString('en-KE') : '—'}
                        </div>
                        {h.reason && <div className="text-[11px] text-stone-700">Reason: {h.reason}</div>}
                        {(h.notes || h.note) && (
                          <div className="text-[11px] text-stone-500">
                            Note: {h.notes || h.note}
                          </div>
                        )}
                      </div>
                    ))}
                    {detailHistory.length === 0 && (
                      <div className="text-[#68736F] py-4">No governance events recorded yet.</div>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-bold text-[#17201D]">Internal Admin Notes</div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {detailNotes.map((n) => (
                      <div
                        key={n.id}
                        className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 space-y-0.5"
                      >
                        <div className="text-stone-800">{n.note}</div>
                        <div className="text-[10px] font-mono text-stone-500">
                          {n.authorEmail || 'admin'} •{' '}
                          {n.createdAt ? new Date(n.createdAt).toLocaleString('en-KE') : '—'}
                        </div>
                      </div>
                    ))}
                    {detailNotes.length === 0 && (
                      <div className="text-[#68736F] py-4">No internal notes added yet.</div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </ModalShell>
    </div>
  );
}
