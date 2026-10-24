'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  Users, Calendar, MapPin, ChevronRight, AlertCircle,
  RefreshCw, Bike, Plus, Clock, Sparkles, Search, Flame,
  Trophy, LogOut, CheckCircle2,
} from 'lucide-react';

interface GroupRideItem {
  id: string;
  title: string;
  description: string;
  routeName: string;
  startLocationName: string;
  distanceKm: number;
  estimatedDurationMinutes: number;
  distanceToStartKm: number;
  scheduledAt: string;
  maxParticipants: number;
  currentParticipantsCount: number;
  difficulty: string;
  pace: string;
  status: string;
  organizerName: string;
  coverImageUrl?: string | null;
  basePointsReward: number;
  distancePointsReward: number;
  organizerBonusPoints: number;
}

const DIFFICULTY_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  Easy: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  Moderate: { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200' },
  Challenging: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  Expert: { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
};

const STATUS_CONFIG: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  PUBLISHED: { bg: 'bg-emerald-100', text: 'text-emerald-800', dot: 'bg-emerald-500', label: 'Open' },
  FULL: { bg: 'bg-amber-100', text: 'text-amber-800', dot: 'bg-amber-500', label: 'Full' },
  IN_PROGRESS: { bg: 'bg-indigo-100', text: 'text-indigo-800', dot: 'bg-indigo-500', label: 'Live' },
  COMPLETED: { bg: 'bg-stone-100', text: 'text-stone-600', dot: 'bg-stone-400', label: 'Done' },
  CANCELLED: { bg: 'bg-rose-100', text: 'text-rose-700', dot: 'bg-rose-500', label: 'Cancelled' },
};

function formatRideDate(iso: string) {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' }),
    time: d.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: true }),
  };
}

