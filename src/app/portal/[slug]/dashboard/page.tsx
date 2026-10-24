'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  Bike, Users, CalendarCheck, Wallet, Gift, ArrowRight,
  Clock, Star, MapPin, ChevronRight, Sparkles, Trophy,
  TrendingUp, Activity, Shield, ShieldCheck,
} from 'lucide-react';

interface CustomerSummary {
  name: string;
  phone: string;
  points: number;
  walletBalance: number;
  tier: string;
  totalRentals: number;
}

interface RecentBooking {
  id: string;
  bookingCode: string;
  bikeName: string;
  bikeCode: string;
  bookingStatus: string;
  amountPaid: number;
  actualStartAt: string | null;
  actualReturnAt: string | null;
  durationMinutes: number | null;
}

interface UpcomingRide {
  id: string;
  title: string;
  scheduledAt: string;
  startLocationName: string;
  difficulty: string;
  currentParticipantsCount: number;
  maxParticipants: number;
}

const TIER_COLORS: Record<string, { bg: string; text: string; badge: string }> = {
  Bronze: { bg: 'bg-amber-50', text: 'text-amber-800', badge: 'bg-amber-100' },
  Silver: { bg: 'bg-slate-50', text: 'text-slate-700', badge: 'bg-slate-100' },
  Gold: { bg: 'bg-yellow-50', text: 'text-yellow-800', badge: 'bg-yellow-100' },
  Platinum: { bg: 'bg-indigo-50', text: 'text-indigo-800', badge: 'bg-indigo-100' },
};

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  PENDING: 'text-amber-700 bg-amber-50 border-amber-200',
  COMPLETED: 'text-stone-600 bg-stone-100 border-stone-200',
  CANCELLED: 'text-rose-700 bg-rose-50 border-rose-200',
};

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });
}

