'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  CalendarCheck,
  CheckCircle2,
  XCircle,
  ChevronRight,
  RefreshCw,
  Bike,
  Timer,
  AlertCircle,
  Phone,
  Clock,
  Star,
  MessageSquare,
  Users,
  ChevronLeft,
  X,
  Sparkles,
  LogIn,
  ArrowRight,
  User,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

interface BookingItem {
  id: string;
  bookingCode: string;
  bikeCode: string;
  bikeName: string;
  bookingStatus: string;
  paymentStatus: string;
  rentalType: string;
  isGroupRide?: boolean;
  groupRideTitle?: string | null;
  amountExpected: number;
  amountPaid: number;
  totalFare: number | null;
  loyaltyPointsEarned: number | null;
  durationMinutes: number | null;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  actualStartAt: string | null;
  actualReturnAt: string | null;
  isReviewed?: boolean;
  scheduledDate?: string | null;
  reservationPin?: string | null;
  damageIncident?: {
    id: string;
    status: string;
    attribution: string;
    severity: string;
    category: string;
    assessedRepairCost: number;
    settledAmount: number;
    disputeNote?: string | null;
  } | null;
  createdAt: string;
}

const STATUS_BADGES: Record<string, { label: string; bg: string; text: string }> = {
  PENDING: { label: 'Hold Active', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800' },
  ACTIVE: { label: 'In Progress', bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800' },
  COMPLETED: { label: 'Completed', bg: 'bg-stone-100 border-stone-200', text: 'text-stone-700' },
  CANCELLED: { label: 'Cancelled', bg: 'bg-rose-50 border-rose-200', text: 'text-rose-700' },
  EXPIRED: { label: 'Hold Expired', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800' },
  CONFIRMED: { label: 'Confirmed', bg: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-800' },
  SCHEDULED: { label: 'Scheduled', bg: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-800' },
};

const PAYMENT_BADGES: Record<string, { label: string; bg: string; text: string }> = {
  PAID: { label: 'Paid', bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
  PENDING: { label: 'Pending', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700' },
};

function formatDuration(minutes: number | null) {
  if (minutes === null || minutes === undefined) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getBookingDisplayDate(b: BookingItem) {
  if (b.scheduledDate) {
    const d = new Date(b.scheduledDate + 'T00:00:00+03:00');
    return d.toLocaleDateString('en-KE', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  }
  if (b.scheduledStartAt) {
    return new Date(b.scheduledStartAt).toLocaleDateString('en-KE', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  }
  return formatDate(b.createdAt);
}

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-KE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export default function CustomerBookingsPage() {
  const params = useParams();
  const slug = params.slug as string;
  const { user, userProfile } = useAuth();

  const [customerPhone, setCustomerPhone] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination states
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [pageIndex, setPageIndex] = useState(1);

  // Review Modal State
  const [reviewModalBooking, setReviewModalBooking] = useState<BookingItem | null>(null);
  const [expandedBookingId, setExpandedBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSuccessMsg, setReviewSuccessMsg] = useState<string | null>(null);

  // Damage Incident Dispute Modal State
  const [disputeBooking, setDisputeBooking] = useState<BookingItem | null>(null);
  const [disputeNote, setDisputeNote] = useState('');
  const [submittingDispute, setSubmittingDispute] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);
  const [disputeSuccess, setDisputeSuccess] = useState<string | null>(null);

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeBooking?.damageIncident || !customerPhone) return;
    setSubmittingDispute(true);
    setDisputeError(null);
    try {
      const res = await fetch(
        `/api/portal/${slug}/incidents/${disputeBooking.damageIncident.id}/dispute`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerPhone,
            disputeNote,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not submit dispute.');
      setDisputeSuccess('Your dispute has been sent to station management for review.');
      await fetchBookings(customerPhone, currentCursor);
      setTimeout(() => {
        setDisputeBooking(null);
        setDisputeNote('');
        setDisputeSuccess(null);
      }, 1500);
    } catch (err: any) {
      setDisputeError(err.message || 'Failed to submit dispute.');
    } finally {
      setSubmittingDispute(false);
    }
  };

  useEffect(() => {
    if (userProfile?.phone) {
      setCustomerPhone(userProfile.phone);
      setPhoneInput(userProfile.phone);
      setSubmitted(true);
      return;
    }
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.phone) {
          setCustomerPhone(parsed.phone);
          setPhoneInput(parsed.phone);
          setSubmitted(true);
        }
      }
    } catch {
      // ignore
    }
  }, [userProfile?.phone]);

  const fetchBookings = async (phone: string, cursor: string | null = null) => {
    setLoading(true);
    setError(null);
    try {
      let url = `/api/portal/${slug}/bookings?phone=${encodeURIComponent(phone)}&limit=10`;
      if (cursor) {
        url += `&cursor=${encodeURIComponent(cursor)}`;
      }
      const res = await fetch(url);
      if (!res.ok) throw new Error('Could not load bookings.');
      const data = await res.json();
      setBookings(data.bookings || []);
      setNextCursor(data.nextCursor || null);
      setHasMore(Boolean(data.hasMore));
    } catch (err: any) {
      setError(err.message || 'Failed to load bookings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (customerPhone) {
      fetchBookings(customerPhone, currentCursor);
      setSubmitted(true);
    } else {
      setLoading(false);
    }
  }, [customerPhone, currentCursor, slug]);

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim()) return;
    setCustomerPhone(phoneInput.trim());
    setSubmitted(true);
    setCurrentCursor(null);
    setCursorHistory([]);
    setPageIndex(1);
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      const existing = saved ? JSON.parse(saved) : {};
      localStorage.setItem('cycleflow_customer', JSON.stringify({ ...existing, phone: phoneInput.trim() }));
    } catch {
      // ignore
    }
  };

  const handleNextPage = () => {
    if (!nextCursor || !hasMore) return;
    setCursorHistory((prev) => [...prev, currentCursor || '']);
    setCurrentCursor(nextCursor);
    setPageIndex((prev) => prev + 1);
  };

  const handlePrevPage = () => {
    if (cursorHistory.length === 0) return;
    const newHistory = [...cursorHistory];
    const prevCursor = newHistory.pop() || null;
    setCursorHistory(newHistory);
    setCurrentCursor(prevCursor === '' ? null : prevCursor);
    setPageIndex((prev) => Math.max(1, prev - 1));
  };

  const handleOpenReview = (booking: BookingItem) => {
    setReviewModalBooking(booking);
    setReviewRating(5);
    setReviewComment('');
    setReviewSuccessMsg(null);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModalBooking) return;
    setSubmittingReview(true);
    try {
      const res = await fetch(`/api/portal/${slug}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: reviewModalBooking.id,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed to submit review');
      }

      setReviewSuccessMsg('Thank you! Your review has been submitted.');
      // Mark as reviewed in local state
      setBookings((prev) =>
        prev.map((b) => (b.id === reviewModalBooking.id ? { ...b, isReviewed: true } : b))
      );
      setTimeout(() => {
        setReviewModalBooking(null);
        setReviewSuccessMsg(null);
      }, 1500);
    } catch (err: any) {
      alert(err.message || 'Error submitting review');
    } finally {
      setSubmittingReview(false);
    }
  };

  // Prompt if no phone number set
  if (!submitted && !customerPhone) {
    return (
      <div className="max-w-md mx-auto py-12 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-center mx-auto">
            <CalendarCheck className="w-7 h-7 text-emerald-700" />
          </div>
          <h1 className="text-xl font-bold font-heading text-stone-900">Rental Bookings</h1>
          <p className="text-xs text-stone-500">
            Sign in with Google to automatically view your rides, or search with your phone number.
          </p>
        </div>

        {/* If logged in but hasn't linked phone */}
        {user && !userProfile?.phone && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
            <p className="text-xs font-bold text-stone-800">
              Welcome, {userProfile?.displayName || user.displayName || 'Rider'}!
            </p>
            <p className="text-[11px] text-stone-600">
              Link your phone number on your profile to automatically sync and access your student registration and previous rentals.
            </p>
            <Link
              href={`/portal/${slug}/profile`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F5B] hover:underline"
            >
              <span>Go to Profile to Link Phone</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* If not logged in at all, suggest Google Sign In */}
        {!user && (
          <div className="space-y-3">
            <Link
              href={`/login?tenant=${slug}&redirect=/portal/${slug}/bookings`}
              className="w-full py-2.5 px-4 bg-white border border-stone-300 rounded-xl text-xs font-semibold text-stone-700 hover:bg-stone-50 flex items-center justify-center gap-2 shadow-xs transition-colors"
            >
              <LogIn className="w-4 h-4 text-[#087F5B]" />
              <span>Sign In with Google (Recommended)</span>
            </Link>

            <div className="relative flex items-center justify-center my-2">
              <div className="border-t border-stone-200 w-full"></div>
              <span className="bg-[#F8F7F3] px-3 text-[10px] font-mono text-stone-400 uppercase tracking-wider">
                or lookup by phone
              </span>
            </div>
          </div>
        )}

        <form
          onSubmit={handlePhoneSubmit}
          className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4 shadow-2xs"
        >
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">
              Phone Number
            </label>
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="e.g. 0712345678"
              required
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
          >
            Access My Bookings
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <h1 className="text-xl font-bold font-heading text-stone-900">Booking History</h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Verified rental passes, group rides, and trip activity for{' '}
            <span className="font-mono font-medium text-stone-700">{customerPhone}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchBookings(customerPhone, currentCursor)}
            disabled={loading}
            className="px-3 py-1.5 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => {
              setCustomerPhone('');
              setSubmitted(false);
            }}
            className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-medium rounded-lg transition-colors cursor-pointer"
          >
            Change Phone
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-800 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading && bookings.length === 0 ? (
        <div className="py-20 text-center space-y-3">
          <RefreshCw className="w-8 h-8 text-stone-400 animate-spin mx-auto" />
          <p className="text-xs text-stone-500">Loading booking history...</p>
        </div>
      ) : bookings.length === 0 ? (
        <div className="py-16 text-center space-y-4 bg-stone-50 border border-stone-200 rounded-2xl p-8">
          <Bike className="w-12 h-12 text-stone-400 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-stone-800">No Bookings Found</p>
            <p className="text-xs text-stone-500 max-w-sm mx-auto">
              You have not made any bike reservations yet under {customerPhone}. Browse available bikes or join a group ride to get started!
            </p>
          </div>
          <div className="pt-2 flex justify-center gap-3">
            <Link
              href={`/portal/${slug}`}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors"
            >
              Browse Fleet
            </Link>
            <Link
              href={`/portal/${slug}/group-rides`}
              className="px-4 py-2 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-bold transition-colors"
            >
              Discover Group Rides
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table Structure (11 Columns as per Section 6) */}
          <div className="hidden md:block bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-stone-50/80 border-b border-stone-200 text-stone-500 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Bike</th>
                    <th className="py-3 px-3">Rental Type</th>
                    <th className="py-3 px-3">Start Time</th>
                    <th className="py-3 px-3">End Time</th>
                    <th className="py-3 px-3">Duration</th>
                    <th className="py-3 px-3">Fare</th>
                    <th className="py-3 px-3">Points</th>
                    <th className="py-3 px-3">Payment</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {bookings.map((b) => {
                    const statusInfo = STATUS_BADGES[b.bookingStatus] || {
                      label: b.bookingStatus,
                      bg: 'bg-stone-50 border-stone-200',
                      text: 'text-stone-700',
                    };
                    const paymentInfo = PAYMENT_BADGES[b.paymentStatus] || {
                      label: b.paymentStatus,
                      bg: 'bg-stone-50 border-stone-200',
                      text: 'text-stone-700',
                    };

                    const startTime = formatTime(b.actualStartAt || b.scheduledStartAt);
                    const endTime = formatTime(b.actualReturnAt || b.scheduledEndAt);

                    return (
                      <tr key={b.id} className="hover:bg-stone-50/50 transition-colors">
                        {/* 1. Date */}
                        <td className="py-3 px-3 font-medium text-stone-900 whitespace-nowrap">
                          <div>{getBookingDisplayDate(b)}</div>
                          {b.reservationPin && (
                            <div className="text-[10px] text-stone-400 font-mono mt-0.5">PIN: {b.reservationPin}</div>
                          )}
                        </td>

                        {/* 2. Bike */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex flex-col">
                            <span className="font-semibold text-stone-800">{b.bikeName}</span>
                            <span className="text-[10px] text-stone-400 font-mono">{b.bikeCode}</span>
                          </div>
                        </td>

                        {/* 3. Rental Type */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {b.isGroupRide ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              <Users className="w-2.5 h-2.5" />
                              Group Ride
                            </span>
                          ) : (
                            <span className="font-medium text-stone-600">{b.rentalType}</span>
                          )}
                        </td>

                        {/* 4. Start Time */}
                        <td className="py-3 px-3 whitespace-nowrap text-stone-600 font-mono text-[11px]">
                          {startTime}
                        </td>

                        {/* 5. End Time */}
                        <td className="py-3 px-3 whitespace-nowrap text-stone-600 font-mono text-[11px]">
                          {endTime}
                        </td>

                        {/* 6. Duration */}
                        <td className="py-3 px-3 whitespace-nowrap text-stone-600 font-medium">
                          {formatDuration(b.durationMinutes)}
                        </td>

                        {/* 7. Fare */}
                        <td className="py-3 px-3 whitespace-nowrap font-bold text-stone-900">
                          {b.totalFare !== null ? `KES ${b.totalFare.toLocaleString()}` : '—'}
                        </td>

                        {/* 8. Loyalty Points */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {b.loyaltyPointsEarned !== null ? (
                            <span className="text-emerald-700 font-bold font-mono">
                              +{b.loyaltyPointsEarned} pts
                            </span>
                          ) : (
                            <span className="text-stone-400 text-[11px]">—</span>
                          )}
                        </td>

                        {/* 9. Payment */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${paymentInfo.bg} ${paymentInfo.text}`}
                          >
                            {paymentInfo.label}
                          </span>
                        </td>

                        {/* 10. Status */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusInfo.bg} ${statusInfo.text}`}
                          >
                            {statusInfo.label}
                          </span>
                        </td>

                        {/* 11. Actions */}
                        <td className="py-3 px-3 whitespace-nowrap text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {b.bookingStatus === 'ACTIVE' && (
                              <Link
                                href={`/portal/${slug}/ride/${b.id}`}
                                className="px-2.5 py-1 bg-emerald-700 text-white rounded-lg text-[11px] font-semibold hover:bg-emerald-800 transition-colors inline-flex items-center gap-1"
                              >
                                <span>Active Trip</span>
                                <ChevronRight className="w-3 h-3" />
                              </Link>
                            )}

                            {b.bookingStatus === 'PENDING' && (
                              <Link
                                href={`/portal/${slug}/hold/${b.id}`}
                                className="px-2.5 py-1 bg-amber-600 text-white rounded-lg text-[11px] font-semibold hover:bg-amber-700 transition-colors inline-flex items-center gap-1"
                              >
                                <span>View Pass</span>
                                <ChevronRight className="w-3 h-3" />
                              </Link>
                            )}

                            {b.bookingStatus === 'COMPLETED' && !b.isReviewed && (
                              <button
                                onClick={() => handleOpenReview(b)}
                                className="px-2.5 py-1 bg-white border border-stone-300 text-stone-700 hover:bg-stone-50 rounded-lg text-[11px] font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                                <span>Leave Review</span>
                              </button>
                            )}

                            {b.bookingStatus === 'COMPLETED' && b.isReviewed && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-stone-500 bg-stone-50 rounded-lg border border-stone-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Reviewed</span>
                              </span>
                            )}

                            {b.damageIncident && (
                              ['REPORTED', 'UNDER_INVESTIGATION', 'CONFIRMED'].includes(b.damageIncident.status) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDisputeBooking(b);
                                    setDisputeNote('');
                                    setDisputeError(null);
                                    setDisputeSuccess(null);
                                  }}
                                  className="px-2.5 py-1 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer"
                                >
                                  Dispute ({b.damageIncident.status})
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-amber-700 bg-amber-50 rounded-lg border border-amber-200">
                                  Incident: {b.damageIncident.status}
                                </span>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Structured Records (No horizontal scroll as per Section 7) */}
          <div className="md:hidden space-y-2">
            {bookings.map((b) => {
              const statusInfo = STATUS_BADGES[b.bookingStatus] || {
                label: b.bookingStatus,
                bg: 'bg-stone-50 border-stone-200',
                text: 'text-stone-700',
              };
              const paymentInfo = PAYMENT_BADGES[b.paymentStatus] || {
                label: b.paymentStatus,
                bg: 'bg-stone-50 border-stone-200',
                text: 'text-stone-700',
              };

              const startTime = formatTime(b.actualStartAt || b.scheduledStartAt);
              const endTime = formatTime(b.actualReturnAt || b.scheduledEndAt);

              return (
                <div key={b.id} className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs mb-2">
                  <button
                    type="button"
                    onClick={() => setExpandedBookingId(expandedBookingId === b.id ? null : b.id)}
                    className="w-full flex items-center gap-0 cursor-pointer hover:bg-stone-50 transition-colors text-left"
                  >
                    <div className={`w-1 self-stretch shrink-0 ${statusInfo.bg.includes('emerald') ? 'bg-emerald-500' : statusInfo.bg.includes('amber') ? 'bg-amber-500' : statusInfo.bg.includes('rose') ? 'bg-rose-500' : 'bg-stone-400'}`} />
                    <div className="flex-1 flex items-center justify-between px-3 py-3 gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-stone-900 truncate">{b.bikeName}</p>
                        <p className="text-[10px] text-stone-500 font-mono">
                          {b.bookingCode} · {getBookingDisplayDate(b)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusInfo.bg} ${statusInfo.text}`}>
                          {statusInfo.label}
                        </span>
                        <span className="text-xs font-bold font-mono text-stone-800">KES {b.totalFare !== null ? b.totalFare : '—'}</span>
                      </div>
                    </div>
                  </button>
                  
                  {expandedBookingId === b.id && (
                    <div className="px-4 pb-4 pt-2 border-t border-stone-100 space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] text-stone-600 font-medium">
                            {getBookingDisplayDate(b)} · {b.rentalType}
                          </p>
                          {b.reservationPin && (
                            <p className="text-[10px] text-stone-500 font-mono mt-0.5">
                              Station PIN: {b.reservationPin}
                            </p>
                          )}
                          {b.isGroupRide && b.groupRideTitle && (
                            <p className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                              Ride: {b.groupRideTitle}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs py-2 border-y border-stone-100">
                        <div>
                          <p className="text-[10px] text-stone-400 uppercase font-semibold">Time</p>
                          <p className="text-stone-800 font-mono text-[11px]">
                            {startTime} → {endTime}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-stone-400 uppercase font-semibold">Duration</p>
                          <p className="text-stone-800 font-medium">
                            {formatDuration(b.durationMinutes)}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                        <div>
                          <p className="text-[10px] text-stone-400 uppercase font-semibold">Points</p>
                          <p className="font-bold text-emerald-700 font-mono">
                            {b.loyaltyPointsEarned !== null ? `+${b.loyaltyPointsEarned}` : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-stone-400 uppercase font-semibold">Payment</p>
                          <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${paymentInfo.bg} ${paymentInfo.text}`}>
                            {paymentInfo.label}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2">
                        {b.bookingStatus === 'ACTIVE' && (
                          <Link
                            href={`/portal/${slug}/ride/${b.id}`}
                            className="w-full py-2 bg-emerald-700 text-white rounded-xl text-xs font-bold hover:bg-emerald-800 transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>Active Trip</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </Link>
                        )}

                        {b.bookingStatus === 'PENDING' && (
                          <Link
                            href={`/portal/${slug}/hold/${b.id}`}
                            className="w-full py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>View Pass</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </Link>
                        )}

                        {b.bookingStatus === 'COMPLETED' && !b.isReviewed && (
                          <button
                            onClick={() => handleOpenReview(b)}
                            className="w-full py-2 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-bold hover:bg-stone-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            <span>Leave Review</span>
                          </button>
                        )}

                        {b.bookingStatus === 'COMPLETED' && b.isReviewed && (
                          <div className="text-center py-1 text-[11px] text-stone-500 font-medium">
                            ✓ Reviewed
                          </div>
                        )}

                        {b.damageIncident && ['REPORTED', 'UNDER_INVESTIGATION', 'CONFIRMED'].includes(b.damageIncident.status) && (
                          <button
                            type="button"
                            onClick={() => {
                              setDisputeBooking(b);
                              setDisputeNote('');
                              setDisputeError(null);
                              setDisputeSuccess(null);
                            }}
                            className="w-full mt-2 py-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold hover:bg-rose-100 transition-colors cursor-pointer"
                          >
                            Dispute Incident ({b.damageIncident.status})
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Cursor-Based Pagination Controls (Section 8 & 96) */}
          <div className="flex items-center justify-between pt-4 border-t border-stone-200 text-xs">
            <div className="text-stone-500 text-xs font-medium">
              Page {pageIndex} · Showing 10 records per page
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handlePrevPage}
                disabled={cursorHistory.length === 0 || loading}
                className="px-3 py-1.5 bg-white border border-stone-200 text-stone-700 rounded-lg font-semibold hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                onClick={handleNextPage}
                disabled={!hasMore || loading}
                className="px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-semibold hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Modal */}
      {reviewModalBooking && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-xl border border-stone-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-heading text-stone-900">
                Review {reviewModalBooking.bikeName}
              </h3>
              <button
                onClick={() => setReviewModalBooking(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {reviewSuccessMsg ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <p className="text-xs font-bold text-emerald-900">{reviewSuccessMsg}</p>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} className="space-y-4">
                <div className="text-center py-2 space-y-1">
                  <p className="text-xs text-stone-500">How was your riding experience?</p>
                  <div className="flex justify-center gap-2 pt-1">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        type="button"
                        key={s}
                        onClick={() => setReviewRating(s)}
                        className="p-1 cursor-pointer transition-transform hover:scale-110"
                      >
                        <Star
                          className={`w-7 h-7 ${
                            s <= reviewRating
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-stone-200 hover:text-amber-200'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Written Feedback (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Tell us about the bike's brakes, gears, comfort..."
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setReviewModalBooking(null)}
                    className="flex-1 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="flex-1 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    {submittingReview ? 'Submitting...' : 'Submit Review'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Damage Assessment Dispute Modal */}
      {disputeBooking?.damageIncident && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl border border-stone-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-heading text-stone-900">
                Dispute Damage Assessment — {disputeBooking.bikeCode}
              </h3>
              <button
                type="button"
                onClick={() => setDisputeBooking(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs space-y-1">
              <p className="font-semibold text-stone-800">
                Category: {disputeBooking.damageIncident.category} · Status: {disputeBooking.damageIncident.status}
              </p>
              {disputeBooking.damageIncident.assessedRepairCost > 0 && (
                <p className="text-stone-600 font-mono">
                  Assessed Fee: KES {disputeBooking.damageIncident.assessedRepairCost.toLocaleString()}
                </p>
              )}
            </div>

            {disputeSuccess ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <p className="text-xs font-bold text-emerald-900">{disputeSuccess}</p>
              </div>
            ) : (
              <form onSubmit={handleSubmitDispute} className="space-y-3">
                {disputeError && (
                  <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                    {disputeError}
                  </p>
                )}
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Explain Why You Are Disputing This Report
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={5}
                    value={disputeNote}
                    onChange={(e) => setDisputeNote(e.target.value)}
                    placeholder="E.g. the scratch or mechanical issue was pre-existing before checkout..."
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDisputeBooking(null)}
                    className="flex-1 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingDispute}
                    className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {submittingDispute ? 'Sending...' : 'Submit Dispute'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}