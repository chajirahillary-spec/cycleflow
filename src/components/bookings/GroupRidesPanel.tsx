'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ChevronDown, ChevronUp, Lock, Trash2, Unlock, Users } from 'lucide-react';
import { db } from '@/lib/firebase/client';
import { GroupCheckout } from '@/lib/types';
import { formatKenyaDateTime } from '@/lib/kenyaTime';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import GroupReturnModal from './GroupReturnModal';

function tsToMs(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  return new Date(ts).getTime() || 0;
}

function formatElapsed(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * Live list of group check-outs for the bookings page (only mounted when the organization has the feature on).
 * Shows who is liable, how many bikes are still out, and what collateral is being held.
 */
export default function GroupRidesPanel({ businessId }: { businessId: string }) {
  const { user } = useAuth();
  const { hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const [groups, setGroups] = useState<GroupCheckout[]>([]);
  const [showClosed, setShowClosed] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const canViewGroups = hasPerm('GROUP_CHECKOUT_VIEW');
  const canReturnGroup = hasPerm('GROUP_CHECKOUT_RETURN');
  const canReleaseCollateral = hasPerm('RELEASE_COLLATERAL');
  const canDeleteGroup = hasPerm('MANAGE_BOOKINGS');

  const handleDeleteGroup = async (g: GroupCheckout) => {
    if (g.status !== 'CLOSED') {
      showError('Only closed group check-outs can be deleted.');
      return;
    }
    const confirmed = window.confirm(
      `Delete closed group check-out ${g.groupCode} (${g.leader.name}) and all its linked booking records? This cannot be undone.`
    );
    if (!confirmed) return;

    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/group-checkouts/${g.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete group check-out.');
      showSuccess(`Group check-out ${g.groupCode} deleted.`);
    } catch (err: any) {
      showError(err.message || 'Failed to delete group check-out.');
    }
  };

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!businessId || !canViewGroups) return;
    const q = query(collection(db, 'groupCheckouts'), where('businessId', '==', businessId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: GroupCheckout[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as GroupCheckout));
        list.sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        setGroups(list);
      },
      (err) => console.error('Group check-outs listener error:', err)
    );
    return () => unsub();
  }, [businessId, canViewGroups]);

  const active = useMemo(() => groups.filter((g) => g.status === 'ACTIVE'), [groups]);
  const closed = useMemo(() => groups.filter((g) => g.status === 'CLOSED').slice(0, 10), [groups]);
  const visible = showClosed ? [...active, ...closed] : active;
  const openGroup = openGroupId ? groups.find((g) => g.id === openGroupId) || null : null;

  if (!canViewGroups || groups.length === 0) return null;

  return (
    <>
      <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden mb-4">
        <div className="flex items-center justify-between px-4 py-3 bg-stone-50/70 border-b border-stone-100">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex items-center gap-2 text-sm font-bold text-stone-900 cursor-pointer"
            aria-expanded={!collapsed}
          >
            <Users className="w-4 h-4 text-[#174A3A]" />
            Group Rides
            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-100">
              {active.length} active
            </span>
            {collapsed ? <ChevronDown className="w-4 h-4 text-stone-400" /> : <ChevronUp className="w-4 h-4 text-stone-400" />}
          </button>
          {closed.length > 0 && !collapsed && (
            <label className="flex items-center gap-1.5 text-[11px] text-stone-500 cursor-pointer">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="rounded" />
              Show recently closed
            </label>
          )}
        </div>

        {!collapsed && (
          <div className="divide-y divide-stone-100">
            {visible.length === 0 && <div className="px-4 py-5 text-xs text-stone-400 text-center">No active group rides.</div>}
            {visible.map((g) => {
              const lost = g.lostCount || 0;
              const returned = g.returnedCount || 0;
              const out = Math.max(0, g.bikeCount - returned - lost);
              const isClosed = g.status === 'CLOSED';
              const awaitingRelease = !isClosed && out === 0;
              const startedMs = tsToMs(g.startedAt);
              const actionAllowed = isClosed
                ? true
                : awaitingRelease
                ? canReleaseCollateral
                : canReturnGroup;
              return (
                <div key={g.id} className="px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div className="min-w-[150px]">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-stone-800 bg-stone-100 px-2 py-0.5 rounded border border-stone-200">
                        {g.groupCode}
                      </span>
                      {isClosed ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-500 border border-stone-200">CLOSED</span>
                      ) : awaitingRelease ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">RELEASE PENDING</span>
                      ) : (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100">OUT</span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-stone-900 mt-1">{g.leader.name}</div>
                    <div className="text-[11px] font-mono text-stone-500">{g.leader.phone}</div>
                  </div>

                  <div className="text-xs">
                    <div className="font-mono font-bold text-stone-900">
                      {out} out · {returned} back{lost > 0 ? ` · ${lost} lost` : ''}
                    </div>
                    <div className="text-[11px] text-stone-500">
                      of {g.bikeCount} bikes · {g.declaredHeadcount} people
                    </div>
                  </div>

                  <div className="text-xs">
                    <div className="text-stone-700">{startedMs ? formatKenyaDateTime(new Date(startedMs)) : '—'}</div>
                    {!isClosed && <div className="text-[11px] text-stone-500">out for {formatElapsed(nowMs - startedMs)}</div>}
                  </div>

                  <div className="text-[11px] text-stone-600 flex items-center gap-1.5">
                    {isClosed ? <Unlock className="w-3.5 h-3.5 text-stone-400" /> : <Lock className="w-3.5 h-3.5 text-amber-600" />}
                    <span>
                      {g.collateral.idType} + {g.collateral.items?.length || 0} item{(g.collateral.items?.length || 0) === 1 ? '' : 's'}
                      {isClosed ? ' (released)' : ' held'}
                    </span>
                  </div>

                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOpenGroupId(g.id)}
                      className={`min-h-[40px] px-4 rounded-lg text-xs font-bold cursor-pointer ${
                        isClosed || !actionAllowed
                          ? 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
                          : 'bg-[#174A3A] hover:bg-[#123B30] text-white'
                      }`}
                    >
                      {isClosed || !actionAllowed
                        ? 'View'
                        : awaitingRelease
                        ? 'Release collateral'
                        : 'Return / Check-in'}
                    </button>
                    {isClosed && canDeleteGroup && (
                      <button
                        type="button"
                        onClick={() => handleDeleteGroup(g)}
                        className="p-2 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg border border-stone-200 transition-colors cursor-pointer"
                        title="Delete completed group check-out"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {openGroup && <GroupReturnModal group={openGroup} onClose={() => setOpenGroupId(null)} />}
    </>
  );
}
