'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Heart,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import type { ReliabilityTier } from '@/lib/types';

export default function CustomerReliabilityCard({
  businessId,
  customerId,
}: {
  businessId: string;
  customerId: string;
}) {
  const { user } = useAuth();
  const { formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();

  const canView = hasPerm('VIEW_CUSTOMER_RELIABILITY');
  const canOverride = hasPerm('OVERRIDE_ALLOCATION_RESTRICTION');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<any>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideTier, setOverrideTier] = useState<ReliabilityTier>('Good');
  const [overrideReason, setOverrideReason] = useState('');

  const loadData = useCallback(async () => {
    if (!businessId || !customerId || !user || !canView) return;
    setLoading(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/customers/${customerId}/reliability`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      if (res.ok) {
        setData(await res.json());
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [businessId, customerId, user, canView]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!canView) return null;

  const handleRecalculate = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/customers/${customerId}/reliability`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({ action: 'recalculate' }),
      });
      if (!res.ok) throw new Error('Recalculation failed');
      showSuccess('Reliability & bike preferences refreshed.');
      await loadData();
    } catch (e: any) {
      showError(e.message || 'Could not recalculate reliability');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canOverride || !overrideReason.trim()) return;
    setBusy(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/customers/${customerId}/reliability`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          action: 'override-tier',
          tier: overrideTier,
          reason: overrideReason.trim(),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Override failed');
      }
      showSuccess(`Reliability tier set to ${overrideTier}.`);
      setOverrideOpen(false);
      setOverrideReason('');
      await loadData();
    } catch (err: any) {
      showError(err.message || 'Failed to apply tier override');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 text-xs text-stone-500">
        Loading bike-care reliability &amp; preferences...
      </div>
    );
  }

  const profile = data?.profile;
  const prefs = data?.preferences;
  const incidents: any[] = data?.incidents || [];
  const tier: ReliabilityTier = profile?.tier || 'Good';

  const tierCls =
    tier === 'Excellent'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : tier === 'Restricted'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : tier === 'Under Review'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : 'bg-blue-50 text-blue-800 border-blue-200';

  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {tier === 'Restricted' ? (
            <ShieldAlert className="w-4 h-4 text-rose-600" />
          ) : tier === 'Under Review' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          ) : tier === 'Excellent' ? (
            <Award className="w-4 h-4 text-emerald-700" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-blue-600" />
          )}
          <span className="font-bold text-stone-900 uppercase tracking-wider text-[11px]">
            Bike-Care Reliability
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${tierCls}`}>
            {tier}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleRecalculate}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
            Sync
          </button>
          {canOverride && (
            <button
              type="button"
              onClick={() => {
                setOverrideTier(tier);
                setOverrideOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
            >
              <Sliders className="w-3 h-3" />
              Override
            </button>
          )}
        </div>
      </div>

      {profile && (
        <div className="grid grid-cols-4 gap-2 text-center bg-stone-50 rounded-lg p-2.5 border border-stone-100">
          <div>
            <p className="text-[10px] text-stone-400 uppercase">Score</p>
            <p className="font-mono font-bold text-sm text-stone-900">{profile.score}/100</p>
          </div>
          <div>
            <p className="text-[10px] text-stone-400 uppercase">Clean Returns</p>
            <p className="font-mono font-bold text-sm text-emerald-700">
              {profile.cleanReturnsCount}/{profile.totalReturnedBikes}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-stone-400 uppercase">Verified Faults</p>
            <p className="font-mono font-bold text-sm text-stone-800">{profile.confirmedIncidentCount}</p>
          </div>
          <div>
            <p className="text-[10px] text-stone-400 uppercase">Repair Balance</p>
            <p className="font-mono font-bold text-sm text-rose-700">
              {formatCurrency(profile.outstandingDamageBalance || 0)}
            </p>
          </div>
        </div>
      )}

      {profile?.manualTierOverride?.tier && (
        <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
          Manual Tier Override: <strong>{profile.manualTierOverride.tier}</strong> — {profile.manualTierOverride.reason}
        </div>
      )}

      {overrideOpen && canOverride && (
        <form onSubmit={handleSaveOverride} className="p-3 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <select
              value={overrideTier}
              onChange={(e) => setOverrideTier(e.target.value as ReliabilityTier)}
              className="px-2 py-1.5 rounded border border-stone-300 bg-white text-xs"
            >
              <option value="Excellent">Excellent</option>
              <option value="Good">Good</option>
              <option value="Under Review">Under Review</option>
              <option value="Restricted">Restricted</option>
            </select>
            <input
              type="text"
              required
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Audit reason..."
              className="px-2 py-1.5 rounded border border-stone-300 bg-white text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOverrideOpen(false)}
              className="px-2.5 py-1 rounded border border-stone-300 bg-white text-[11px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1 rounded bg-[#174A3A] text-white font-bold text-[11px] cursor-pointer"
            >
              Apply Override
            </button>
          </div>
        </form>
      )}

      {prefs && (prefs.topBikeCode || prefs.topCategory || (prefs.favoriteBikeIds?.length ?? 0) > 0) && (
        <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200/80 space-y-1">
          <p className="text-[10px] font-bold uppercase text-emerald-800 flex items-center gap-1">
            <Heart className="w-3 h-3 fill-emerald-700 text-emerald-700" /> Bike Preferences
          </p>
          <p className="text-[11px] text-stone-700">
            {prefs.topBikeCode ? (
              <>Most ridden: <strong>{prefs.topBikeCode}</strong> ({prefs.topBikeRentals}×) · </>
            ) : null}
            {prefs.topCategory ? <>Prefers <strong>{prefs.topCategory}</strong> · </> : null}
            Avg ride {prefs.avgDurationMinutes || 0} mins
          </p>
        </div>
      )}

      {incidents.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase text-stone-400">Incident History ({incidents.length})</p>
          {incidents.slice(0, 5).map((inc) => (
            <div key={inc.id} className="p-2 rounded-lg border border-stone-200 bg-stone-50 flex items-center justify-between gap-2 text-[11px]">
              <div className="min-w-0">
                <span className="font-mono font-bold text-stone-900">{inc.bikeCode}</span> ·{' '}
                <span className="text-stone-700">{inc.category}</span>
                <p className="text-[10px] text-stone-500">
                  {inc.status} · {inc.attribution} ({inc.severity})
                </p>
              </div>
              {inc.assessedRepairCost > 0 && (
                <span className="font-mono font-bold text-stone-800 shrink-0">
                  {formatCurrency(inc.assessedRepairCost)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