export default function UserDashboardPage() {
  const params = useParams();
  const slug = params.slug as string;
  const { user, userProfile } = useAuth();

  const [customer, setCustomer] = useState<CustomerSummary | null>(null);
  const [recentBookings, setRecentBookings] = useState<RecentBooking[]>([]);
  const [upcomingRides, setUpcomingRides] = useState<UpcomingRide[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeBooking, setActiveBooking] = useState<{ bookingId: string; bookingCode?: string; status?: string } | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.name && parsed.phone) {
          setCustomer({
            name: parsed.name,
            phone: parsed.phone,
            points: parsed.points || 0,
            walletBalance: parsed.walletBalance || 0,
            tier: parsed.tier || 'Bronze',
            totalRentals: parsed.totalRentals || 0,
          });
        }
      } else if (userProfile?.phone) {
        setCustomer({
          name: userProfile.displayName || user?.displayName || 'Rider',
          phone: userProfile.phone,
          points: 0,
          walletBalance: 0,
          tier: 'Bronze',
          totalRentals: 0,
        });
      }

      const activeStr = localStorage.getItem(`cycleflow_active_booking_${slug}`);
      if (activeStr) {
        const parsed = JSON.parse(activeStr);
        if (parsed?.bookingId) setActiveBooking(parsed);
      }
    } catch { /* ignore */ }
  }, [slug, userProfile, user]);

  useEffect(() => {
    const phone = customer?.phone || userProfile?.phone;
    if (!phone) return;

    const fetchData = async () => {
      setLoading(true);
      try {
        const [bookingsRes, ridesRes, rewardsRes] = await Promise.all([
          fetch(`/api/portal/${slug}/bookings?phone=${encodeURIComponent(phone)}&limit=3`),
          fetch(`/api/portal/${slug}/group-rides?phone=${encodeURIComponent(phone)}&status=UPCOMING&limit=2`),
          fetch(`/api/portal/${slug}/rewards?phone=${encodeURIComponent(phone)}`),
        ]);
        if (bookingsRes.ok) {
          const d = await bookingsRes.json();
          setRecentBookings(d.bookings || []);
        }
        if (ridesRes.ok) {
          const d = await ridesRes.json();
          setUpcomingRides((d.rides || []).slice(0, 2));
        }
        if (rewardsRes.ok) {
          const rewardsData = await rewardsRes.json();
          setCustomer(prev => ({
            name: prev?.name || userProfile?.displayName || user?.displayName || 'Rider',
            phone,
            points: rewardsData.loyaltyPoints || 0,
            walletBalance: rewardsData.walletBalance || 0,
            tier: rewardsData.membershipTier || 'Bronze',
            totalRentals: rewardsData.totalRentals || 0,
          }));
        }
      } catch { /* silent */ } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [slug, customer?.phone, userProfile?.phone]);

  const tierStyle = TIER_COLORS[customer?.tier || 'Bronze'] || TIER_COLORS.Bronze;
  const displayName = customer?.name || userProfile?.displayName || user?.displayName || 'Rider';

  if (!user && !customer) {
    return (
      <div className="py-20 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-stone-100 flex items-center justify-center mx-auto">
          <Shield className="w-7 h-7 text-stone-400" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-stone-900">Sign in to view your dashboard</h2>
          <p className="text-xs text-stone-500 mt-1">See your rides, bookings, and rewards in one place.</p>
        </div>
        <Link
          href={`/login?tenant=${slug}&redirect=/portal/${slug}/dashboard`}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-stone-900 text-white rounded-xl text-sm font-bold"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16 animate-in fade-in duration-200">
      {/* Welcome Hero */}
      <div
        className="rounded-2xl p-5 text-white relative overflow-hidden"
        style={{ background: 'linear-gradient(135deg, var(--brand-secondary, #174A3A) 0%, var(--brand-primary, #087F5B) 100%)' }}
      >
        <div className="relative z-10">
          <p className="text-xs font-semibold opacity-70 uppercase tracking-wider mb-1">Welcome back</p>
          <h1 className="text-2xl font-bold leading-tight">{displayName}</h1>
          {customer && (
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/20">
                <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                {customer.tier} Member
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/20 font-mono">
                <Sparkles className="w-3 h-3" />
                {customer.points.toLocaleString()} pts
              </span>
            </div>
          )}
        </div>
        {/* Decorative circle */}
        <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full bg-white/5" />
        <div className="absolute -right-4 bottom-0 w-20 h-20 rounded-full bg-white/5" />
      </div>

      {/* Active Booking Alert */}
      {activeBooking && (
        <Link
          href={`/portal/${slug}/${activeBooking.status === 'ACTIVE' ? 'ride' : 'hold'}/${activeBooking.bookingId}`}
          className="flex items-center justify-between p-4 rounded-2xl bg-emerald-700 text-white hover:bg-emerald-800 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <Clock className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-bold">
                {activeBooking.status === 'ACTIVE' ? 'Ride in progress' : 'Active bike hold'}
              </p>
              <p className="text-[11px] opacity-80">Pass #{activeBooking.bookingCode || activeBooking.bookingId.slice(0, 6)}</p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 opacity-70" />
        </Link>
      )}

      {/* Stats Grid */}
      {customer && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: 'Total Rides',
              value: customer.totalRentals,
              icon: <Bike className="w-4 h-4" />,
              color: 'text-emerald-700',
              bg: 'bg-emerald-50',
            },
            {
              label: 'Points',
              value: customer.points.toLocaleString(),
              icon: <Gift className="w-4 h-4" />,
              color: 'text-amber-700',
              bg: 'bg-amber-50',
            },
            {
              label: 'Wallet',
              value: `KES ${customer.walletBalance}`,
              icon: <Wallet className="w-4 h-4" />,
              color: 'text-indigo-700',
              bg: 'bg-indigo-50',
            },
            {
              label: 'Member Tier',
              value: customer.tier,
              icon: <Star className="w-4 h-4" />,
              color: 'text-stone-700',
              bg: 'bg-stone-100',
            },
          ].map((stat) => (
            <div key={stat.label} className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
              <div className={`w-8 h-8 rounded-xl ${stat.bg} ${stat.color} flex items-center justify-center mb-3`}>
                {stat.icon}
              </div>
              <p className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold">{stat.label}</p>
              <p className="text-base font-bold text-stone-900 mt-0.5 font-mono">{stat.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-bold text-stone-900 mb-3">Quick Actions</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Browse Bikes', href: `/portal/${slug}`, icon: <Bike className="w-5 h-5" />, primary: true },
            { label: 'Group Rides', href: `/portal/${slug}/group-rides`, icon: <Users className="w-5 h-5" />, primary: false },
            { label: 'My Bookings', href: `/portal/${slug}/bookings`, icon: <CalendarCheck className="w-5 h-5" />, primary: false },
            { label: 'Wallet', href: `/portal/${slug}/wallet`, icon: <Wallet className="w-5 h-5" />, primary: false },
          ].map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className={`flex flex-col items-center gap-2 p-4 rounded-2xl border transition-all text-center group hover:shadow-sm hover:-translate-y-0.5 ${
                action.primary
                  ? 'text-white border-transparent'
                  : 'bg-white border-stone-200 text-stone-700 hover:border-stone-300'
              }`}
              style={action.primary ? { backgroundColor: 'var(--brand-primary, #087F5B)' } : {}}
            >
              <div className={`${action.primary ? 'text-white' : 'text-stone-600'}`}>{action.icon}</div>
              <span className="text-xs font-semibold leading-tight">{action.label}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Recent Bookings */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-stone-900">Recent Bookings</h2>
          <Link href={`/portal/${slug}/bookings`} className="text-xs font-semibold text-stone-500 hover:text-stone-900 flex items-center gap-1">
            View all <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 bg-white border border-stone-200 rounded-2xl animate-pulse" />
            ))}
          </div>
        ) : recentBookings.length === 0 ? (
          <div className="py-10 text-center bg-white border border-stone-200 rounded-2xl">
            <CalendarCheck className="w-8 h-8 text-stone-300 mx-auto mb-2" />
            <p className="text-xs text-stone-500">No bookings yet.</p>
            <Link href={`/portal/${slug}`} className="text-xs font-bold text-emerald-700 mt-1 block">Browse bikes →</Link>
          </div>
        ) : (
          <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs divide-y divide-stone-100">
            {recentBookings.map((booking) => (
              <div key={booking.id} className="flex items-center justify-between px-4 py-3 hover:bg-stone-50 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-stone-100 flex items-center justify-center shrink-0">
                    <Bike className="w-4 h-4 text-stone-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-stone-900 truncate">{booking.bikeName}</p>
                    <p className="text-[10px] text-stone-500 font-mono">{booking.bookingCode} · {formatDate(booking.actualStartAt)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_STYLES[booking.bookingStatus] || STATUS_STYLES.COMPLETED}`}>
                    {booking.bookingStatus}
                  </span>
                  <p className="text-xs font-bold font-mono text-stone-800">KES {booking.amountPaid}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Upcoming Group Rides */}
      {upcomingRides.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-stone-900">Upcoming Rides</h2>
            <Link href={`/portal/${slug}/group-rides`} className="text-xs font-semibold text-stone-500 hover:text-stone-900 flex items-center gap-1">
              See all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="space-y-2">
            {upcomingRides.map((ride) => (
              <Link
                key={ride.id}
                href={`/portal/${slug}/group-rides/${ride.id}`}
                className="flex items-center justify-between p-4 bg-white border border-stone-200 rounded-2xl hover:border-stone-300 hover:shadow-xs transition-all group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-stone-900 truncate">{ride.title}</p>
                    <p className="text-[11px] text-stone-500 flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {ride.startLocationName}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-stone-400 group-hover:text-stone-700 transition-colors shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Loyalty Card */}
      {customer && (
        <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-stone-900">Rewards & Loyalty</h3>
              </div>
              <p className="text-xs text-stone-500 mt-1">Earn points on every ride to unlock rewards.</p>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-bold ${tierStyle.badge} ${tierStyle.text}`}>
              {customer.tier}
            </span>
          </div>
          <div className="mt-4 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-stone-600">{customer.points} / 500 pts to next tier</span>
              <span className="font-bold text-stone-900">{Math.round((customer.points / 500) * 100)}%</span>
            </div>
            <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${Math.min(100, (customer.points / 500) * 100)}%`, backgroundColor: 'var(--brand-primary, #087F5B)' }}
              />
            </div>
          </div>
          <Link
            href={`/portal/${slug}/rewards`}
            className="mt-4 flex items-center justify-between text-xs font-bold hover:text-emerald-700 transition-colors"
            style={{ color: 'var(--brand-primary, #087F5B)' }}
          >
            View all rewards
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
