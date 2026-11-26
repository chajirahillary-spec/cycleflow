'use client';

import { useState, useEffect, useCallback, useMemo, memo } from 'react';
import { useRouter } from 'next/navigation';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  limit, 
  doc, 
  getDoc,
  updateDoc,
  getDocs,
  getCountFromServer
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import { fetchWithSWR, getCachedSWR, invalidateSWR, getFastIdToken } from '@/lib/swrCache';
import { normalizeMpesaReceipt } from '@/lib/mpesa/receipt';
import { Bike, Booking, SystemNotification, BIKE_STATUS_STYLES, POSSale, Expense, BookingAttachedDrink } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import BookingReceiptBadge from '@/components/payments/BookingReceiptBadge';
import dynamic from 'next/dynamic';

const QRScannerModal = dynamic(() => import('@/components/common/QRScannerModal'), { ssr: false });
const ShiftReconciliationModal = dynamic(() => import('@/components/common/ShiftReconciliationModal'), { ssr: false });
const PostRideDrinksPicker = dynamic(() => import('@/components/common/PostRideDrinksPicker'), { ssr: false });
import { 
  Bike as BikeIcon, 
  Calendar, 
  Clock, 
  Lightbulb, 
  Bell, 
  ArrowRight, 
  RotateCcw, 
  X, 
  Camera, 
  FileSpreadsheet, 
  Timer, 
  PhoneCall, 
  Zap, 
  Check, 
  RefreshCw,
  ShoppingCart,
  Package,
  Receipt,
  Gamepad2,
  CupSoda,
  Wrench,
  TrendingUp,
  Plus,
  Lock,
  Key,
  UserCheck,
  Share2,
  Copy,
  CalendarDays,
  CheckCircle2,
  Hourglass,
  Play,
  CalendarCheck,
  Users,
  Mail,
  ExternalLink,
  Phone,
  AlertCircle,
  Trash2,
  Search,
  Star,
  Gift,
  Award
} from 'lucide-react';
import { format } from 'date-fns';
import { 
  getKenyaGreeting, 
  getKenyaLiveClockString,
  formatKenyaTime,
  getKenyaTimeString,
  getKenyaDateString,
  toKenyaISOString
} from '@/lib/kenyaTime';
import { calculateFare, calculateFareFromMinutes } from '@/lib/pricing';
import { calculateLivePoints, calculateLoyaltyRedemption, LoyaltyRewardRule } from '@/lib/loyaltyMeter';
import { fetchBookingCustomerPoints, fetchBusinessLoyaltyConfig } from '@/lib/customerPointsClient';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
const BikeSwapModal = dynamic(() => import('@/components/common/BikeSwapModal'), { ssr: false });
import PlatformLogo from '@/components/common/PlatformLogo';
import TimeSelector, { validateTimeValue, getSameDayMinTime } from '@/components/common/TimeSelector';
import MpesaPromptCheckoutPanel from '@/components/payments/MpesaPromptCheckoutPanel';

