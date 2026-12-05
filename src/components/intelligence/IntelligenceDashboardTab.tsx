'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  Flame,
  Heart,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  TrendingDown,
  Users,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import StatCard from '@/components/ui/StatCard';
import DamageIncidentsPanel from './DamageIncidentsPanel';

export default function IntelligenceDashboardTab({
  businessId,
  mode = 'intelligence',
  startDate,
  endDate,
}: {
  businessId: string;
  mode?: 'intelligence' | 'damage-queue';
  startDate?: string;
  endDate?: string;
}) {
  const { user } = useAuth();
  const { formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [data, setData] = useState<any>(null);

  const loadData = useCallback(async () => {
    if (!user || !businessId) return;
    setLoading(true);
    try {
      const token = await getFastIdToken(user);
      const q = new URLSearchParams();
      if (startDate && endDate) {
        q.set('period', 'custom');
        q.set('startDate', startDate);
        q.set('endDate', endDate);
      } else {
        q.set('period', '30d');
      }
      const res = await fetch(`/api/analytics/intelligence?${q.toString()}`, {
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
  }, [user, businessId, startDate, endDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSync = async () => {
    if (!user || !businessId || syncing) return;
    setSyncing(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch('/api/intelligence/backfill', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Sync failed');
      showSuccess(
        `Refreshed ${json.profilesRecomputed || 0} reliability profiles & ${json.preferencesRecomputed || 0} preference profiles.`
      );
      await loadData();
    } catch (e: any) {
      showError(e.message || 'Could not sync intelligence data');
    } finally {
      setSyncing(false);
    }
  };

  if (mode === 'damage-queue') {
    return (
      <div className="space-y-5">
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#17201D] uppercase tracking-wider flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-rose-600" />
                Damage Investigation &amp; Reliability Review Queue
              </h2>
              <p className="text-xs text-[#68736F] mt-0.5">
                Verify damage attribution before affecting customer scores. Normal wear-and-tear and mechanical failures incur zero customer penalty.
              </p>
            </div>
          </div>

          <DamageIncidentsPanel businessId={businessId} onIncidentUpdated={loadData} />
        </div>

        {data?.reliabilityOverview?.recentAllocations?.length > 0 && (
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 shadow-xs space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F]">
              Recent Smart Allocation &amp; Admin Override Decisions
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-stone-200 text-[10px] uppercase text-stone-400">
                  <tr>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Bike</th>
                    <th className="py-2 pr-3">Bike Class</th>
                    <th className="py-2 pr-3">Tier</th>
                    <th className="py-2 pr-3">Decision</th>
                    <th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.reliabilityOverview.recentAllocations.slice(0, 15).map((a: any) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-medium text-stone-900">{a.customerName || 'Rider'}</td>
                      <td className="py-2 pr-3 font-mono">{a.bikeCode}</td>
                      <td className="py-2 pr-3">{a.bikeClassLabel || a.bikePerformanceClass}</td>
                      <td className="py-2 pr-3">{a.customerReliabilityTier}</td>
                      <td className="py-2 pr-3 font-semibold">{a.decision}</td>
                      <td className="py-2 text-stone-500">{a.overrideReason || a.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  const counts = data?.reliabilityOverview?.countsByTier || {};
  const seg = data?.customerBehaviour?.segmentCounts || {};
  const pop = data?.popularity || {};
  const alerts: any[] = data?.operationalAlerts || [];

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#17201D] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#087F5B]" />
            Fleet Popularity, Reliability &amp; Customer Behaviour Intelligence
          </h2>
          <p className="text-xs text-[#68736F]">
            Actionable rental demand, verified profit vs popularity, customer care reliability tiers, and retention analytics.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasPerm('MANAGE_BIKE_CLASSIFICATIONS') && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSync}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] hover:border-[#087F5B] text-xs font-bold text-[#17201D] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Intelligence'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#174A3A] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Reliability Tiers & Segments KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Excellent Reliability"
          value={counts.Excellent || 0}
          pillText="Priority Eligible"
          accent="emerald"
          hint={`${counts.Good || 0} Good standard riders`}
        />
        <StatCard
          label="Under Review / Restricted"
          value={(counts['Under Review'] || 0) + (counts.Restricted || 0)}
          pillText={`${counts.Restricted || 0} Restricted`}
          accent={(counts.Restricted || 0) > 0 ? 'red' : 'amber'}
          hint={`${data?.reliabilityOverview?.openInvestigationsCount || 0} open · ${data?.reliabilityOverview?.disputedCount || 0} disputed`}
        />
        <StatCard
          label="Customer Repeat Rate"
          value={`${data?.customerBehaviour?.repeatRatePercent || 0}%`}
          pillText={`${data?.customerBehaviour?.totalActiveCustomers || 0} active`}
          accent="blue"
          hint={
            data?.customerBehaviour?.avgDaysBetweenRentals != null
              ? `Avg return gap: ${data.customerBehaviour.avgDaysBetweenRentals} days`
              : 'Need 2+ rides per rider'
          }
        />
        <StatCard
          label="Operational Alerts"
          value={alerts.length}
          pillText={alerts.filter((a) => a.severity === 'HIGH').length + ' High'}
          accent={alerts.some((a) => a.severity === 'HIGH') ? 'red' : 'slate'}
          hint="Maintenance, damage & bottleneck signals"
        />
      </div>

      {/* Operational Alerts Feed */}
      {alerts.length > 0 && (
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            Actionable Operational Alerts
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {alerts.slice(0, 8).map((a) => (
              <div
                key={a.id}
                className={`p-3 rounded-lg border text-xs ${
                  a.severity === 'HIGH'
                    ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                    : a.severity === 'MEDIUM'
                    ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                    : 'bg-stone-50 border-stone-200 text-stone-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>{a.title}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/80 border">
                    {a.severity}
                  </span>
                </div>
                <p className="text-[11px] mt-1 opacity-90">{a.message}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bike Popularity & Profitability Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-amber-500" />
            Most Popular vs Net Profit (Verified Paid)
          </h3>
          <div className="divide-y divide-stone-100">
            {(pop.mostRented || []).slice(0, 8).map((b: any) => (
              <div key={b.bikeId} className="py-2 flex items-center justify-between text-xs gap-2">
                <div className="min-w-0">
                  <Link href={`/fleet/${b.bikeId}`} className="font-bold text-[#17201D] hover:text-[#087F5B]">
                    <span className="font-mono">{b.bikeCode}</span> · {b.bikeName}
                  </Link>
                  <p className="text-[10px] text-stone-500">
                    {b.rentalsCount} rides · {b.repeatRatePercent}% repeat · ♥ {b.favoriteCount} favs
                    {b.reviewCount > 0 && b.ratingAverage ? ` · ★ ${b.ratingAverage} (${b.reviewCount})` : ''}
                  </p>
                </div>
                <div className="text-right font-mono shrink-0">
                  <p className={`font-bold ${b.netProfit >= 0 ? 'text-[#087F5B]' : 'text-rose-600'}`}>
                    {formatCurrency(b.netProfit)}
                  </p>
                  <p className="text-[10px] text-stone-400">Net profit</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5 mb-2">
              <Heart className="w-4 h-4 text-rose-500" />
              Most Requested When Unavailable (Fleet Expansion Signal)
            </h3>
            {(pop.mostRequestedUnavailable || []).length === 0 ? (
              <p className="text-xs text-stone-400">No unavailable demand bottlenecks logged in this window.</p>
            ) : (
              <div className="divide-y divide-stone-100">
                {pop.mostRequestedUnavailable.slice(0, 4).map((b: any) => (
                  <div key={b.bikeId} className="py-1.5 flex items-center justify-between text-xs">
                    <span>
                      <strong className="font-mono">{b.bikeCode}</strong> · {b.bikeName}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-mono text-[11px] font-bold">
                      {b.unavailableDemandCount} missed requests
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-stone-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5 mb-2">
              <TrendingDown className="w-4 h-4 text-stone-500" />
              Declining Demand Watchlist
            </h3>
            {(pop.decliningDemand || []).length === 0 ? (
              <p className="text-xs text-stone-400">No bikes showing sharp demand drops vs prior period.</p>
            ) : (
              <div className="divide-y divide-stone-100">
                {pop.decliningDemand.slice(0, 4).map((b: any) => (
                  <div key={b.bikeId} className="py-1.5 flex items-center justify-between text-xs">
                    <span>
                      <strong className="font-mono">{b.bikeCode}</strong> · {b.bikeName}
                    </span>
                    <span className="font-mono text-rose-600 text-[11px]">
                      {b.priorRentals} → {b.rentalsCount} ({b.demandDeltaPercent}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Customer Behaviour Segments & Category Preferences */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5">
          <Users className="w-4 h-4 text-[#2563A6]" />
          Customer Behaviour Segments &amp; Retention Breakdown
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center text-xs">
          {[
            { label: 'First-Time', val: seg.firstTime || 0 },
            { label: 'Returning (2-4)', val: seg.returning || 0 },
            { label: 'Regular (5-9)', val: seg.regular || 0 },
            { label: 'Frequent (10+)', val: seg.frequent || 0 },
            { label: 'High-Value Top 20%', val: seg.highValue || 0 },
            { label: 'Inactive 30d+', val: seg.inactive || 0 },
            { label: 'Group Riders', val: seg.groupRideEnthusiasts || 0 },
            { label: 'Open Incidents', val: seg.unresolvedIncidents || 0 },
          ].map((item) => (
            <div key={item.label} className="p-2.5 rounded-lg border border-stone-200 bg-stone-50">
              <p className="text-[10px] text-stone-500 font-semibold truncate">{item.label}</p>
              <p className="font-mono font-bold text-base text-stone-900 mt-0.5">{item.val}</p>
            </div>
          ))}
        </div>

        {(data?.preferencesSummary?.topCategories || []).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 text-xs">
            <span className="text-[10px] font-bold uppercase text-stone-400">Top Preferred Categories:</span>
            {data.preferencesSummary.topCategories.map((c: any) => (
              <span key={c.category} className="px-2.5 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] font-semibold text-[11px]">
                {c.category} ({c.count})
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
