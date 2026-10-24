'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Bike,
  Calendar,
  Clock,
  MapPin,
  Users,
  AlertCircle,
  RefreshCw,
  MessageSquare,
  Play,
  CheckCircle2,
  Share2,
  Key,
  Check,
  ChevronRight,
  Copy,
  X,
  Phone,
  User,
  Sparkles,
  LogOut,
} from 'lucide-react';
import SafetyGuidelinesModal from '@/components/common/SafetyGuidelinesModal';
import GroupRideBikeModal from './_components/GroupRideBikeModal';

interface RideDetail {
  id: string;
  businessId: string;
  title: string;
  description: string;
  routeName: string;
  startLocationName: string;
  startLatitude: number;
  startLongitude: number;
  destinationName?: string;
  distanceKm: number;
  estimatedDurationMinutes: number;
  distanceToStartKm: number;
  scheduledAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  maxParticipants: number;
  currentParticipantsCount: number;
  difficulty: string;
  pace: string;
  status: string;
  organizerPhone: string;
  organizerPhoneMasked: string;
  organizerName: string;
  requiredGear: string[];
  coverImageUrl?: string | null;
  basePointsReward: number;
  distancePointsReward: number;
  organizerBonusPoints: number;
  safetyGuidelineVersion: number;
  cancellationReason?: string | null;
}

interface MemberItem {
  id: string;
  customerName: string;
  customerPhoneMasked: string;
  role: string;
  joinedAt: string;
  isOrganizer: boolean;
  selectedBikeCode?: string | null;
}

interface ChatPreviewMessage {
  id: string;
  senderName: string;
  message: string;
  isAnnouncement: boolean;
  createdAt: string;
}