const LiveClockBadge = memo(function LiveClockBadge() {
  const [clock, setClock] = useState(() => getKenyaLiveClockString());
  useEffect(() => {
    const timer = setInterval(() => setClock(getKenyaLiveClockString()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="font-mono text-[14px] font-semibold text-[#17201D] tabular-nums">
      {clock}
    </span>
  );
});

const LiveDurationBadge = memo(function LiveDurationBadge({ startTimestamp }: { startTimestamp?: any }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!startTimestamp) return null;
  const startMs = startTimestamp.toDate ? startTimestamp.toDate().getTime() : new Date(startTimestamp).getTime();
  const diffSec = Math.max(0, Math.floor((now - startMs) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return (
    <div className="flex items-center gap-1 mt-1 font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded text-[10px] w-fit">
      <Timer className="w-3 h-3 text-indigo-600 animate-spin" />
      {hrs}:{mins}:{secs}
    </div>
  );
});

const ReservationCountdownBadge = memo(function ReservationCountdownBadge({ expiresMs }: { expiresMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const diffSec = Math.max(0, Math.floor((expiresMs - now) / 1000));
  const minsRemaining = Math.floor(diffSec / 60);
  const secsRemaining = diffSec % 60;
  const isExpiringSoon = diffSec < 300 && diffSec > 0;
  return (
    <span className={`flex items-center gap-1 font-mono font-bold ${
      isExpiringSoon ? 'text-rose-600 animate-pulse' : 'text-amber-700'
    }`}>
      <Clock className="w-3.5 h-3.5" />
      Hold expires in: {minsRemaining}m {secsRemaining < 10 ? '0' : ''}{secsRemaining}s
    </span>
  );
});

export default function DashboardPage() {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, currentRole, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const router = useRouter();

  const {
    bikes,
    bookings: recentBookings,
    bookingsReady,
    applyOptimisticBookingPatch,
    applyOptimisticBikePatch,
  } = useOperationalData();

  const isStaff = currentRole === 'staff';

  // Core Data States
  const [recentNotifications, setRecentNotifications] = useState<SystemNotification[]>([]);
  const [totalCustomersCount, setTotalCustomersCount] = useState<number | null>(() =>
    currentBusiness?.id ? (getCachedSWR<number>(`dashboard:custCount:${currentBusiness.id}`) ?? null) : null
  );
  const loading = !bookingsReady && recentBookings.length === 0;
  const [scannerOpen, setScannerOpen] = useState(false);
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [nowTime] = useState(() => Date.now());

  // Return Modal states
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [returnCondition, setReturnCondition] = useState('Good condition');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnTime, setReturnTime] = useState(() => getKenyaTimeString());
  const [isPaid, setIsPaid] = useState(false);
  const [additionalFee, setAdditionalFee] = useState<string>('0');
  const [customFare, setCustomFare] = useState<string>('');
  const [manualFareOverridden, setManualFareOverridden] = useState<boolean>(false);
  const [selectedDrinks, setSelectedDrinks] = useState<BookingAttachedDrink[]>([]);
  const [submittingReturn, setSubmittingReturn] = useState<boolean>(false);
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapBooking, setSwapBooking] = useState<Booking | null>(null);

  // Return Modal Payment & Loyalty Redemption states
  const [returnPaymentMethod, setReturnPaymentMethod] = useState<'cash' | 'mpesa' | 'loyalty_points'>('cash');
  const [returnRemainderMethod, setReturnRemainderMethod] = useState<'cash' | 'mpesa'>('cash');
  const [returnPaymentRef, setReturnPaymentRef] = useState<string>('');
  const [returnCustomerPoints, setReturnCustomerPoints] = useState<number | null>(null);
  const [returnLoadingPoints, setReturnLoadingPoints] = useState<boolean>(false);
  const [returnRedeemPoints, setReturnRedeemPoints] = useState<boolean>(false);
  const [loyaltyRewards, setLoyaltyRewards] = useState<LoyaltyRewardRule[]>([]);

  const businessId = currentBusiness?.id;
  const isMpesaOrg =
    currentBusiness?.mpesaEnabled !== undefined
      ? Boolean(currentBusiness.mpesaEnabled)
      : currentBusiness?.settings?.modules?.mpesaStkPush !== undefined
      ? Boolean(currentBusiness.settings.modules.mpesaStkPush)
      : false;
  const businessSlugForMpesa = currentBusiness?.slug || currentBusiness?.id || 'swift-pedals';

  // Load business loyalty reward rules in the background (cached via SWR)
  useEffect(() => {
    if (!businessId || !user) return;
    let active = true;
    fetchBusinessLoyaltyConfig(businessId)
      .then((cfg) => {
        if (active && Array.isArray(cfg?.rewards)) {
          setLoyaltyRewards(cfg.rewards);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [businessId, user]);

  // Load customer loyalty points across all matching records when return modal opens
  useEffect(() => {
    if (!returnModalOpen || !selectedBooking || !businessId) {
      setReturnCustomerPoints(null);
      setReturnRedeemPoints(false);
      setReturnPaymentRef('');
      setReturnPaymentMethod('cash');
      setReturnRemainderMethod('cash');
      return;
    }

    let isSubscribed = true;
    setReturnLoadingPoints(true);

    Promise.all([
      fetchBookingCustomerPoints(selectedBooking, businessId),
      fetchBusinessLoyaltyConfig(businessId).catch(() => null),
    ])
      .then(([pts, cfg]) => {
        if (!isSubscribed) return;
        setReturnCustomerPoints(pts);
        if (cfg && Array.isArray(cfg.rewards)) {
          setLoyaltyRewards(cfg.rewards);
        }
      })
      .catch((err) => {
        console.error('Failed to load customer points for return modal:', err);
        if (isSubscribed) setReturnCustomerPoints(0);
      })
      .finally(() => {
        if (isSubscribed) setReturnLoadingPoints(false);
      });

    return () => {
      isSubscribed = false;
    };
  }, [returnModalOpen, selectedBooking, businessId]);

  // Derive pending payments directly from real-time recentBookings instead of polling /api/bookings every 15s
  const pendingPayments = useMemo(
    () => recentBookings.filter((b) => b.bookingStatus === 'PAYMENT_PENDING').slice(0, 5),
    [recentBookings]
  );

  // Active Reservations & Link Registrations States
  const [activatingReservationId, setActivatingReservationId] = useState<string | null>(null);
  const [cancellingReservationId, setCancellingReservationId] = useState<string | null>(null);
  const [deletingReservation, setDeletingReservation] = useState<Booking | null>(null);
  const [isDeletingReservation, setIsDeletingReservation] = useState(false);
  const [reservationFilter, setReservationFilter] = useState<'ALL' | 'TODAY' | 'UPCOMING' | 'HOLDS' | 'DAILY' | 'GROUP'>('ALL');
  const [reservationSearch, setReservationSearch] = useState('');

  const [registeredUsers, setRegisteredUsers] = useState<any[]>([]);
  const [linkInvites, setLinkInvites] = useState<any[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [usersTab, setUsersTab] = useState<'REGISTERED' | 'PENDING'>('REGISTERED');
  const [quickInviteModalOpen, setQuickInviteModalOpen] = useState(false);
  const [quickInviteRole, setQuickInviteRole] = useState<'staff' | 'manager' | 'mechanic' | 'rider'>('staff');
  const [quickInviteEmail, setQuickInviteEmail] = useState('');
  const [quickCreatedUrl, setQuickCreatedUrl] = useState<string | null>(null);
  const [quickInviteCopied, setQuickInviteCopied] = useState(false);
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  const handleCopyInviteUrl = (invite: any) => {
    const url = invite.inviteUrl || (typeof window !== 'undefined' ? `${window.location.origin}/join/${invite.token}` : '');
    if (url && navigator.clipboard) {
      navigator.clipboard.writeText(url);
      setCopiedInviteId(invite.id);
      showSuccess('Invite link copied to clipboard!');
      setTimeout(() => setCopiedInviteId(null), 2000);
    }
  };

  const fetchInvitesAndUsers = useCallback(async (forceRefresh = false) => {
    if (!businessId || !user) return;
    const swrKey = `dashboard:invites:${businessId}`;
    const hasCached = Boolean(getCachedSWR(swrKey));
    if (!hasCached) setLoadingInvites(true);
    try {
      const data = await fetchWithSWR(
        swrKey,
        async () => {
          const token = await getFastIdToken(user);
          const res = await fetch('/api/invites', {
            headers: {
              'Authorization': `Bearer ${token}`,
              'x-business-id': businessId,
            },
          });
          if (!res.ok) throw new Error('Failed to fetch invites');
          return res.json();
        },
        {
          freshTtlMs: 30_000,
          forceRefresh,
          onRevalidate: (fresh) => {
            setLinkInvites(fresh.invites || []);
            setRegisteredUsers(fresh.registeredUsers || []);
          },
        }
      );
      if (data) {
        setLinkInvites(data.invites || []);
        setRegisteredUsers(data.registeredUsers || []);
      }
    } catch {
      /* silent */
    } finally {
      setLoadingInvites(false);
    }
  }, [businessId, user]);

  useEffect(() => {
    fetchInvitesAndUsers();
  }, [fetchInvitesAndUsers]);

  const handleCreateQuickInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !businessId) return;
    setQuickSubmitting(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch('/api/invites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          role: quickInviteRole,
          invitedEmail: quickInviteEmail.trim() || undefined,
          expiresInDays: 7,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create invite');
      setQuickCreatedUrl(data.invite?.inviteUrl || '');
      showSuccess('Shareable invite link generated!');
      fetchInvitesAndUsers(true);
    } catch (err: any) {
      showError(err.message || 'Error creating invite');
    } finally {
      setQuickSubmitting(false);
    }
  };

  // Sync Recent Unread Notifications (top 3, scoped by businessId)
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'notifications'),
      where('businessId', '==', businessId),
      where('read', '==', false),
      orderBy('timestamp', 'desc'),
      limit(3)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: SystemNotification[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() } as SystemNotification);
        });
        setRecentNotifications(list);
      },
      (err) => {
        console.error('Error listening to notifications:', err);
      }
    );
    return () => unsubscribe();
  }, [businessId]);

  // Sync Total Customer Count for current business (with SWR memory cache)
  useEffect(() => {
    if (!businessId) return;
    let isMounted = true;
    const swrKey = `dashboard:custCount:${businessId}`;
    fetchWithSWR(
      swrKey,
      async () => {
        const countSnap = await getCountFromServer(
          query(collection(db, 'customers'), where('businessId', '==', businessId))
        );
        return countSnap.data().count;
      },
      {
        freshTtlMs: 30_000,
        onRevalidate: (freshCount) => {
          if (isMounted) setTotalCustomersCount(freshCount);
        },
      }
    )
      .then((count) => {
        if (isMounted) setTotalCustomersCount(count);
      })
      .catch((err) => {
        console.error('Error fetching customer count for dashboard:', err);
      });
    return () => { isMounted = false; };
  }, [businessId]);

  // Auto-expire overdue reservations on server and release bikes to AVAILABLE (pauses when tab is hidden)
  const triggerAutoExpire = useCallback(async () => {
    if (!businessId || !user) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const token = await user.getIdToken();
      await fetch(`/api/reservations/expire?businessId=${encodeURIComponent(businessId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // silent
    }
  }, [businessId, user]);

  useEffect(() => {
    triggerAutoExpire();
    const interval = setInterval(() => {
      triggerAutoExpire();
    }, 30000); // Check every 30s
    return () => clearInterval(interval);
  }, [triggerAutoExpire]);

  const handleDeleteActiveReservation = async () => {
    if (!deletingReservation || !user) return;
    setIsDeletingReservation(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/bookings/${deletingReservation.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete reservation');
      }

      showSuccess(`Reservation #${deletingReservation.bookingCode || deletingReservation.id.slice(0, 8)} deleted. Bike ${deletingReservation.bikeCode} returned to AVAILABLE.`);
      setDeletingReservation(null);
    } catch (err: any) {
      showError(err.message || 'Failed to delete reservation');
    } finally {
      setIsDeletingReservation(false);
    }
  };

  // Operations Actions (with instant Optimistic UI updates)
  const executeBookingAction = async (bookingId: string, action: string, additionalArgs: Record<string, any> = {}) => {
    if (!user || !businessId) return false;

    const targetBooking = recentBookings.find((b) => b.id === bookingId);
    let rollbackBooking: (() => void) | null = null;
    let rollbackBike: (() => void) | null = null;

    if (action === 'activate' || action === 'start-ride') {
      rollbackBooking = applyOptimisticBookingPatch(bookingId, { bookingStatus: 'ACTIVE' });
      if (targetBooking?.bikeId) {
        rollbackBike = applyOptimisticBikePatch(targetBooking.bikeId, { status: 'RENTED' });
      }
    } else if (action === 'return-bike') {
      const paidFlag = Boolean(additionalArgs.paid);
      rollbackBooking = applyOptimisticBookingPatch(bookingId, {
        bookingStatus: paidFlag ? 'COMPLETED' : 'PAYMENT_PENDING',
        paymentStatus: paidFlag ? 'PAID' : 'PENDING',
      });
      if (targetBooking?.bikeId) {
        rollbackBike = applyOptimisticBikePatch(targetBooking.bikeId, { status: 'AVAILABLE' });
      }
    } else if (action === 'confirm-payment') {
      rollbackBooking = applyOptimisticBookingPatch(bookingId, {
        bookingStatus: 'COMPLETED',
        paymentStatus: 'PAID',
      });
    } else if (action === 'cancel') {
      rollbackBooking = applyOptimisticBookingPatch(bookingId, { bookingStatus: 'CANCELLED' });
      if (targetBooking?.bikeId) {
        rollbackBike = applyOptimisticBikePatch(targetBooking.bikeId, { status: 'AVAILABLE' });
      }
    }

    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({ action, ...additionalArgs }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Action ${action} failed.`);
      }

      if (action === 'return-bike' || action === 'confirm-payment') {
        invalidateSWR('loyalty:');
        invalidateSWR('customers:');
      }
      return true;
    } catch (err: any) {
      if (rollbackBooking) rollbackBooking();
      if (rollbackBike) rollbackBike();
      showError(err.message || 'Operation failed. Please try again.');
      return false;
    }
  };

  // Customer Consent Check-In Flow
  const [consentReservation, setConsentReservation] = useState<Booking | null>(null);
  const [consentPin, setConsentPin] = useState<string>('');
  const [consentConfirmed, setConsentConfirmed] = useState<boolean>(false);
  const [consentError, setConsentError] = useState<string | null>(null);

  const handleOpenCheckInConsent = (reservation: Booking) => {
    setConsentReservation(reservation);
    setConsentPin('');
    setConsentConfirmed(false);
    setConsentError(null);
  };

  const handleConfirmCheckIn = async () => {
    if (!consentReservation) return;

    if (consentReservation.reservationPin && consentPin.trim()) {
      if (consentPin.trim() !== consentReservation.reservationPin) {
        setConsentError('PIN mismatch. Please ask the rider for the 4-digit PIN displayed on their reservation pass.');
        return;
      }
    } else if (!consentConfirmed) {
      setConsentError('Please enter rider\'s 4-digit Station PIN or confirm rider handover authorization.');
      return;
    }

    setActivatingReservationId(consentReservation.id);
    try {
      const success = await executeBookingAction(consentReservation.id, 'start-ride', {
        pin: consentPin.trim() || undefined,
        customerConsent: true,
      });
      if (success) {
        showSuccess(`Ride activated for ${consentReservation.customerName} (${consentReservation.bikeCode})!`);
        setConsentReservation(null);
      }
    } finally {
      setActivatingReservationId(null);
    }
  };

  const getReturnFareBreakdown = () => {
    if (!selectedBooking) return { totalFare: 0, baseRentalFare: 0, durationMinutes: 0 };
    const start = selectedBooking.actualStartAt?.toDate ? selectedBooking.actualStartAt.toDate() : selectedBooking.scheduledStartAt.toDate();
    const today = getKenyaDateString();
    const returnIso = toKenyaISOString(today, returnTime);
    const returnDate = new Date(returnIso);
    const isDaily = selectedBooking.rentalType === 'daily';
    const fareResult = calculateFare(start, returnDate, isDaily);
    const fee = Number(additionalFee) || 0;
    const drinksSum = selectedDrinks.reduce((sum, d) => sum + d.total, 0);
    const autoTotal = Number((fareResult.totalFare + fee + drinksSum).toFixed(2));
    const totalFare = (manualFareOverridden && customFare !== '') ? (Number(customFare) || 0) : autoTotal;
    const baseRentalFare = (manualFareOverridden && customFare !== '') ? Math.max(0, totalFare - fee - drinksSum) : fareResult.totalFare;
    return { totalFare, baseRentalFare, durationMinutes: fareResult.durationMinutes };
  };

  const returnBreakdown = getReturnFareBreakdown();
  const currentReturnFare = returnBreakdown.totalFare;
  const returnAvailablePoints = returnCustomerPoints || 0;
  const returnRedemption = calculateLoyaltyRedemption({
    availablePoints: returnAvailablePoints,
    totalFare: currentReturnFare,
    baseRentalFare: returnBreakdown.baseRentalFare,
    durationMinutes: returnBreakdown.durationMinutes,
    rentalType: selectedBooking?.rentalType,
    hourlyRate: selectedBooking?.hourlyRate || currentBusiness?.settings?.pricing?.hourlyRate || 50,
    rewards: loyaltyRewards,
    redeemActive: returnPaymentMethod === 'loyalty_points' || returnRedeemPoints,
  });
  const canRedeemReturn = returnRedemption.canRedeem;
  const maxReturnDiscount = returnRedemption.maxDiscountKES;
  const returnDiscountToApply = returnRedemption.discountToApply;
  const returnPointsToUse = returnRedemption.pointsToUse;
  const returnCashRemaining = returnRedemption.cashRemaining;
  const isReturn100PercentPoints = returnRedemption.is100PercentCovered;

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBooking) return;
    const returnTimeError = validateTimeValue(returnTime, {
      min: getSameDayMinTime(selectedBooking.actualStartAt?.toDate?.() ?? selectedBooking.scheduledStartAt?.toDate?.()),
    });
    if (returnTimeError) {
      showError(returnTimeError);
      return;
    }

    const usesMpesa =
      isPaid &&
      (returnPaymentMethod === 'mpesa' ||
        (returnPaymentMethod === 'loyalty_points' && returnRemainderMethod === 'mpesa'));
    let normalizedReturnRef = '';
    if (usesMpesa && returnPaymentRef.trim()) {
      const clean = normalizeMpesaReceipt(returnPaymentRef);
      if (!clean) {
        showError('Enter a valid 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1) or leave blank.');
        return;
      }
      normalizedReturnRef = clean;
    }

    setSubmittingReturn(true);

    const today = getKenyaDateString();
    const returnIso = toKenyaISOString(today, returnTime);

    const ok = await executeBookingAction(selectedBooking.id, 'return-bike', {
      returnCondition,
      returnNotes,
      actualReturnAt: returnIso,
      returnAt: returnIso,
      paid: isPaid,
      damageFee: Number(additionalFee) || 0,
      customFare: manualFareOverridden ? Number(customFare) : undefined,
      selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
      isDaily: selectedBooking.rentalType === 'daily',
      rentalType: selectedBooking.rentalType,
      ...(isPaid ? {
        paymentMethod: (returnPaymentMethod === 'loyalty_points')
          ? (isReturn100PercentPoints ? 'loyalty_points' : returnRemainderMethod)
          : returnPaymentMethod,
        paymentReference: usesMpesa ? normalizedReturnRef : '',
        redeemLoyalty: (returnPaymentMethod === 'loyalty_points' || returnRedeemPoints) && returnPointsToUse > 0,
        pointsToRedeem: returnPointsToUse,
        loyaltyDiscountAmount: returnDiscountToApply,
      } : {}),
    });
    setSubmittingReturn(false);
    if (!ok) return;

    setReturnModalOpen(false);
    setSelectedBooking(null);
    setSelectedDrinks([]);
    setAdditionalFee('0');
    setCustomFare('');
    setManualFareOverridden(false);
    setReturnPaymentRef('');
    setReturnPaymentMethod('cash');
    setReturnRemainderMethod('cash');
    setReturnRedeemPoints(false);
    setReturnCustomerPoints(null);
    showSuccess('Bike returned successfully.');
  };

  const dismissNotification = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (err) {
      console.error('Failed to dismiss alert:', err);
    }
  };

  const todayDateStr = getKenyaDateString();

  const getBookingDateStr = (b: Booking): string => {
    if (b.scheduledDate) return b.scheduledDate;
    if (b.scheduledStartAt?.toDate) {
      const d = b.scheduledStartAt.toDate();
      const eatDate = new Date(d.getTime() + 3 * 3600 * 1000);
      return eatDate.toISOString().slice(0, 10);
    }
    if (b.createdAt?.toDate) {
      const d = b.createdAt.toDate();
      const eatDate = new Date(d.getTime() + 3 * 3600 * 1000);
      return eatDate.toISOString().slice(0, 10);
    }
    return todayDateStr;
  };

  const isTodayBooking = (b: Booking): boolean => {
    return getBookingDateStr(b) === todayDateStr;
  };

  const isPastBooking = (b: Booking): boolean => {
    return getBookingDateStr(b) < todayDateStr;
  };

  const isFutureBooking = (b: Booking): boolean => {
    return getBookingDateStr(b) > todayDateStr;
  };

  const formatExactReservationDate = (r: Booking) => {
    const dStr = getBookingDateStr(r);
    const isToday = dStr === todayDateStr;
    const d = new Date(dStr + 'T00:00:00+03:00');
    const dayShort = d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
    const fullWeekday = d.toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'short' });
    return {
      dateString: dStr,
      displayLabel: isToday ? `Today (${dayShort})` : dayShort,
      isToday,
      fullWeekday,
    };
  };

  const getReservationBadge = (b: Booking) => {
    const isGroupRide = b.bookingType === 'GROUP_RIDE' || Boolean(b.groupRideId);
    const isDaily = b.rentalType === 'daily';
    
    if (isGroupRide) {
      return {
        label: isDaily ? 'Group Ride (Full Day)' : 'Group Ride (Hourly)',
        bg: 'bg-indigo-50 border-indigo-200',
        text: 'text-indigo-800',
      };
    }
    if (isDaily) {
      return {
        label: 'Full-Day Pass',
        bg: 'bg-purple-50 border-purple-200',
        text: 'text-purple-800',
      };
    }
    return {
      label: 'Hourly Hold',
      bg: 'bg-amber-50 border-amber-200',
      text: 'text-amber-800',
    };
  };

  // Memoize Fleet Totals & Least Rented Available Bikes
  const { totalBikes, availableBikes, idleAvailableBikes } = useMemo(() => {
    const avail = bikes.filter((b) => b.status === 'AVAILABLE');
    const idle = [...avail].sort((a, b) => (a.totalRentals || 0) - (b.totalRentals || 0));
    return {
      totalBikes: bikes.length,
      availableBikes: avail.length,
      idleAvailableBikes: idle,
    };
  }, [bikes]);

  // Memoize Bookings KPIs, Reservations, and Today's Booking Register
  const {
    todaysRentalsCount,
    todaysRevenue,
    completedTodayCount,
    activeRentals,
    activeReservations,
    todaysActiveReservations,
    futureReservations,
    hourlyHoldsReservations,
    dailyReservations,
    groupReservations,
    todaysBookingsList,
  } = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    let rentalsTodayCount = 0;
    let revToday = 0;
    let compTodayCount = 0;
    const activeList: Booking[] = [];
    const activeRes: Booking[] = [];
    const todayBookings: Booking[] = [];

    for (const b of recentBookings) {
      const start = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : new Date();
      const isStartedToday = start >= startOfToday && start <= endOfToday;
      if (isStartedToday) {
        rentalsTodayCount++;
      }

      if (b.bookingStatus === 'ACTIVE') {
        activeList.push(b);
      }

      if (isStartedToday || b.bookingStatus === 'ACTIVE') {
        todayBookings.push(b);
      }

      if (b.bookingStatus === 'COMPLETED' && b.actualReturnAt) {
        const returned = b.actualReturnAt.toDate();
        if (returned >= startOfToday && returned <= endOfToday) {
          compTodayCount++;
          revToday += b.totalFare || 0;
        }
      }

      if (
        ['PENDING', 'SCHEDULED', 'CONFIRMED'].includes(b.bookingStatus) &&
        !isPastBooking(b)
      ) {
        if (isFutureBooking(b)) {
          activeRes.push(b);
        } else if (isTodayBooking(b)) {
          if (b.rentalType === 'daily') {
            activeRes.push(b);
          } else {
            const expiresMs = b.reservationExpiresAt?.toDate
              ? b.reservationExpiresAt.toDate().getTime()
              : (b.reservationExpiresAt?.seconds
                ? b.reservationExpiresAt.seconds * 1000
                : (b.createdAt?.toDate ? b.createdAt.toDate().getTime() + 25 * 60 * 1000 : 0));
            if (expiresMs <= 0 || expiresMs > nowTime) {
              activeRes.push(b);
            }
          }
        }
      }
    }

    activeRes.sort((a, b) => {
      const aIsToday = isTodayBooking(a);
      const bIsToday = isTodayBooking(b);
      if (aIsToday && !bIsToday) return -1;
      if (!aIsToday && bIsToday) return 1;
      const aTime = a.scheduledStartAt?.toDate ? a.scheduledStartAt.toDate().getTime() : (a.scheduledDate ? new Date(a.scheduledDate + 'T00:00:00+03:00').getTime() : 0);
      const bTime = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate().getTime() : (b.scheduledDate ? new Date(b.scheduledDate + 'T00:00:00+03:00').getTime() : 0);
      return aTime - bTime;
    });

    todayBookings.sort((a, b) => {
      if (a.bookingStatus === 'ACTIVE' && b.bookingStatus !== 'ACTIVE') return -1;
      if (b.bookingStatus === 'ACTIVE' && a.bookingStatus !== 'ACTIVE') return 1;
      if (a.bookingStatus === 'ACTIVE' && b.bookingStatus === 'ACTIVE') {
        const aStart = a.actualStartAt?.seconds || a.scheduledStartAt?.seconds || 0;
        const bStart = b.actualStartAt?.seconds || b.scheduledStartAt?.seconds || 0;
        return bStart - aStart;
      }
      if (a.bookingStatus === 'COMPLETED' && b.bookingStatus !== 'COMPLETED') return -1;
      if (b.bookingStatus === 'COMPLETED' && a.bookingStatus !== 'COMPLETED') return 1;
      if (a.bookingStatus === 'COMPLETED' && b.bookingStatus === 'COMPLETED') {
        const aRet = a.actualReturnAt?.seconds || a.updatedAt?.seconds || a.createdAt?.seconds || 0;
        const bRet = b.actualReturnAt?.seconds || b.updatedAt?.seconds || b.createdAt?.seconds || 0;
        return bRet - aRet;
      }
      const aTime = a.scheduledStartAt?.seconds || a.createdAt?.seconds || 0;
      const bTime = b.scheduledStartAt?.seconds || b.createdAt?.seconds || 0;
      return bTime - aTime;
    });

    return {
      todaysRentalsCount: rentalsTodayCount,
      todaysRevenue: revToday,
      completedTodayCount: compTodayCount,
      activeRentals: activeList,
      activeReservations: activeRes,
      todaysActiveReservations: activeRes.filter((b) => isTodayBooking(b)),
      futureReservations: activeRes.filter((b) => isFutureBooking(b)),
      hourlyHoldsReservations: activeRes.filter((b) => b.rentalType !== 'daily' && !b.groupRideId && b.bookingType !== 'GROUP_RIDE'),
      dailyReservations: activeRes.filter((b) => b.rentalType === 'daily'),
      groupReservations: activeRes.filter((b) => b.bookingType === 'GROUP_RIDE' || Boolean(b.groupRideId)),
      todaysBookingsList: todayBookings,
    };
  }, [recentBookings, todayDateStr, nowTime]);

  const filteredReservations = useMemo(() => {
    const q = reservationSearch.trim().toLowerCase();
    return activeReservations.filter((r) => {
      if (reservationFilter === 'TODAY' && !isTodayBooking(r)) return false;
      if (reservationFilter === 'UPCOMING' && !isFutureBooking(r)) return false;
      if (reservationFilter === 'HOLDS' && (r.rentalType === 'daily' || r.groupRideId || r.bookingType === 'GROUP_RIDE')) return false;
      if (reservationFilter === 'DAILY' && r.rentalType !== 'daily') return false;
      if (reservationFilter === 'GROUP' && !(r.bookingType === 'GROUP_RIDE' || Boolean(r.groupRideId))) return false;

      if (q) {
        const matchName = r.customerName?.toLowerCase().includes(q);
        const matchPhone = r.customerPhone?.toLowerCase().includes(q);
        const matchBike = r.bikeCode?.toLowerCase().includes(q) || r.bikeName?.toLowerCase().includes(q);
        const matchCode = r.bookingCode?.toLowerCase().includes(q);
        const matchPin = r.reservationPin?.toLowerCase().includes(q);
        const matchReg = (r.registrationNumber || r.customerRegNumber)?.toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchBike && !matchCode && !matchPin && !matchReg) {
          return false;
        }
      }

      return true;
    });
  }, [activeReservations, reservationFilter, reservationSearch, todayDateStr]);

  const greeting = getKenyaGreeting();

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6">
          {/* Welcome Banner */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <PlatformLogo
                forcePlatform={true}
                size="md"
                className="w-11 h-11 rounded-2xl bg-white border border-stone-200/80 p-2 shadow-xs hidden sm:flex shrink-0"
              />
              <div>
                <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">
                  {currentBusiness?.name || 'Operations'} Dashboard
                </h1>
                <p className="text-[13px] text-[#68736F]">
                  {greeting} &bull; Real-time operational overview for {currentBusiness?.name || 'your business'}.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setScannerOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4 text-emerald-700" />
                Scan QR
              </button>
              <button
                onClick={() => setShiftModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-stone-600" />
                Shift Closeout
              </button>
              {currentBusiness?.slug && (
                <a
                  href={`/portal/${currentBusiness.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-900 rounded-xl text-xs font-bold shadow-xs transition-colors"
                  title="Open live customer booking portal for this organization in a new tab"
                >
                  <ExternalLink className="w-4 h-4 text-emerald-700" />
                  <span>Customer Portal</span>
                </a>
              )}
              <div
                className="flex items-center gap-2 px-3.5 py-2 bg-white border border-[#E2E5E2] rounded-xl shadow-xs"
                title="East Africa Time (EAT)"
              >
                <Clock className="w-4 h-4 text-[#68736F]" />
                <LiveClockBadge />
                <span className="text-[9px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                  EAT
                </span>
              </div>
            </div>
          </div>

          {/* Quick Notification Ribbon */}
          {recentNotifications.length > 0 && (
            <div className="bg-[#FFF6E3] border border-[#B7791F]/30 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#B7791F] uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" />
                  Recent Alerts
                </span>
                <button
                  onClick={() => router.push('/notifications')}
                  className="text-[11px] text-[#B7791F] hover:text-[#9c6617] flex items-center gap-1 cursor-pointer"
                >
                  View All <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-2 mt-2">
                {recentNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="bg-white p-3 border border-[#B7791F]/20 rounded flex justify-between items-center text-sm gap-3"
                  >
                    <p className="text-[#17201D]">{n.message}</p>
                    <button
                      onClick={() => dismissNotification(n.id)}
                      className="px-3 py-1.5 bg-[#FFF6E3] hover:bg-[#FDECEC] text-[#B7791F] hover:text-[#C24141] font-medium rounded text-xs transition-colors cursor-pointer shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Fleet Rotation Recommendation Tip */}
          {idleAvailableBikes.length > 0 && (idleAvailableBikes[0].totalRentals || 0) <= 2 && (
            <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs">
              <div className="flex items-center gap-2.5 text-emerald-950 font-medium">
                <span className="p-1.5 bg-emerald-100 text-emerald-800 rounded-lg shrink-0 flex items-center justify-center">
                  <Lightbulb className="w-3.5 h-3.5" />
                </span>
                <span>
                  <strong>Fleet Rotation Tip:</strong> Bike{' '}
                  <strong className="font-mono text-emerald-900 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-200">
                    {idleAvailableBikes[0].bikeCode} ({idleAvailableBikes[0].name})
                  </strong>{' '}
                  has low rental volume ({idleAvailableBikes[0].totalRentals || 0} trips). Suggest this bike next to balance fleet wear.
                </span>
              </div>
              <button
                onClick={() => router.push(`/bookings?bikeId=${idleAvailableBikes[0].id}`)}
                className="px-3.5 py-1.5 bg-emerald-800 text-white font-semibold rounded-lg hover:bg-emerald-900 transition-colors shrink-0 cursor-pointer shadow-xs"
              >
                Rent Bike →
              </button>
            </div>
          )}

          {/* Summary Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">
                  Fleet Size
                </p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                  {availableBikes} ready
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {totalBikes} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">units</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">
                  Active Rentals
                </p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                  {todaysRentalsCount} today
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {activeRentals.length} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">on road</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">
                  Today's Revenue
                </p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                  {completedTodayCount} done
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                {isStaff ? (
                  <div className="flex items-center gap-1.5 text-stone-400" title="Restricted to Managers / Owners">
                    <span className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight select-none">
                      KES ••••••
                    </span>
                    <Lock className="w-3.5 h-3.5 text-stone-400" />
                  </div>
                ) : (
                  <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                    {mask(formatCurrency(todaysRevenue))}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#174A3A]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">
                  Active Reservations
                </p>
                {futureReservations.length > 0 ? (
                  <span className="text-[9px] sm:text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-indigo-200">
                    +{futureReservations.length} upcoming
                  </span>
                ) : (
                  <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                    {todaysActiveReservations.length} active
                  </span>
                )}
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight truncate text-[#17201D]">
                  {todaysActiveReservations.length}{' '}
                  <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">
                    {todaysActiveReservations.length === 1 ? 'reservation' : 'reservations'}
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#4C6EF5]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">
                  Customer Base
                </p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-indigo-200">
                  Registered
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {totalCustomersCount !== null ? totalCustomersCount : '...'} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">members</span>
                </p>
              </div>
            </div>
          </div>

          {/* Payment Pending Queue */}
          {pendingPayments.length > 0 && (
            <div className="bg-white border border-amber-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-amber-100 flex items-center justify-between bg-amber-50">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <h3 className="text-sm font-bold text-amber-900">Payment Pending ({pendingPayments.length})</h3>
                </div>
                <span className="text-[11px] text-amber-700 font-medium">Awaiting payment confirmation</span>
              </div>
              <div className="divide-y divide-stone-100">
                {pendingPayments.map((booking) => (
                  <PaymentPendingRow
                    key={booking.id}
                    booking={booking}
                    businessId={businessId}
                    isMpesaOrg={isMpesaOrg}
                    businessSlug={businessSlugForMpesa}
                    onMpesaPaid={(receipt) => {
                      showSuccess(
                        receipt
                          ? `M-Pesa payment confirmed (Receipt: ${receipt})!`
                          : 'M-Pesa payment confirmed!'
                      );
                    }}
                    onConfirm={async (options) => {
                      const success = await executeBookingAction(booking.id, 'confirm-payment', {
                        paymentMethod: options.method,
                        amountReceived: options.amount,
                        redeemLoyalty: options.redeemLoyalty,
                        pointsToRedeem: options.pointsToRedeem,
                        loyaltyDiscountAmount: options.loyaltyDiscountAmount,
                      });
                      if (success) {
                        showSuccess(
                          options.method === 'loyalty_points'
                            ? 'Payment confirmed via loyalty points!'
                            : `Payment confirmed via ${options.method.toUpperCase()}.`
                        );
                        return true;
                      }
                      return false;
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Active Customer Reservations Queue */}
          {activeReservations.length > 0 && (
            <div className="bg-white border border-teal-200/80 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-4 sm:px-5 py-3.5 border-b border-teal-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-teal-50/90 via-emerald-50/40 to-white">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <CalendarCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-teal-950 font-heading">Active Customer Reservations</h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800 border border-teal-200">
                        {activeReservations.length} Active
                      </span>
                    </div>
                    <p className="text-[11px] text-teal-700/80 mt-0.5">
                      Self-service bike holds and advance bookings created by customers on the portal
                    </p>
                  </div>
                </div>

                {/* Search & Filter Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 self-stretch sm:self-auto shrink-0 w-full sm:w-auto">
                  {/* Search Filter */}
                  <div className="relative w-full sm:w-48">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Filter rider, bike, code..."
                      value={reservationSearch}
                      onChange={(e) => setReservationSearch(e.target.value)}
                      className="w-full pl-8 pr-7 py-1 text-xs rounded-xl bg-white border border-stone-200 focus:outline-none focus:ring-2 focus:ring-teal-600/30 text-stone-900 placeholder:text-stone-400"
                    />
                    {reservationSearch && (
                      <button
                        type="button"
                        onClick={() => setReservationSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Filter Pills */}
                  <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl overflow-x-auto max-w-full">
                    <button
                      type="button"
                      onClick={() => setReservationFilter('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        reservationFilter === 'ALL'
                          ? 'bg-white text-stone-900 shadow-xs font-bold'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      All ({activeReservations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReservationFilter('TODAY')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        reservationFilter === 'TODAY'
                          ? 'bg-white text-emerald-900 shadow-xs font-bold'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Today ({todaysActiveReservations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReservationFilter('UPCOMING')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        reservationFilter === 'UPCOMING'
                          ? 'bg-white text-indigo-900 shadow-xs font-bold'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Upcoming ({futureReservations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReservationFilter('HOLDS')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        reservationFilter === 'HOLDS'
                          ? 'bg-white text-amber-900 shadow-xs font-bold'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Holds ({hourlyHoldsReservations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReservationFilter('DAILY')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        reservationFilter === 'DAILY'
                          ? 'bg-white text-purple-900 shadow-xs font-bold'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Daily ({dailyReservations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReservationFilter('GROUP')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        reservationFilter === 'GROUP'
                          ? 'bg-white text-blue-900 shadow-xs font-bold'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Group ({groupReservations.length})
                    </button>
                  </div>
                </div>
              </div>

              {filteredReservations.length === 0 ? (
                <div className="p-8 text-center text-xs text-stone-500">
                  No reservations match the selected filter.
                </div>
              ) : (
                <>
                  {/* MOBILE TABULAR LAYOUT (md:hidden) */}
                  <div className="md:hidden overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs min-w-[540px]">
                      <thead>
                        <tr className="bg-stone-50/90 border-b border-stone-200/80 text-stone-500 font-bold text-[11px] uppercase tracking-wider">
                          <th className="py-2.5 px-3.5">Date & Pass</th>
                          <th className="py-2.5 px-3">Rider</th>
                          <th className="py-2.5 px-3">Bike & Type</th>
                          <th className="py-2.5 px-3.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 bg-white">
                        {filteredReservations.map((reservation) => {
                          const dateInfo = formatExactReservationDate(reservation);
                          const badge = getReservationBadge(reservation);
                          const isActivating = activatingReservationId === reservation.id;
                          const isCancelling = cancellingReservationId === reservation.id;

                          return (
                            <tr key={reservation.id} className="hover:bg-stone-50/60 transition-colors">
                              {/* Date & Pass */}
                              <td className="py-3 px-3.5 align-top">
                                <div className="space-y-1">
                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                    dateInfo.isToday
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                  }`}>
                                    <Calendar className="w-3 h-3 shrink-0" />
                                    <span>{dateInfo.displayLabel}</span>
                                  </span>
                                  <div className="font-mono font-bold text-stone-900 text-xs tracking-wider">
                                    #{reservation.bookingCode || reservation.id.slice(0, 6)}
                                  </div>
                                  {reservation.reservationPin && (
                                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-stone-600 bg-stone-100 px-1.5 py-0.5 rounded">
                                      <Key className="w-2.5 h-2.5 text-stone-400" />
                                      {reservation.reservationPin}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Rider */}
                              <td className="py-3 px-3 align-top">
                                <div className="space-y-0.5 max-w-[130px]">
                                  <p className="font-bold text-stone-900 text-xs truncate">
                                    {reservation.customerName}
                                  </p>
                                  {reservation.customerPhone && (
                                    <a
                                      href={`tel:${reservation.customerPhone}`}
                                      className="text-stone-500 hover:text-emerald-700 font-mono text-[11px] block transition-colors truncate"
                                      title="Call customer"
                                    >
                                      {reservation.customerPhone}
                                    </a>
                                  )}
                                  {(reservation.studentId || reservation.customerNationalId) && (
                                    <p className="text-[10px] text-stone-400 font-mono truncate">
                                      ID: {reservation.studentId || reservation.customerNationalId}
                                    </p>
                                  )}
                                </div>
                              </td>

                              {/* Bike & Type */}
                              <td className="py-3 px-3 align-top">
                                <div className="space-y-1 max-w-[160px]">
                                  <div className="flex items-center gap-1 text-stone-900 font-bold font-mono text-xs">
                                    <BikeIcon className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                    <span>{reservation.bikeCode}</span>
                                  </div>
                                  <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold border ${badge.bg} ${badge.text}`}>
                                    {badge.label}
                                  </span>
                                  {reservation.groupRideTitle && (
                                    <p className="text-[10px] font-semibold text-indigo-700 truncate" title={reservation.groupRideTitle}>
                                      Ride: {reservation.groupRideTitle}
                                    </p>
                                  )}
                                </div>
                              </td>

                              {/* Actions */}
                              <td className="py-3 px-3.5 align-top text-right whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                  <a
                                    href={`tel:${reservation.customerPhone}`}
                                    className="p-1.5 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 transition-colors cursor-pointer"
                                    title={`Call rider (${reservation.customerPhone})`}
                                  >
                                    <Phone className="w-3.5 h-3.5 text-stone-500" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingReservation(reservation)}
                                    className="p-1.5 rounded-lg text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer"
                                    title={`Delete reservation #${reservation.bookingCode || ''} and release bike`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenCheckInConsent(reservation)}
                                    disabled={isActivating}
                                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#174A3A] hover:bg-[#123B30] text-white shadow-xs transition-all active:scale-[0.98] disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                                    title="Verify & Start Ride"
                                  >
                                    {isActivating ? (
                                      <RefreshCw className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Play className="w-3 h-3 fill-current" />
                                    )}
                                    <span>Check-In</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* DESKTOP EXPANDED CARD VIEW (hidden md:block) */}
                  <div className="hidden md:block divide-y divide-stone-100">
                    {filteredReservations.map((reservation) => {
                      const dateInfo = formatExactReservationDate(reservation);
                      const badge = getReservationBadge(reservation);
                      const isGroupRide = reservation.bookingType === 'GROUP_RIDE' || Boolean(reservation.groupRideId);
                      const isDaily = reservation.rentalType === 'daily';
                      const isActivating = activatingReservationId === reservation.id;
                      const isCancelling = cancellingReservationId === reservation.id;

                      // Expiration calculation for hourly holds
                      const expiresMs = reservation.reservationExpiresAt?.toDate 
                        ? reservation.reservationExpiresAt.toDate().getTime() 
                        : (reservation.reservationExpiresAt?.seconds ? reservation.reservationExpiresAt.seconds * 1000 : 0);

                      return (
                        <div
                          key={reservation.id}
                          className="p-4 sm:p-5 hover:bg-stone-50/50 transition-colors flex items-center justify-between gap-4"
                        >
                          {/* Reservation Left / Details */}
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              isGroupRide
                                ? 'bg-indigo-50 text-indigo-700'
                                : !dateInfo.isToday
                                ? 'bg-purple-50 text-purple-700'
                                : isDaily
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}>
                              {isGroupRide ? (
                                <Users className="w-5 h-5" />
                              ) : !dateInfo.isToday ? (
                                <CalendarDays className="w-5 h-5" />
                              ) : isDaily ? (
                                <CalendarCheck className="w-5 h-5" />
                              ) : (
                                <Hourglass className="w-5 h-5 animate-pulse" />
                              )}
                            </div>

                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-xs sm:text-sm text-stone-900 tracking-wider">
                                  #{reservation.bookingCode || reservation.id.slice(0, 8)}
                                </span>

                                {reservation.reservationPin && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 border border-stone-200 font-mono text-[11px] font-bold text-stone-800">
                                    <Key className="w-3 h-3 text-stone-500" />
                                    PIN: {reservation.reservationPin}
                                  </span>
                                )}

                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.bg} ${badge.text}`}>
                                  {badge.label}
                                </span>

                                {dateInfo.isToday ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 animate-pulse">
                                    Due Today
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono">
                                    Scheduled: {dateInfo.displayLabel}
                                  </span>
                                )}

                                {reservation.groupRideTitle && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                    Ride: {reservation.groupRideTitle}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                                <span className="font-bold text-stone-900">{reservation.customerName}</span>
                                {reservation.customerPhone && (
                                  <a
                                    href={`tel:${reservation.customerPhone}`}
                                    className="text-stone-500 hover:text-emerald-700 font-mono flex items-center gap-1 transition-colors"
                                    title="Call customer"
                                  >
                                    <Phone className="w-3 h-3" />
                                    {reservation.customerPhone}
                                  </a>
                                )}
                                {(reservation.studentId || reservation.customerNationalId) && (
                                  <span className="text-[11px] text-stone-400 font-mono">
                                    ID: {reservation.studentId || reservation.customerNationalId}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 pt-0.5">
                                <span className="flex items-center gap-1">
                                  <BikeIcon className="w-3.5 h-3.5 text-stone-400" />
                                  <strong className="font-mono text-stone-700">{reservation.bikeCode}</strong>
                                  <span>({reservation.bikeName})</span>
                                </span>

                                {/* Timing & exact date information */}
                                {!dateInfo.isToday ? (
                                  <span className="flex items-center gap-1 text-indigo-700 font-semibold font-mono">
                                    <Calendar className="w-3.5 h-3.5" />
                                    Exact Date: {dateInfo.fullWeekday} ({reservation.scheduledDate || dateInfo.dateString})
                                    {isDaily ? ' · Full-Day Booking' : ''}
                                  </span>
                                ) : isDaily ? (
                                  <span className="flex items-center gap-1 text-emerald-800 font-medium">
                                    <Clock className="w-3.5 h-3.5 text-emerald-600" />
                                    Full-day reservation for today ({dateInfo.fullWeekday})
                                  </span>
                                ) : (
                                  <ReservationCountdownBadge expiresMs={expiresMs} />
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Actions Right */}
                          <div className="flex items-center gap-2 shrink-0">
                            <a
                              href={`tel:${reservation.customerPhone}`}
                              className="px-3 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-50 border border-stone-200 transition-colors cursor-pointer flex items-center gap-1.5"
                              title={`Call ${reservation.customerName} (${reservation.customerPhone})`}
                            >
                              <Phone className="w-3.5 h-3.5 text-stone-500" />
                              <span>Contact Rider</span>
                            </a>

                            <button
                              type="button"
                              onClick={() => setDeletingReservation(reservation)}
                              className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer flex items-center gap-1.5"
                              title={`Delete reservation #${reservation.bookingCode || ''} and return ${reservation.bikeCode} to Available`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenCheckInConsent(reservation)}
                              disabled={isActivating}
                              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#174A3A] hover:bg-[#123B30] text-white shadow-xs transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                              title="Verify rider consent and activate ride session"
                            >
                              {isActivating ? (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  Activating...
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                  Check-In &amp; Start Ride
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Today's Schedule Table */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-xs font-semibold text-[#68736F] uppercase tracking-wide flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  Today's Booking Register
                </h3>
                <button
                  onClick={() => router.push('/bookings')}
                  className="text-xs font-medium text-[#087F5B] hover:text-[#075E4A] transition-colors self-start sm:self-auto cursor-pointer"
                >
                  Manage Bookings →
                </button>
              </div>

              {loading ? (
                <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs">
                  <p className="text-xs text-stone-400 font-mono">Syncing register...</p>
                </div>
              ) : todaysBookingsList.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs text-xs text-stone-500">
                  No bookings scheduled or active today.
                </div>
              ) : (
                <div className="bg-white border border-stone-200 rounded-lg shadow-xs overflow-hidden">
                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="min-w-full divide-y divide-stone-200">
                      <thead className="bg-stone-50/50">
                        <tr>
                          <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Booking ID</th>
                          <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Customer</th>
                          <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Bike</th>
                          <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Start Time</th>
                          <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Status</th>
                          <th className="relative px-4 py-2.5"><span className="sr-only">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 text-xs text-stone-600">
                        {todaysBookingsList.map((b) => (
                          <tr key={b.id} className="hover:bg-stone-50/50">
                            <td className="px-4 py-3 font-mono font-bold text-[#1A4335]">{b.bookingCode}</td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{b.customerName}</div>
                              <div className="text-[10px] text-stone-500 font-mono flex items-center gap-1.5 mt-0.5">
                                <a 
                                  href={`tel:${b.customerPhone}`} 
                                  onClick={(e) => e.stopPropagation()} 
                                  className="flex items-center gap-1 hover:text-emerald-700 hover:underline"
                                  title="Call customer"
                                >
                                  <PhoneCall className="w-3 h-3 text-emerald-600" /> {b.customerPhone}
                                </a>
                                {(b.registrationNumber || b.customerRegNumber) && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold">
                                    {b.registrationNumber || b.customerRegNumber}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-semibold font-mono">{b.bikeCode}</td>
                            <td className="px-4 py-3">
                              <div>{formatKenyaTime(b.actualStartAt?.toDate() || b.scheduledStartAt.toDate())}</div>
                              {b.bookingStatus === 'ACTIVE' ? (
                                <LiveDurationBadge startTimestamp={b.actualStartAt || b.scheduledStartAt} />
                              ) : (
                                <div className="text-[9px] text-stone-400 font-mono mt-0.5">
                                  {format(b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : new Date(), 'dd MMM')}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-col items-start gap-1">
                                <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-semibold border ${
                                  b.bookingStatus === 'COMPLETED' ? 'bg-emerald-50 text-emerald-800 border-emerald-100' :
                                  b.bookingStatus === 'ACTIVE' ? 'bg-indigo-50 text-indigo-800 border-indigo-100' :
                                  b.bookingStatus === 'CONFIRMED' ? 'bg-blue-50 text-blue-800 border-blue-100' :
                                  'bg-amber-50 text-amber-800 border-amber-100'
                                }`}>
                                  {b.bookingStatus}
                                </span>
                                <BookingReceiptBadge
                                  booking={b}
                                  businessId={businessId}
                                  allowAttach={hasPerm('RECORD_PAYMENT')}
                                  onAttached={(receipt) =>
                                    applyOptimisticBookingPatch(b.id, {
                                      mpesaReceiptNumber: receipt,
                                      mpesaReceiptPending: false,
                                      paymentReference: receipt,
                                      transactionCode: receipt,
                                    })
                                  }
                                />
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                              {b.bookingStatus === 'PENDING' && b.paymentStatus === 'PENDING' && (
                                <button
                                  onClick={() => executeBookingAction(b.id, 'confirm-payment')}
                                  className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[10px] font-semibold text-emerald-800 cursor-pointer"
                                >
                                  Mark Paid
                                </button>
                              )}
                              {b.bookingStatus === 'ACTIVE' && (
                                <>
                                  {b.isSwappedBooking ? (
                                    <span
                                      className="px-2 py-1 rounded bg-stone-100 border border-stone-200 text-stone-400 text-[10px] font-bold cursor-not-allowed inline-block"
                                      title="This ride was already swapped. Second swap or cancellation is not permitted."
                                    >
                                      Swapped
                                    </span>
                                  ) : (
                                    <button
                                      onClick={() => {
                                        setSwapBooking(b);
                                        setSwapModalOpen(true);
                                      }}
                                      className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[10px] font-semibold text-amber-800 cursor-pointer"
                                      title="Swap or Cancel Ride"
                                    >
                                      Swap
                                    </button>
                                  )}
                                  <button
                                    onClick={() => {
                                      setSelectedBooking(b);
                                      setSelectedDrinks([]);
                                      setManualFareOverridden(false);
                                      setReturnTime(getKenyaTimeString());
                                      setReturnCondition('Good condition');
                                      setReturnNotes('');
                                      setReturnModalOpen(true);
                                    }}
                                    className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-semibold text-indigo-800 cursor-pointer"
                                  >
                                    Return
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Fleet Status Summary Card */}
            <div className="lg:col-span-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-xs font-semibold text-[#68736F] uppercase tracking-wide flex items-center gap-1.5">
                  <BikeIcon className="w-3.5 h-3.5" />
                  Fleet Overview
                </h3>
                <button
                  onClick={() => router.push('/fleet')}
                  className="text-xs font-medium text-[#087F5B] hover:text-[#075E4A] transition-colors self-start sm:self-auto cursor-pointer"
                >
                  View Fleet →
                </button>
              </div>

              <div className="bg-white border border-stone-200 rounded-lg shadow-xs overflow-hidden divide-y divide-stone-100">
                {bikes.length === 0 ? (
                  <div className="p-8 text-center text-xs text-stone-400">
                    No registered bikes in fleet.
                  </div>
                ) : (
                  bikes.slice(0, 5).map((bike) => {
                    const statusStyle = BIKE_STATUS_STYLES[bike.status] || BIKE_STATUS_STYLES.AVAILABLE;
                    return (
                      <div 
                        key={bike.id}
                        onClick={() => router.push(`/fleet/${bike.id}`)}
                        className="p-3.5 flex justify-between items-center hover:bg-stone-50/50 transition-colors cursor-pointer group"
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-[10px] font-bold text-emerald-950 font-mono tracking-wider">{bike.bikeCode}</p>
                          <p className="text-xs font-semibold text-stone-900 group-hover:text-[#1A4335] transition-colors truncate mt-0.5">{bike.name}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className={`inline-block px-2 py-0.25 rounded-full text-[9px] font-semibold border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
                            {bike.status}
                          </span>
                          <span className="block text-[9px] text-stone-400 mt-1 font-mono">{formatCurrency(bike.hourlyRate)}/hr</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Link Registrations (Users Registered via Sent Link) */}
            <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
              <div className="p-4 border-b border-stone-100 flex items-center justify-between bg-stone-50/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wide">
                      Staff Invite Links
                    </h4>
                    <p className="text-[10px] text-stone-500">Team members onboarded via invite link</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreatedUrl(null);
                    setQuickInviteEmail('');
                    setQuickInviteModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                  title="Generate new invite link"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Invite</span>
                </button>
              </div>

              {/* Tabs: Registered Users vs Pending Links */}
              <div className="flex border-b border-stone-100 bg-stone-50/30 text-xs">
                <button
                  type="button"
                  onClick={() => setUsersTab('REGISTERED')}
                  className={`flex-1 py-2 text-center font-semibold transition-colors cursor-pointer border-b-2 ${
                    usersTab === 'REGISTERED'
                      ? 'border-indigo-600 text-indigo-900 bg-white font-bold'
                      : 'border-transparent text-stone-500 hover:text-stone-800'
                  }`}
                >
                  Registered ({registeredUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUsersTab('PENDING')}
                  className={`flex-1 py-2 text-center font-semibold transition-colors cursor-pointer border-b-2 ${
                    usersTab === 'PENDING'
                      ? 'border-indigo-600 text-indigo-900 bg-white font-bold'
                      : 'border-transparent text-stone-500 hover:text-stone-800'
                  }`}
                >
                  Pending ({linkInvites.filter((i) => i.status === 'pending').length})
                </button>
              </div>

              {/* Card Body */}
              <div className="divide-y divide-stone-100 max-h-72 overflow-y-auto custom-scrollbar">
                {loadingInvites ? (
                  <div className="p-6 text-center text-xs text-stone-400 font-mono">
                    Loading link registrations...
                  </div>
                ) : usersTab === 'REGISTERED' ? (
                  registeredUsers.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <Users className="w-8 h-8 text-stone-300 mx-auto" />
                      <p className="text-xs text-stone-500 font-medium">No users joined via invite link yet.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCreatedUrl(null);
                          setQuickInviteEmail('');
                          setQuickInviteModalOpen(true);
                        }}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                      >
                        Generate an invite link
                      </button>
                    </div>
                  ) : (
                    registeredUsers.map((regUser) => {
                      const name = regUser.displayName || regUser.acceptedName || regUser.email?.split('@')[0] || 'User';
                      const initial = name.charAt(0).toUpperCase();
                      const role = regUser.role || 'staff';
                      const roleColors: Record<string, string> = {
                        owner: 'bg-purple-50 text-purple-700 border-purple-200',
                        manager: 'bg-blue-50 text-blue-700 border-blue-200',
                        staff: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                        mechanic: 'bg-amber-50 text-amber-700 border-amber-200',
                        rider: 'bg-stone-100 text-stone-700 border-stone-200',
                      };

                      return (
                        <div key={regUser.uid || regUser.id} className="p-3 flex items-center justify-between gap-3 hover:bg-stone-50/50 transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-stone-200 text-stone-700 font-bold text-xs flex items-center justify-center shrink-0">
                              {initial}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-xs font-bold text-stone-900 truncate">{name}</p>
                                <span className={`px-1.5 py-0.25 rounded text-[9px] font-bold border uppercase tracking-wider ${roleColors[role] || 'bg-stone-100 text-stone-700 border-stone-200'}`}>
                                  {role}
                                </span>
                              </div>
                              <p className="text-[10px] text-stone-500 truncate">{regUser.email}</p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                              Link Signup
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : (
                  // Pending Invites Tab
                  linkInvites.filter((i) => i.status === 'pending').length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <Share2 className="w-8 h-8 text-stone-300 mx-auto" />
                      <p className="text-xs text-stone-500 font-medium">No pending invite links.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCreatedUrl(null);
                          setQuickInviteEmail('');
                          setQuickInviteModalOpen(true);
                        }}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                      >
                        Create an invite link
                      </button>
                    </div>
                  ) : (
                    linkInvites
                      .filter((i) => i.status === 'pending')
                      .map((invite) => {
                        const isCopied = copiedInviteId === invite.id;
                        return (
                          <div key={invite.id} className="p-3 flex items-center justify-between gap-2 hover:bg-stone-50/50 transition-colors">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.25 rounded text-[9px] font-bold uppercase tracking-wider bg-stone-100 text-stone-700 border border-stone-200">
                                  {invite.role}
                                </span>
                                <span className="text-[10px] font-mono text-stone-400">
                                  Token: {invite.token.slice(0, 8)}...
                                </span>
                              </div>
                              <p className="text-[10px] text-stone-500 truncate">
                                {invite.invitedEmail ? `Restricted: ${invite.invitedEmail}` : 'Open link (anyone)'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyInviteUrl(invite)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer shrink-0 ${
                                isCopied
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                              }`}
                              title="Copy shareable invite link"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })
                  )
                )}
              </div>

              {/* Footer Link to /staff */}
              <div className="p-2.5 bg-stone-50/80 border-t border-stone-100 text-center">
                <button
                  type="button"
                  onClick={() => router.push('/staff')}
                  className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  Manage Staff & Full Team Access <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </SidebarLayout>

      {/* Return Bike Modal */}
      {returnModalOpen && selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm" onClick={() => { if (!submittingReturn) { setReturnModalOpen(false); setSelectedDrinks([]); } }}></div>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] sm:max-h-[85vh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-stone-900 font-heading">Return Bicycle</h3>
                <p className="text-xs text-stone-500 font-mono mt-0.5">{selectedBooking.bookingCode} • {selectedBooking.bikeCode}</p>
              </div>
              <button
                onClick={() => { setReturnModalOpen(false); setSelectedDrinks([]); }}
                className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 custom-scrollbar">
              {/* Fare Estimate Banner */}
              {(() => {
                const start = selectedBooking.actualStartAt?.toDate() ?? selectedBooking.scheduledStartAt.toDate();
                const today = getKenyaDateString();
                const returnDate = new Date(toKenyaISOString(today, returnTime));
                const isDaily = selectedBooking.rentalType === 'daily';
                const fareResult = calculateFare(start, returnDate, isDaily);
                const diffMin = fareResult.durationMinutes;
                const estimated = fareResult.totalFare;
                const fee = Number(additionalFee) || 0;
                const drinksSum = selectedDrinks.reduce((sum, d) => sum + d.total, 0);
                const autoTotal = Number((estimated + fee + drinksSum).toFixed(2));
                const hrs = Math.floor(diffMin / 60);
                const mins = Math.round(diffMin % 60);

                const displayFare = manualFareOverridden ? customFare : String(autoTotal);

                const lp = calculateLivePoints(diffMin, isDaily);

                return (
                  <div className="space-y-3">
                    <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 space-y-1.5 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-stone-500">Duration ({fareResult.pricingTier}):</span>
                        <span className="font-mono font-bold text-stone-900">{hrs}h {mins}m ({Math.round(diffMin)} mins)</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-stone-500">Base Rental:</span>
                        <span className="font-mono text-stone-700">KES {estimated.toLocaleString()}</span>
                      </div>
                      {drinksSum > 0 && (
                        <div className="flex justify-between items-center text-emerald-800 font-semibold">
                          <span>Refreshments ({selectedDrinks.reduce((acc, d) => acc + d.quantity, 0)}):</span>
                          <span className="font-mono">+ KES {drinksSum.toLocaleString()}</span>
                        </div>
                      )}
                      {fee > 0 && (
                        <div className="flex justify-between items-center text-amber-700 font-semibold">
                          <span>Damage / Extra Fee:</span>
                          <span className="font-mono">+ KES {fee.toLocaleString()}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center pt-1.5 border-t border-stone-200">
                        <span className="text-stone-500 flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 text-amber-500" /> PedalPoints Earned:
                        </span>
                        <span className="font-mono font-bold text-amber-700">+{lp.pointsEarned} pts</span>
                      </div>
                    </div>

                    {/* Admin Editable Total Fare Input */}
                    <div className="bg-white border border-stone-200 rounded-xl p-3.5">
                      <div className="flex justify-between items-center mb-1.5">
                        <label className="block text-xs font-semibold text-stone-700">
                          Total Fare to Charge (KES)
                        </label>
                        {manualFareOverridden && (
                          <button
                            type="button"
                            onClick={() => {
                              setManualFareOverridden(false);
                              setCustomFare(String(autoTotal));
                            }}
                            className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
                          >
                            Reset ({autoTotal})
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-stone-400 font-mono font-bold text-sm">KES</span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          required
                          value={displayFare}
                          onChange={(e) => {
                            setCustomFare(e.target.value);
                            setManualFareOverridden(true);
                          }}
                          className="block w-full pl-12 pr-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-base font-mono font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          placeholder="0"
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1.5">Return Time *</label>
                <TimeSelector
                  kind="return"
                  value={returnTime}
                  onChange={setReturnTime}
                  min={getSameDayMinTime(selectedBooking?.actualStartAt?.toDate?.() ?? selectedBooking?.scheduledStartAt?.toDate?.())}
                />
                <p className="text-[10px] text-stone-500 mt-1">Date is automatically set to today.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Additional / Damage Fee (KES, Optional)</label>
                <input
                  type="number"
                  min="0"
                  value={additionalFee}
                  onChange={(e) => setAdditionalFee(e.target.value)}
                  className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] font-mono transition-all"
                  placeholder="0"
                />
              </div>

              {/* Post-Ride Drinks / Refreshments Selector */}
              <PostRideDrinksPicker
                businessId={businessId || 'swift-pedals'}
                selectedDrinks={selectedDrinks}
                onChange={setSelectedDrinks}
                currencyFormatter={formatCurrency}
              />

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Bike Condition upon Return</label>
                <select
                  value={returnCondition}
                  onChange={(e) => setReturnCondition(e.target.value)}
                  className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all"
                >
                  <option>Good condition</option>
                  <option>Minor issue</option>
                  <option>Requires maintenance</option>
                  <option>Damaged</option>
                </select>
              </div>
              
              {(returnCondition !== 'Good condition') && (
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Condition Notes</label>
                  <textarea
                    value={returnNotes}
                    onChange={(e) => setReturnNotes(e.target.value)}
                    required
                    rows={2}
                    className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all"
                    placeholder="Describe the issue..."
                  />
                </div>
              )}

              {isMpesaOrg ? (
                <div className="pt-2 space-y-3">
                  <MpesaPromptCheckoutPanel
                    mode="return"
                    businessSlug={businessSlugForMpesa}
                    booking={recentBookings.find((b) => b.id === selectedBooking.id) || selectedBooking}
                    totalFare={currentReturnFare}
                    availablePoints={returnAvailablePoints}
                    loyaltyCalc={returnRedemption}
                    redeemLoyalty={returnPaymentMethod === 'loyalty_points' || returnRedeemPoints}
                    onToggleRedeemLoyalty={(val) => {
                      setReturnRedeemPoints(val);
                      setReturnPaymentMethod(val && returnRedemption.isFullyCovered ? 'loyalty_points' : 'mpesa');
                    }}
                    isSubmittingExternal={submittingReturn}
                    onEnsureBikeReturned={async () => {
                      setSubmittingReturn(true);
                      const today = getKenyaDateString();
                      const returnIso = toKenyaISOString(today, returnTime);
                      const ok = await executeBookingAction(selectedBooking.id, 'return-bike', {
                        returnCondition,
                        returnNotes,
                        actualReturnAt: returnIso,
                        returnAt: returnIso,
                        paid: false,
                        damageFee: Number(additionalFee) || 0,
                        customFare: manualFareOverridden ? Number(customFare) : undefined,
                        selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
                        isDaily: selectedBooking.rentalType === 'daily',
                        rentalType: selectedBooking.rentalType,
                      });
                      setSubmittingReturn(false);
                      return { ok, error: ok ? undefined : 'Could not record bicycle return.' };
                    }}
                    onCompleteWithLoyaltyOnly={async () => {
                      setSubmittingReturn(true);
                      const today = getKenyaDateString();
                      const returnIso = toKenyaISOString(today, returnTime);
                      const liveB = recentBookings.find((b) => b.id === selectedBooking.id) || selectedBooking;
                      let ok = false;
                      if (liveB.bookingStatus === 'PAYMENT_PENDING' || liveB.bookingStatus === 'COMPLETED') {
                        ok = await executeBookingAction(selectedBooking.id, 'confirm-payment', {
                          paymentMethod: 'loyalty_points',
                          amountReceived: 0,
                          redeemLoyalty: true,
                          pointsToRedeem: returnRedemption.pointsToRedeem,
                          loyaltyDiscountAmount: returnRedemption.discountToApply,
                        });
                      } else {
                        ok = await executeBookingAction(selectedBooking.id, 'return-bike', {
                          returnCondition,
                          returnNotes,
                          actualReturnAt: returnIso,
                          returnAt: returnIso,
                          paid: true,
                          paymentMethod: 'loyalty_points',
                          redeemLoyalty: true,
                          pointsToRedeem: returnRedemption.pointsToRedeem,
                          loyaltyDiscountAmount: returnRedemption.discountToApply,
                          damageFee: Number(additionalFee) || 0,
                          customFare: manualFareOverridden ? Number(customFare) : undefined,
                          selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
                          isDaily: selectedBooking.rentalType === 'daily',
                          rentalType: selectedBooking.rentalType,
                        });
                      }
                      setSubmittingReturn(false);
                      if (!ok) return;
                      setReturnModalOpen(false);
                      setSelectedBooking(null);
                      setSelectedDrinks([]);
                      setAdditionalFee('0');
                      setCustomFare('');
                      setManualFareOverridden(false);
                      setReturnPaymentRef('');
                      setReturnRedeemPoints(false);
                      setReturnCustomerPoints(null);
                      showSuccess('Bike returned & settled 100% with PedalPoints!');
                    }}
                    onPaymentConfirmed={({ mpesaReceiptNumber }) => {
                      showSuccess(
                        mpesaReceiptNumber
                          ? `M-Pesa payment confirmed (Ref: ${mpesaReceiptNumber})! Bicycle return completed.`
                          : 'M-Pesa payment confirmed! Bicycle return completed.'
                      );
                      if (!mpesaReceiptNumber) return;
                      setTimeout(() => {
                        setReturnModalOpen(false);
                        setSelectedBooking(null);
                        setSelectedDrinks([]);
                        setAdditionalFee('0');
                        setCustomFare('');
                        setManualFareOverridden(false);
                        setReturnPaymentRef('');
                        setReturnRedeemPoints(false);
                        setReturnCustomerPoints(null);
                      }, 2400);
                    }}
                    onCancel={() => {
                      setReturnModalOpen(false);
                      setSelectedDrinks([]);
                    }}
                  />

                  {(recentBookings.find((b) => b.id === selectedBooking.id)?.bookingStatus || selectedBooking.bookingStatus) === 'ACTIVE' && (
                    <div className="text-center pt-1">
                      <button
                        type="button"
                        disabled={submittingReturn}
                        onClick={async () => {
                          setSubmittingReturn(true);
                          const today = getKenyaDateString();
                          const returnIso = toKenyaISOString(today, returnTime);
                          const ok = await executeBookingAction(selectedBooking.id, 'return-bike', {
                            returnCondition,
                            returnNotes,
                            actualReturnAt: returnIso,
                            returnAt: returnIso,
                            paid: false,
                            damageFee: Number(additionalFee) || 0,
                            customFare: manualFareOverridden ? Number(customFare) : undefined,
                            selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
                            isDaily: selectedBooking.rentalType === 'daily',
                            rentalType: selectedBooking.rentalType,
                          });
                          setSubmittingReturn(false);
                          if (!ok) return;
                          setReturnModalOpen(false);
                          setSelectedBooking(null);
                          setSelectedDrinks([]);
                          setAdditionalFee('0');
                          setCustomFare('');
                          setManualFareOverridden(false);
                          showSuccess('Bike returned as Payment Pending. You can send the M-Pesa prompt anytime from the queue.');
                        }}
                        className="text-[11px] font-semibold text-stone-500 hover:text-stone-800 underline cursor-pointer"
                      >
                        Or return bicycle now &amp; send M-Pesa prompt later
                      </button>
                    </div>
                  )}
                </div>
              ) : (
              <div className="pt-2 space-y-3">
                <label className="flex items-center gap-3 p-3 border border-emerald-200 bg-emerald-50 rounded-lg cursor-pointer hover:bg-emerald-100/50 transition-colors">
                  <input
                    type="checkbox"
                    checked={isPaid}
                    onChange={(e) => setIsPaid(e.target.checked)}
                    className="w-4 h-4 text-[#174A3A] bg-white border-stone-300 rounded focus:ring-[#174A3A]"
                  />
                  <div>
                    <p className="text-sm font-bold text-emerald-900 flex items-center gap-1.5">Payment Received (Paid) <Check className="w-3.5 h-3.5 text-emerald-600 inline" /></p>
                    <p className="text-[10px] text-emerald-700">Check this if customer is paying right now.</p>
                  </div>
                </label>

                {isPaid && (
                  <div className="p-3.5 bg-stone-50 rounded-xl border border-stone-200 space-y-3">
                    {/* Customer PedalPoints Balance & Value */}
                    <div className="p-3 bg-white rounded-lg border border-stone-200 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                          Customer PedalPoints Balance
                        </span>
                        <span className="text-xs font-bold font-mono text-stone-800">
                          {returnLoadingPoints ? 'Checking…' : `${returnAvailablePoints} pts`}
                          {canRedeemReturn && (
                            <span className="text-[10px] text-emerald-700 font-normal ml-1">
                              (up to KES {maxReturnDiscount} value)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-amber-800 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/70">
                          Rule: {returnRedemption.ruleLabel}
                        </span>
                        {!canRedeemReturn && !returnLoadingPoints && (
                          <span className="text-stone-400">
                            {returnAvailablePoints > 0
                              ? `${returnRedemption.pointsShortfall} more pts needed to redeem`
                              : 'No loyalty points yet'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Payment Method Selector: Cash | M-Pesa | Loyalty Points */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-stone-700">Choose Payment Method:</span>
                        <span className="font-bold text-stone-900 font-mono">
                          Total Due: KES {currentReturnFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setReturnPaymentMethod('cash');
                            setReturnRedeemPoints(false);
                          }}
                          className={`py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-1 ${
                            returnPaymentMethod === 'cash'
                              ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                              : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                          }`}
                        >
                          <span className="text-sm">💵</span>
                          <span>Cash</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setReturnPaymentMethod('mpesa');
                            setReturnRedeemPoints(false);
                          }}
                          className={`py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-1 ${
                            returnPaymentMethod === 'mpesa'
                              ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                              : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                          }`}
                        >
                          <span className="text-sm">📱</span>
                          <span>M-Pesa</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setReturnPaymentMethod('loyalty_points');
                            if (canRedeemReturn) {
                              setReturnRedeemPoints(true);
                            }
                          }}
                          className={`py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-1 ${
                            returnPaymentMethod === 'loyalty_points'
                              ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                              : canRedeemReturn
                              ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100/70'
                              : 'bg-stone-50 text-stone-400 border-stone-200 cursor-not-allowed opacity-60'
                          }`}
                        >
                          <span className="text-sm">🎁</span>
                          <span>Points</span>
                          {canRedeemReturn && (
                            <span className={`text-[9px] px-1 rounded font-mono ${
                              returnPaymentMethod === 'loyalty_points' ? 'bg-amber-700 text-amber-100' : 'bg-amber-200/80 text-amber-900'
                            }`}>
                              {returnAvailablePoints} pts
                            </span>
                          )}
                        </button>
                      </div>

                      {/* Cash / M-Pesa Selected: Optional Loyalty Points Discount Toggle */}
                      {returnPaymentMethod !== 'loyalty_points' && canRedeemReturn && (
                        <div className="pt-1">
                          <label className="flex items-center gap-2 p-2.5 bg-amber-50/60 border border-amber-200 rounded-lg cursor-pointer hover:bg-amber-50 transition-colors">
                            <input
                              type="checkbox"
                              checked={returnRedeemPoints}
                              onChange={(e) => setReturnRedeemPoints(e.target.checked)}
                              className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                            />
                            <div className="text-xs">
                              <span className="font-bold text-amber-900">
                                Redeem {returnRedemption.appliedRewardLabel} (Save KES {returnDiscountToApply})
                              </span>
                              {returnRedeemPoints && (
                                <p className="text-[11px] text-amber-800 font-mono mt-0.5">
                                  Remaining {returnPaymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash'} due: <strong>KES {returnCashRemaining.toFixed(2)}</strong>
                                </p>
                              )}
                            </div>
                          </label>
                        </div>
                      )}

                      {/* Loyalty Points Selected: Full vs Partial Details */}
                      {returnPaymentMethod === 'loyalty_points' && (
                        <div className="space-y-2 pt-1">
                          {!canRedeemReturn ? (
                            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                              <p className="font-bold">⚠️ Insufficient Loyalty Points</p>
                              <p className="text-[11px] text-amber-800">
                                Customer has {returnAvailablePoints} pts. Minimum {returnRedemption.minPointsRequired} pts ({returnRedemption.ruleLabel}) is required to pay with loyalty points. Please select <strong>Cash</strong> or <strong>M-Pesa</strong> instead.
                              </p>
                            </div>
                          ) : isReturn100PercentPoints ? (
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-bold text-xs flex items-center gap-2.5">
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                              <div>
                                <p className="font-bold text-emerald-900">100% Covered — {returnRedemption.appliedRewardLabel}</p>
                                <p className="text-[11px] font-normal text-emerald-700">KES 0.00 cash or M-Pesa collection required from customer.</p>
                              </div>
                            </div>
                          ) : (
                            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-xs space-y-2">
                              <div className="flex justify-between items-center text-amber-950 font-bold">
                                <span>🎁 {returnRedemption.appliedRewardLabel}:</span>
                                <span>- KES {returnDiscountToApply.toFixed(2)}</span>
                              </div>
                              <div className="flex justify-between items-center text-stone-900 font-bold border-t border-amber-200 pt-1.5">
                                <span>Remaining Balance Due:</span>
                                <span className="font-mono text-stone-900 text-sm">KES {returnCashRemaining.toFixed(2)}</span>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-stone-700 mb-1.5">
                                  Collect remaining KES {returnCashRemaining.toFixed(2)} via:
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                  {(['cash', 'mpesa'] as const).map((rm) => (
                                    <button
                                      key={rm}
                                      type="button"
                                      onClick={() => setReturnRemainderMethod(rm)}
                                      className={`py-1.5 px-3 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                        returnRemainderMethod === rm
                                          ? rm === 'mpesa'
                                            ? 'bg-emerald-700 text-white border-emerald-700'
                                            : 'bg-stone-900 text-white border-stone-900'
                                          : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                                      }`}
                                    >
                                      {rm === 'cash' ? '💵 Cash' : '📱 M-Pesa'}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* M-Pesa Reference Input */}
                      {(returnPaymentMethod === 'mpesa' || (returnPaymentMethod === 'loyalty_points' && returnRemainderMethod === 'mpesa' && !isReturn100PercentPoints)) && (
                        <div className="pt-1">
                          <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                            M-Pesa Receipt Code from SMS (Optional)
                          </label>
                          <input
                            type="text"
                            value={returnPaymentRef}
                            maxLength={10}
                            onChange={(e) => setReturnPaymentRef(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                            placeholder="10-char code e.g. UA28K7XYZ1"
                            className="w-full px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs font-mono uppercase focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
              )}
            </div>
            
            {!isMpesaOrg && (
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-stone-50 border-t border-stone-100 flex gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setReturnModalOpen(false);
                    setSelectedDrinks([]);
                  }}
                  className="flex-1 px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs sm:text-sm font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleReturnSubmit}
                  disabled={submittingReturn}
                  className="flex-1 px-4 py-2.5 bg-[#174A3A] text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-[#123B30] transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {submittingReturn ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Processing...
                    </>
                  ) : (
                    'Complete Return'
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Camera QR Scanner Modal */}
      <QRScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        bikes={bikes}
        onSelectBikeForRental={(bike) => router.push(`/bookings?quickRentBikeId=${bike.id}`)}
        onSelectBikeForReturn={(bike) => router.push(`/bookings?quickReturnBikeId=${bike.id}`)}
      />

      {/* Cashier Shift Closeout Modal */}
      <ShiftReconciliationModal
        isOpen={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        bookings={recentBookings}
        businessName={currentBusiness?.name || 'CycleFlow Operations'}
        businessId={businessId || 'swift-pedals'}
      />

      {/* Bike Swap & Early Cancellation Modal */}
      <BikeSwapModal
        isOpen={swapModalOpen}
        onClose={() => {
          setSwapModalOpen(false);
          setSwapBooking(null);
        }}
        booking={swapBooking}
        availableBikes={bikes}
        businessId={businessId || 'swift-pedals'}
      />

      {/* Customer Consent & PIN Verification Modal on Check-In */}
      {consentReservation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden animate-in fade-in duration-150">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs"
            onClick={() => {
              if (!activatingReservationId) setConsentReservation(null);
            }}
          />
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md border border-stone-200 overflow-hidden relative z-10 animate-in zoom-in-95 duration-150 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-50 text-emerald-800 rounded-xl">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 font-heading">
                    Customer Check-In Authorization
                  </h3>
                  <p className="text-xs text-stone-500">
                    Verify rider consent before activating bicycle rental session.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConsentReservation(null)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Rider & Reservation Summary */}
            <div className="p-3.5 bg-stone-50 rounded-2xl border border-stone-200 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Rider Name:</span>
                <span className="font-bold text-stone-900">{consentReservation.customerName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Phone:</span>
                <span className="font-mono text-stone-800">{consentReservation.customerPhone}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Bicycle:</span>
                <span className="font-mono font-bold text-emerald-800">
                  {consentReservation.bikeCode} ({consentReservation.bikeName})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Pass Type:</span>
                <span className="font-semibold text-stone-800">
                  {consentReservation.rentalType === 'daily' ? 'Full-Day Pass' : 'Hourly Hold'}
                  {consentReservation.groupRideTitle ? ` • ${consentReservation.groupRideTitle}` : ''}
                </span>
              </div>
            </div>

            {/* Error Banner */}
            {consentError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{consentError}</span>
              </div>
            )}

            {/* PIN Entry */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-stone-800 flex items-center justify-between">
                <span>Rider Station Pass PIN (4-Digit)</span>
                {consentReservation.reservationPin && (
                  <span className="text-[10px] text-emerald-700 font-mono font-semibold">PIN Protection Active</span>
                )}
              </label>
              <input
                type="text"
                maxLength={4}
                placeholder="e.g. 1234"
                value={consentPin}
                onChange={(e) => {
                  setConsentPin(e.target.value.replace(/\D/g, ''));
                  setConsentError(null);
                }}
                className="w-full text-center tracking-widest text-lg font-mono font-bold py-2 bg-stone-50 border border-stone-200 rounded-xl focus:ring-2 focus:ring-[#174A3A] focus:outline-none"
              />
              <p className="text-[11px] text-stone-500">
                Ask the customer for the 4-digit PIN shown on their phone reservation screen.
              </p>
            </div>

            {/* Customer Handover Checkbox */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 bg-stone-50/60 cursor-pointer">
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => {
                  setConsentConfirmed(e.target.checked);
                  setConsentError(null);
                }}
                className="mt-0.5 rounded text-[#174A3A] focus:ring-[#174A3A]"
              />
              <span className="text-xs text-stone-700 leading-snug">
                Customer is present at station, accepts bicycle handover, and authorizes starting their ride session.
              </span>
            </label>

            {/* Actions */}
            <div className="pt-2 border-t border-stone-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConsentReservation(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCheckIn}
                disabled={activatingReservationId === consentReservation.id || (!consentPin.trim() && !consentConfirmed)}
                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-[#174A3A] hover:bg-[#123B30] disabled:opacity-50 cursor-pointer shadow-xs transition-all active:scale-[0.98] flex items-center gap-1.5"
              >
                {activatingReservationId === consentReservation.id ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Authorizing...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Authorize &amp; Start Ride</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Active Reservation Confirmation Modal */}
      {deletingReservation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden animate-in fade-in duration-150">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs"
            onClick={() => {
              if (!isDeletingReservation) setDeletingReservation(null);
            }}
          />
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md border border-stone-200 overflow-hidden relative z-10 animate-in zoom-in-95 duration-150 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-stone-900">Delete Active Reservation</h3>
                  <p className="text-[11px] text-stone-500 font-mono">
                    #{deletingReservation.bookingCode || deletingReservation.id.slice(0, 8)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingReservation}
                onClick={() => setDeletingReservation(null)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg hover:bg-stone-100 cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Rider & Reservation Summary */}
            <div className="p-3.5 bg-stone-50 rounded-2xl border border-stone-200 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Rider Name:</span>
                <span className="font-bold text-stone-900">{deletingReservation.customerName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Phone:</span>
                <span className="font-mono text-stone-800">{deletingReservation.customerPhone}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Bicycle:</span>
                <span className="font-mono font-bold text-emerald-800">
                  {deletingReservation.bikeCode} ({deletingReservation.bikeName})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Pass Type:</span>
                <span className="font-semibold text-stone-800">
                  {deletingReservation.rentalType === 'daily' ? 'Full-Day Pass' : 'Hourly Hold'}
                  {deletingReservation.groupRideTitle ? ` • ${deletingReservation.groupRideTitle}` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 font-medium">Reserved Date:</span>
                <span className="font-mono font-semibold text-stone-700">
                  {deletingReservation.scheduledDate || formatExactReservationDate(deletingReservation).displayLabel}
                </span>
              </div>
            </div>

            {/* Warning Callout */}
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-950">Release Bicycle to Available</p>
                <p className="text-amber-800 leading-relaxed text-[11px]">
                  Deleting this reservation will remove it from the system and immediately return bicycle{' '}
                  <strong className="font-mono">{deletingReservation.bikeCode}</strong> to <strong>AVAILABLE</strong> status for other customers to rent.
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="pt-2 border-t border-stone-100 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingReservation}
                onClick={() => setDeletingReservation(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer disabled:opacity-50"
              >
                Keep Reservation
              </button>
              <button
                type="button"
                disabled={isDeletingReservation}
                onClick={handleDeleteActiveReservation}
                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 cursor-pointer shadow-xs transition-all active:scale-[0.98] flex items-center gap-1.5"
              >
                {isDeletingReservation ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Reservation</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Invite Link Generator Modal */}
      {quickInviteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => {
              if (!quickSubmitting) {
                setQuickInviteModalOpen(false);
                setQuickCreatedUrl(null);
              }
            }}
          />
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-stone-200 overflow-hidden relative z-10 animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-stone-100 bg-stone-50/80 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                  <Share2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-stone-900 font-heading">Generate Registration Link</h3>
                  <p className="text-[11px] text-stone-500">Share with staff or riders to join your station</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickInviteModalOpen(false);
                  setQuickCreatedUrl(null);
                }}
                disabled={quickSubmitting}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
              {quickCreatedUrl ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Registration Link Ready!</span>
                    </div>
                    <p className="text-xs text-emerald-700">
                      Anyone with this link can create an account and join as{' '}
                      <strong className="uppercase font-mono">{quickInviteRole}</strong>.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-stone-700 uppercase tracking-wide">
                      Shareable URL
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={quickCreatedUrl}
                        className="flex-1 px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono text-stone-700 select-all focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(quickCreatedUrl);
                          setQuickInviteCopied(true);
                          showSuccess('Link copied to clipboard!');
                          setTimeout(() => setQuickInviteCopied(false), 2000);
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                          quickInviteCopied
                            ? 'bg-emerald-600 text-white'
                            : 'bg-stone-900 hover:bg-stone-800 text-white'
                        }`}
                      >
                        {quickInviteCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row gap-2">
                    {(() => {
                      const orgName = currentBusiness?.name || 'Our Bike Station';
                      const orgDesc = currentBusiness?.description || (currentBusiness?.settings as any)?.portal?.welcomeBanner || 'Official bicycle sharing & rental service';
                      const waText = `🚲 *${orgName}*\n_${orgDesc}_\n\nHello! You've been invited to register on *${orgName}*:\n👉 ${quickCreatedUrl}\n\n⚡ Fast, affordable, and eco-friendly rides!`;
                      return (
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 py-2 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white text-xs font-bold transition-all text-center flex items-center justify-center gap-1.5 shadow-xs"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share on WhatsApp</span>
                        </a>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreatedUrl(null);
                        setQuickInviteEmail('');
                      }}
                      className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 text-xs font-bold transition-colors cursor-pointer"
                    >
                      Create Another
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateQuickInvite} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1.5 uppercase tracking-wide">
                      Select Role *
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { key: 'staff', label: 'Staff / Desk', desc: 'Front desk operations' },
                        { key: 'manager', label: 'Manager', desc: 'Full station control' },
                        { key: 'mechanic', label: 'Mechanic', desc: 'Fleet maintenance' },
                        { key: 'rider', label: 'Rider / User', desc: 'Portal customer access' },
                      ].map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          onClick={() => setQuickInviteRole(r.key as any)}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            quickInviteRole === r.key
                              ? 'border-indigo-600 bg-indigo-50/50 ring-1 ring-indigo-500'
                              : 'border-stone-200 bg-white hover:bg-stone-50'
                          }`}
                        >
                          <p className={`text-xs font-bold ${quickInviteRole === r.key ? 'text-indigo-950' : 'text-stone-900'}`}>
                            {r.label}
                          </p>
                          <p className="text-[10px] text-stone-500 mt-0.5">{r.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1 uppercase tracking-wide">
                      Restrict to Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={quickInviteEmail}
                      onChange={(e) => setQuickInviteEmail(e.target.value)}
                      placeholder="user@example.com (leave blank for open link)"
                      className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                    <p className="text-[10px] text-stone-500 mt-1">
                      If set, only a person logging in with this specific email can accept the link.
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-[11px] text-stone-600 flex items-start gap-2">
                    <Clock className="w-3.5 h-3.5 text-stone-400 shrink-0 mt-0.5" />
                    <span>Invite links automatically expire after <strong>7 days</strong>.</span>
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setQuickInviteModalOpen(false)}
                      className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 text-xs font-bold transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={quickSubmitting}
                      className="flex-1 py-2.5 rounded-xl bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold transition-all shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      {quickSubmitting ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Generating...</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Create Shareable Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </AdminGuard>
  );
}

function PaymentPendingRow({
  booking,
  businessId,
  isMpesaOrg = false,
  businessSlug = 'swift-pedals',
  onMpesaPaid,
  onConfirm,
}: {
  booking: any;
  businessId?: string;
  isMpesaOrg?: boolean;
  businessSlug?: string;
  onMpesaPaid?: (receipt?: string | null) => void;
  onConfirm: (options: {
    method: 'cash' | 'mpesa' | 'loyalty_points';
    amount: number;
    redeemLoyalty?: boolean;
    pointsToRedeem?: number;
    loyaltyDiscountAmount?: number;
  }) => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [method, setMethod] = useState<'cash' | 'mpesa' | 'loyalty_points'>('cash');
  const [remainderMethod, setRemainderMethod] = useState<'cash' | 'mpesa'>('cash');
  const [submitting, setSubmitting] = useState(false);
  const [customerPoints, setCustomerPoints] = useState<number | null>(null);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [redeemPoints, setRedeemPoints] = useState(false);
  const [loyaltyRewards, setLoyaltyRewards] = useState<LoyaltyRewardRule[]>([]);

  const totalFare = Number(booking.amountExpected || booking.totalFare || 0);
  const extrasTotal = Number(booking.damageFee || 0) + Number(booking.drinksTotal || 0);
  const baseRentalFare = Math.max(0, totalFare - extrasTotal);

  // Fetch customer loyalty points and admin reward rules when confirming is opened
  useEffect(() => {
    if (!confirming || !businessId) return;
    let isSubscribed = true;

    async function fetchPointsAndRules() {
      setLoadingPoints(true);
      try {
        const [pts, cfg] = await Promise.all([
          fetchBookingCustomerPoints(booking, businessId!),
          fetchBusinessLoyaltyConfig(businessId!),
        ]);
        if (isSubscribed) {
          setCustomerPoints(pts);
          if (cfg.rewards && cfg.rewards.length > 0) {
            setLoyaltyRewards(cfg.rewards);
          }
        }
      } catch (err) {
        console.error('Failed to load points in pending payment row:', err);
      } finally {
        if (isSubscribed) setLoadingPoints(false);
      }
    }

    fetchPointsAndRules();
    return () => { isSubscribed = false; };
  }, [confirming, businessId, booking]);

  // Dynamic points calculation based on admin's configured reward rules
  const availablePoints = customerPoints || 0;
  const redemptionCalc = calculateLoyaltyRedemption({
    availablePoints,
    totalFare,
    baseRentalFare,
    durationMinutes: Number(booking.durationMinutes || 0),
    rentalType: booking.rentalType,
    hourlyRate: Number(booking.hourlyRate || 50),
    rewards: loyaltyRewards,
  });

  const canRedeem = redemptionCalc.canRedeem;
  const minPointsRequired = redemptionCalc.minPointsRequired;
  const isPayingWithPoints = method === 'loyalty_points' || redeemPoints;
  const discountToApply = isPayingWithPoints ? redemptionCalc.discountToApply : 0;
  const pointsToUse = isPayingWithPoints ? redemptionCalc.pointsToRedeem : 0;
  const cashRemaining = isPayingWithPoints ? redemptionCalc.cashRemaining : totalFare;
  const is100PercentPoints = isPayingWithPoints && redemptionCalc.isFullyCovered;

  const finalMethod = (method === 'loyalty_points')
    ? (is100PercentPoints ? 'loyalty_points' : remainderMethod)
    : method;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const ok = await onConfirm({
        method: finalMethod as any,
        amount: cashRemaining,
        redeemLoyalty: isPayingWithPoints && pointsToUse > 0,
        pointsToRedeem: pointsToUse,
        loyaltyDiscountAmount: discountToApply,
      });
      if (ok) {
        setConfirming(false);
      }
    } catch {
      /* silent */
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="px-5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-xs font-bold text-stone-900 truncate">{booking.customerName || 'Customer'}</p>
            {Boolean(booking.loyaltyPointsEarned && booking.loyaltyPointsEarned > 0) && (
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                +{booking.loyaltyPointsEarned} pts awarded
              </span>
            )}
          </div>
          <p className="text-[10px] text-stone-500 font-mono mt-0.5">
            {booking.bikeCode} · KES {totalFare.toLocaleString()}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirming(!confirming)}
          className="px-3 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0"
        >
          {confirming ? 'Close' : isMpesaOrg ? 'Prompt M-Pesa' : 'Confirm Payment'}
        </button>
      </div>

      {confirming && (
        isMpesaOrg ? (
          <div className="mt-3 p-3 bg-white rounded-xl border border-stone-200">
            <MpesaPromptCheckoutPanel
              mode="payment"
              businessSlug={businessSlug}
              booking={booking}
              totalFare={totalFare}
              availablePoints={availablePoints}
              loyaltyCalc={redemptionCalc}
              redeemLoyalty={isPayingWithPoints}
              onToggleRedeemLoyalty={(val) => {
                setRedeemPoints(val);
                setMethod(val && redemptionCalc.isFullyCovered ? 'loyalty_points' : 'mpesa');
              }}
              isSubmittingExternal={submitting}
              onCompleteWithLoyaltyOnly={handleConfirm}
              onPaymentConfirmed={({ mpesaReceiptNumber }) => {
                onMpesaPaid?.(mpesaReceiptNumber);
                setTimeout(() => setConfirming(false), 2400);
              }}
              onCancel={() => setConfirming(false)}
            />
          </div>
        ) : (
        <div className="mt-3 p-3 bg-stone-50 rounded-xl border border-stone-200 space-y-3 text-xs">
          {/* Customer PedalPoints Balance Info */}
          <div className="p-2.5 bg-white rounded-lg border border-stone-200 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-stone-700 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                Customer PedalPoints Balance
              </span>
              <span className="text-xs font-bold font-mono text-stone-800">
                {loadingPoints ? 'Checking…' : `${availablePoints} pts`}
                {canRedeem && (
                  <span className="text-[10px] text-emerald-700 font-normal ml-1">
                    (Covers KES {redemptionCalc.discountToApply})
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-stone-500">
              <span>Rule: {redemptionCalc.ruleSummary}</span>
              {canRedeem && (
                <span className="font-semibold text-emerald-700">{redemptionCalc.rewardLabel}</span>
              )}
            </div>
            {!canRedeem && (
              <p className="text-[10px] text-stone-400">
                {availablePoints > 0
                  ? `Minimum ${minPointsRequired} pts needed to redeem (${Math.max(0, minPointsRequired - availablePoints)} more needed).`
                  : 'Customer has no loyalty points yet.'}
              </p>
            )}
          </div>

          {/* Payment Method Selector: Cash | M-Pesa | Points */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-stone-700">Choose Payment Method:</span>
              <span className="font-bold text-stone-900 font-mono">
                Total Due: KES {totalFare.toLocaleString()}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMethod('cash');
                  setRedeemPoints(false);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                  method === 'cash'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                }`}
              >
                <span>💵 Cash</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMethod('mpesa');
                  setRedeemPoints(false);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                  method === 'mpesa'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                }`}
              >
                <span>📱 M-Pesa</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMethod('loyalty_points');
                  if (canRedeem) setRedeemPoints(true);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                  method === 'loyalty_points'
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : canRedeem
                    ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100/70'
                    : 'bg-stone-50 text-stone-400 border-stone-200 cursor-not-allowed opacity-60'
                }`}
              >
                <span>🎁 Points</span>
              </button>
            </div>

            {/* If Cash / M-Pesa selected: optional redeem toggle */}
            {method !== 'loyalty_points' && canRedeem && (
              <div className="pt-1">
                <label className="flex items-center gap-2 p-2 bg-amber-50/60 border border-amber-200 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={redeemPoints}
                    onChange={(e) => setRedeemPoints(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-600 rounded cursor-pointer"
                  />
                  <div className="text-[11px]">
                    <span className="font-bold text-amber-900">
                      Apply loyalty discount: Redeem {redemptionCalc.pointsToRedeem} pts ({redemptionCalc.rewardLabel} · Save KES {redemptionCalc.discountToApply})
                    </span>
                    {redeemPoints && (
                      <p className="text-[10px] text-amber-800 font-mono mt-0.5">
                        Remaining {method === 'mpesa' ? 'M-Pesa' : 'Cash'} due: <strong>KES {cashRemaining.toLocaleString()}</strong>
                      </p>
                    )}
                  </div>
                </label>
              </div>
            )}

            {/* If Loyalty Points selected */}
            {method === 'loyalty_points' && (
              <div className="space-y-2 pt-1">
                {!canRedeem ? (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
                    <p className="font-bold">⚠️ Insufficient Points</p>
                    <p className="text-[11px] text-amber-800">
                      Customer has {availablePoints} pts ({minPointsRequired} pts required for {redemptionCalc.ruleSummary}). Please select <strong>Cash</strong> or <strong>M-Pesa</strong>.
                    </p>
                  </div>
                ) : is100PercentPoints ? (
                  <div className="p-2.5 bg-emerald-50 rounded-lg border border-emerald-200 text-emerald-900 font-semibold text-center text-xs">
                    ✨ 100% Covered by {pointsToUse} PedalPoints ({redemptionCalc.rewardLabel} · KES 0 Cash Due)
                  </div>
                ) : (
                  <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-lg text-xs space-y-2">
                    <div className="flex justify-between items-center text-amber-950 font-bold">
                      <span>🎁 Redeeming {pointsToUse} pts ({redemptionCalc.rewardLabel}):</span>
                      <span>- KES {discountToApply.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between items-center text-stone-900 font-bold border-t border-amber-200 pt-1">
                      <span>Remaining Balance:</span>
                      <span className="font-mono text-sm">KES {cashRemaining.toLocaleString()}</span>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-stone-700 mb-1">
                        Collect remaining KES {cashRemaining.toLocaleString()} via:
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['cash', 'mpesa'] as const).map((rm) => (
                          <button
                            key={rm}
                            type="button"
                            onClick={() => setRemainderMethod(rm)}
                            className={`py-1 px-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                              remainderMethod === rm
                                ? rm === 'mpesa'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-stone-900 text-white border-stone-900'
                                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            {rm === 'cash' ? '💵 Cash' : '📱 M-Pesa'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting || (method === 'loyalty_points' && !canRedeem)}
            className="w-full py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs"
          >
            {submitting
              ? 'Confirming...'
              : is100PercentPoints
              ? 'Settle with PedalPoints'
              : `Confirm KES ${cashRemaining.toLocaleString()} via ${(method === 'loyalty_points' ? remainderMethod : method).toUpperCase()}`}
          </button>
        </div>
        )
      )}
    </div>
  );
}
