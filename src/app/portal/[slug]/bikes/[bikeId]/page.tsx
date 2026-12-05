'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bike as BikeIcon,
  ArrowLeft,
  Star,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Zap,
  Tag,
  Info,
  ArrowRight,
  MessageSquare,
  Heart,
  Bell,
} from 'lucide-react';

interface BikeDetails {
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
  ratingAverage: number | null;
  reviewCount: number;
  favoriteCount?: number;
  specifications: {
    gears?: string;
    suspension?: string;
    wheelSize?: string;
    frameMaterial?: string;
    brakeType?: string;
  };
}

interface ReviewItem {
  id: string;
  rating: number;
  comment: string;
  customerName: string;
  rentalType: string;
  createdAt: string;
}

interface ReviewsData {
  averageRating: number;
  totalReviews: number;
  distribution: {
    5: number;
    4: number;
    3: number;
    2: number;
    1: number;
  };
  reviews: ReviewItem[];
}

const AVAILABILITY_CONFIG = {
  AVAILABLE: {
    label: 'Available Now',
    description: 'Ready at station rack for immediate reservation and pickup.',
    dotClass: 'bg-emerald-500',
    badgeClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  RESERVED: {
    label: 'Reserved for Today',
    description: 'This bike is held for a confirmed booking or group ride session today.',
    dotClass: 'bg-blue-500',
    badgeClass: 'text-blue-800 bg-blue-50 border-blue-200',
  },
  RENTED: {
    label: 'Currently on Ride',
    description: 'This bike is actively out on a ride session.',
    dotClass: 'bg-amber-500',
    badgeClass: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  MAINTENANCE: {
    label: 'Under Maintenance',
    description: 'Undergoing routine servicing or safety tuning by our mechanics.',
    dotClass: 'bg-stone-400',
    badgeClass: 'text-stone-700 bg-stone-100 border-stone-200',
  },
};

export default function BikeDetailsPage() {
  const params = useParams();
  const slug = params.slug as string;
  const bikeId = params.bikeId as string;
  const router = useRouter();

  const [bike, setBike] = useState<BikeDetails | null>(null);
  const [reviewsData, setReviewsData] = useState<ReviewsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [togglingFav, setTogglingFav] = useState(false);
  const [waitlistNotified, setWaitlistNotified] = useState(false);

  const getStoredCustomer = () => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {};
  };

  useEffect(() => {
    if (!slug || !bikeId) return;

    const fetchDetails = async () => {
      setLoading(true);
      setError(null);
      try {
        const cust = getStoredCustomer();
        const favParams = new URLSearchParams();
        if (cust.id) favParams.set('customerId', cust.id);
        if (cust.phone) favParams.set('phone', cust.phone);

        const [bikeRes, reviewsRes, favRes] = await Promise.all([
          fetch(`/api/portal/${slug}/bikes/${bikeId}`),
          fetch(`/api/portal/${slug}/bikes/${bikeId}/reviews`),
          cust.id || cust.phone ? fetch(`/api/portal/${slug}/favorites?${favParams}`) : Promise.resolve(null),
        ]);

        if (!bikeRes.ok) {
          throw new Error('Bike not found or unavailable');
        }

        const bikeJson = await bikeRes.json();
        setBike(bikeJson.bike);
        if (bikeJson.bike && bikeJson.bike.availability !== 'AVAILABLE') {
          fetch(`/api/portal/${slug}/demand`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bikeId: bikeJson.bike.id,
              eventType: 'PORTAL_UNAVAILABLE_VIEW',
              customerId: cust.id || null,
            }),
          }).catch(() => {});
        }

        if (reviewsRes.ok) {
          const rJson = await reviewsRes.json();
          setReviewsData(rJson);
        }
        if (favRes && favRes.ok) {
          const fJson = await favRes.json();
          setIsFavorite(Array.isArray(fJson.favoriteBikeIds) && fJson.favoriteBikeIds.includes(bikeId));
        }
      } catch (err: any) {
        console.error('Fetch bike error:', err);
        setError(err.message || 'Failed to load bike details');
      } finally {
        setLoading(false);
      }
    };

    fetchDetails();
  }, [slug, bikeId]);

  const handleToggleFavorite = async () => {
    if (!bike || togglingFav) return;
    const cust = getStoredCustomer();
    if (!cust.id && !cust.phone) return;
    setTogglingFav(true);
    const nextFav = !isFavorite;
    setIsFavorite(nextFav);
    try {
      await fetch(`/api/portal/${slug}/favorites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bikeId: bike.id,
          favorite: nextFav,
          customerId: cust.id || null,
          customerPhone: cust.phone || null,
        }),
      });
    } catch {
      setIsFavorite(!nextFav);
    } finally {
      setTogglingFav(false);
    }
  };

  const handleWaitlistSignal = async () => {
    if (!bike || waitlistNotified) return;
    const cust = getStoredCustomer();
    setWaitlistNotified(true);
    await fetch(`/api/portal/${slug}/demand`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bikeId: bike.id,
        eventType: 'WAITLIST_INTEREST',
        customerId: cust.id || null,
      }),
    }).catch(() => {});
  };

  if (loading) {
    return (
      <div className="py-24 text-center space-y-3">
        <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs text-stone-500 font-mono">Loading bicycle specifications...</p>
      </div>
    );
  }

  if (error || !bike) {
    return (
      <div className="max-w-md mx-auto py-12 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-stone-900">Bicycle Not Found</h2>
        <p className="text-xs text-stone-500">
          The requested bicycle could not be located in this station fleet.
        </p>
        <button
          type="button"
          onClick={() => router.push(`/portal/${slug}`)}
          className="px-4 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold hover:bg-stone-800 transition-colors"
        >
          Return to Fleet Catalog
        </button>
      </div>
    );
  }

  const isAvailable = bike.availability === 'AVAILABLE';
  const statusCfg = AVAILABILITY_CONFIG[bike.availability];
  const totalReviews = reviewsData?.totalReviews || 0;
  const avgRating = totalReviews > 0 && reviewsData?.averageRating ? reviewsData.averageRating : null;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Back to Catalog */}
      <Link
        href={`/portal/${slug}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-900 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Fleet</span>
      </Link>

      {/* Main Bike Overview Grid */}
      <div className="bg-white border border-stone-200 rounded-3xl overflow-hidden shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-2">
          {/* Image & Gallery Preview */}
          <div className="bg-stone-50 h-72 md:h-full relative flex items-center justify-center border-b md:border-b-0 md:border-r border-stone-100">
            {bike.imageUrl ? (
              <img
                src={bike.imageUrl}
                alt={bike.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="text-center p-8">
                <BikeIcon className="w-20 h-20 text-stone-300 mx-auto mb-2" />
                <span className="text-xs text-stone-400 font-mono">{bike.type}</span>
              </div>
            )}

            {/* Availability Badge */}
            <div className="absolute top-4 left-4">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border shadow-2xs ${statusCfg.badgeClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${statusCfg.dotClass}`} />
                <span>{statusCfg.label}</span>
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleFavorite}
              title={isFavorite ? 'Remove from favorites' : 'Save bike to favorites'}
              className={`absolute top-4 right-4 p-2 rounded-full border shadow-xs transition-all cursor-pointer ${
                isFavorite
                  ? 'bg-rose-500 border-rose-500 text-white'
                  : 'bg-white/95 border-stone-200 text-stone-500 hover:text-rose-500'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFavorite ? 'fill-white' : ''}`} />
            </button>
          </div>

          {/* Specifications & CTA Column */}
          <div className="p-6 md:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">
                  {bike.category}
                </span>
                <h1 className="text-xl md:text-2xl font-bold font-heading text-stone-900 mt-1.5">
                  {bike.name}
                </h1>
                <p className="text-xs text-stone-500 mt-0.5">
                  {bike.brand ? `${bike.brand} • ` : ''}
                  {bike.type}
                  {bike.color ? ` • ${bike.color}` : ''}
                </p>
              </div>

              {/* Star Rating Overview */}
              <div className="flex items-center gap-2 text-xs">
                {avgRating !== null ? (
                  <>
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={`w-3.5 h-3.5 ${
                            star <= Math.round(avgRating)
                              ? 'fill-amber-400 text-amber-400'
                              : 'fill-stone-200 text-stone-200'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="font-bold text-stone-800">{avgRating}</span>
                    <span className="text-stone-400 font-medium">({totalReviews} reviews)</span>
                  </>
                ) : (
                  <span className="text-stone-400 font-medium">No verified rider ratings yet</span>
                )}
              </div>

              {/* Rates Breakdown */}
              <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-100 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
                    Hourly Rental
                  </p>
                  <p className="text-base font-bold font-mono text-stone-900 mt-0.5">
                    KES {bike.hourlyRate}/hr
                  </p>
                  <p className="text-[10px] text-stone-400">1st hour KES 50, then KES 1/min</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
                    Full Day Pass
                  </p>
                  <p className="text-base font-bold font-mono text-stone-900 mt-0.5">
                    KES {bike.dailyRate} Flat
                  </p>
                  <p className="text-[10px] text-stone-400">Hold for entire day</p>
                </div>
              </div>

              {/* Technical Specifications */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                  Technical Specifications
                </h3>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-white border border-stone-200/80">
                    <span className="text-[10px] text-stone-400 block">Drivetrain</span>
                    <span className="font-semibold text-stone-700">
                      {bike.specifications?.gears || 'Single Speed / Standard'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-stone-200/80">
                    <span className="text-[10px] text-stone-400 block">Braking System</span>
                    <span className="font-semibold text-stone-700">
                      {bike.specifications?.brakeType || 'V-Brakes / Disc'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-stone-200/80">
                    <span className="text-[10px] text-stone-400 block">Wheel Diameter</span>
                    <span className="font-semibold text-stone-700">
                      {bike.specifications?.wheelSize || '26" / 27.5" Wheels'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-stone-200/80">
                    <span className="text-[10px] text-stone-400 block">Frame Material</span>
                    <span className="font-semibold text-stone-700">
                      {bike.specifications?.frameMaterial || 'Alloy / High-Tensile Steel'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Reservation CTA Action */}
            <div className="pt-4 border-t border-stone-100 space-y-2">
              {isAvailable ? (
                <div>
                  <Link
                    href={`/portal/${slug}/bikes/${bike.id}/reserve`}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-white font-bold text-xs shadow-sm hover:opacity-95 active:scale-98 transition-all cursor-pointer"
                    style={{ backgroundColor: 'var(--brand-primary, #087F5B)' }}
                  >
                    <span>Reserve This Bicycle</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <p className="text-[11px] text-stone-500 mt-1.5">
                    {statusCfg.description}
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-stone-100 border border-stone-200 text-xs text-stone-600 space-y-2.5">
                  <div className="flex items-center gap-1.5 font-bold text-stone-800">
                    <Info className="w-4 h-4 text-stone-500 shrink-0" />
                    <span>Reservation Unavailable</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {statusCfg.description} Please return to the catalog to choose an available bicycle.
                  </p>
                  <button
                    type="button"
                    onClick={handleWaitlistSignal}
                    disabled={waitlistNotified}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                      waitlistNotified
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-white text-stone-800 border-stone-300 hover:bg-stone-50 cursor-pointer'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>{waitlistNotified ? 'Interest Recorded — Staff Notified of Demand' : 'Notify Me / Log Demand For This Bike'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Customer Reviews Section (Section 9) */}
      <div className="bg-white border border-stone-200 rounded-3xl p-6 md:p-8 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-100 pb-5">
          <div>
            <h2 className="text-base font-bold font-heading text-stone-900">
              Rider Ratings & Reviews
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Verified feedback from riders who have rented this bicycle.
            </p>
          </div>

          <div className="flex items-center gap-3 bg-stone-50 px-4 py-2 rounded-2xl border border-stone-100 shrink-0">
            <div className="text-2xl font-black font-mono text-stone-900">
              {avgRating !== null ? avgRating : '—'}
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3 h-3 ${
                      avgRating !== null && star <= Math.round(avgRating)
                        ? 'fill-amber-400 text-amber-400'
                        : 'fill-stone-200 text-stone-200'
                    }`}
                  />
                ))}
              </div>
              <p className="text-[10px] text-stone-500 font-medium">
                {totalReviews} verified reviews
              </p>
            </div>
          </div>
        </div>

        {/* Rating Breakdown Distribution (5 stars to 1 star) */}
        {reviewsData?.distribution && totalReviews > 0 && (
          <div className="space-y-1.5 max-w-md">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = reviewsData.distribution[star as 1 | 2 | 3 | 4 | 5] || 0;
              const pct = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;

              return (
                <div key={star} className="flex items-center gap-2 text-xs">
                  <span className="w-12 font-medium text-stone-500 text-[11px] flex items-center gap-0.5">
                    {star} <Star className="w-2.5 h-2.5 fill-stone-400 text-stone-400" />
                  </span>
                  <div className="flex-1 bg-stone-100 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-amber-400 h-2 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-8 text-right font-mono text-stone-400 text-[10px]">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Individual Reviews List */}
        <div className="space-y-3 pt-2">
          {reviewsData?.reviews && reviewsData.reviews.length > 0 ? (
            reviewsData.reviews.map((rev) => (
              <div
                key={rev.id}
                className="p-4 rounded-2xl bg-stone-50/70 border border-stone-200/80 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-stone-800">
                      {rev.customerName}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white text-stone-500 border border-stone-200">
                      {rev.rentalType === 'daily' ? 'Full-Day Rental' : 'Hourly Ride'}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-3 h-3 ${
                          s <= rev.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'fill-stone-200 text-stone-200'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {rev.comment && (
                  <p className="text-xs text-stone-600 leading-relaxed pt-0.5">
                    "{rev.comment}"
                  </p>
                )}

                <p className="text-[10px] text-stone-400 font-mono">
                  {new Date(rev.createdAt).toLocaleDateString('en-KE', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              </div>
            ))
          ) : (
            <div className="py-8 text-center text-stone-400 space-y-1">
              <MessageSquare className="w-6 h-6 mx-auto text-stone-300 mb-1" />
              <p className="text-xs">No reviews recorded yet for this bike.</p>
              <p className="text-[10px]">Be the first to leave a review after your ride!</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
