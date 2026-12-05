'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bike as BikeIcon,
  Search,
  Clock,
  Sparkles,
  ArrowRight,
  Star,
  ShieldAlert,
  Flame,
  RefreshCw,
  Heart,
} from 'lucide-react';

interface BikeItem {
  id: string;
  bikeCode: string;
  name: string;
  category: string;
  type: string;
  brand: string;
  color: string;
  imageUrl: string | null;
  location: string;
  hourlyRate: number;
  dailyRate: number;
  availability: 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'MAINTENANCE';
  totalRentals: number;
  isPopular?: boolean;
  favoriteCount?: number;
  performanceClass?: string;
  ratingAverage: number | null;
  reviewCount: number;
  specifications: {
    gears?: string;
    suspension?: string;
    wheelSize?: string;
    frameMaterial?: string;
    brakeType?: string;
  };
}

interface PortalConfig {
  name: string;
  slug: string;
  currency: string;
  isOpen: boolean;
}

const AVAILABILITY_CONFIG = {
  AVAILABLE: {
    label: 'Available',
    dotClass: 'bg-[#087F5B]',
    textClass: 'text-[#087F5B] bg-[#EAF7F2] border-[#087F5B]/20',
  },
  RESERVED: {
    label: 'Reserved',
    dotClass: 'bg-[#2563A6]',
    textClass: 'text-[#2563A6] bg-[#EEF4FA] border-[#2563A6]/20',
  },
  RENTED: {
    label: 'Rented',
    dotClass: 'bg-[#B7791F]',
    textClass: 'text-[#B7791F] bg-[#FFF6E3] border-[#B7791F]/25',
  },
  MAINTENANCE: {
    label: 'Maintenance',
    dotClass: 'bg-[#68736F]',
    textClass: 'text-[#68736F] bg-stone-100 border-[#E2E5E2]',
  },
};

