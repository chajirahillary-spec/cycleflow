'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { History, RefreshCw, ArrowRight, Filter } from 'lucide-react';
import { PERMISSION_META_BY_KEY, Permission } from '@/lib/permissions';

interface AuditDiffSnapshot {
  role?: string;
  status?: string;
  useCustomPermissions?: boolean;
  customPermissions?: string[];
}

interface AuditDetails {
  targetEmail?: string;
  invitedEmail?: string;
  role?: string;
  before?: AuditDiffSnapshot;
  after?: AuditDiffSnapshot;
}

interface AuditRow {
  id: string;
  action: string;
  performedByEmail?: string;
  entityId?: string;
  details?: AuditDetails;
  createdAt?: string | null;
}

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  STAFF_ADDED: { label: 'Added Team Member', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  STAFF_PERMISSIONS_UPDATED: { label: 'Updated Permissions & Role', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  STAFF_STATUS_UPDATED: { label: 'Changed Account Status', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  STAFF_REMOVED: { label: 'Removed Member', color: 'bg-rose-50 text-rose-800 border-rose-200' },
  ROLE_TEMPLATE_UPDATED: { label: 'Updated Org Staff Defaults', color: 'bg-violet-50 text-violet-800 border-violet-200' },
  STAFF_INVITE_CREATED: { label: 'Created Invite Link', color: 'bg-sky-50 text-sky-800 border-sky-200' },
  STAFF_INVITE_ACCEPTED: { label: 'Accepted Invite Link', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  STAFF_INVITE_REVOKED: { label: 'Revoked Invite Link', color: 'bg-stone-100 text-stone-700 border-stone-300' },
};

function labelForPerm(perm: string): string {
  return PERMISSION_META_BY_KEY[perm as Permission]?.label || perm;
}

function renderHumanSummary(row: AuditRow): React.ReactNode {
  const d = row.details || {};
  const target = d.targetEmail || d.invitedEmail || row.entityId || 'member';

  if (row.action === 'STAFF_PERMISSIONS_UPDATED' && d.before && d.after) {
    const beforePerms = new Set<string>(Array.isArray(d.before.customPermissions) ? d.before.customPermissions : []);
    const afterPerms = new Set<string>(Array.isArray(d.after.customPermissions) ? d.after.customPermissions : []);
    const added = Array.from(afterPerms).filter((p) => !beforePerms.has(p));
    const removed = Array.from(beforePerms).filter((p) => !afterPerms.has(p));

    return (
      <div className="space-y-1 text-[11px] text-stone-600 mt-1">
        <p>
          Target: <strong className="text-stone-900">{target}</strong>
          {d.before.role !== d.after.role && (
            <span className="ml-2 inline-flex items-center gap-1 font-mono text-[10px] bg-stone-100 px-1.5 py-0.5 rounded">
              {d.before.role} <ArrowRight className="w-2.5 h-2.5" /> {d.after.role}
            </span>
          )}
          {Boolean(d.before.useCustomPermissions) !== Boolean(d.after.useCustomPermissions) && (
            <span className="ml-2 font-mono text-[10px] bg-indigo-50 text-indigo-800 px-1.5 py-0.5 rounded">
              {d.after.useCustomPermissions ? 'Custom Override' : 'Inherited Org Default'}
            </span>
          )}
        </p>
        {(added.length > 0 || removed.length > 0) && (
          <div className="flex flex-wrap gap-1">
            {added.slice(0, 6).map((p) => (
              <span key={`add-${p}`} className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px]">
                + {labelForPerm(p)}
              </span>
            ))}
            {added.length > 6 && (
              <span className="text-[10px] text-emerald-700 font-semibold">+{added.length - 6} more added</span>
            )}
            {removed.slice(0, 6).map((p) => (
              <span key={`rem-${p}`} className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[10px]">
                − {labelForPerm(p)}
              </span>
            ))}
            {removed.length > 6 && (
              <span className="text-[10px] text-rose-700 font-semibold">−{removed.length - 6} more removed</span>
            )}
          </div>
        )}
      </div>
    );
  }

  if (row.action === 'STAFF_STATUS_UPDATED' && d.before && d.after) {
    return (
      <p className="text-[11px] text-stone-600 mt-1">
        Target: <strong className="text-stone-900">{target}</strong> · Status{' '}
        <span className="font-mono uppercase">{d.before.status}</span> →{' '}
        <span className="font-mono uppercase font-bold text-stone-900">{d.after.status}</span>
      </p>
    );
  }

  if (row.action === 'STAFF_ADDED' || row.action === 'STAFF_REMOVED') {
    return (
      <p className="text-[11px] text-stone-600 mt-1">
        Account: <strong className="text-stone-900">{target}</strong> · Role:{' '}
        <span className="uppercase font-semibold">{d.role || 'staff'}</span>
      </p>
    );
  }

  if (row.action === 'STAFF_INVITE_CREATED' || row.action === 'STAFF_INVITE_ACCEPTED' || row.action === 'STAFF_INVITE_REVOKED') {
    return (
      <p className="text-[11px] text-stone-600 mt-1">
        {d.invitedEmail ? `Email: ${d.invitedEmail}` : `Invite: ${row.entityId}`} · Role:{' '}
        <span className="uppercase font-semibold">{d.role || 'staff'}</span>
      </p>
    );
  }

  return null;
}

export default function StaffAuditTab() {
  const { user } = useAuth();
  const { currentBusiness } = useTenant();
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    if (!user || !currentBusiness?.id) return;
    setLoading(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/audit?scope=rbac&limit=100', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load RBAC audit logs');
      setLogs(json.logs || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load RBAC audit logs');
    } finally {
      setLoading(false);
    }
  }, [user, currentBusiness]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLogs();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    if (actionFilter === 'ALL') return logs;
    return logs.filter((l) => l.action === actionFilter);
  }, [logs, actionFilter]);

  return (
    <div className="bg-white border border-stone-200 rounded-2xl shadow-xs overflow-hidden">
      <div className="px-5 sm:px-6 py-4 border-b border-stone-200 bg-stone-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
            <History className="w-4 h-4 text-[#087F5B]" />
            <span>Staff &amp; Permission Change Audit History</span>
          </h3>
          <p className="text-xs text-stone-500 mt-0.5">
            Human-readable activity log of staff additions, role/permission updates, suspensions, and invite lifecycle events.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white border border-stone-200 rounded-lg px-2.5 py-1.5">
            <Filter className="w-3.5 h-3.5 text-stone-400" />
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="text-xs font-semibold text-stone-700 bg-transparent focus:outline-none"
            >
              <option value="ALL">All Events</option>
              {Object.entries(ACTION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="px-3 py-1.5 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border-b border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {loading && logs.length === 0 ? (
        <div className="p-10 text-center text-xs text-stone-500 font-mono">
          Loading permission audit trail…
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="p-10 text-center text-xs text-stone-500">
          No matching RBAC or permission changes recorded yet.
        </div>
      ) : (
        <div className="divide-y divide-stone-100">
          {filteredLogs.map((row) => {
            const meta = ACTION_LABELS[row.action] || {
              label: row.action,
              color: 'bg-stone-100 text-stone-700 border-stone-200',
            };
            return (
              <div key={row.id} className="px-5 sm:px-6 py-3.5 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2 hover:bg-stone-50/50">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${meta.color}`}>
                      {meta.label}
                    </span>
                    <span className="text-[11px] text-stone-500">
                      by <strong className="text-stone-800">{row.performedByEmail || 'system'}</strong>
                    </span>
                  </div>
                  {renderHumanSummary(row)}
                </div>
                <span className="text-[11px] font-mono text-stone-400 whitespace-nowrap shrink-0">
                  {row.createdAt ? new Date(row.createdAt).toLocaleString('en-KE') : ''}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