export default function GroupRidesPage() {
  const params = useParams();
  const slug = params.slug as string;

  const [rides, setRides] = useState<GroupRideItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customerPhone, setCustomerPhone] = useState('');
  const [userActiveRideId, setUserActiveRideId] = useState<string | null>(null);
  const [leavingRideId, setLeavingRideId] = useState<string | null>(null);
  const [leaveSuccess, setLeaveSuccess] = useState<string | null>(null);

  const [statusTab, setStatusTab] = useState<'UPCOMING' | 'PAST' | 'ALL'>('UPCOMING');
  const [difficultyFilter, setDifficultyFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.phone) setCustomerPhone(parsed.phone);
      }
    } catch { /* ignore */ }
  }, []);

  const fetchRides = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const queryParams = new URLSearchParams({ status: statusTab, difficulty: difficultyFilter, radius: '50' });
      if (customerPhone) queryParams.set('phone', customerPhone);
      const res = await fetch(`/api/portal/${slug}/group-rides?${queryParams}`);
      if (!res.ok) throw new Error('Failed to load rides.');
      const data = await res.json();
      setRides(data.rides || []);
      setUserActiveRideId(data.userActiveRideId || null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load rides.');
    } finally {
      setLoading(false);
    }
  }, [slug, statusTab, difficultyFilter, customerPhone]);

  useEffect(() => { fetchRides(); }, [fetchRides]);

  const handleLeaveRide = async (rideId: string) => {
    if (!confirm('Leave this group ride? Your spot will be released.')) return;
    setLeavingRideId(rideId);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerPhone }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed to leave');
      }
      setLeaveSuccess('You have left the ride.');
      setUserActiveRideId(null);
      fetchRides();
      setTimeout(() => setLeaveSuccess(null), 4000);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error leaving ride');
    } finally {
      setLeavingRideId(null);
    }
  };

  const filteredRides = rides.filter((r) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return r.title.toLowerCase().includes(q) || r.routeName.toLowerCase().includes(q) || r.startLocationName.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-stone-900">Group Rides</h1>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
              Community
            </span>
          </div>
          <p className="text-xs text-stone-500 mt-0.5">Ride together, earn points, explore routes.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchRides}
            className="p-2.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-600 transition-all cursor-pointer shadow-xs"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <Link
            href={`/portal/${slug}/group-rides/create`}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-[0.97]"
          >
            <Plus className="w-4 h-4" />
            <span>New Ride</span>
          </Link>
        </div>
      </div>

      {/* Leave success toast */}
      {leaveSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{leaveSuccess}</span>
        </div>
      )}

      {/* Active Ride Banner */}
      {userActiveRideId && (
        <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Bike className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-indigo-900">You're in a group ride</p>
              <p className="text-[11px] text-indigo-700">Access your ride details, chat, and live tracker.</p>
            </div>
          </div>
          <Link
            href={`/portal/${slug}/group-rides/${userActiveRideId}`}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-colors shrink-0 text-center"
          >
            My Ride →
          </Link>
        </div>
      )}

      {/* Search + Filters */}
      <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search rides, routes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:ring-2 focus:ring-[var(--brand-primary,#087F5B)] focus:outline-none"
            />
          </div>
          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            className="sm:w-40 px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[var(--brand-primary,#087F5B)] focus:outline-none"
          >
            <option value="ALL">All Levels</option>
            <option value="Easy">Easy</option>
            <option value="Moderate">Moderate</option>
            <option value="Challenging">Challenging</option>
            <option value="Expert">Expert</option>
          </select>
        </div>
        <div className="flex items-center gap-2 pt-1 border-t border-stone-100">
          {(['UPCOMING', 'PAST', 'ALL'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusTab(tab)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                statusTab === tab
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {tab === 'UPCOMING' ? 'Upcoming' : tab === 'PAST' ? 'Past' : 'All'}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="h-44 bg-stone-100 animate-pulse" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 bg-stone-100 rounded animate-pulse w-3/4" />
                <div className="h-3 bg-stone-100 rounded animate-pulse w-1/2" />
                <div className="h-3 bg-stone-100 rounded animate-pulse w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : filteredRides.length === 0 ? (
        <div className="py-20 text-center bg-white border border-stone-200 rounded-2xl p-8 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-stone-100 flex items-center justify-center mx-auto">
            <Users className="w-7 h-7 text-stone-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-stone-900">No rides found</h3>
            <p className="text-xs text-stone-500 mt-1">Be the first to organize a community ride!</p>
          </div>
          <Link
            href={`/portal/${slug}/group-rides/create`}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold transition-all"
          >
            <Plus className="w-4 h-4" />
            Organize a Ride
          </Link>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {filteredRides.map((ride) => {
            const diffStyle = DIFFICULTY_STYLES[ride.difficulty] || DIFFICULTY_STYLES.Easy;
            const statusCfg = STATUS_CONFIG[ride.status] || STATUS_CONFIG.PUBLISHED;
            const spotsLeft = Math.max(0, ride.maxParticipants - ride.currentParticipantsCount);
            const totalPts = ride.basePointsReward + ride.distancePointsReward;
            const { date, time } = formatRideDate(ride.scheduledAt);
            const isUserRide = ride.id === userActiveRideId;
            const fillPct = Math.round((ride.currentParticipantsCount / Math.max(1, ride.maxParticipants)) * 100);

            return (
              <div
                key={ride.id}
                className={`bg-white border rounded-2xl overflow-hidden transition-all duration-200 flex flex-col group hover:shadow-md ${
                  isUserRide ? 'border-indigo-300 ring-1 ring-indigo-200' : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                {/* Cover image */}
                <div className="relative h-44 w-full bg-stone-100 overflow-hidden shrink-0">
                  {ride.coverImageUrl ? (
                    <img
                      src={ride.coverImageUrl}
                      alt={ride.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-stone-700 to-stone-900 flex items-center justify-center">
                      <Bike className="w-12 h-12 text-white/20" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

                  {/* Status badge top-left */}
                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${statusCfg.bg} ${statusCfg.text}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dot} ${ride.status === 'IN_PROGRESS' ? 'animate-pulse' : ''}`} />
                      {statusCfg.label}
                    </span>
                    {isUserRide && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-600 text-white">
                        You're In
                      </span>
                    )}
                  </div>

                  {/* Points badge top-right */}
                  <div className="absolute top-3 right-3">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold bg-amber-500 text-white shadow-sm">
                      <Sparkles className="w-2.5 h-2.5" />
                      +{totalPts} pts
                    </span>
                  </div>

                  {/* Bottom overlay: title + date */}
                  <div className="absolute bottom-3 left-3 right-3 text-white">
                    <h2 className="text-sm font-bold leading-snug line-clamp-1">{ride.title}</h2>
                    <p className="text-[11px] text-white/80 mt-0.5">{date} · {time}</p>
                  </div>
                </div>

                {/* Card body */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2 text-xs text-stone-600">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                      <span className="truncate">{ride.startLocationName}</span>
                      <span className="text-stone-400 font-mono ml-auto shrink-0">{ride.distanceToStartKm} km away</span>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${diffStyle.bg} ${diffStyle.text} ${diffStyle.border}`}>
                        {ride.difficulty}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-stone-500">
                        <Bike className="w-3 h-3" />
                        {ride.distanceKm} km
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-stone-500">
                        <Clock className="w-3 h-3" />
                        {ride.estimatedDurationMinutes} min
                      </span>
                    </div>
                  </div>

                  {/* Members fill bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-stone-500">
                      <span className="flex items-center gap-1"><Users className="w-3 h-3" />{ride.currentParticipantsCount}/{ride.maxParticipants} riders</span>
                      {spotsLeft > 0 && ride.status === 'PUBLISHED' && (
                        <span className="text-emerald-700 font-semibold">{spotsLeft} spot{spotsLeft !== 1 ? 's' : ''} left</span>
                      )}
                    </div>
                    <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${fillPct}%`, backgroundColor: 'var(--brand-primary, #087F5B)' }}
                      />
                    </div>
                  </div>

                  {/* Action buttons */}
                  <div className="flex items-center gap-2 pt-1 border-t border-stone-100">
                    {isUserRide && customerPhone && (
                      <button
                        type="button"
                        onClick={() => handleLeaveRide(ride.id)}
                        disabled={leavingRideId === ride.id}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 transition-all disabled:opacity-50 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        {leavingRideId === ride.id ? 'Leaving...' : 'Leave'}
                      </button>
                    )}
                    <Link
                      href={`/portal/${slug}/group-rides/${ride.id}`}
                      className="ml-auto inline-flex items-center gap-1 px-4 py-1.5 rounded-xl text-xs font-bold text-white transition-all active:scale-[0.97] shadow-xs"
                      style={{ backgroundColor: 'var(--brand-primary, #087F5B)' }}
                    >
                      {isUserRide ? 'Open Ride' : 'View'}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}