// Shimmer skeleton card
function BikeCardSkeleton() {
  return (
    <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden flex flex-col animate-pulse">
      <div className="h-44 bg-stone-100" />
      <div className="p-4 space-y-2.5">
        <div className="h-4 bg-stone-100 rounded w-3/4" />
        <div className="h-3 bg-stone-100 rounded w-1/2" />
        <div className="flex gap-1 mt-2">
          <div className="h-5 w-12 bg-stone-100 rounded" />
          <div className="h-5 w-16 bg-stone-100 rounded" />
        </div>
        <div className="pt-2 border-t border-stone-100 flex justify-between items-center">
          <div className="h-4 w-20 bg-stone-100 rounded" />
          <div className="h-8 w-20 bg-stone-100 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export default function FleetCatalogPage() {
  const params = useParams();
  const slug = params.slug as string;
  const router = useRouter();

  const [config, setConfig] = useState<PortalConfig | null>(null);
  const [bikes, setBikes] = useState<BikeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const [activeBookingCode, setActiveBookingCode] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [recommendedBikes, setRecommendedBikes] = useState<Array<{
    bikeId: string;
    bikeCode: string;
    bikeName: string;
    category: string;
    performanceClass: string;
    matchReason: string;
  }>>([]);
  const [storedCustomer, setStoredCustomer] = useState<{ id?: string; phone?: string }>({});

  const sentinelRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  const buildApiUrl = useCallback((cursor?: string | null, status?: string) => {
    const params = new URLSearchParams({ limit: '12' });
    if (cursor) params.set('cursor', cursor);
    const statusToFetch = status !== undefined ? status : selectedStatus;
    if (statusToFetch && statusToFetch !== 'ALL') params.set('status', statusToFetch);
    return `/api/portal/${slug}/bikes?${params}`;
  }, [slug, selectedStatus]);

  const loadInitialData = useCallback(async (status?: string) => {
    setLoading(true);
    setError(null);
    setBikes([]);
    setNextCursor(null);
    try {
      const [configRes, bikesRes] = await Promise.all([
        fetch(`/api/portal/${slug}/config`),
        fetch(buildApiUrl(null, status)),
      ]);
      if (configRes.ok) setConfig(await configRes.json());
      if (bikesRes.ok) {
        const bData = await bikesRes.json();
        setBikes(bData.bikes || []);
        setNextCursor(bData.nextCursor || null);
        setHasMore(Boolean(bData.hasMore));
      } else {
        setError('Could not load bicycles. Please try refreshing.');
      }
    } catch {
      setError('Connection error. Please check your network and retry.');
    } finally {
      setLoading(false);
    }
  }, [slug, buildApiUrl]);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(buildApiUrl(nextCursor));
      if (res.ok) {
        const data = await res.json();
        setBikes((prev) => [...prev, ...(data.bikes || [])]);
        setNextCursor(data.nextCursor || null);
        setHasMore(Boolean(data.hasMore));
      }
    } catch { /* silent */ } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, hasMore, buildApiUrl]);

  // Initial load
  useEffect(() => {
    if (slug) {
      loadInitialData();
      try {
        const activeBooking = localStorage.getItem(`cycleflow_active_booking_${slug}`);
        if (activeBooking) {
          const parsed = JSON.parse(activeBooking);
          if (parsed?.bookingId) {
            setActiveBookingId(parsed.bookingId);
            setActiveBookingCode(parsed.bookingCode || null);
          }
        }
        const savedCust = localStorage.getItem('cycleflow_customer');
        if (savedCust) {
          const c = JSON.parse(savedCust);
          const custObj = { id: c.id || undefined, phone: c.phone || undefined };
          setStoredCustomer(custObj);
          if (custObj.id || custObj.phone) {
            const q = new URLSearchParams();
            if (custObj.id) q.set('customerId', custObj.id);
            if (custObj.phone) q.set('phone', custObj.phone);
            fetch(`/api/portal/${slug}/favorites?${q}`)
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => {
                if (d?.favoriteBikeIds) setFavoriteIds(d.favoriteBikeIds);
              })
              .catch(() => {});
            fetch(`/api/portal/${slug}/recommendations?${q}`)
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => {
                if (Array.isArray(d?.recommendedBikes)) setRecommendedBikes(d.recommendedBikes);
              })
              .catch(() => {});
          }
        }
      } catch { /* ignore */ }
    }
  }, [slug]);

  const handleToggleFavorite = async (e: React.MouseEvent, bikeId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!storedCustomer.id && !storedCustomer.phone) return;
    const isFav = favoriteIds.includes(bikeId);
    setFavoriteIds((prev) => (isFav ? prev.filter((id) => id !== bikeId) : [...prev, bikeId]));
    try {
      await fetch(`/api/portal/${slug}/favorites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bikeId,
          favorite: !isFav,
          customerId: storedCustomer.id || null,
          customerPhone: storedCustomer.phone || null,
        }),
      });
    } catch {
      setFavoriteIds((prev) => (isFav ? [...prev, bikeId] : prev.filter((id) => id !== bikeId)));
    }
  };

  const recordUnavailableInterest = (bike: BikeItem) => {
    if (bike.availability === 'AVAILABLE') return;
    fetch(`/api/portal/${slug}/demand`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bikeId: bike.id,
        eventType: 'PORTAL_UNAVAILABLE_VIEW',
        customerId: storedCustomer.id || null,
      }),
    }).catch(() => {});
  };

  // Re-load when status filter changes (fetch from API)
  useEffect(() => {
    if (slug) loadInitialData(selectedStatus);
  }, [selectedStatus]);

  // IntersectionObserver for infinite scroll
  useEffect(() => {
    if (observerRef.current) observerRef.current.disconnect();
    if (!hasMore || loading) return;

    observerRef.current = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingMore) {
          handleLoadMore();
        }
      },
      { rootMargin: '200px' }
    );

    if (sentinelRef.current) {
      observerRef.current.observe(sentinelRef.current);
    }

    return () => observerRef.current?.disconnect();
  }, [hasMore, loading, loadingMore, handleLoadMore]);

  // Client-side filter for category + search (on already loaded bikes)
  const filteredBikes = bikes.filter((b) => {
    const matchesCategory = selectedCategory === 'ALL' || b.category === selectedCategory;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q ||
      b.name.toLowerCase().includes(q) ||
      b.type.toLowerCase().includes(q) ||
      b.brand.toLowerCase().includes(q) ||
      b.bikeCode.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const categories = ['ALL', ...Array.from(new Set(bikes.map((b) => b.category || 'City Bike')))];
  const currency = config?.currency || 'KES';

  return (
    <div className="space-y-5 pb-16">
      {/* Active Ride Banner */}
      {activeBookingId && (
        <div className="p-3.5 rounded-2xl bg-stone-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-bold leading-tight">Active reservation or ride</p>
              <p className="text-[11px] text-stone-300">
                {activeBookingCode ? `Pass #${activeBookingCode}` : 'Active session'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => router.push(`/portal/${slug}/hold/${activeBookingId}`)}
            className="px-3 py-1.5 bg-white text-stone-900 rounded-xl text-xs font-bold hover:bg-stone-100 transition-all shrink-0 flex items-center gap-1 cursor-pointer"
          >
            View Pass <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-100 mb-1.5">
              <Sparkles className="w-3 h-3" />
              <span>Station Fleet</span>
            </div>
            <h1 className="text-lg font-bold text-stone-900">Bike Catalogue</h1>
            <p className="text-xs text-stone-500 mt-0.5">Browse and reserve bikes. Available bikes shown first.</p>
          </div>
          <button
            type="button"
            onClick={() => loadInitialData(selectedStatus)}
            className="self-start sm:self-center p-2.5 rounded-xl bg-stone-50 border border-stone-200 hover:bg-stone-100 text-stone-500 transition-all cursor-pointer"
            title="Refresh fleet"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-2.5 text-stone-400" />
            <input
              type="text"
              placeholder="Search by name, code, or brand..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary,#087F5B)] shadow-xs"
            />
          </div>
          <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl shrink-0">
            {[
              { key: 'ALL', label: 'All' },
              { key: 'AVAILABLE', label: 'Available' },
              { key: 'RESERVED', label: 'Reserved' },
              { key: 'RENTED', label: 'Rented' },
              { key: 'MAINTENANCE', label: 'Service' },
            ].map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => setSelectedStatus(st.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  selectedStatus === st.key
                    ? 'bg-white text-stone-900 shadow-xs font-bold'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex-shrink-0 ${
                selectedCategory === cat
                  ? 'bg-stone-900 text-white shadow-xs'
                  : 'bg-white text-stone-600 border border-stone-200 hover:bg-stone-50'
              }`}
            >
              {cat === 'ALL' ? 'All Types' : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Recommended Available Bikes For Returning Riders */}
      {recommendedBikes.length > 0 && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
              <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
              <span>Recommended Available Bikes For You</span>
            </div>
            <span className="text-[10px] font-medium text-emerald-700">Available for immediate pickup</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {recommendedBikes.slice(0, 3).map((rec) => (
              <Link
                key={rec.bikeId}
                href={`/portal/${slug}/bikes/${rec.bikeId}/reserve`}
                className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded-xl px-3 py-2.5 hover:border-emerald-400 transition-all"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-stone-900 truncate">{rec.bikeName}</p>
                  <p className="text-[10px] text-emerald-700 truncate">{rec.bikeCode} · {rec.matchReason}</p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[10px] font-bold shrink-0">
                  Reserve
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Bike Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => <BikeCardSkeleton key={i} />)}
        </div>
      ) : error ? (
        <div className="py-12 text-center bg-white border border-stone-200 rounded-2xl p-6 space-y-3">
          <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-stone-900">{error}</p>
          <button
            type="button"
            onClick={() => loadInitialData()}
            className="px-4 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold hover:bg-stone-800 transition-colors cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredBikes.length === 0 ? (
        <div className="py-16 text-center bg-white border border-stone-200 rounded-2xl p-8 space-y-2">
          <BikeIcon className="w-10 h-10 text-stone-300 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-stone-800">No bikes match your filters</h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto">
            Try a different status or category filter.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredBikes.map((bike) => {
              const statusConfig = AVAILABILITY_CONFIG[bike.availability] || AVAILABILITY_CONFIG.AVAILABLE;
              const isAvailable = bike.availability === 'AVAILABLE';
              const isFav = favoriteIds.includes(bike.id);
              return (
                <div
                  key={bike.id}
                  className="bg-white border border-stone-200 rounded-2xl overflow-hidden hover:shadow-md hover:-translate-y-0.5 hover:border-stone-300 transition-all duration-200 flex flex-col group"
                >
                  <Link
                    href={`/portal/${slug}/bikes/${bike.id}`}
                    onClick={() => recordUnavailableInterest(bike)}
                    className="h-44 bg-stone-50 relative overflow-hidden flex items-center justify-center border-b border-stone-100 block"
                  >
                    {bike.imageUrl ? (
                      <img
                        src={bike.imageUrl}
                        alt={bike.name}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div className="text-center p-4">
                        <BikeIcon className="w-12 h-12 text-stone-300 mx-auto mb-1" />
                        <span className="text-[10px] text-stone-400">{bike.type}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleToggleFavorite(e, bike.id)}
                      title={isFav ? 'Remove from favorites' : 'Save bike to favorites'}
                      className={`absolute top-2.5 left-2.5 p-1.5 rounded-full border shadow-xs transition-all cursor-pointer ${
                        isFav
                          ? 'bg-rose-500 border-rose-500 text-white'
                          : 'bg-white/90 border-stone-200 text-stone-400 hover:text-rose-500'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-white' : ''}`} />
                    </button>
                    <div className="absolute top-2.5 right-2.5 flex flex-col items-end gap-1">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-xs ${statusConfig.textClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${statusConfig.dotClass} ${bike.availability === 'AVAILABLE' ? 'animate-pulse' : ''}`} />
                        {statusConfig.label}
                      </span>
                      {bike.isPopular && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-amber-500 text-white shadow-xs">
                          <Flame className="w-2.5 h-2.5 fill-white" />
                          Popular
                        </span>
                      )}
                    </div>
                    {bike.reviewCount > 0 && bike.ratingAverage != null && (
                      <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-stone-900/80 backdrop-blur-xs text-white text-[10px] font-bold flex items-center gap-1">
                        <Star className="w-2.5 h-2.5 fill-amber-300 text-amber-300" />
                        <span>{bike.ratingAverage}</span>
                      </div>
                    )}
                  </Link>

                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <Link
                        href={`/portal/${slug}/bikes/${bike.id}`}
                        className="font-bold text-stone-900 text-sm hover:text-emerald-700 transition-colors leading-snug block truncate"
                      >
                        {bike.name}
                      </Link>
                      <p className="text-[11px] text-stone-500 mt-0.5">{bike.bikeCode} · {bike.category}</p>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {bike.specifications?.gears && (
                          <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 text-[10px] font-mono">{bike.specifications.gears}</span>
                        )}
                        {bike.specifications?.brakeType && (
                          <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 text-[10px]">{bike.specifications.brakeType}</span>
                        )}
                        {bike.specifications?.wheelSize && (
                          <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 text-[10px] font-mono">{bike.specifications.wheelSize}</span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold font-mono text-stone-900">{currency} {bike.hourlyRate}/hr</p>
                        <p className="text-[10px] text-stone-400 font-mono">{currency} {bike.dailyRate}/day</p>
                      </div>
                      {isAvailable ? (
                        <Link
                          href={`/portal/${slug}/bikes/${bike.id}/reserve`}
                          className="px-3.5 py-2 rounded-xl text-white font-bold text-xs hover:opacity-90 active:scale-[0.97] transition-all flex items-center gap-1 cursor-pointer shrink-0"
                          style={{ backgroundColor: 'var(--brand-primary, #087F5B)' }}
                        >
                          Reserve <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      ) : bike.availability === 'RESERVED' ? (
                        <Link
                          href={`/portal/${slug}/bikes/${bike.id}`}
                          className="px-3 py-1.5 rounded-xl border border-blue-200 text-blue-700 bg-blue-50/50 font-semibold text-xs hover:bg-blue-100/50 transition-colors shrink-0"
                        >
                          Reserved
                        </Link>
                      ) : (
                        <Link
                          href={`/portal/${slug}/bikes/${bike.id}`}
                          className="px-3 py-1.5 rounded-xl border border-stone-200 text-stone-600 font-semibold text-xs hover:bg-stone-50 transition-colors shrink-0"
                        >
                          Details
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Infinite scroll sentinel */}
          <div ref={sentinelRef} className="flex justify-center py-4">
            {loadingMore && (
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <div className="w-4 h-4 border-2 border-stone-300 border-t-stone-700 rounded-full animate-spin" />
                <span>Loading more bikes...</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