const DIFFICULTY_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  Easy: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  Moderate: { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200' },
  Challenging: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  Expert: { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
};

const STATUS_BADGES: Record<string, { bg: string; text: string; label: string }> = {
  PUBLISHED: { bg: 'bg-emerald-600', text: 'text-white', label: 'Open' },
  FULL: { bg: 'bg-amber-600', text: 'text-white', label: 'Full' },
  IN_PROGRESS: { bg: 'bg-indigo-600', text: 'text-white', label: 'In Progress' },
  COMPLETED: { bg: 'bg-stone-600', text: 'text-white', label: 'Completed' },
  CANCELLED: { bg: 'bg-rose-600', text: 'text-white', label: 'Cancelled' },
};

export default function GroupRideDetailPage() {
  const params = useParams();
  const slug = params.slug as string;
  const rideId = params.rideId as string;
  const router = useRouter();

  const [ride, setRide] = useState<RideDetail | null>(null);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [recentMessages, setRecentMessages] = useState<ChatPreviewMessage[]>([]);
  const [currentUser, setCurrentUser] = useState<{
    isMember: boolean;
    isOrganizer: boolean;
    membership: any;
    needsSafetyReacknowledgement: boolean;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // User details for joining
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);

  // Modals
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [bikeModalOpen, setBikeModalOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.phone) setCustomerPhone(parsed.phone);
        if (parsed.name) setCustomerName(parsed.name);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchRideDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const url = customerPhone
        ? `/api/portal/${slug}/group-rides/${rideId}?phone=${encodeURIComponent(customerPhone)}`
        : `/api/portal/${slug}/group-rides/${rideId}`;

      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to load ride details.');
      const data = await res.json();
      setRide(data.ride);
      setMembers(data.members || []);
      setRecentMessages(data.recentMessages || []);
      setCurrentUser(data.currentUser || null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error fetching ride details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (slug && rideId) {
      fetchRideDetails();
    }
  }, [slug, rideId, customerPhone]);

  // Share functionality: Native Web Share or Clipboard Copy
  const handleShare = async () => {
    if (!ride) return;
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    const shareData = {
      title: ride.title,
      text: `Join our group ride: "${ride.title}" at ${ride.startLocationName}!`,
      url: shareUrl,
    };

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          // fallback to clipboard
        } else {
          return;
        }
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handleJoinClick = () => {
    if (!customerPhone || !customerName) {
      setPhoneModalOpen(true);
      return;
    }
    setSafetyModalOpen(true);
  };

  const handlePhoneModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerPhone.trim() || !customerName.trim()) return;

    try {
      const saved = localStorage.getItem('cycleflow_customer');
      const existing = saved ? JSON.parse(saved) : {};
      localStorage.setItem(
        'cycleflow_customer',
        JSON.stringify({ ...existing, name: customerName.trim(), phone: customerPhone.trim() })
      );
    } catch {
      // ignore
    }

    setPhoneModalOpen(false);
    setSafetyModalOpen(true);
  };

  const handleConfirmJoin = async (version: number) => {
    setSafetyModalOpen(false);
    setActionLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerPhone,
          customerName,
          safetyGuidelineVersion: version,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to join ride');

      setActionSuccess('Spot confirmed! You are now part of this group ride.');
      fetchRideDetails();
      // Prompt bike selection modal automatically after joining
      setTimeout(() => setBikeModalOpen(true), 600);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error joining ride');
    } finally {
      setActionLoading(false);
    }
  };

  const handleLeaveRide = async () => {
    if (!confirm('Leave this group ride? Your spot and bicycle allocation will be released.')) {
      return;
    }

    setActionLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerPhone }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to leave ride');

      setActionSuccess('You have left the ride.');
      fetchRideDetails();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error leaving ride');
    } finally {
      setActionLoading(false);
    }
  };

  const handleOrganizerAction = async (action: 'start' | 'complete' | 'cancel') => {
    let reason = '';
    if (action === 'cancel') {
      const promptReason = prompt('Reason for cancelling this ride:');
      if (promptReason === null) return;
      reason = promptReason;
    } else if (action === 'complete') {
      if (!confirm('Complete this ride? Points will be credited to all participants.')) {
        return;
      }
    }

    setActionLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          callerPhone: customerPhone,
          cancellationReason: reason,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to update status`);

      setActionSuccess(data.message || `Ride marked as ${action}`);
      fetchRideDetails();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action error');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 text-center bg-white border border-stone-200 rounded-2xl">
        <RefreshCw className="w-7 h-7 animate-spin text-stone-400 mx-auto mb-2.5" />
        <p className="text-xs text-stone-500 font-mono">Loading ride details...</p>
      </div>
    );
  }

  if (error && !ride) {
    return (
      <div className="p-8 bg-white border border-stone-200 rounded-2xl text-center space-y-4 max-w-md mx-auto">
        <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <p className="text-xs font-bold text-stone-800">{error}</p>
        <Link
          href={`/portal/${slug}/group-rides`}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-stone-900 text-white rounded-xl text-xs font-bold"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> All Group Rides
        </Link>
      </div>
    );
  }

  if (!ride) return null;

  const diffStyle = DIFFICULTY_STYLES[ride.difficulty] || DIFFICULTY_STYLES.Easy;
  const statusBadge = STATUS_BADGES[ride.status] || STATUS_BADGES.PUBLISHED;
  const spotsLeft = Math.max(0, ride.maxParticipants - ride.currentParticipantsCount);
  const isOrganizer = currentUser?.isOrganizer;
  const isMember = currentUser?.isMember;
  const membership = currentUser?.membership;
  const totalRiderPoints = ride.basePointsReward + ride.distancePointsReward;

  const scheduledDate = new Date(ride.scheduledAt);
  const formattedDate = scheduledDate.toLocaleDateString('en-KE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const formattedTime = scheduledDate.toLocaleTimeString('en-KE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `🚴 Join us for "${ride.title}"!\n📅 ${formattedDate} at ${formattedTime}\n📍 Meeting Point: ${ride.startLocationName}\n🔗 Join the group ride here: ${currentUrl}`
  )}`;

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-20 animate-in fade-in duration-200">
      {/* Top Header Navigation */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href={`/portal/${slug}/group-rides`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Group Rides</span>
        </Link>

        <div className="flex items-center gap-2">
          {/* Quick Share Button */}
          <button
            type="button"
            onClick={handleShare}
            className="p-2 rounded-xl bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold shadow-xs"
            title="Share group link"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{copiedLink ? 'Copied!' : 'Share'}</span>
          </button>

          {isMember && (
            <Link
              href={`/portal/${slug}/group-rides/${ride.id}/chat`}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-xl text-xs font-bold transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat ({recentMessages.length})</span>
            </Link>
          )}
        </div>
      </div>

      {actionSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Ride Card */}
      <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
        {/* Cover Photo */}
        <div className="relative h-48 sm:h-56 w-full bg-stone-100 overflow-hidden">
          {ride.coverImageUrl ? (
            <img src={ride.coverImageUrl} alt={ride.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-stone-800 to-stone-950 flex items-center justify-center">
              <Bike className="w-12 h-12 text-white/20" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

          {/* Status & Points badges */}
          <div className="absolute top-3 left-3 flex items-center gap-1.5">
            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${statusBadge.bg} ${statusBadge.text}`}>
              {statusBadge.label}
            </span>
            {isMember && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white">
                You're In
              </span>
            )}
          </div>

          <div className="absolute top-3 right-3">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white shadow-xs font-mono">
              <Sparkles className="w-2.5 h-2.5" />
              +{totalRiderPoints} pts
            </span>
          </div>

          {/* Bottom Title & Schedule */}
          <div className="absolute bottom-3 left-3.5 right-3.5 text-white">
            <p className="text-[11px] text-white/80 font-medium">
              {formattedDate} · {formattedTime}
            </p>
            <h1 className="text-base sm:text-lg font-bold leading-tight mt-0.5">{ride.title}</h1>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-stone-50 border border-stone-100 rounded-xl p-3 text-xs">
            <div>
              <p className="text-[10px] text-stone-400 font-semibold uppercase">Distance</p>
              <p className="font-bold text-stone-900 mt-0.5">{ride.distanceKm} km</p>
            </div>
            <div>
              <p className="text-[10px] text-stone-400 font-semibold uppercase">Est. Duration</p>
              <p className="font-bold text-stone-900 mt-0.5">{ride.estimatedDurationMinutes} mins</p>
            </div>
            <div>
              <p className="text-[10px] text-stone-400 font-semibold uppercase">Pace / Level</p>
              <p className="font-bold text-stone-900 mt-0.5 truncate">{ride.difficulty}</p>
            </div>
            <div>
              <p className="text-[10px] text-stone-400 font-semibold uppercase">Spots Left</p>
              <p className="font-bold text-stone-900 mt-0.5 font-mono">
                {spotsLeft > 0 ? `${spotsLeft} open` : 'Full'}
              </p>
            </div>
          </div>

          {/* Description */}
          {ride.description && (
            <p className="text-xs text-stone-600 leading-relaxed">
              {ride.description}
            </p>
          )}

          {/* Meeting Point & Route */}
          <div className="space-y-1.5 text-xs text-stone-700 pt-1 border-t border-stone-100">
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="font-semibold text-stone-900">Meeting Point:</span>
              <span className="truncate">{ride.startLocationName}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-stone-500 pl-5">
              <span>Route:</span>
              <span className="truncate">{ride.routeName}</span>
            </div>
          </div>

          {/* Required Gear tags */}
          {ride.requiredGear?.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1 text-[11px]">
              <span className="text-stone-400 font-medium">Bring:</span>
              {ride.requiredGear.map((g) => (
                <span key={g} className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 font-medium">
                  {g}
                </span>
              ))}
            </div>
          )}

          {/* Cycleflow Bike Allocation (For Joined Members) */}
          {isMember && (
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
                  <Bike className="w-4 h-4 text-emerald-700" />
                  <span>Station Bicycle</span>
                </div>
                {membership?.selectedBikeCode && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 font-mono">
                    Reserved
                  </span>
                )}
              </div>

              {membership?.selectedBikeCode ? (
                <div className="flex items-center justify-between pt-1">
                  <div>
                    <p className="text-xs font-bold text-stone-900">
                      {membership.selectedBikeName || 'Cycleflow Bike'}
                    </p>
                    <p className="text-[10px] text-stone-500 font-mono">Code: {membership.selectedBikeCode}</p>
                  </div>
                  {membership.reservationPin && (
                    <div className="text-right">
                      <span className="text-[9px] uppercase font-bold text-stone-400 block">Unlock PIN</span>
                      <span className="text-xs font-bold font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        {membership.reservationPin}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-stone-500">Need a bike for this ride?</p>
                  <button
                    type="button"
                    onClick={() => setBikeModalOpen(true)}
                    className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0"
                  >
                    Select Bike
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Primary Action Button */}
          <div className="pt-2 space-y-2">
            {ride.status === 'IN_PROGRESS' && isMember && (
              <Link
                href={`/portal/${slug}/group-rides/${ride.id}/live`}
                className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-xs"
              >
                <Play className="w-4 h-4" />
                <span>Enter Live Ride Experience</span>
              </Link>
            )}

            {!isMember ? (
              <button
                type="button"
                onClick={handleJoinClick}
                disabled={spotsLeft === 0 || ride.status !== 'PUBLISHED' || actionLoading}
                className="w-full py-3 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Users className="w-4 h-4" />
                <span>Join Ride {spotsLeft > 0 ? `(${spotsLeft} spots left)` : '(Full)'}</span>
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleLeaveRide}
                  disabled={actionLoading}
                  className="flex-1 py-2 rounded-xl border border-stone-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Leave Ride
                </button>

                {isOrganizer && ride.status === 'PUBLISHED' && (
                  <button
                    type="button"
                    onClick={() => handleOrganizerAction('start')}
                    disabled={actionLoading}
                    className="flex-1 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Start Ride
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Share / Invite Members Card (Point 4) */}
      <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-bold text-stone-900">Invite Friends & Riders</h3>
            <p className="text-[11px] text-stone-500">Send this link to anyone so they can join this ride.</p>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
            Shareable Link
          </span>
        </div>

        <div className="flex gap-2">
          <a
            href={whatsappShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 py-2 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white text-xs font-bold transition-all text-center flex items-center justify-center gap-1.5 shadow-xs"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share on WhatsApp</span>
          </a>

          <button
            type="button"
            onClick={handleShare}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              copiedLink
                ? 'bg-emerald-600 text-white'
                : 'bg-stone-100 hover:bg-stone-200 text-stone-800'
            }`}
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Link</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Enrolled Riders */}
      <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-stone-900">Riders ({members.length})</h3>
          <span className="text-[11px] text-stone-500">{ride.maxParticipants} max</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {members.map((m) => (
            <div
              key={m.id}
              className="p-2.5 bg-stone-50 border border-stone-100 rounded-xl flex items-center justify-between text-xs"
            >
              <div className="min-w-0 pr-2">
                <p className="font-bold text-stone-900 truncate">{m.customerName}</p>
                <p className="text-[10px] text-stone-400 font-mono">{m.customerPhoneMasked}</p>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                m.role === 'ORGANIZER'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-stone-200 text-stone-700'
              }`}>
                {m.role === 'ORGANIZER' ? 'Leader' : 'Rider'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Guest Name & Phone Modal */}
      {phoneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-stone-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm border border-stone-200 p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-stone-900">Join Group Ride</h3>
                <p className="text-[11px] text-stone-500">Provide your details to claim your spot</p>
              </div>
              <button
                type="button"
                onClick={() => setPhoneModalOpen(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePhoneModalSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-stone-700 mb-1">Your Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. John Doe"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-stone-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  required
                  placeholder="0712345678"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs mt-2"
              >
                Continue to Safety Check
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Safety Guidelines Modal */}
      <SafetyGuidelinesModal
        isOpen={safetyModalOpen}
        onClose={() => setSafetyModalOpen(false)}
        onAcknowledge={handleConfirmJoin}
        slug={slug}
      />

      {/* Dedicated Bike Selection Modal */}
      <GroupRideBikeModal
        isOpen={bikeModalOpen}
        onClose={() => setBikeModalOpen(false)}
        slug={slug}
        rideId={ride.id}
        rideTitle={ride.title}
        rideDurationMinutes={ride.estimatedDurationMinutes}
        scheduledAt={ride.scheduledAt}
        customerPhone={customerPhone}
        customerName={customerName}
        onBikeSelected={() => {
          fetchRideDetails();
          setActionSuccess('Bike allocated successfully! Check your unlock PIN above.');
        }}
      />
    </div>
  );
}
