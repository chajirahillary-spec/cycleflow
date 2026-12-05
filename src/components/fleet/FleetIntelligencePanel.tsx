'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Clock,
  Info,
  RefreshCw,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';

type PeriodKey = 'today' | 'week' | 'month' | '3m' | '6m' | 'year' | 'custom';

const PERIOD_OPTIONS: Array<{ id: PeriodKey; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: '7 Days' },
  { id: 'month', label: '30 Days' },
  { id: '3m', label: '3 Months' },
  { id: '6m', label: '6 Months' },
  { id: 'year', label: '1 Year' },
  { id: 'custom', label: 'Custom' },
];

export default function FleetIntelligencePanel({
  bikeId = null,
}: {
  /** Pass `bikeId` for individual bike analytics, or `null` for fleet-wide intelligence. */
  bikeId?: string | null;
}) {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();

  const [period, setPeriod] = useState<PeriodKey>('month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [data, setData] = useState<any>(null);
  const [metricSort, setMetricSort] = useState<
    'verifiedRevenue' | 'rentalsCount' | 'utilizationPercent' | 'maintenanceCost' | 'netRevenue'
  >('verifiedRevenue');

  const businessId = currentBusiness?.id;

  const fetchReport = useCallback(async () => {
    if (!user || !businessId) return;
    if (period === 'custom' && (!customStart || !customEnd)) return;
    setLoading(true);
    try {
      const token = await getFastIdToken(user);
      const sp = new URLSearchParams({ period });
      if (bikeId) sp.set('bikeId', bikeId);
      if (period === 'custom' && customStart && customEnd) {
        sp.set('startDate', customStart);
        sp.set('endDate', customEnd);
      }
      const res = await fetch(`/api/analytics/fleet?${sp.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load fleet analytics');
      setData(json);
    } catch (err: any) {
      showError(err?.message || 'Could not load fleet analytics.');
    } finally {
      setLoading(false);
    }
  }, [user, businessId, bikeId, period, customStart, customEnd, showError]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleBackfillSync = async () => {
    if (!user || !businessId) return;
    setSyncing(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch('/api/analytics/fleet/backfill', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Sync failed');
      showSuccess(`Synced verified lifetime totals across ${json.updatedBikes} bikes.`);
      fetchReport();
    } catch (err: any) {
      showError(err?.message || 'Could not sync bike totals.');
    } finally {
      setSyncing(false);
    }
  };

  const singleBike = bikeId && data?.bikes?.[0] ? data.bikes[0] : null;
  const overview = data?.overview || {};
  const bikeList: any[] = Array.isArray(data?.bikes) ? data.bikes : [];
  const sortedBikes = [...bikeList].sort((a, b) => (Number(b[metricSort]) || 0) - (Number(a[metricSort]) || 0));

  return (
    <div className="space-y-5">
      {/* Period Selector & Backfill Toolbar */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-stone-100 p-1 rounded-xl border border-[#E2E5E2]">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                period === opt.id
                  ? 'bg-white text-[#17201D] shadow-xs font-bold'
                  : 'text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {period === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg font-mono"
            />
            <span className="text-[#68736F]">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg font-mono"
            />
          </div>
        )}

        <div className="flex items-center gap-2 ml-auto">
          {!bikeId && hasPerm('MANAGE_BOOKINGS') && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleBackfillSync}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FDFBF7] border border-[#E2E5E2] hover:border-[#087F5B] text-xs font-bold text-[#17201D] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Verified Counters'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={fetchReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-12 text-center text-xs text-[#68736F]">
          Analyzing verified rental, payment, and maintenance history...
        </div>
      ) : singleBike ? (
        /* INDIVIDUAL BIKE ANALYTICS VIEW */
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label="Verified Revenue"
              value={formatCurrency(singleBike.verifiedRevenue)}
              pillText={`${singleBike.rentalsCount} trips`}
              accent="emerald"
              hint={`M-Pesa: ${formatCurrency(singleBike.mpesaRevenue)} · Cash: ${formatCurrency(singleBike.cashRevenue)} · ${formatCurrency(singleBike.revenuePerOperatingDay || 0)}/day`}
            />
            <StatCard
              label="Net Bike Profit"
              value={formatCurrency(singleBike.netRevenue)}
              pillText={`Maint: ${formatCurrency(singleBike.maintenanceCost)}`}
              accent={singleBike.netRevenue >= 0 ? 'blue' : 'red'}
              hint={`${singleBike.maintenanceCount} log(s) · MTBF: ${singleBike.mtbfDays || 0}d`}
            />
            <StatCard
              label="Fleet Utilization"
              value={`${singleBike.utilizationPercent}%`}
              pillText={`${singleBike.rentalHours}h active`}
              accent="amber"
              hint={`Avg duration: ${singleBike.avgDurationMinutes}m · Cancel: ${singleBike.cancellationRate || 0}%`}
            />
            <StatCard
              label="Riders & Demand"
              value={singleBike.uniqueCustomersCount}
              pillText={`${singleBike.repeatRatePercent}% repeat`}
              accent="slate"
              hint={`${singleBike.favoriteCount || 0} favs · ${singleBike.unavailableDemandCount || 0} missed requests${singleBike.verifiedRating != null ? ` · ★${singleBike.verifiedRating} (${singleBike.reviewCount})` : ''}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[#087F5B]" />
                  Verified Daily Revenue Trend
                </h4>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.dailySeries || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E5E2" />
                    <XAxis dataKey="dateStr" tick={{ fontSize: 10, fill: '#68736F' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#68736F' }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="verifiedRevenue"
                      name="Verified Revenue (KES)"
                      stroke="#087F5B"
                      fill="#EAF7F2"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F] mb-3 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#2563A6]" />
                Peak Riding Hours (Org Timezone)
              </h4>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={(singleBike.hourHistogram || []).map((c: number, hour: number) => ({
                      hour: `${hour}:00`,
                      trips: c,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E5E2" />
                    <XAxis dataKey="hour" tick={{ fontSize: 9, fill: '#68736F' }} interval={2} />
                    <YAxis tick={{ fontSize: 10, fill: '#68736F' }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="trips" name="Rentals" fill="#174A3A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Time Breakdown */}
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F]">
                Availability & Downtime Breakdown
              </h4>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="bg-[#EAF7F2] rounded-lg p-3">
                  <p className="text-[#087F5B] font-semibold">Active Riding</p>
                  <p className="text-base font-bold font-mono text-[#17201D] mt-0.5">
                    {singleBike.rentalHours}h
                  </p>
                </div>
                <div className="bg-[#FFF6E3] rounded-lg p-3">
                  <p className="text-[#B7791F] font-semibold">Maintenance</p>
                  <p className="text-base font-bold font-mono text-[#17201D] mt-0.5">
                    {singleBike.maintenanceHours}h
                  </p>
                </div>
                <div className="bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg p-3">
                  <p className="text-[#68736F] font-semibold">Idle Ready</p>
                  <p className="text-base font-bold font-mono text-[#17201D] mt-0.5">
                    {singleBike.idleHours}h
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-[#68736F] flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{data.availabilityDataNote}</span>
              </p>
            </div>

            {/* Top Riders for this Bike */}
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#087F5B]" />
                Top Riders for {singleBike.bikeCode}
              </h4>
              {singleBike.topCustomers?.length > 0 ? (
                <div className="divide-y divide-[#E2E5E2]">
                  {singleBike.topCustomers.map((c: any, idx: number) => (
                    <div key={idx} className="py-2 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold text-[#17201D]">{c.name}</p>
                        {c.phone && <p className="text-[11px] font-mono text-[#68736F]">{c.phone}</p>}
                      </div>
                      <div className="text-right font-mono">
                        <p className="font-bold text-[#17201D]">{c.trips} trips</p>
                        <p className="text-[11px] text-[#087F5B]">{formatCurrency(c.spent)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#68736F]">No completed trips recorded in this period.</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* FLEET-WIDE INTELLIGENCE VIEW */
        <div className="space-y-5">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label="Verified Fleet Revenue"
              value={formatCurrency(overview.totalVerifiedRevenue || 0)}
              pillText={`${overview.totalRentals || 0} trips`}
              accent="emerald"
              hint="Strictly confirmed PAID bookings"
            />
            <StatCard
              label="Net Fleet Profit"
              value={formatCurrency(overview.netFleetProfit || 0)}
              pillText={`Maint: ${formatCurrency(overview.totalMaintenanceCost || 0)}`}
              accent="blue"
            />
            <StatCard
              label="Avg Utilization"
              value={`${overview.avgUtilizationPercent || 0}%`}
              pillText={`${overview.bikeCount || 0} bikes`}
              accent="amber"
            />
            <StatCard
              label="Top Revenue Bike"
              value={overview.topEarner?.bikeCode || '—'}
              pillText={
                overview.topEarner ? formatCurrency(overview.topEarner.verifiedRevenue) : undefined
              }
              accent="slate"
              hint={overview.mostBooked ? `Most booked: ${overview.mostBooked.bikeCode} (${overview.mostBooked.rentalsCount})` : undefined}
            />
          </div>

          {/* Spotlight Highlights */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#087F5B]">
                <Award className="w-4 h-4" />
                Top Performer
              </div>
              {overview.topEarner ? (
                <p className="text-xs text-[#17201D]">
                  <strong className="font-mono">{overview.topEarner.bikeCode}</strong> ({overview.topEarner.bikeName}) earned{' '}
                  <strong className="font-mono">{formatCurrency(overview.topEarner.verifiedRevenue)}</strong> across{' '}
                  {overview.topEarner.rentalsCount} rentals.
                </p>
              ) : (
                <p className="text-xs text-[#68736F]">No verified revenue recorded yet.</p>
              )}
            </div>

            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#B7791F]">
                <Wrench className="w-4 h-4" />
                Highest Maintenance Cost
              </div>
              {overview.highestMaintenanceCost ? (
                <p className="text-xs text-[#17201D]">
                  <strong className="font-mono">{overview.highestMaintenanceCost.bikeCode}</strong> incurred{' '}
                  <strong className="font-mono">{formatCurrency(overview.highestMaintenanceCost.maintenanceCost)}</strong> across{' '}
                  {overview.highestMaintenanceCost.maintenanceCount} issue(s) ({overview.highestMaintenanceCost.maintenanceHours}h downtime).
                </p>
              ) : (
                <p className="text-xs text-[#68736F]">Zero maintenance expenses logged in this period.</p>
              )}
            </div>

            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#2563A6]">
                <AlertTriangle className="w-4 h-4" />
                Rotation Opportunity
              </div>
              {overview.underutilizedBikes?.length > 0 ? (
                <p className="text-xs text-[#17201D]">
                  Underutilized:{' '}
                  <strong className="font-mono">
                    {overview.underutilizedBikes.slice(0, 3).map((b: any) => b.bikeCode).join(', ')}
                  </strong>{' '}
                  ({overview.underutilizedBikes[0].utilizationPercent}% util). Prioritize next dispatch.
                </p>
              ) : (
                <p className="text-xs text-[#68736F]">All active bikes are well-utilized.</p>
              )}
            </div>
          </div>

          {/* Comparative Fleet Revenue & Daily Trend Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F] mb-3 flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[#087F5B]" />
                Revenue Comparison by Bike (Top 12)
              </h4>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sortedBikes.slice(0, 12)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E5E2" />
                    <XAxis dataKey="bikeCode" tick={{ fontSize: 10, fill: '#68736F' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#68736F' }} />
                    <Tooltip />
                    <Bar dataKey="verifiedRevenue" name="Verified Revenue" fill="#087F5B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="maintenanceCost" name="Maintenance Cost" fill="#C24141" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F] mb-3 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#2563A6]" />
                Fleet Demand Peak Hours
              </h4>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.peakHours || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E5E2" />
                    <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#68736F' }} interval={2} />
                    <YAxis tick={{ fontSize: 10, fill: '#68736F' }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Trips Started" fill="#2563A6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Bike Ranking Table */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E5E2] bg-[#FDFBF7] flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#17201D]">
                Bike Performance Rankings ({bikeList.length})
              </h4>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#68736F]">Sort by:</span>
                <select
                  value={metricSort}
                  onChange={(e) => setMetricSort(e.target.value as any)}
                  className="px-2.5 py-1 bg-white border border-[#E2E5E2] rounded-lg text-xs font-semibold"
                >
                  <option value="verifiedRevenue">Verified Revenue</option>
                  <option value="netRevenue">Net Profit</option>
                  <option value="rentalsCount">Total Rentals</option>
                  <option value="utilizationPercent">Utilization %</option>
                  <option value="maintenanceCost">Maintenance Cost</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FDFBF7] border-b border-[#E2E5E2] text-[#68736F] font-bold text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-4">Bike</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Rentals</th>
                    <th className="py-2.5 px-3 text-right">Util %</th>
                    <th className="py-2.5 px-3 text-right">Verified Rev</th>
                    <th className="py-2.5 px-3 text-right">Maint. Cost</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                    <th className="py-2.5 px-4 text-right">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5E2]/70">
                  {sortedBikes.map((b) => (
                    <tr key={b.bikeId} className="hover:bg-[#FDFBF7]">
                      <td className="py-2.5 px-4">
                        <p className="font-mono font-bold text-[#17201D]">{b.bikeCode}</p>
                        <p className="text-[11px] text-[#68736F]">{b.bikeName}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge label={b.status} />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#17201D]">
                        {b.rentalsCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#17201D]">
                        {b.utilizationPercent}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#087F5B]">
                        {formatCurrency(b.verifiedRevenue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#C24141]">
                        {formatCurrency(b.maintenanceCost)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#17201D]">
                        {formatCurrency(b.netRevenue)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <Link
                          href={`/fleet/${b.bikeId}`}
                          className="text-xs font-bold text-[#174A3A] hover:underline"
                        >
                          Inspect →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {data?.availabilityDataNote && (
            <p className="text-[11px] text-[#68736F] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>{data.availabilityDataNote}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
