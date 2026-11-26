'use client';

import { useState, useEffect, useMemo, useRef, memo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { 
  collection, 
  onSnapshot, 
  query, 
  orderBy, 
  getDocs, 
  getDoc,
  doc,
  where,
  limit,
  getCountFromServer
} from 'firebase/firestore';
import { db, auth } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { Booking, BookingStatus, Bike, BookingAttachedDrink, GroupCheckout } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import StudentRiskBadge from '@/components/common/StudentRiskBadge';
import TimeSelector, { validateTimeValue, getSameDayMinTime } from '@/components/common/TimeSelector';
import { resolveGroupCheckoutConfig } from '@/lib/groupCheckout';
import {
  MPESA_RECEIPT_REGEX,
  normalizeMpesaReceipt,
} from '@/lib/mpesa/receipt';

const QRScannerModal = dynamic(() => import('@/components/common/QRScannerModal'), { ssr: false });
const ReceiptModal = dynamic(() => import('@/components/common/ReceiptModal'), { ssr: false });
const PostRideDrinksPicker = dynamic(() => import('@/components/common/PostRideDrinksPicker'), { ssr: false });
const AddDrinkToBookingModal = dynamic(() => import('@/components/common/AddDrinkToBookingModal'), { ssr: false });
const BikeSwapModal = dynamic(() => import('@/components/common/BikeSwapModal'), { ssr: false });
const GroupRidesPanel = dynamic(() => import('@/components/bookings/GroupRidesPanel'), { ssr: false });
const GroupCheckoutForm = dynamic(() => import('@/components/bookings/GroupCheckoutForm'), { ssr: false });
const GroupReturnModal = dynamic(() => import('@/components/bookings/GroupReturnModal'), { ssr: false });
const GroupBookingRow = dynamic(() => import('@/components/bookings/GroupBookingRow'), { ssr: false });
import { GroupBookingItem } from '@/components/bookings/GroupBookingRow';
const SingleGroupBikeReturnModal = dynamic(() => import('@/components/bookings/SingleGroupBikeReturnModal'), { ssr: false });
import MpesaPromptCheckoutPanel from '@/components/payments/MpesaPromptCheckoutPanel';
import BookingReceiptBadge from '@/components/payments/BookingReceiptBadge';

import { 
  Plus, 
  Search, 
  X, 
  RotateCcw, 
  Check, 
  Bike as BikeIcon, 
  CalendarCheck, 
  Phone, 
  User, 
  Clock, 
  Banknote, 
  AlertTriangle, 
  ChevronLeft, 
  ChevronRight, 
  Zap,
  Trash2,
  RefreshCw,
  Camera,
  Timer,
  PhoneCall,
  Printer,
  MessageSquare,
  CheckSquare,
  Square,
  FileSpreadsheet,
  CupSoda,
  Lock,
  Play,
  CalendarDays,
  Key,
  CheckCircle2,
  AlertCircle,
  Star,
  Users,
} from 'lucide-react';
import { format } from 'date-fns';
import { 
  getKenyaTimeString, 
  getKenyaDateString, 
  toKenyaISOString, 
  formatKenyaTime, 
  formatKenyaDate 
} from '@/lib/kenyaTime';

import { useTenant } from '@/context/TenantContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import { fetchWithSWR, invalidateSWR, getFastIdToken } from '@/lib/swrCache';
import { calculateFare, calculateFareFromMinutes } from '@/lib/pricing';
import { calculateLivePoints, calculateLoyaltyRedemption, LoyaltyRewardRule } from '@/lib/loyaltyMeter';
import { fetchBookingCustomerPoints, fetchBusinessLoyaltyConfig } from '@/lib/customerPointsClient';
import { phoneMatchesQuery, matchCustomerQuery, normalizeKenyanPhone, generatePhoneLookupKeys } from '@/lib/phoneUtils';


const STATUS_FILTERS: { label: string; value: BookingStatus | 'ALL' | 'RESERVATIONS' }[] = [
  { label: 'All Bookings', value: 'ALL' },
  { label: 'Reservations', value: 'RESERVATIONS' },
  { label: 'Active Rentals', value: 'ACTIVE' },
  { label: 'Payment Pending', value: 'PAYMENT_PENDING' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Cancelled', value: 'CANCELLED' },
  { label: 'Expired', value: 'EXPIRED' },
];

const STATUS_STYLES: Record<string, { bg: string, text: string, border: string }> = {
  ACTIVE: { bg: 'bg-indigo-50', text: 'text-indigo-800', border: 'border-indigo-100' },
  COMPLETED: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-100' },
  CANCELLED: { bg: 'bg-stone-50', text: 'text-stone-500', border: 'border-stone-200' },
  EXPIRED: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200' },
  PENDING: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-100' },
  CONFIRMED: { bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-100' },
  SCHEDULED: { bg: 'bg-indigo-50', text: 'text-indigo-800', border: 'border-indigo-100' },
  PAYMENT_PENDING: { bg: 'bg-pink-50', text: 'text-pink-800', border: 'border-pink-100' },
};

/**
 * Isolated leaf component for 1-second active rental duration counter.
 * Prevents the entire 3,000-line BookingsPage from re-rendering every second.
 */
const LiveDurationBadge = memo(function LiveDurationBadge({ startTimestamp }: { startTimestamp?: any }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  if (!startTimestamp) return <span>00:00:00</span>;
  const startMs = startTimestamp.toDate ? startTimestamp.toDate().getTime() : new Date(startTimestamp).getTime();
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return <span>{`${hrs}:${mins}:${secs}`}</span>;
});

/**
 * Isolated leaf component for live active rental fare & points estimate.
 * Updates every 15 seconds (since fare/points change per minute) instead of re-rendering the page every second.
 */
const LiveActiveFareCell = memo(function LiveActiveFareCell({
  startTimestamp,
  isDaily,
}: {
  startTimestamp?: any;
  isDaily: boolean;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const startMs = startTimestamp?.toDate ? startTimestamp.toDate().getTime() : new Date(startTimestamp || Date.now()).getTime();
  const diffMin = Math.max(0, (nowMs - startMs) / 60000);
  const fareRes = calculateFareFromMinutes(diffMin, isDaily);
  const ptsRes = calculateLivePoints(diffMin, isDaily);

  return (
    <div>
      <div className="font-mono font-bold text-emerald-800 text-xs">
        ~KES {fareRes.totalFare.toFixed(0)}
      </div>
      <div
        className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 rounded text-[10px] mt-0.5"
        title={ptsRes.label}
      >
        <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
        {ptsRes.pointsEarned} pts
      </div>
    </div>
  );
});

export default function BookingsPage() {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm, currentRole } = useTenant();
  const { showSuccess, showError, showInfo } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const router = useRouter();

  const {
    bikes: sharedBikes,
    bookings: sharedBookings,
    bookingsReady,
    applyOptimisticBookingPatch,
    applyOptimisticBikePatch,
  } = useOperationalData();

  const isStaff = currentRole === 'staff';

  // Core Data States (backed by shared OperationalDataContext for 0ms navigation)
  const [expandedBookings, setExpandedBookings] = useState<Booking[]>([]);
  const [bookingLimit, setBookingLimit] = useState<number>(200);
  const [expandedLoading, setExpandedLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bookings = bookingLimit <= 200 ? sharedBookings : expandedBookings;
  const loading = bookingLimit <= 200 ? (!bookingsReady && sharedBookings.length === 0) : expandedLoading;
  const bikes = useMemo(
    () => sharedBikes.filter((b) => String(b.status || '').toUpperCase() === 'AVAILABLE'),
    [sharedBikes]
  );

  const businessId = currentBusiness?.id;
  const isMpesaOrg =
    currentBusiness?.mpesaEnabled !== undefined
      ? Boolean(currentBusiness.mpesaEnabled)
      : currentBusiness?.settings?.modules?.mpesaStkPush !== undefined
      ? Boolean(currentBusiness.settings.modules.mpesaStkPush)
      : false;
  const businessSlugForMpesa = currentBusiness?.slug || currentBusiness?.id || 'swift-pedals';

  const isGroupCheckoutOrg =
    currentBusiness?.groupCheckoutEnabled !== undefined
      ? Boolean(currentBusiness.groupCheckoutEnabled)
      : currentBusiness?.settings?.modules?.groupCheckout !== undefined
      ? Boolean(currentBusiness.settings.modules.groupCheckout)
      : false;

  const groupCheckoutConfig = useMemo(
    () => resolveGroupCheckoutConfig(currentBusiness),
    [currentBusiness]
  );

  // Accurate real-time booking counts directly from Firestore (never capped at 200)
  const [firestoreTabCounts, setFirestoreTabCounts] = useState<Record<string, number>>({});

  const fetchTabCounts = useCallback(async () => {
    if (!businessId) return;
    try {
      const [
        allSnap,
        resSnap,
        activeSnap,
        paymentPendingSnap,
        completedSnap,
        cancelledSnap,
        expiredSnap,
      ] = await Promise.all([
        getCountFromServer(query(collection(db, 'bookings'), where('businessId', '==', businessId))),
        getCountFromServer(
          query(
            collection(db, 'bookings'),
            where('businessId', '==', businessId),
            where('bookingStatus', 'in', ['PENDING', 'SCHEDULED', 'CONFIRMED'])
          )
        ),
        getCountFromServer(
          query(collection(db, 'bookings'), where('businessId', '==', businessId), where('bookingStatus', '==', 'ACTIVE'))
        ),
        getCountFromServer(
          query(
            collection(db, 'bookings'),
            where('businessId', '==', businessId),
            where('bookingStatus', '==', 'PAYMENT_PENDING')
          )
        ),
        getCountFromServer(
          query(collection(db, 'bookings'), where('businessId', '==', businessId), where('bookingStatus', '==', 'COMPLETED'))
        ),
        getCountFromServer(
          query(collection(db, 'bookings'), where('businessId', '==', businessId), where('bookingStatus', '==', 'CANCELLED'))
        ),
        getCountFromServer(
          query(collection(db, 'bookings'), where('businessId', '==', businessId), where('bookingStatus', '==', 'EXPIRED'))
        ),
      ]);

      setFirestoreTabCounts({
        ALL: allSnap.data().count,
        RESERVATIONS: resSnap.data().count,
        ACTIVE: activeSnap.data().count,
        PAYMENT_PENDING: paymentPendingSnap.data().count,
        COMPLETED: completedSnap.data().count,
        CANCELLED: cancelledSnap.data().count,
        EXPIRED: expiredSnap.data().count,
      });
    } catch (err) {
      console.error('Error fetching accurate booking counts from Firestore:', err);
    }
  }, [businessId]);

  useEffect(() => {
    fetchTabCounts();
  }, [fetchTabCounts]);

  // Filter & Pagination States
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BookingStatus | 'ALL' | 'RESERVATIONS'>('ALL');
  const [sortBy, setSortBy] = useState<'createdAt' | 'bookingCode'>('createdAt');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 200);
    return () => clearTimeout(t);
  }, [search]);

  // Form Panel Toggles
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Delete modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [bookingToDelete, setBookingToDelete] = useState<Booking | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDeleteBooking = async () => {
    if (!bookingToDelete) return;
    setDeleting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/bookings/${bookingToDelete.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete booking');
      }

      setDeleteModalOpen(false);
      setBookingToDelete(null);
      setDetailsModalOpen(false);
      showSuccess('Booking deleted successfully.');
    } catch (err: any) {
      showError(err.message || 'Error deleting booking. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  // Return Modal States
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
  
  // Return Modal Payment & Loyalty Redemption states
  const [returnPaymentMethod, setReturnPaymentMethod] = useState<'cash' | 'mpesa' | 'loyalty_points'>('cash');
  const [returnRemainderMethod, setReturnRemainderMethod] = useState<'cash' | 'mpesa'>('cash');
  const [returnPaymentRef, setReturnPaymentRef] = useState<string>('');
  const [returnCustomerPoints, setReturnCustomerPoints] = useState<number | null>(null);
  const [returnLoadingPoints, setReturnLoadingPoints] = useState<boolean>(false);
  const [returnRedeemPoints, setReturnRedeemPoints] = useState<boolean>(false);
  const [loyaltyRewards, setLoyaltyRewards] = useState<LoyaltyRewardRule[]>([]);

  // Load customer loyalty points and admin reward rules when return modal opens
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

    async function loadCustomerPointsAndRules() {
      try {
        const [pts, cfg] = await Promise.all([
          fetchBookingCustomerPoints(selectedBooking, businessId!),
          fetchBusinessLoyaltyConfig(businessId!),
        ]);
        if (isSubscribed) {
          setReturnCustomerPoints(pts);
          if (cfg.rewards && cfg.rewards.length > 0) {
            setLoyaltyRewards(cfg.rewards);
          }
        }
      } catch (err) {
        console.error('Failed to load customer points for bookings return modal:', err);
      } finally {
        if (isSubscribed) setReturnLoadingPoints(false);
      }
    }

    loadCustomerPointsAndRules();
    return () => { isSubscribed = false; };
  }, [returnModalOpen, selectedBooking, businessId]);

  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Batch Operations & Receipt States
  const [selectedBookingIds, setSelectedBookingIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [batchProcessing, setBatchProcessing] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptBooking, setReceiptBooking] = useState<Booking | null>(null);
  const [addDrinkModalOpen, setAddDrinkModalOpen] = useState(false);
  const [bookingForDrink, setBookingForDrink] = useState<Booking | null>(null);

  // Bike Swap States
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapBooking, setSwapBooking] = useState<Booking | null>(null);

  // Loyalty Payment Confirmation Modal States
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentBooking, setPaymentBooking] = useState<Booking | null>(null);
  const [paymentCustomerPoints, setPaymentCustomerPoints] = useState(0);
  const [paymentRedeemToggle, setPaymentRedeemToggle] = useState(false);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [paymentLoadingPoints, setPaymentLoadingPoints] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mpesa' | 'loyalty_points'>('cash');
  const [paymentRemainderMethod, setPaymentRemainderMethod] = useState<'cash' | 'mpesa'>('cash');
  const [paymentRefCode, setPaymentRefCode] = useState('');

  // Check-In Consent & PIN States
  const [consentReservation, setConsentReservation] = useState<Booking | null>(null);
  const [consentPin, setConsentPin] = useState('');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [activatingReservationId, setActivatingReservationId] = useState<string | null>(null);

  const hasHandledQuickActionRef = useRef(false);

  // Quick Action query parameter detector from QR scan (runs once)
  useEffect(() => {
    if (typeof window === 'undefined' || hasHandledQuickActionRef.current) return;
    const urlParams = new URLSearchParams(window.location.search);
    const quickRentBikeId = urlParams.get('quickRentBikeId');
    const quickReturnBikeId = urlParams.get('quickReturnBikeId');

    if (quickRentBikeId) {
      hasHandledQuickActionRef.current = true;
      setSelectedBikeId(quickRentBikeId);
      setFormOpen(true);
    } else if (quickReturnBikeId && bookings.length > 0) {
      const targetBooking = bookings.find(
        (b) => b.bikeId === quickReturnBikeId && b.bookingStatus === 'ACTIVE'
      );
      if (targetBooking) {
        hasHandledQuickActionRef.current = true;
        setSelectedBooking(targetBooking);
        setSelectedDrinks([]);
        setManualFareOverridden(false);
        setReturnTime(getKenyaTimeString());
        setReturnModalOpen(true);
      }
    }
  }, [bookings]);

  // Booking Form & Group States
  const canViewGroupCheckouts = hasPerm('GROUP_CHECKOUT_VIEW');
  const canDispatchGroupCheckouts = hasPerm('GROUP_CHECKOUT_DISPATCH');
  const [bookingMode, setBookingMode] = useState<'single' | 'group'>('single');
  const [groupTypeFilter, setGroupTypeFilter] = useState<'all' | 'single' | 'group'>('all');
  const [selectedGroupForReturn, setSelectedGroupForReturn] = useState<GroupCheckout | null>(null);
  const [singleBikeForReturn, setSingleBikeForReturn] = useState<Booking | null>(null);

  const handleOpenGroupReturn = async (groupId: string) => {
    if (!canViewGroupCheckouts) {
      showError('Your account does not have permission to view Group Check-Outs.');
      return;
    }
    try {
      const snap = await getDoc(doc(db, 'groupCheckouts', groupId));
      if (snap.exists()) {
        setSelectedGroupForReturn({ id: snap.id, ...snap.data() } as GroupCheckout);
      } else {
        showError('Group check-out record not found.');
      }
    } catch (err: any) {
      showError(err.message || 'Could not load group record.');
    }
  };

  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [selectedBikeId, setSelectedBikeId] = useState('');
  const [startTime, setStartTime] = useState(() => getKenyaTimeString());
  const [rentalType, setRentalType] = useState<'hourly' | 'daily'>('hourly');
  const [notes, setNotes] = useState('');
  const [selectedCustomerData, setSelectedCustomerData] = useState<any | null>(null);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const lastLookedUpPhoneRef = useRef<string>('');

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, sortBy, dateFrom, dateTo, pageSize, groupTypeFilter]);

  // Keep phone typing 100% local & responsive; clear previous auto-filled match if phone is edited
  const handlePhoneChange = (val: string) => {
    const clean = val.replace(/[^\d+\s-]/g, '');
    setCustomerPhone(clean);
    const norm = normalizeKenyanPhone(clean);
    if (!norm.isValid) {
      if (selectedCustomerData) {
        setSelectedCustomerData(null);
      }
      lastLookedUpPhoneRef.current = '';
    }
  };

  const handlePhoneBlur = () => {
    if (!customerPhone) return;
    const norm = normalizeKenyanPhone(customerPhone);
    if (norm.isValid) {
      setCustomerPhone(norm.local);
    } else {
      let clean = customerPhone.replace(/[^\d+]/g, '');
      if (clean.startsWith('+254')) clean = '0' + clean.slice(4);
      else if (clean.startsWith('254')) clean = '0' + clean.slice(3);
      setCustomerPhone(clean);
    }
  };

  // Keyboard Shortcuts (3.10) & Quick Rent URL param (3.4)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const bId = params.get('bikeId');
      if (bId) {
        setSelectedBikeId(bId);
        setFormOpen(true);
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
        if (e.key === 'Escape') {
          setFormOpen(false);
          setReturnModalOpen(false);
          setDetailsModalOpen(false);
        }
        return;
      }
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setFormOpen(true);
      } else if (e.key === 'Escape') {
        setFormOpen(false);
        setReturnModalOpen(false);
        setDetailsModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Sync Expanded Bookings only when user requests > 200 bookings (default 200 is served at 0ms by OperationalDataContext)
  useEffect(() => {
    if (!businessId || bookingLimit <= 200) return;
    setExpandedLoading(true);
    const q = query(
      collection(db, 'bookings'), 
      where('businessId', '==', businessId),
      orderBy('createdAt', 'desc'),
      limit(bookingLimit)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Booking[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() } as Booking);
      });
      setExpandedBookings(list);
      setExpandedLoading(false);
    }, (err) => {
      console.error('Error fetching expanded bookings:', err);
      setExpandedLoading(false);
    });
    return () => unsubscribe();
  }, [businessId, bookingLimit]);

  // Auto-fill Customer Name & Reg Number ONLY after a complete valid Kenyan phone number is typed
  useEffect(() => {
    if (!formOpen || !businessId) return;

    const norm = normalizeKenyanPhone(customerPhone);
    if (!norm.isValid) {
      setSearchingCustomer(false);
      return;
    }

    // Avoid duplicate lookups for the exact same normalized phone number
    if (lastLookedUpPhoneRef.current === norm.local) {
      return;
    }

    const controller = new AbortController();
    setSearchingCustomer(true);

    async function lookupByCompletePhone() {
      try {
        const params = new URLSearchParams({
          businessId: businessId!,
          phone: norm.local,
        });
        const queryStr = params.toString();
        const swrKey = `customers:lookup:exact:${norm.local}:${businessId}`;

        const data = await fetchWithSWR(
          swrKey,
          async () => {
            const token = await getFastIdToken(user).catch(() => null);
            const headers: Record<string, string> = {
              'x-business-id': businessId!,
            };
            if (token) {
              headers['Authorization'] = `Bearer ${token}`;
            }

            const res = await fetch(`/api/customers/lookup?${queryStr}`, {
              headers,
              signal: controller.signal,
            });
            if (!res.ok) throw new Error('Lookup failed');
            return res.json();
          },
          { freshTtlMs: 60_000 }
        );

        if (controller.signal.aborted) return;
        lastLookedUpPhoneRef.current = norm.local;

        const matched = data?.customer || data?.candidates?.[0] || null;
        if (data?.found && matched) {
          setSelectedCustomerData(matched);
          if (matched.name && matched.name !== 'Rider') {
            setCustomerName(matched.name);
          }
          if (matched.registrationNumber) {
            setRegistrationNumber(matched.registrationNumber);
          }
          if (matched.email) {
            setCustomerEmail(matched.email);
          }
        } else {
          setSelectedCustomerData(null);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Customer phone auto-fill error:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchingCustomer(false);
        }
      }
    }

    lookupByCompletePhone();

    return () => {
      controller.abort();
    };
  }, [formOpen, customerPhone, businessId, user]);

  const resetBookingForm = () => {
    setBookingMode('single');
    setCustomerPhone('');
    setCustomerName('');
    setCustomerEmail('');
    setRegistrationNumber('');
    setSelectedBikeId('');
    setStartTime(getKenyaTimeString());
    setRentalType('hourly');
    setNotes('');
    setSelectedCustomerData(null);
    lastLookedUpPhoneRef.current = '';
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBikeId || !startTime || !customerName || !customerPhone) {
      setError('Please fill in all mandatory fields.');
      return;
    }

    const startTimeError = validateTimeValue(startTime);
    if (startTimeError) {
      setError(startTimeError);
      return;
    }

    setSubmitting(true);
    setError(null);

    // Optimistically mark selected bike as rented while request is in flight
    const rollbackBike = applyOptimisticBikePatch(selectedBikeId, { status: 'RENTED' });

    try {
      if (!user) throw new Error('Auth token missing');
      const token = await getFastIdToken(user);
      
      // Combine today's Kenya date with selected start time and +03:00 timezone offset
      const today = getKenyaDateString();
      const scheduledStartAt = toKenyaISOString(today, startTime);
      const parsedPhone = normalizeKenyanPhone(customerPhone);
      const normalizedPhoneToSave = parsedPhone.isValid ? parsedPhone.local : customerPhone.trim();

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          customerName,
          customerPhone: normalizedPhoneToSave,
          customerEmail: customerEmail || null,
          registrationNumber: registrationNumber.trim() || null,
          customerRegNumber: registrationNumber.trim() || null,
          bikeId: selectedBikeId,
          scheduledStartAt,
          rentalType,
          notes
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to create booking.');
      }

      invalidateSWR('customers:');
      setFormOpen(false);
      resetBookingForm();
    } catch (err: any) {
      rollbackBike();
      console.error('Create booking error:', err);
      setError(err.message || 'Failed to submit booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const executeAction = async (bookingId: string, action: string, additionalArgs: Record<string, any> = {}): Promise<boolean> => {
    if (!user) return false;

    const targetBooking = bookings.find((b) => b.id === bookingId);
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
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({ action, ...additionalArgs })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Action failed.');
      }

      if (action === 'return-bike' || action === 'confirm-payment') {
        invalidateSWR('loyalty:');
        invalidateSWR('customers:');
      }
      fetchTabCounts();
      return true;
    } catch (err: any) {
      if (rollbackBooking) rollbackBooking();
      if (rollbackBike) rollbackBike();
      console.error('Booking action error:', err);
      showError(err.message || 'Action failed. Please try again.');
      return false;
    }
  };

  const getReturnFareDetails = () => {
    if (!selectedBooking) {
      return { totalFare: 0, baseRentalFare: 0, durationMinutes: 0, rentalType: 'hourly', hourlyRate: 50 };
    }
    const start = selectedBooking.actualStartAt?.toDate ? selectedBooking.actualStartAt.toDate() : selectedBooking.scheduledStartAt.toDate();
    const today = getKenyaDateString();
    const returnIso = toKenyaISOString(today, returnTime);
    const returnDate = new Date(returnIso);
    const isDaily = selectedBooking.rentalType === 'daily';
    const fareResult = calculateFare(start, returnDate, isDaily);
    const fee = Number(additionalFee) || 0;
    const drinksSum = selectedDrinks.reduce((sum, d) => sum + d.total, 0);
    const autoTotal = Number((fareResult.totalFare + fee + drinksSum).toFixed(2));
    if (manualFareOverridden && customFare !== '') {
      const overriddenTotal = Number(customFare) || 0;
      const overriddenBase = Math.max(0, overriddenTotal - fee - drinksSum);
      return {
        totalFare: overriddenTotal,
        baseRentalFare: overriddenBase,
        durationMinutes: fareResult.durationMinutes,
        rentalType: selectedBooking.rentalType || 'hourly',
        hourlyRate: Number(selectedBooking.hourlyRate || 50),
      };
    }
    return {
      totalFare: autoTotal,
      baseRentalFare: fareResult.totalFare,
      durationMinutes: fareResult.durationMinutes,
      rentalType: selectedBooking.rentalType || 'hourly',
      hourlyRate: Number(selectedBooking.hourlyRate || 50),
    };
  };

  const returnFareDetails = getReturnFareDetails();
  const currentReturnFare = returnFareDetails.totalFare;
  const returnAvailablePoints = returnCustomerPoints || 0;
  const returnRedemptionCalc = calculateLoyaltyRedemption({
    availablePoints: returnAvailablePoints,
    totalFare: currentReturnFare,
    baseRentalFare: returnFareDetails.baseRentalFare,
    durationMinutes: returnFareDetails.durationMinutes,
    rentalType: returnFareDetails.rentalType,
    hourlyRate: returnFareDetails.hourlyRate,
    rewards: loyaltyRewards,
  });

  const canRedeemReturn = returnRedemptionCalc.canRedeem;
  const minReturnPointsRequired = returnRedemptionCalc.minPointsRequired;
  const isPayingWithReturnPoints = returnPaymentMethod === 'loyalty_points' || returnRedeemPoints;
  const returnDiscountToApply = isPayingWithReturnPoints ? returnRedemptionCalc.discountToApply : 0;
  const returnPointsToUse = isPayingWithReturnPoints ? returnRedemptionCalc.pointsToRedeem : 0;
  const returnCashRemaining = isPayingWithReturnPoints ? returnRedemptionCalc.cashRemaining : currentReturnFare;
  const isReturn100PercentPoints = isPayingWithReturnPoints && returnRedemptionCalc.isFullyCovered;

  const finalReturnPaymentMethod = (returnPaymentMethod === 'loyalty_points')
    ? (isReturn100PercentPoints ? 'loyalty_points' : returnRemainderMethod)
    : returnPaymentMethod;

  const submitReturn = async () => {
    if (!selectedBooking) return;
    const returnTimeError = validateTimeValue(returnTime, {
      min: getSameDayMinTime(selectedBooking.actualStartAt?.toDate?.() ?? selectedBooking.scheduledStartAt?.toDate?.()),
    });
    if (returnTimeError) {
      showError(returnTimeError);
      return;
    }

    const returnUsesMpesa =
      isPaid && finalReturnPaymentMethod === 'mpesa';
    let cleanReturnRef = '';
    if (returnUsesMpesa && returnPaymentRef.trim()) {
      const normalized = normalizeMpesaReceipt(returnPaymentRef);
      if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
        showError('Enter a valid 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1) or leave blank.');
        return;
      }
      cleanReturnRef = normalized;
    }

    setSubmitting(true);
    
    // Combine today's Kenya date with entered return time and +03:00 timezone offset
    const today = getKenyaDateString();
    const actualReturnAt = toKenyaISOString(today, returnTime);
    
    const ok = await executeAction(selectedBooking.id, 'return-bike', {
      returnCondition,
      returnNotes,
      actualReturnAt,
      paid: isPaid,
      damageFee: Number(additionalFee) || 0,
      customFare: customFare ? Number(customFare) : undefined,
      finalFare: customFare ? Number(customFare) : undefined,
      selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
      ...(isPaid ? {
        paymentMethod: finalReturnPaymentMethod,
        paymentReference: returnUsesMpesa ? cleanReturnRef : returnPaymentRef.trim(),
        redeemLoyalty: isPayingWithReturnPoints && returnPointsToUse > 0,
        pointsToRedeem: returnPointsToUse,
        loyaltyDiscountAmount: returnDiscountToApply,
      } : {}),
    });
    
    setSubmitting(false);
    if (!ok) return;

    setReturnModalOpen(false);
    setSelectedBooking(null);
    setAdditionalFee('0');
    setCustomFare('');
    setSelectedDrinks([]);
    setManualFareOverridden(false);
    setReturnPaymentRef('');
    setReturnPaymentMethod('cash');
    setReturnRemainderMethod('cash');
    setReturnRedeemPoints(false);
    setReturnCustomerPoints(null);
    showSuccess('Bike returned successfully.');
  };

  // Open loyalty-aware payment confirmation modal
  const openPaymentModal = async (booking: Booking) => {
    setPaymentBooking(booking);
    setPaymentRedeemToggle(false);
    setPaymentCustomerPoints(0);
    setPaymentMethod('cash');
    setPaymentRemainderMethod('cash');
    setPaymentRefCode('');
    setPaymentModalOpen(true);

    if (businessId) {
      setPaymentLoadingPoints(true);
      try {
        const [pts, cfg] = await Promise.all([
          fetchBookingCustomerPoints(booking, businessId),
          fetchBusinessLoyaltyConfig(businessId),
        ]);
        setPaymentCustomerPoints(pts);
        if (cfg.rewards && cfg.rewards.length > 0) {
          setLoyaltyRewards(cfg.rewards);
        }
      } catch (err) {
        console.error('Failed to fetch customer points:', err);
      } finally {
        setPaymentLoadingPoints(false);
      }
    }
  };

  // Process payment with optional loyalty redemption and chosen payment method
  const processPaymentWithLoyalty = async () => {
    if (!paymentBooking) return;

    const totalFarePre = Number(paymentBooking.totalFare || paymentBooking.amountExpected || 0);
    const extrasPre = Number((paymentBooking as any).damageFee || 0) + Number((paymentBooking as any).drinksTotal || 0);
    const calcPre = calculateLoyaltyRedemption({
      availablePoints: paymentCustomerPoints,
      totalFare: totalFarePre,
      baseRentalFare: Math.max(0, totalFarePre - extrasPre),
      durationMinutes: Number(paymentBooking.durationMinutes || 0),
      rentalType: paymentBooking.rentalType,
      hourlyRate: Number(paymentBooking.hourlyRate || 50),
      rewards: loyaltyRewards,
    });
    const isPtsPre = paymentMethod === 'loyalty_points' || paymentRedeemToggle;
    const cashRemPre = isPtsPre && calcPre.canRedeem ? calcPre.cashRemaining : totalFarePre;
    const ptsPre = isPtsPre && calcPre.canRedeem ? calcPre.pointsToRedeem : 0;
    const fullPtsPre = ptsPre > 0 && cashRemPre === 0;
    const preMethod = paymentMethod === 'loyalty_points'
      ? (fullPtsPre ? 'loyalty_points' : paymentRemainderMethod)
      : (fullPtsPre ? 'loyalty_points' : paymentMethod);
    const confirmUsesMpesa = preMethod === 'mpesa';
    let cleanConfirmRef = '';
    if (confirmUsesMpesa && paymentRefCode.trim()) {
      const normalized = normalizeMpesaReceipt(paymentRefCode);
      if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
        showError('Enter a valid 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1) or leave blank.');
        return;
      }
      cleanConfirmRef = normalized;
    }

    setPaymentProcessing(true);
    try {
      const totalFare = Number(paymentBooking.totalFare || paymentBooking.amountExpected || 0);
      const extrasTotal = Number((paymentBooking as any).damageFee || 0) + Number((paymentBooking as any).drinksTotal || 0);
      const baseRentalFare = Math.max(0, totalFare - extrasTotal);

      const redemptionCalc = calculateLoyaltyRedemption({
        availablePoints: paymentCustomerPoints,
        totalFare,
        baseRentalFare,
        durationMinutes: Number(paymentBooking.durationMinutes || 0),
        rentalType: paymentBooking.rentalType,
        hourlyRate: Number(paymentBooking.hourlyRate || 50),
        rewards: loyaltyRewards,
      });

      const isPayingWithPoints = paymentMethod === 'loyalty_points' || paymentRedeemToggle;
      const pointsToRedeem = isPayingWithPoints && redemptionCalc.canRedeem ? redemptionCalc.pointsToRedeem : 0;
      const discountToApply = isPayingWithPoints && redemptionCalc.canRedeem ? redemptionCalc.discountToApply : 0;
      const cashRemaining = isPayingWithPoints && redemptionCalc.canRedeem ? redemptionCalc.cashRemaining : totalFare;
      const isFullyCoveredByPoints = pointsToRedeem > 0 && cashRemaining === 0;

      const finalMethod = (paymentMethod === 'loyalty_points')
        ? (isFullyCoveredByPoints ? 'loyalty_points' : paymentRemainderMethod)
        : (isFullyCoveredByPoints ? 'loyalty_points' : paymentMethod);

      const redeemArgs: Record<string, any> = {
        paymentMethod: finalMethod,
        paymentReference: confirmUsesMpesa ? cleanConfirmRef : paymentRefCode.trim(),
        amountReceived: cashRemaining,
      };

      if (pointsToRedeem > 0) {
        redeemArgs.redeemLoyalty = true;
        redeemArgs.pointsToRedeem = pointsToRedeem;
        redeemArgs.loyaltyDiscountAmount = discountToApply;
      }

      await executeAction(paymentBooking.id, 'confirm-payment', redeemArgs);
      showSuccess(
        isFullyCoveredByPoints
          ? `Payment confirmed! 100% covered by ${pointsToRedeem} PedalPoints (${redemptionCalc.rewardLabel}).`
          : pointsToRedeem > 0
          ? `Payment confirmed! ${pointsToRedeem} loyalty points redeemed (${redemptionCalc.rewardLabel} · KES ${discountToApply} off) + KES ${cashRemaining} via ${finalMethod.toUpperCase()}.`
          : `Payment confirmed via ${finalMethod.toUpperCase()} (KES ${totalFare}).`
      );

      // Update local booking state
      setSelectedBooking((prev) => prev?.id === paymentBooking.id
        ? { ...prev, paymentStatus: 'PAID' as any, amountPaid: totalFare, paymentMethod: finalMethod as any }
        : prev
      );

      setPaymentModalOpen(false);
      setPaymentBooking(null);
    } catch (err: any) {
      showError(err.message || 'Payment failed. Please try again.');
    } finally {
      setPaymentProcessing(false);
    }
  };

  const filteredBookings = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const fromTime = dateFrom ? new Date(dateFrom + 'T00:00:00').getTime() : 0;
    const toTime = dateTo ? new Date(dateTo + 'T23:59:59').getTime() : 0;

    return bookings
      .filter((b) => {
        const matchesSearch = !q || (
          b.bookingCode.toLowerCase().includes(q) ||
          b.customerName.toLowerCase().includes(q) ||
          phoneMatchesQuery(b.customerPhone, debouncedSearch) ||
          (b.registrationNumber && b.registrationNumber.toLowerCase().includes(q)) ||
          (b.customerRegNumber && b.customerRegNumber.toLowerCase().includes(q)) ||
          (b.mpesaReceiptNumber && b.mpesaReceiptNumber.toLowerCase().includes(q)) ||
          (b.transactionCode && b.transactionCode.toLowerCase().includes(q)) ||
          (b.paymentReference && b.paymentReference.toLowerCase().includes(q)) ||
          matchCustomerQuery(b, debouncedSearch) ||
          b.bikeCode.toLowerCase().includes(q) ||
          b.bikeName.toLowerCase().includes(q)
        );
        if (!matchesSearch) return false;

        const isBookingReservation = 
          b.bookingStatus === 'PENDING' || 
          b.bookingStatus === 'CONFIRMED' || 
          b.bookingStatus === 'SCHEDULED' || 
          Boolean(b.isAdvanceBooking) || 
          b.bookingType === 'GROUP_RIDE';

        const matchesStatus = 
          statusFilter === 'ALL' 
            ? true 
            : statusFilter === 'RESERVATIONS' 
            ? isBookingReservation
            : b.bookingStatus === statusFilter;
        if (!matchesStatus) return false;

        if (fromTime || toTime) {
          const bookingTime = b.scheduledDate
            ? new Date(b.scheduledDate + 'T00:00:00+03:00').getTime()
            : (b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate().getTime() : 0);
          if (fromTime && (!bookingTime || bookingTime < fromTime)) return false;
          if (toTime && (!bookingTime || bookingTime > toTime)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'bookingCode') {
          return b.bookingCode.localeCompare(a.bookingCode);
        }
        
        // 1. Ongoing (ACTIVE) rentals appear on top
        if (a.bookingStatus === 'ACTIVE' && b.bookingStatus !== 'ACTIVE') return -1;
        if (b.bookingStatus === 'ACTIVE' && a.bookingStatus !== 'ACTIVE') return 1;

        if (a.bookingStatus === 'ACTIVE' && b.bookingStatus === 'ACTIVE') {
          const aStart = a.actualStartAt?.seconds || a.scheduledStartAt?.seconds || 0;
          const bStart = b.actualStartAt?.seconds || b.scheduledStartAt?.seconds || 0;
          return bStart - aStart;
        }

        // 2. Followed by recently COMPLETED rentals
        if (a.bookingStatus === 'COMPLETED' && b.bookingStatus !== 'COMPLETED') return -1;
        if (b.bookingStatus === 'COMPLETED' && a.bookingStatus !== 'COMPLETED') return 1;

        if (a.bookingStatus === 'COMPLETED' && b.bookingStatus === 'COMPLETED') {
          const aRet = a.actualReturnAt?.seconds || a.updatedAt?.seconds || a.createdAt?.seconds || 0;
          const bRet = b.actualReturnAt?.seconds || b.updatedAt?.seconds || b.createdAt?.seconds || 0;
          return bRet - aRet;
        }

        // 3. Other statuses (CANCELLED, PENDING, etc.)
        return (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
      });
  }, [bookings, debouncedSearch, statusFilter, dateFrom, dateTo, sortBy]);

  type TableDisplayItem =
    | { type: 'single'; booking: Booking }
    | { type: 'group'; group: GroupBookingItem };

  const displayItems = useMemo<TableDisplayItem[]>(() => {
    const source = filteredBookings.filter((b) => {
      if (!canViewGroupCheckouts && b.groupCheckoutId) return false;
      if (groupTypeFilter === 'single') return !b.groupCheckoutId;
      if (groupTypeFilter === 'group') return Boolean(b.groupCheckoutId);
      return true;
    });

    const items: TableDisplayItem[] = [];
    const groupMap = new Map<string, GroupBookingItem>();

    for (const b of source) {
      if (b.groupCheckoutId) {
        const gId = b.groupCheckoutId;
        if (!groupMap.has(gId)) {
          const isAct = b.bookingStatus === 'ACTIVE';
          const isRet = b.bookingStatus === 'COMPLETED';
          const isGroupClosed = (b as any).groupStatus === 'CLOSED' || Boolean((b as any).collateralReleased);
          const groupItem: GroupBookingItem = {
            groupId: gId,
            groupCode: b.groupCheckoutCode || 'GRP-RIDE',
            bookings: [b],
            leaderName: b.groupLeaderName || b.customerName,
            leaderPhone: b.customerPhone,
            leaderEmail: b.customerEmail || undefined,
            leaderRegNumber: (b.registrationNumber || b.customerRegNumber) || undefined,
            startedAt: b.actualStartAt || b.scheduledStartAt,
            bikeCount: 1,
            activeCount: isAct ? 1 : 0,
            returnedCount: isRet ? 1 : 0,
            totalFare: b.totalFare || 0,
            status: isGroupClosed ? 'CLOSED' : isAct ? 'ACTIVE' : isRet ? 'COMPLETED' : 'PAYMENT_PENDING',
            collateralReleased: isGroupClosed,
          };
          groupMap.set(gId, groupItem);
          items.push({ type: 'group', group: groupItem });
        } else {
          const existing = groupMap.get(gId)!;
          existing.bookings.push(b);
          existing.bikeCount += 1;
          if (b.bookingStatus === 'ACTIVE') existing.activeCount += 1;
          if (b.bookingStatus === 'COMPLETED') existing.returnedCount += 1;
          if (b.totalFare) existing.totalFare += b.totalFare;
          if ((b as any).groupStatus === 'CLOSED' || Boolean((b as any).collateralReleased)) {
            existing.collateralReleased = true;
          }
          if (existing.collateralReleased) {
            existing.status = 'CLOSED';
          } else if (existing.activeCount > 0) {
            existing.status = 'ACTIVE';
          } else if (existing.returnedCount === existing.bikeCount) {
            existing.status = 'COMPLETED';
          }
        }
      } else {
        items.push({ type: 'single', booking: b });
      }
    }

    return items;
  }, [filteredBookings, groupTypeFilter, canViewGroupCheckouts]);

  const totalPages = Math.ceil(displayItems.length / pageSize) || 1;
  const paginatedItems = useMemo(
    () => displayItems.slice((page - 1) * pageSize, page * pageSize),
    [displayItems, page, pageSize]
  );

  const paginatedBookings = useMemo(
    () =>
      paginatedItems
        .filter((it): it is { type: 'single'; booking: Booking } => it.type === 'single')
        .map((it) => it.booking),
    [paginatedItems]
  );

  // Batch Operations
  const handleToggleSelect = (bookingId: string) => {
    setSelectedBookingIds((prev) =>
      prev.includes(bookingId) ? prev.filter((id) => id !== bookingId) : [...prev, bookingId]
    );
  };

  const handleToggleSelectGroup = (groupId: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleDeleteGroupCheckout = async (groupItem: GroupBookingItem) => {
    if (groupItem.activeCount > 0) {
      showError(`Cannot delete group ride while ${groupItem.activeCount} bike(s) are still active.`);
      return;
    }
    const confirmed = window.confirm(
      `Are you sure you want to delete group check-out ${groupItem.groupCode} (${groupItem.leaderName}) and all ${groupItem.bikeCount} booking records? This action cannot be undone.`
    );
    if (!confirmed) return;

    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/group-checkouts/${groupItem.groupId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete group check-out.');
      showSuccess(`Group check-out ${groupItem.groupCode} and linked records deleted.`);
      setSelectedGroupIds((prev) => prev.filter((id) => id !== groupItem.groupId));
    } catch (err: any) {
      showError(err.message || 'Failed to delete group check-out.');
    }
  };

  const handleBatchDeleteGroups = async () => {
    if (selectedGroupIds.length === 0) return;
    const confirmed = window.confirm(
      `Are you sure you want to permanently delete all ${selectedGroupIds.length} selected completed group check-out(s) and their linked booking records?`
    );
    if (!confirmed) return;

    setBatchProcessing(true);
    try {
      const token = await getFastIdToken(user);
      let successCount = 0;
      for (const gId of selectedGroupIds) {
        const res = await fetch(`/api/group-checkouts/${gId}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'x-business-id': businessId || '',
          },
        });
        if (res.ok) successCount += 1;
      }
      showSuccess(`Deleted ${successCount} group check-out record(s).`);
      setSelectedGroupIds([]);
    } catch (err: any) {
      showError(err.message || 'Failed to delete selected group check-outs.');
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleSelectAll = () => {
    if (selectedBookingIds.length === paginatedBookings.length && paginatedBookings.length > 0) {
      setSelectedBookingIds([]);
    } else {
      setSelectedBookingIds(paginatedBookings.map((b) => b.id));
    }
  };

  const handleBatchConfirmPayment = async () => {
    if (selectedBookingIds.length === 0) return;
    if (!confirm(`Confirm payment for all ${selectedBookingIds.length} selected bookings?`)) return;
    setBatchProcessing(true);
    await Promise.all(selectedBookingIds.map((bId) => executeAction(bId, 'confirm-payment')));
    setBatchProcessing(false);
    setSelectedBookingIds([]);
  };

  const handleExportSelectedCSV = () => {
    const targetBookings = selectedBookingIds.length > 0
      ? bookings.filter((b) => selectedBookingIds.includes(b.id))
      : filteredBookings;

    if (targetBookings.length === 0) {
      showInfo('No bookings to export yet.');
      return;
    }

    const headers = ['Booking Code', 'Transaction / Receipt Ref', 'Date', 'Customer Name', 'Phone', 'Reg No', 'Bike Code', 'Bike Name', 'Status', 'Payment Status', 'Payment Method', 'Duration (Mins)', 'Total Fare (KES)'];
    const rows = targetBookings.map((b) => [
      b.bookingCode,
      b.mpesaReceiptNumber || b.transactionCode || b.paymentReference || '',
      b.scheduledStartAt ? format(b.scheduledStartAt.toDate(), 'yyyy-MM-dd HH:mm') : '',
      `"${b.customerName}"`,
      b.customerPhone,
      b.registrationNumber || b.customerRegNumber || '',
      b.bikeCode,
      `"${b.bikeName}"`,
      b.bookingStatus,
      b.paymentStatus,
      b.paymentMethod || '',
      Math.round(b.durationMinutes || 0),
      b.totalFare || 0,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CycleFlow_Bookings_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSendWhatsAppReminder = (b: Booking) => {
    const rawPhone = b.customerPhone.replace(/[^0-9]/g, '');
    const cleanPhone = rawPhone.startsWith('0') ? `254${rawPhone.slice(1)}` : rawPhone.startsWith('254') ? rawPhone : `254${rawPhone}`;
    const startStr = formatKenyaTime(b.actualStartAt?.toDate() || b.scheduledStartAt.toDate());
    const text = `Hello ${b.customerName}, this is a gentle reminder from ${currentBusiness?.name || 'CycleFlow'} regarding bicycle ${b.bikeCode} rented at ${startStr}. Please return to the station when you finish your trip. Thank you!`;
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  // Bookings Mini-Analytics & Benchmark Stats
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

  const getBookingDateLabel = (b: Booking) => {
    if (b.scheduledDate) {
      const d = new Date(b.scheduledDate + 'T00:00:00+03:00');
      const isToday = b.scheduledDate === todayDateStr;
      const formatted = d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
      return isToday ? `Today (${formatted})` : formatted;
    }
    if (b.scheduledStartAt?.toDate) {
      return formatKenyaDate(b.scheduledStartAt.toDate());
    }
    return '—';
  };

  const isReservation = (b: Booking) => {
    return (
      b.bookingStatus === 'PENDING' ||
      b.bookingStatus === 'CONFIRMED' ||
      b.bookingStatus === 'SCHEDULED' ||
      Boolean(b.isAdvanceBooking) ||
      b.bookingType === 'GROUP_RIDE'
    );
  };

  // Single memoized pass over bookings for all KPI counters, reservations, and status tab counts
  const {
    activeRentalsCount,
    activeReservations,
    todaysReservations,
    futureReservations,
    todaysBookingsCount,
    completedTodayList,
    todaysRevenue,
    totalCount,
    completedCount,
    cancelledCount,
    statusCountsMap,
  } = useMemo(() => {
    let activeRentals = 0;
    let todaysBookings = 0;
    let revenueToday = 0;
    let completed = 0;
    let cancelled = 0;
    const activeResList: Booking[] = [];
    const todaysResList: Booking[] = [];
    const futureResList: Booking[] = [];
    const completedToday: Booking[] = [];
    const countsByStatus: Record<string, number> = {
      ALL: bookings.length,
      RESERVATIONS: 0,
      ACTIVE: 0,
      COMPLETED: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };

    const nowMs = Date.now();

    for (const b of bookings) {
      countsByStatus[b.bookingStatus] = (countsByStatus[b.bookingStatus] || 0) + 1;

      if (b.bookingStatus === 'ACTIVE') activeRentals++;
      if (b.bookingStatus === 'COMPLETED') completed++;
      if (b.bookingStatus === 'CANCELLED') cancelled++;

      const bDate = getBookingDateStr(b);
      if (bDate === todayDateStr) {
        todaysBookings++;
      }

      if (b.bookingStatus === 'COMPLETED' && b.actualReturnAt) {
        const retMs = b.actualReturnAt.toDate ? b.actualReturnAt.toDate().getTime() : (b.actualReturnAt.seconds ? b.actualReturnAt.seconds * 1000 : 0);
        if (retMs > 0) {
          const retDateStr = new Date(retMs + 3 * 3600 * 1000).toISOString().slice(0, 10);
          if (retDateStr === todayDateStr) {
            completedToday.push(b);
            revenueToday += b.totalFare || 0;
          }
        }
      }

      if (
        b.bookingStatus !== 'ACTIVE' &&
        b.bookingStatus !== 'COMPLETED' &&
        b.bookingStatus !== 'CANCELLED' &&
        b.bookingStatus !== 'EXPIRED' &&
        isReservation(b) &&
        bDate >= todayDateStr
      ) {
        let expiredToday = false;
        if (bDate === todayDateStr && b.rentalType !== 'daily') {
          const expiresMs = b.reservationExpiresAt?.toDate
            ? b.reservationExpiresAt.toDate().getTime()
            : (b.reservationExpiresAt?.seconds ? b.reservationExpiresAt.seconds * 1000 : (b.createdAt?.toDate ? b.createdAt.toDate().getTime() + 25 * 60 * 1000 : 0));
          if (expiresMs > 0 && expiresMs <= nowMs) expiredToday = true;
        }
        if (!expiredToday) {
          activeResList.push(b);
          if (bDate === todayDateStr) todaysResList.push(b);
          else futureResList.push(b);
        }
      }
    }

    countsByStatus.RESERVATIONS = activeResList.length;

    return {
      activeRentalsCount: activeRentals,
      activeReservations: activeResList,
      todaysReservations: todaysResList,
      futureReservations: futureResList,
      todaysBookingsCount: todaysBookings,
      completedTodayList: completedToday,
      todaysRevenue: revenueToday,
      totalCount: bookings.length || 1,
      completedCount: completed,
      cancelledCount: cancelled,
      statusCountsMap: countsByStatus,
    };
  }, [bookings, todayDateStr]);

  const handleOpenCheckInConsent = (reservation: Booking) => {
    setConsentReservation(reservation);
    setConsentPin('');
    setConsentConfirmed(false);
    setConsentError(null);
  };

  const handleConfirmCheckIn = async () => {
    if (!consentReservation) return;

    const isDaily = consentReservation.rentalType === 'daily';
    const isExpired = isDaily 
      ? getBookingDateStr(consentReservation) < todayDateStr
      : (consentReservation.reservationExpiresAt && consentReservation.reservationExpiresAt.toMillis() <= Date.now());

    if (isExpired) {
      setConsentError('This reservation has expired and can no longer be used to start a ride.');
      return;
    }

    if (consentReservation.reservationPin) {
      const pinToVerify = consentPin.trim();
      if (!pinToVerify) {
        setConsentError('Please enter the Station PIN provided by the rider.');
        return;
      }
      if (pinToVerify !== String(consentReservation.reservationPin).trim()) {
        setConsentError('PIN mismatch. Please ask the rider for the Station PIN displayed on their reservation pass.');
        return;
      }
    } else if (!consentConfirmed) {
      setConsentError('Please enter rider\'s Station PIN or confirm rider handover authorization.');
      return;
    }

    setActivatingReservationId(consentReservation.id);
    try {
      await executeAction(consentReservation.id, 'start-ride', {
        pin: consentPin.trim() || undefined,
        customerConsent: true,
      });
      showSuccess(`Ride activated for ${consentReservation.customerName} (${consentReservation.bikeCode})!`);
      setConsentReservation(null);
    } catch (err: any) {
      setConsentError(err.message || 'Failed to activate ride');
    } finally {
      setActivatingReservationId(null);
    }
  };

  const selectLeastRentedBike = () => {
    if (bikes.length === 0) return;
    const sorted = [...bikes].sort((a, b) => (a.totalRentals || 0) - (b.totalRentals || 0));
    setSelectedBikeId(sorted[0].id);
  };

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6 pb-10">
          
          {/* Top Banner Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">Booking Operations</h1>
              <p className="text-[13px] text-[#68736F]">Manage active rentals, process returns, and dispatch bikes.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-sm font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-all shadow-xs gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4 text-emerald-700" />
                Scan Bike QR
              </button>
              <button
                onClick={() => { resetBookingForm(); setFormOpen(true); }}
                className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-2 w-full sm:w-auto cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Booking
              </button>
            </div>
          </div>

          {/* Unified KPI Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Active Rentals</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                  {activeRentalsCount} active
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {activeRentalsCount} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">units</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Today's Bookings</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                  {todaysBookingsCount} today
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {todaysBookingsCount} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">orders</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Today's Revenue</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                  {completedTodayList.length} done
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
                    {mask(`KES ${todaysRevenue.toLocaleString()}`)}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-indigo-200/80 rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-indigo-600"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-indigo-900 uppercase tracking-wider truncate">
                  Active Reservations Today
                </p>
                {futureReservations.length > 0 ? (
                  <span className="text-[9px] sm:text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-indigo-200">
                    +{futureReservations.length} upcoming
                  </span>
                ) : (
                  <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                    Nominal
                  </span>
                )}
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {todaysReservations.length} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">reserved</span>
                </p>
              </div>
            </div>
          </div>

          {/* Visual Status Proportion Strip */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 shadow-xs space-y-2">
            <div className="flex items-center justify-between text-xs text-[#68736F]">
              <span className="font-semibold text-[#17201D]">Lifecycle Distribution</span>
              <div className="flex items-center gap-4 text-[11px]">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#2563A6]"></span> Active ({firestoreTabCounts['ACTIVE'] ?? activeRentalsCount})</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#087F5B]"></span> Completed ({firestoreTabCounts['COMPLETED'] ?? completedCount})</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-stone-300"></span> Cancelled ({firestoreTabCounts['CANCELLED'] ?? cancelledCount})</span>
              </div>
            </div>
            <div className="w-full h-2.5 bg-stone-100 rounded-full overflow-hidden flex">
              <div style={{ width: `${((firestoreTabCounts['ACTIVE'] ?? activeRentalsCount) / (firestoreTabCounts['ALL'] || totalCount || 1)) * 100}%` }} className="bg-[#2563A6] transition-all" title={`Active: ${firestoreTabCounts['ACTIVE'] ?? activeRentalsCount}`}></div>
              <div style={{ width: `${((firestoreTabCounts['COMPLETED'] ?? completedCount) / (firestoreTabCounts['ALL'] || totalCount || 1)) * 100}%` }} className="bg-[#087F5B] transition-all" title={`Completed: ${firestoreTabCounts['COMPLETED'] ?? completedCount}`}></div>
              <div style={{ width: `${((firestoreTabCounts['CANCELLED'] ?? cancelledCount) / (firestoreTabCounts['ALL'] || totalCount || 1)) * 100}%` }} className="bg-stone-300 transition-all" title={`Cancelled: ${firestoreTabCounts['CANCELLED'] ?? cancelledCount}`}></div>
            </div>
          </div>

          {/* Group Rides Overview Panel */}
          {isGroupCheckoutOrg && businessId && canViewGroupCheckouts && (
            <GroupRidesPanel businessId={businessId} />
          )}

          {/* Search, Filter & Sort Controls */}
          <div className="bg-white border border-stone-200/80 rounded-2xl shadow-sm p-2 flex flex-col gap-2 relative">
            <div className="flex flex-col md:flex-row gap-2">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-stone-400">
                  <Search className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  placeholder="Search by ID, customer, or bike..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="block w-full pl-11 pr-4 py-3 bg-stone-50/50 border-none rounded-xl text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/50 transition-all"
                />
              </div>

              <div className="flex items-center px-2 bg-stone-50/50 rounded-xl md:w-48 shrink-0">
                <select
                  value={sortBy}
                  onChange={(e: any) => setSortBy(e.target.value)}
                  className="block w-full px-4 py-3 bg-transparent border-none text-sm font-medium text-stone-700 focus:outline-none cursor-pointer appearance-none"
                >
                  <option value="createdAt">Sort by Date</option>
                  <option value="bookingCode">Sort by ID</option>
                </select>
              </div>
            </div>

            {/* Date Range Filter */}
            <div className="flex flex-col sm:flex-row gap-2 px-2">
              <div className="flex items-center gap-2 flex-1">
                <label className="text-[10px] font-bold text-stone-400 uppercase tracking-wider shrink-0">From:</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="flex-1 px-3 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-emerald-600/50 transition-all"
                />
              </div>
              <div className="flex items-center gap-2 flex-1">
                <label className="text-[10px] font-bold text-stone-400 uppercase tracking-wider shrink-0">To:</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="flex-1 px-3 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-emerald-600/50 transition-all"
                />
              </div>
              {(dateFrom || dateTo) && (
                <button
                  onClick={() => { setDateFrom(''); setDateTo(''); }}
                  className="px-3 py-1.5 text-xs font-semibold text-stone-500 hover:text-red-600 border border-stone-200 rounded-lg bg-white hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                >
                  Clear Dates
                </button>
              )}
            </div>

            {/* Quick Rental Type Filter: All | Single | Group */}
            {isGroupCheckoutOrg && canViewGroupCheckouts && (
              <div className="flex items-center gap-1.5 px-2 pt-1.5 border-t border-stone-100 flex-wrap">
                <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider mr-1">Rental Type:</span>
                <button
                  type="button"
                  onClick={() => setGroupTypeFilter('all')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    groupTypeFilter === 'all'
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  All Rentals
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTypeFilter('single')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    groupTypeFilter === 'single'
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  Single Riders
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTypeFilter('group')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    groupTypeFilter === 'group'
                      ? 'bg-indigo-700 text-white shadow-xs'
                      : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Group Rides
                </button>
              </div>
            )}

            {/* Scrollable Status Filters */}
            <div className="relative">
              <div className="flex overflow-x-auto sidebar-scrollbar gap-2 px-2 pb-2 pt-1 items-center">
                {STATUS_FILTERS.map((tab) => {
                  const active = statusFilter === tab.value;
                  const count = firestoreTabCounts[tab.value] !== undefined
                    ? firestoreTabCounts[tab.value]
                    : (statusCountsMap[tab.value] || 0);
                    
                  return (
                    <button
                      key={tab.label}
                      onClick={() => setStatusFilter(tab.value as any)}
                      className={`flex items-center shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border ${
                        active
                          ? 'bg-[#174A3A] text-white border-[#174A3A] shadow-sm'
                          : 'bg-white text-stone-600 border-stone-200 hover:border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      {tab.label}
                      <span className={`ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none ${
                        active ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-500'
                      }`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Booking Cards Grid */}
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center">
              <div className="w-8 h-8 border-3 border-emerald-600/20 border-t-emerald-600 rounded-full animate-spin mb-4"></div>
              <p className="text-sm text-stone-500 font-medium">Synchronizing Bookings...</p>
            </div>
          ) : displayItems.length === 0 ? (
            <div className="bg-stone-50/50 border-2 border-dashed border-stone-200 rounded-2xl p-16 text-center flex flex-col items-center justify-center">
              <div className="w-16 h-16 bg-white rounded-full shadow-sm flex items-center justify-center mb-4">
                <Search className="w-6 h-6 text-stone-400" />
              </div>
              <h3 className="text-lg font-bold text-stone-800">No bookings found</h3>
              <p className="text-sm text-stone-500 mt-1 max-w-sm">Try adjusting your search or filters.</p>
              <button 
                onClick={() => { setSearch(''); setStatusFilter('ALL'); }}
                className="mt-6 px-4 py-2 text-sm font-semibold text-[#174A3A] bg-emerald-50 rounded-full hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            <div className="bg-white border border-stone-200 rounded-lg shadow-sm overflow-hidden">
              {/* Batch Floating Action Bar */}
              {(selectedBookingIds.length > 0 || selectedGroupIds.length > 0) && (
                <div className="bg-[#174A3A] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckSquare className="w-4 h-4 text-emerald-300" />
                    <span>
                      {selectedBookingIds.length > 0 && `${selectedBookingIds.length} Booking(s)`}
                      {selectedBookingIds.length > 0 && selectedGroupIds.length > 0 && ' • '}
                      {selectedGroupIds.length > 0 && `${selectedGroupIds.length} Group Ride(s)`}
                      {' Selected'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedGroupIds.length > 0 && hasPerm('MANAGE_BOOKINGS') && (
                      <button
                        onClick={handleBatchDeleteGroups}
                        disabled={batchProcessing}
                        className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded-md font-bold transition-colors shadow-xs cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete Group{selectedGroupIds.length > 1 ? 's' : ''} ({selectedGroupIds.length})
                      </button>
                    )}
                    {selectedBookingIds.length > 0 && (
                      <button
                        onClick={handleBatchConfirmPayment}
                        disabled={batchProcessing}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md font-bold transition-colors shadow-xs cursor-pointer flex items-center gap-1"
                      >
                        <Banknote className="w-3.5 h-3.5" /> Batch Mark Paid
                      </button>
                    )}
                    {selectedBookingIds.length > 0 && hasPerm('EXPORT_DATA') && (
                      <button
                        onClick={handleExportSelectedCSV}
                        className="px-3 py-1 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-md font-bold transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV ({selectedBookingIds.length})
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setSelectedBookingIds([]);
                        setSelectedGroupIds([]);
                      }}
                      className="px-2 py-1 text-emerald-200 hover:text-white underline text-[11px] cursor-pointer"
                    >
                      Deselect All
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto custom-scrollbar">
                <table className="min-w-full divide-y divide-stone-200">
                  <thead className="bg-stone-50/50">
                    <tr>
                      <th className="w-8 px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={handleSelectAll}
                          className="text-stone-400 hover:text-stone-700 cursor-pointer"
                          title="Select all on this page"
                        >
                          {selectedBookingIds.length === paginatedBookings.length && paginatedBookings.length > 0 ? (
                            <CheckSquare className="w-4 h-4 text-[#174A3A]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Booking ID</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Customer / Rider</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Bike</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Time</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Status</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Total Fare</th>
                      <th className="px-4 py-3 text-right text-xs font-semibold text-stone-400 uppercase tracking-wider">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-sm text-stone-600">
                    {paginatedItems.map((item) => {
                      if (item.type === 'group') {
                        return (
                          <GroupBookingRow
                            key={item.group.groupId}
                            item={item.group}
                            isSelected={selectedGroupIds.includes(item.group.groupId)}
                            onToggleSelect={hasPerm('MANAGE_BOOKINGS') ? handleToggleSelectGroup : undefined}
                            onDeleteGroup={hasPerm('MANAGE_BOOKINGS') ? handleDeleteGroupCheckout : undefined}
                            onOpenGroupReturn={handleOpenGroupReturn}
                            onReturnSingleBike={(b) => {
                              if (!hasPerm('GROUP_CHECKOUT_RETURN')) {
                                showError('Your account does not have permission to check in Group Check-Out bikes.');
                                return;
                              }
                              setSingleBikeForReturn(b);
                            }}
                            onOpenReceipt={(b) => {
                              setReceiptBooking(b);
                              setReceiptModalOpen(true);
                            }}
                            formatCurrency={formatCurrency}
                          />
                        );
                      }

                      const b = item.booking;
                      const statusStyle = STATUS_STYLES[b.bookingStatus] || STATUS_STYLES.PENDING;
                      const paymentStyle = b.paymentStatus === 'PAID' 
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                        : 'bg-red-50 text-red-800 border-red-200';
                      const isSelected = selectedBookingIds.includes(b.id);

                      return (
                        <tr 
                          key={b.id}
                          onClick={() => {
                            setSelectedBooking(b);
                            setDetailsModalOpen(true);
                          }}
                          className={`hover:bg-stone-50/50 cursor-pointer transition-colors group ${isSelected ? 'bg-emerald-50/30' : ''}`}
                        >
                          <td className="px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleToggleSelect(b.id)}
                              className="text-stone-400 hover:text-stone-700 cursor-pointer"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-[#174A3A]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap font-mono font-bold text-[#1A4335]">
                            {b.bookingCode}
                            <div className="text-[10px] text-stone-500 font-mono mt-0.5 uppercase tracking-wider font-semibold">
                              {getBookingDateLabel(b)}
                            </div>
                            {b.reservationPin && (
                              <div className="text-[9px] text-stone-400 font-mono flex items-center gap-0.5 mt-0.5">
                                <Key className="w-2.5 h-2.5 text-stone-400" /> PIN: {b.reservationPin}
                              </div>
                            )}
                            {b.groupCheckoutCode && (
                              <div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (b.groupCheckoutId) handleOpenGroupReturn(b.groupCheckoutId);
                                  }}
                                  className="inline-flex items-center gap-1 font-mono text-[9px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 rounded mt-0.5 cursor-pointer"
                                  title="Group ride check-out — click to view/manage"
                                >
                                  <Users className="w-2.5 h-2.5 text-indigo-600" />
                                  {b.groupCheckoutCode}
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-stone-900 group-hover:text-[#1A4335] transition-colors">{b.customerName}</span>
                              {b.isGroupBooking && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[9px] font-bold tracking-tight">
                                  <Users className="w-2.5 h-2.5 text-indigo-600" /> Group Leader
                                </span>
                              )}
                              <StudentRiskBadge 
                                isOverdue={b.bookingStatus === 'ACTIVE' && (Date.now() - (b.actualStartAt?.toDate().getTime() || b.scheduledStartAt.toDate().getTime())) > 7200000}
                                unpaidBalance={b.paymentStatus === 'PENDING' && b.bookingStatus === 'COMPLETED' ? (b.totalFare || 0) : 0}
                              />
                            </div>
                            <div className="text-[10px] text-stone-500 font-mono mt-0.5 flex flex-wrap items-center gap-1.5">
                              <a
                                href={`tel:${b.customerPhone}`}
                                onClick={(e) => e.stopPropagation()}
                                className="flex items-center gap-1 hover:text-emerald-700 hover:underline"
                                title="Call customer"
                              >
                                <PhoneCall className="w-3 h-3 text-emerald-600" /> {b.customerPhone}
                              </a>
                              {(b.registrationNumber || b.customerRegNumber) && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold">
                                  {b.registrationNumber || b.customerRegNumber}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-stone-900 group-hover:text-[#1A4335] transition-colors">{b.bikeName}</div>
                            <div className="text-[10px] text-stone-400 font-mono mt-0.5 flex items-center gap-1">
                              <BikeIcon className="w-3 h-3" /> {b.bikeCode}
                            </div>
                            {b.groupRideTitle && (
                              <div className="text-[10px] font-semibold text-indigo-700 truncate max-w-[160px] mt-0.5">
                                Ride: {b.groupRideTitle}
                              </div>
                            )}
                            {b.rentalType === 'daily' && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                Full-Day Pass
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {b.bookingStatus === 'ACTIVE' ? (
                              <>
                                <div className="text-xs text-stone-600 font-mono">
                                  Start: <span className="font-bold text-stone-900">{formatKenyaTime(b.actualStartAt?.toDate() || b.scheduledStartAt.toDate())}</span>
                                </div>
                                <LiveDurationBadge startTimestamp={b.actualStartAt || b.scheduledStartAt} />
                              </>
                            ) : b.actualReturnAt ? (
                              <>
                                <div className="text-xs text-stone-600 font-mono">
                                  Start: <span className="font-bold text-stone-900">{formatKenyaTime(b.actualStartAt?.toDate() || b.scheduledStartAt.toDate())}</span>
                                </div>
                                <div className="text-xs text-stone-600 font-mono mt-1">
                                  Ret: <span className="font-bold text-stone-900">{formatKenyaTime(b.actualReturnAt.toDate())}</span>
                                </div>
                              </>
                            ) : (
                              <div className="text-xs text-stone-600 font-mono">
                                {b.scheduledDate ? (
                                  <span className="text-indigo-700 font-semibold">{b.scheduledDate}</span>
                                ) : (
                                  <span>{formatKenyaTime(b.scheduledStartAt.toDate())}</span>
                                )}
                                {b.rentalType === 'daily' && (
                                  <div className="text-[10px] text-purple-700 font-medium">All Day</div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
                                {b.bookingStatus}
                              </span>
                              {(b.bookingStatus === 'COMPLETED' || b.paymentStatus === 'PAID') && (
                                <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border ${paymentStyle}`}>
                                  {b.paymentStatus}
                                </span>
                              )}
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
                          <td className="px-4 py-3 whitespace-nowrap">
                            {b.totalFare !== null ? (
                              <div>
                                <div className="font-mono font-bold text-stone-900">KES {b.totalFare.toLocaleString()}</div>
                                {b.loyaltyPointsEarned !== undefined && (
                                  <div className="text-[10px] font-mono text-amber-700 font-semibold">+{b.loyaltyPointsEarned} pts</div>
                                )}
                              </div>
                            ) : b.bookingStatus === 'ACTIVE' ? (
                              <LiveActiveFareCell
                                startTimestamp={b.actualStartAt || b.scheduledStartAt}
                                isDaily={b.rentalType === 'daily'}
                              />
                            ) : (
                              <div className="text-[10px] text-stone-400 italic">Ongoing</div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-right">
                            <div className="flex justify-end items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                              {/* Check-In / Start Ride for Reservations */}
                              {isReservation(b) && b.bookingStatus !== 'ACTIVE' && b.bookingStatus !== 'COMPLETED' && b.bookingStatus !== 'CANCELLED' && b.bookingStatus !== 'EXPIRED' && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenCheckInConsent(b);
                                    }}
                                    disabled={activatingReservationId === b.id}
                                    className="inline-flex items-center justify-center px-2.5 py-1.5 bg-[#174A3A] text-white rounded text-xs font-bold hover:bg-[#123B30] transition-colors shadow-xs cursor-pointer gap-1 disabled:opacity-50"
                                    title="Verify PIN & Start Ride"
                                  >
                                    {activatingReservationId === b.id ? (
                                      <RefreshCw className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Play className="w-3 h-3 fill-current" />
                                    )}
                                    <span className="hidden xl:inline">Check-In</span>
                                  </button>
                                  {b.customerPhone && (
                                    <a
                                      href={`tel:${b.customerPhone}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="p-1.5 text-stone-500 hover:text-emerald-700 hover:bg-stone-50 border border-stone-200 rounded text-xs font-semibold transition-colors cursor-pointer"
                                      title={`Call customer (${b.customerPhone})`}
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <button
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      if (confirm(`Release reservation #${b.bookingCode} for ${b.customerName}? Bike ${b.bikeCode} will immediately be freed and returned to AVAILABLE.`)) {
                                        await executeAction(b.id, 'cancel-booking', { reason: 'Admin released reservation' });
                                        showSuccess(`Reservation #${b.bookingCode} released. Bike is available.`);
                                      }
                                    }}
                                    className="p-1.5 text-stone-500 hover:text-rose-700 hover:bg-rose-50 border border-stone-200 hover:border-rose-200 rounded text-xs font-semibold transition-colors cursor-pointer"
                                    title="Release / Cancel Reservation (Free up bike)"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}

                              {/* WhatsApp Reminder on active */}
                              {b.bookingStatus === 'ACTIVE' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSendWhatsAppReminder(b);
                                  }}
                                  className="p-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-xs font-bold hover:bg-emerald-100 transition-colors cursor-pointer"
                                  title="Send WhatsApp Reminder"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {/* Add Drinks / Refreshments to Booking */}
                              {(b.bookingStatus === 'COMPLETED' || b.bookingStatus === 'ACTIVE') && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setBookingForDrink(b);
                                    setAddDrinkModalOpen(true);
                                  }}
                                  className="inline-flex items-center justify-center px-2.5 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded text-xs font-bold hover:bg-emerald-100 hover:border-emerald-300 transition-colors shadow-xs cursor-pointer gap-1"
                                  title="Add Drink / Snack to this Booking"
                                >
                                  <CupSoda className="w-3.5 h-3.5 text-emerald-700" />
                                  <span className="hidden xl:inline">+ Drink</span>
                                </button>
                              )}

                              {/* Print Receipt */}
                              {b.bookingStatus === 'COMPLETED' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setReceiptBooking(b);
                                    setReceiptModalOpen(true);
                                  }}
                                  className="p-1.5 bg-stone-100 text-stone-700 border border-stone-200 rounded text-xs font-bold hover:bg-stone-200 transition-colors cursor-pointer"
                                  title="Print Receipt"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {b.bookingStatus === 'ACTIVE' && (
                                <>
                                  {b.isSwappedBooking ? (
                                    <span
                                      className="inline-flex items-center justify-center px-2 py-1 bg-stone-100 border border-stone-200 rounded text-[10px] font-bold text-stone-400 cursor-not-allowed"
                                      title="This ride was already swapped. Second swap or cancellation is not permitted."
                                    >
                                      Swapped
                                    </span>
                                  ) : (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSwapBooking(b);
                                        setSwapModalOpen(true);
                                      }}
                                      className="inline-flex items-center justify-center px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded text-xs font-bold text-amber-800 hover:bg-amber-100 hover:border-amber-300 transition-colors shadow-xs cursor-pointer gap-1"
                                      title="Swap or Cancel Ride"
                                    >
                                      <RefreshCw className="w-3 h-3 text-amber-700" />
                                      <span>Swap</span>
                                    </button>
                                  )}
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (b.groupCheckoutId) {
                                        handleOpenGroupReturn(b.groupCheckoutId);
                                        return;
                                      }
                                      setSelectedBooking(b);
                                      setSelectedDrinks([]);
                                      setManualFareOverridden(false);
                                      setReturnTime(getKenyaTimeString());
                                      setIsPaid(false);
                                      setReturnCondition('Good condition');
                                      setReturnNotes('');
                                      setReturnModalOpen(true);
                                    }}
                                    className="inline-flex items-center justify-center px-3 py-1.5 bg-white border border-stone-200 rounded text-xs font-bold text-stone-700 hover:bg-stone-50 hover:border-stone-300 transition-colors shadow-sm cursor-pointer gap-1.5"
                                  >
                                    <RotateCcw className="w-3 h-3" /> Return
                                  </button>
                                </>
                              )}
                              {(b.bookingStatus === 'COMPLETED' || b.bookingStatus === 'PAYMENT_PENDING') && b.paymentStatus === 'PENDING' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPaymentModal(b);
                                  }}
                                  className="inline-flex items-center justify-center px-3 py-1.5 bg-emerald-600 border border-emerald-600 rounded text-xs font-bold text-white hover:bg-emerald-700 transition-colors shadow-sm cursor-pointer gap-1.5"
                                >
                                  <Banknote className="w-3 h-3" /> {isMpesaOrg ? 'Prompt M-Pesa' : 'Pay'}
                                </button>
                              )}
                              {hasPerm('MANAGE_BOOKINGS') && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setBookingToDelete(b);
                                    setDeleteModalOpen(true);
                                  }}
                                  className="inline-flex items-center justify-center p-1.5 bg-white border border-stone-200 rounded text-xs text-stone-400 hover:text-red-600 hover:border-red-200 transition-colors cursor-pointer"
                                  title="Delete booking"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              {displayItems.length > 0 && (
                <div className="bg-stone-50 border-t border-stone-200 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-600">
                  <div className="flex items-center gap-2">
                    <span>
                      Showing <strong className="text-stone-900">{displayItems.length > 0 ? (page - 1) * pageSize + 1 : 0}</strong> to <strong className="text-stone-900">{Math.min(displayItems.length, page * pageSize)}</strong> of <strong className="text-stone-900">{displayItems.length}</strong> {groupTypeFilter === 'group' ? 'group rides' : groupTypeFilter === 'single' ? 'single rides' : 'rentals'}
                    </span>
                    <select
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}
                      className="ml-2 px-2 py-1 bg-white border border-stone-300 rounded text-xs focus:ring-1 focus:ring-emerald-800"
                    >
                      <option value={10}>10 / page</option>
                      <option value={15}>15 / page</option>
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                    </select>
                    {bookings.length >= bookingLimit && (
                      <button
                        type="button"
                        onClick={() => setBookingLimit((prev) => prev + 200)}
                        className="ml-2 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded text-xs font-bold transition-colors cursor-pointer"
                      >
                        Load Older (+200)
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setPage(p => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="p-1.5 rounded border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Previous page"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>

                    <span className="px-2.5 py-1 font-mono font-bold text-stone-800">
                      Page {page} of {totalPages}
                    </span>

                    <button
                      onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      className="p-1.5 rounded border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      title="Next page"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* New Booking Drawer/Modal Overlay */}
        {formOpen && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <div className="fixed inset-0 bg-stone-900/40 backdrop-blur-sm transition-opacity" onClick={() => setFormOpen(false)}></div>
            <div className={`relative w-full ${isGroupCheckoutOrg && bookingMode === 'group' ? 'max-w-2xl' : 'max-w-md'} bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300`}>
              <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-stone-50/50">
                <div>
                  <h2 className="text-lg font-bold text-stone-900 font-heading">
                    {bookingMode === 'group' ? 'Group Check-Out' : 'New Booking'}
                  </h2>
                  <p className="text-xs text-stone-500">
                    {bookingMode === 'group'
                      ? 'Dispatch multiple bikes under one group leader'
                      : 'Record a new bike rental'}
                  </p>
                </div>
                <button onClick={() => setFormOpen(false)} className="p-2 rounded-full text-stone-400 hover:bg-white hover:text-stone-600 shadow-sm transition-all bg-stone-100 border border-stone-200 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mode Toggle if Group Checkout is enabled for this business */}
              {isGroupCheckoutOrg && canDispatchGroupCheckouts && (
                <div className="px-6 py-2.5 bg-stone-50/70 border-b border-stone-200 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBookingMode('single')}
                    className={`flex-1 py-1.5 px-3 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                      bookingMode === 'single'
                        ? 'bg-white text-stone-900 border-stone-300 shadow-xs'
                        : 'text-stone-500 border-transparent hover:text-stone-800'
                    }`}
                  >
                    Single Rider
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingMode('group')}
                    className={`flex-1 py-1.5 px-3 text-xs font-bold rounded-lg border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      bookingMode === 'group'
                        ? 'bg-[#174A3A] text-white border-[#174A3A] shadow-xs'
                        : 'text-stone-500 border-transparent hover:text-stone-800'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    Group Ride
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-6 sidebar-scrollbar">
                {bookingMode === 'group' && canDispatchGroupCheckouts ? (
                  <GroupCheckoutForm
                    businessId={businessId!}
                    bikes={bikes}
                    config={groupCheckoutConfig}
                    onSuccess={() => {
                      setFormOpen(false);
                      showSuccess('Group check-out created successfully.');
                    }}
                    onCancel={() => setFormOpen(false)}
                  />
                ) : (
                  <>
                    {error && (
                      <div className="mb-6 p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        <p className="text-xs text-red-800">{error}</p>
                      </div>
                    )}

                    <form id="booking-form" onSubmit={handleCreateBooking} className="space-y-6">
                  {/* Customer Search / Details */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                      <h3 className="text-xs font-bold text-stone-400 uppercase tracking-wider">Customer Details</h3>
                      {searchingCustomer && (
                        <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 animate-pulse">
                          <RefreshCw className="w-3 h-3 animate-spin" /> Auto-filling rider details...
                        </span>
                      )}
                    </div>

                    {/* Auto-Filled Customer Badge */}
                    {selectedCustomerData && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex items-center justify-between">
                        <div>
                          <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span>{selectedCustomerData.name}</span>
                            {selectedCustomerData.registrationNumber && (
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-100/90 text-emerald-900 font-bold">
                                {selectedCustomerData.registrationNumber}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-emerald-800 font-mono mt-0.5">
                            {selectedCustomerData.phone} • <strong className="text-amber-800">{selectedCustomerData.loyaltyPoints || 0} pts</strong> ({selectedCustomerData.membershipTier || 'Bronze'}) • {selectedCustomerData.totalRentals || 0} past rides
                          </p>
                        </div>
                        <span className="text-[10px] font-bold text-emerald-700 bg-white/80 border border-emerald-200 px-2 py-0.5 rounded-md shrink-0">
                          Auto-Filled
                        </span>
                      </div>
                    )}
                    
                    <div>
                      <label className="block text-xs font-semibold text-stone-600 mb-1">Phone Number *</label>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => handlePhoneChange(e.target.value)}
                        onBlur={handlePhoneBlur}
                        className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] font-mono transition-all"
                        placeholder="e.g. 0712345678 or +254..."
                      />
                      <p className="text-[10px] text-stone-400 mt-1">Accepts Kenyan mobile formats (07..., 01..., +254...)</p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-600 mb-1">Customer Name *</label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all"
                        placeholder="Brian Kamau"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-600 mb-1">University Registration Number *</label>
                      <input
                        type="text"
                        required
                        value={registrationNumber}
                        onChange={(e) => setRegistrationNumber(e.target.value)}
                        className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] font-mono uppercase transition-all"
                        placeholder="e.g. SC211-0042/2022"
                      />
                      <p className="text-[10px] text-stone-400 mt-1">Student / University Registration Identification Number</p>
                    </div>
                  </div>

                  {/* Rental Details */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold text-stone-400 uppercase tracking-wider border-b border-stone-100 pb-2 mt-4">Rental Details</h3>
                    
                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="block text-xs font-semibold text-stone-600">Select Bicycle *</label>
                        <button
                          type="button"
                          onClick={selectLeastRentedBike}
                          className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer flex items-center gap-1"
                          title="Selects the available bike with fewest rentals to balance fleet wear"
                        >
                          <Zap className="w-3 h-3 text-emerald-700 inline" /> Auto-Pick Least Rented
                        </button>
                      </div>
                      <select
                        required
                        value={selectedBikeId}
                        onChange={(e) => setSelectedBikeId(e.target.value)}
                        className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] font-mono transition-all"
                      >
                        <option value="">-- Choose Available Bike --</option>
                        {bikes.map((bike) => (
                          <option key={bike.id} value={bike.id}>
                            {bike.bikeCode} - {bike.name} ({bike.totalRentals || 0} rides)
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Rental Plan Option */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-600 mb-1.5">Rental Pricing Plan *</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setRentalType('hourly')}
                          className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all ${
                            rentalType === 'hourly'
                              ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                              : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-600'
                          }`}
                        >
                          <div className="text-xs font-bold text-stone-900">Per Minute / Hourly</div>
                          <div className="text-[10px] text-stone-500 mt-0.5">KES 1/min • KES 50 1hr flat</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRentalType('daily')}
                          className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all ${
                            rentalType === 'daily'
                              ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                              : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-600'
                          }`}
                        >
                          <div className="text-xs font-bold text-stone-900">Daily Flat Rental</div>
                          <div className="text-[10px] text-emerald-800 font-semibold mt-0.5">KES 300 flat rate</div>
                        </button>
                      </div>
                      <p className="text-[10px] text-stone-400 mt-1">
                        {rentalType === 'daily' 
                          ? '✨ Daily rate is KES 300 flat regardless of return time or extension.'
                          : '⏱️ KES 1/min up to 59m, KES 50 flat at 1 hr, then +KES 1/min overtime.'}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-600 mb-1.5">Start Time *</label>
                      <TimeSelector kind="start" value={startTime} onChange={setStartTime} />
                      <p className="text-[10px] text-stone-500 mt-1">Date is automatically set to today ({format(new Date(), 'dd MMM yyyy')}).</p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-600 mb-1">Notes (Optional)</label>
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        rows={3}
                        className="block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all"
                        placeholder="Any specific requests or remarks..."
                      ></textarea>
                    </div>
                  </div>
                </form>
              </>
            )}
              </div>
              
              {/* Footer Actions */}
              {bookingMode === 'single' && (
                <div className="p-6 border-t border-stone-100 bg-stone-50/50">
                  <button
                    type="submit"
                    form="booking-form"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center px-4 py-3 border border-transparent rounded-lg shadow-sm text-sm font-bold text-white bg-[#174A3A] hover:bg-[#123B30] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#174A3A] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                  >
                    {submitting ? 'Starting Rental...' : 'Start Rental'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Return Bike Modal */}
        {returnModalOpen && selectedBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm" onClick={() => { if (!submitting) { setReturnModalOpen(false); setSelectedDrinks([]); } }}></div>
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

                  // Keep customFare in sync if user hasn't typed a custom override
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
                    min={getSameDayMinTime(selectedBooking.actualStartAt?.toDate?.() ?? selectedBooking.scheduledStartAt?.toDate?.())}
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
                  <p className="text-[10px] text-stone-400 mt-1">Added to final fare if repair or late penalty is charged.</p>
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
                      booking={bookings.find((b) => b.id === selectedBooking.id) || selectedBooking}
                      totalFare={currentReturnFare}
                      availablePoints={returnAvailablePoints}
                      loyaltyCalc={returnRedemptionCalc}
                      redeemLoyalty={isPayingWithReturnPoints}
                      onToggleRedeemLoyalty={(val) => {
                        setReturnRedeemPoints(val);
                        setReturnPaymentMethod(val && returnRedemptionCalc.isFullyCovered ? 'loyalty_points' : 'mpesa');
                      }}
                      isSubmittingExternal={submitting}
                      onEnsureBikeReturned={async () => {
                        const mpesaReturnTimeError = validateTimeValue(returnTime, {
                          min: getSameDayMinTime(selectedBooking.actualStartAt?.toDate?.() ?? selectedBooking.scheduledStartAt?.toDate?.()),
                        });
                        if (mpesaReturnTimeError) {
                          return { ok: false, error: mpesaReturnTimeError };
                        }
                        setSubmitting(true);
                        const today = getKenyaDateString();
                        const actualReturnAt = toKenyaISOString(today, returnTime);
                        const ok = await executeAction(selectedBooking.id, 'return-bike', {
                          returnCondition,
                          returnNotes,
                          actualReturnAt,
                          paid: false,
                          damageFee: Number(additionalFee) || 0,
                          customFare: customFare ? Number(customFare) : undefined,
                          finalFare: customFare ? Number(customFare) : undefined,
                          selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
                        });
                        setSubmitting(false);
                        return { ok, error: ok ? undefined : 'Could not record bicycle return.' };
                      }}
                      onCompleteWithLoyaltyOnly={async () => {
                        setSubmitting(true);
                        const today = getKenyaDateString();
                        const actualReturnAt = toKenyaISOString(today, returnTime);
                        const liveB = bookings.find((b) => b.id === selectedBooking.id) || selectedBooking;
                        let ok = false;
                        if (liveB.bookingStatus === 'PAYMENT_PENDING' || liveB.bookingStatus === 'COMPLETED') {
                          ok = await executeAction(selectedBooking.id, 'confirm-payment', {
                            paymentMethod: 'loyalty_points',
                            amountReceived: 0,
                            redeemLoyalty: true,
                            pointsToRedeem: returnRedemptionCalc.pointsToRedeem,
                            loyaltyDiscountAmount: returnRedemptionCalc.discountToApply,
                          });
                        } else {
                          ok = await executeAction(selectedBooking.id, 'return-bike', {
                            returnCondition,
                            returnNotes,
                            actualReturnAt,
                            paid: true,
                            paymentMethod: 'loyalty_points',
                            redeemLoyalty: true,
                            pointsToRedeem: returnRedemptionCalc.pointsToRedeem,
                            loyaltyDiscountAmount: returnRedemptionCalc.discountToApply,
                            damageFee: Number(additionalFee) || 0,
                            customFare: customFare ? Number(customFare) : undefined,
                            finalFare: customFare ? Number(customFare) : undefined,
                            selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
                          });
                        }
                        setSubmitting(false);
                        if (!ok) return;
                        setReturnModalOpen(false);
                        setSelectedBooking(null);
                        setAdditionalFee('0');
                        setCustomFare('');
                        setSelectedDrinks([]);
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
                          setAdditionalFee('0');
                          setCustomFare('');
                          setSelectedDrinks([]);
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

                    {(bookings.find((b) => b.id === selectedBooking.id)?.bookingStatus || selectedBooking.bookingStatus) === 'ACTIVE' && (
                      <div className="text-center pt-1">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={async () => {
                            setSubmitting(true);
                            const today = getKenyaDateString();
                            const actualReturnAt = toKenyaISOString(today, returnTime);
                            const ok = await executeAction(selectedBooking.id, 'return-bike', {
                              returnCondition,
                              returnNotes,
                              actualReturnAt,
                              paid: false,
                              damageFee: Number(additionalFee) || 0,
                              customFare: customFare ? Number(customFare) : undefined,
                              finalFare: customFare ? Number(customFare) : undefined,
                              selectedDrinks: selectedDrinks.length > 0 ? selectedDrinks : undefined,
                            });
                            setSubmitting(false);
                            if (!ok) return;
                            setReturnModalOpen(false);
                            setSelectedBooking(null);
                            setAdditionalFee('0');
                            setCustomFare('');
                            setSelectedDrinks([]);
                            setManualFareOverridden(false);
                            showSuccess('Bike returned as Payment Pending. You can send the M-Pesa prompt anytime from the list.');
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
                      <p className="text-[10px] text-emerald-700">Check this if the customer is paying right now. You can also confirm payment later from the Bookings list.</p>
                    </div>
                  </label>

                  {isPaid && (
                    <div className="p-3.5 bg-stone-50 rounded-xl border border-stone-200 space-y-3">
                      {/* Customer PedalPoints Balance Info */}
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
                                (Covers KES {returnRedemptionCalc.discountToApply})
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-stone-500">
                          <span>Rule: {returnRedemptionCalc.ruleSummary}</span>
                          {canRedeemReturn && (
                            <span className="font-semibold text-emerald-700">{returnRedemptionCalc.rewardLabel}</span>
                          )}
                        </div>

                        {!canRedeemReturn && (
                          <p className="text-[10px] text-stone-400">
                            {returnAvailablePoints > 0
                              ? `Minimum ${minReturnPointsRequired} pts needed to redeem (${Math.max(0, minReturnPointsRequired - returnAvailablePoints)} more needed).`
                              : 'Customer has no loyalty points yet.'}
                          </p>
                        )}
                      </div>

                      {/* Payment Method Selector: Cash | M-Pesa | Loyalty Points */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-stone-700">Choose Payment Method:</span>
                          <span className="font-bold text-stone-900 font-mono">
                            Total Fare: KES {currentReturnFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setReturnPaymentMethod('cash');
                              setReturnRedeemPoints(false);
                            }}
                            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                              returnPaymentMethod === 'cash'
                                ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                            }`}
                          >
                            <span>💵 Cash</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setReturnPaymentMethod('mpesa');
                              setReturnRedeemPoints(false);
                            }}
                            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                              returnPaymentMethod === 'mpesa'
                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                            }`}
                          >
                            <span>📱 M-Pesa</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setReturnPaymentMethod('loyalty_points');
                              if (canRedeemReturn) setReturnRedeemPoints(true);
                            }}
                            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                              returnPaymentMethod === 'loyalty_points'
                                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                : canRedeemReturn
                                ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100/70'
                                : 'bg-stone-50 text-stone-400 border-stone-200 cursor-not-allowed opacity-60'
                            }`}
                          >
                            <span>🎁 Points</span>
                          </button>
                        </div>

                        {/* If Cash or M-Pesa selected, optional checkbox to also apply loyalty discount */}
                        {returnPaymentMethod !== 'loyalty_points' && canRedeemReturn && (
                          <div className="pt-1">
                            <label className="flex items-center gap-2 p-2.5 bg-amber-50/60 border border-amber-200 rounded-lg cursor-pointer hover:bg-amber-50 transition-colors">
                              <input
                                type="checkbox"
                                checked={returnRedeemPoints}
                                onChange={(e) => setReturnRedeemPoints(e.target.checked)}
                                className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                              />
                              <div className="flex-1 text-xs">
                                <span className="font-bold text-amber-900">
                                  Also apply loyalty discount: Redeem {returnRedemptionCalc.pointsToRedeem} pts ({returnRedemptionCalc.rewardLabel} · Save KES {returnRedemptionCalc.discountToApply})
                                </span>
                                {returnRedeemPoints && (
                                  <p className="text-[10px] text-amber-800 font-mono mt-0.5">
                                    Remaining {returnPaymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash'} due: <strong>KES {returnCashRemaining.toLocaleString()}</strong>
                                  </p>
                                )}
                              </div>
                            </label>
                          </div>
                        )}

                        {/* If Loyalty Points selected */}
                        {returnPaymentMethod === 'loyalty_points' && (
                          <div className="space-y-2.5 pt-1">
                            {!canRedeemReturn ? (
                              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                                <p className="font-bold flex items-center gap-1.5">
                                  ⚠️ Insufficient Points to Redeem
                                </p>
                                <p className="text-[11px] text-amber-800">
                                  Customer has <strong>{returnAvailablePoints} pts</strong> ({minReturnPointsRequired} pts required for {returnRedemptionCalc.ruleSummary}). Please select <strong>Cash</strong> or <strong>M-Pesa</strong> above.
                                </p>
                              </div>
                            ) : isReturn100PercentPoints ? (
                              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900 font-bold text-center text-xs space-y-0.5">
                                <p>✨ 100% Covered by {returnPointsToUse} PedalPoints ({returnRedemptionCalc.rewardLabel})</p>
                                <p className="text-[10px] font-normal text-emerald-700">KES 0 Cash/M-Pesa Due from customer</p>
                              </div>
                            ) : (
                              <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2.5 text-xs">
                                <div className="flex items-center justify-between text-amber-950 font-bold">
                                  <span>🎁 Redeeming {returnPointsToUse} pts ({returnRedemptionCalc.rewardLabel}):</span>
                                  <span>- KES {returnDiscountToApply.toLocaleString()}</span>
                                </div>
                                <div className="flex items-center justify-between border-t border-amber-200/80 pt-2 text-stone-900 font-bold">
                                  <span>Remaining Balance Due:</span>
                                  <span className="font-mono text-sm">KES {returnCashRemaining.toLocaleString()}</span>
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-stone-700 mb-1.5">
                                    How will the customer pay the remaining KES {returnCashRemaining.toLocaleString()}?
                                  </label>
                                  <div className="grid grid-cols-2 gap-2">
                                    {(['cash', 'mpesa'] as const).map((m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => setReturnRemainderMethod(m)}
                                        className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                                          returnRemainderMethod === m
                                            ? m === 'mpesa'
                                              ? 'bg-emerald-700 text-white border-emerald-700'
                                              : 'bg-stone-900 text-white border-stone-900'
                                            : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                                        }`}
                                      >
                                        {m === 'cash' ? '💵 Cash' : '📱 M-Pesa'}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* M-Pesa Reference Code Input */}
                        {(returnPaymentMethod === 'mpesa' || (returnPaymentMethod === 'loyalty_points' && canRedeemReturn && !isReturn100PercentPoints && returnRemainderMethod === 'mpesa')) && (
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
                    onClick={submitReturn}
                    disabled={submitting || (isPaid && returnPaymentMethod === 'loyalty_points' && !canRedeemReturn)}
                    className="flex-1 px-4 py-2.5 bg-[#174A3A] text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-[#123B30] transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    {submitting ? (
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

        {/* Booking Details Modal */}
        {detailsModalOpen && selectedBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm" onClick={() => setDetailsModalOpen(false)}></div>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] sm:max-h-[85vh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-stone-900 font-heading">Booking Details</h3>
                  <p className="text-xs text-stone-500 font-mono mt-0.5">{selectedBooking.bookingCode}</p>
                </div>
                <button
                  onClick={() => setDetailsModalOpen(false)}
                  className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-y-auto flex-1 custom-scrollbar">
                {/* Customer & Bike Info Grid */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <h4 className="text-[10px] uppercase font-semibold text-stone-400 tracking-wider mb-2">Customer</h4>
                    <p className="text-sm font-bold text-stone-900">{selectedBooking.customerName}</p>
                    <p className="text-xs text-stone-500 font-mono mt-0.5">{selectedBooking.customerPhone}</p>
                    {(selectedBooking.registrationNumber || selectedBooking.customerRegNumber) && (
                      <p className="text-xs text-indigo-700 font-mono font-semibold mt-1">
                        Reg: {selectedBooking.registrationNumber || selectedBooking.customerRegNumber}
                      </p>
                    )}
                  </div>
                  <div>
                    <h4 className="text-[10px] uppercase font-semibold text-stone-400 tracking-wider mb-2">Bicycle</h4>
                    <p className="text-sm font-bold text-stone-900 font-mono">{selectedBooking.bikeCode}</p>
                    <p className="text-xs text-stone-500 truncate mt-0.5">{selectedBooking.bikeName}</p>
                  </div>
                </div>

                {/* Timeline & Schedule */}
                <div className="bg-stone-50 p-4 rounded-xl border border-stone-200/60">
                  <h4 className="text-[10px] uppercase font-semibold text-stone-400 tracking-wider mb-3">Timeline & Schedule</h4>
                  <div className="space-y-2">
                    {selectedBooking.scheduledDate && (
                      <div className="flex justify-between text-sm">
                        <span className="text-stone-600">Scheduled Date:</span>
                        <span className="font-bold text-indigo-800">
                          {new Date(selectedBooking.scheduledDate + 'T00:00:00+03:00').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'short' })} ({selectedBooking.scheduledDate})
                        </span>
                      </div>
                    )}
                    {selectedBooking.groupRideTitle && (
                      <div className="flex justify-between text-sm">
                        <span className="text-stone-600">Group Ride:</span>
                        <span className="font-bold text-indigo-700">{selectedBooking.groupRideTitle}</span>
                      </div>
                    )}
                    {selectedBooking.rentalType === 'daily' && (
                      <div className="flex justify-between text-sm">
                        <span className="text-stone-600">Pass Type:</span>
                        <span className="font-bold text-purple-700">Full-Day Pass</span>
                      </div>
                    )}
                    {selectedBooking.reservationPin && (
                      <div className="flex justify-between text-sm">
                        <span className="text-stone-600">Reservation PIN:</span>
                        <span className="font-mono font-bold text-stone-900 bg-stone-100 px-2 py-0.5 rounded">
                          {selectedBooking.reservationPin}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm">
                      <span className="text-stone-600">Start Time:</span>
                      <span className="font-bold text-stone-900">{format(selectedBooking.actualStartAt?.toDate() || selectedBooking.scheduledStartAt.toDate(), 'dd MMM yyyy, hh:mm a')}</span>
                    </div>
                    {selectedBooking.actualReturnAt && (
                      <div className="flex justify-between text-sm">
                        <span className="text-stone-600">Return Time:</span>
                        <span className="font-bold text-stone-900">{format(selectedBooking.actualReturnAt.toDate(), 'dd MMM yyyy, hh:mm a')}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Billing */}
                {selectedBooking.totalFare !== null && selectedBooking.actualReturnAt && (
                  <div className="bg-stone-50 p-4 rounded-xl border border-stone-200/60">
                    <h4 className="text-[10px] uppercase font-semibold text-stone-400 tracking-wider mb-3">Billing Calculation</h4>
                    <div className="space-y-2 text-sm text-stone-600">
                      <div className="flex justify-between">
                        <span>Duration:</span>
                        <span className="font-mono">{Math.round(selectedBooking.durationMinutes || 0)} minutes</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Rate:</span>
                        <span className="font-mono">KES {((selectedBooking.hourlyRate || 60) / 60).toFixed(4)}/min</span>
                      </div>
                      {selectedBooking.baseRentalFare !== undefined && selectedBooking.baseRentalFare !== null && (
                        <div className="flex justify-between">
                          <span>Bike Rental Base:</span>
                          <span className="font-mono">KES {selectedBooking.baseRentalFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      )}
                      {selectedBooking.drinksTotal !== undefined && selectedBooking.drinksTotal !== null && (
                        <div className="flex justify-between text-emerald-800 font-semibold">
                          <span>Refreshments:</span>
                          <span className="font-mono">+ KES {selectedBooking.drinksTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      )}
                      {Boolean(selectedBooking.additionalFee) && (
                        <div className="flex justify-between text-amber-800 font-semibold">
                          <span>Extra / Damage:</span>
                          <span className="font-mono">+ KES {(selectedBooking.additionalFee || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-stone-200 pt-2 mt-2 font-bold text-lg text-[#1A4335]">
                        <span>Total Fare:</span>
                        <span className="font-mono">KES {selectedBooking.totalFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                      {/* Payment Status */}
                      <div className={`flex justify-between text-sm pt-1 ${selectedBooking.paymentStatus === 'PAID' ? 'text-emerald-700' : 'text-red-700'}`}>
                        <span className="font-semibold">Amount Paid:</span>
                        <span className="font-mono font-bold">
                          {selectedBooking.paymentStatus === 'PAID'
                            ? `KES ${(selectedBooking.amountPaid ?? selectedBooking.totalFare).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : 'KES 0.00 — Unpaid'}
                        </span>
                      </div>
                      <BookingReceiptBadge
                        booking={selectedBooking}
                        businessId={businessId}
                        variant="row"
                        allowAttach={hasPerm('RECORD_PAYMENT')}
                        onAttached={(receipt) => {
                          applyOptimisticBookingPatch(selectedBooking.id, {
                            mpesaReceiptNumber: receipt,
                            mpesaReceiptPending: false,
                            paymentReference: receipt,
                            transactionCode: receipt,
                          });
                          setSelectedBooking((prev) =>
                            prev?.id === selectedBooking.id
                              ? {
                                  ...prev,
                                  mpesaReceiptNumber: receipt,
                                  mpesaReceiptPending: false,
                                  paymentReference: receipt,
                                  transactionCode: receipt,
                                }
                              : prev
                          );
                        }}
                      />
                      {selectedBooking.paymentStatus !== 'PAID' && (
                        <div className="flex justify-between text-sm text-red-600">
                          <span>Outstanding Balance:</span>
                          <span className="font-mono font-bold">KES {selectedBooking.totalFare.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Attached Drinks / Refreshments */}
                {selectedBooking.attachedDrinks && selectedBooking.attachedDrinks.length > 0 && (
                  <div className="bg-stone-50 p-4 rounded-xl border border-stone-200/60">
                    <h4 className="text-[10px] uppercase font-semibold text-stone-400 tracking-wider mb-2.5 flex items-center gap-1.5">
                      <CupSoda className="w-3.5 h-3.5 text-emerald-700" /> Post-Ride Refreshments
                    </h4>
                    <div className="space-y-1.5 text-xs text-stone-600">
                      {selectedBooking.attachedDrinks.map((drink, idx) => (
                        <div key={idx} className="flex justify-between items-center py-0.5">
                          <span>{drink.name} × {drink.quantity}</span>
                          <span className="font-mono font-semibold text-stone-800">
                            KES {drink.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-stone-900 border-t border-stone-200 pt-1.5 mt-1.5">
                        <span>Refreshments Subtotal:</span>
                        <span className="font-mono text-emerald-800">
                          KES {(selectedBooking.drinksTotal || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                
                {selectedBooking.notes && (
                  <div>
                    <h4 className="text-[10px] uppercase font-semibold text-stone-400 tracking-wider mb-2">Notes</h4>
                    <p className="text-sm text-stone-700 bg-stone-50 p-3 rounded-lg border border-stone-100 italic">
                      "{selectedBooking.notes}"
                    </p>
                  </div>
                )}
              </div>
              
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-stone-50 border-t border-stone-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  {hasPerm('MANAGE_BOOKINGS') && (
                    <button
                      type="button"
                      onClick={() => {
                        setBookingToDelete(selectedBooking);
                        setDeleteModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 border border-red-200 text-red-600 rounded-lg text-xs font-bold hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Booking
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptBooking(selectedBooking);
                      setReceiptModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 border border-stone-300 bg-white text-stone-700 rounded-lg text-xs font-bold hover:bg-stone-50 transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Receipt
                  </button>
                  {(selectedBooking.bookingStatus === 'COMPLETED' || selectedBooking.bookingStatus === 'PAYMENT_PENDING') && selectedBooking.paymentStatus === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => openPaymentModal(selectedBooking)}
                      className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      {isMpesaOrg ? 'Prompt M-Pesa Payment' : 'Confirm Payment (Paid)'}
                    </button>
                  )}
                  {selectedBooking.bookingStatus === 'ACTIVE' && (
                    selectedBooking.isSwappedBooking ? (
                      <span
                        className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-200 bg-stone-100 text-stone-400 rounded-lg text-xs font-bold cursor-not-allowed"
                        title="This ride was already swapped. Second swap or cancellation is not permitted."
                      >
                        Swapped Ride
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSwapBooking(selectedBooking);
                          setDetailsModalOpen(false);
                          setSwapModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 border border-amber-300 bg-amber-50 text-amber-800 rounded-lg text-xs font-bold hover:bg-amber-100 transition-colors cursor-pointer shadow-xs"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-amber-700" />
                        Swap / Cancel Ride
                      </button>
                    )
                  )}
                  {isReservation(selectedBooking) && selectedBooking.bookingStatus !== 'ACTIVE' && selectedBooking.bookingStatus !== 'COMPLETED' && selectedBooking.bookingStatus !== 'CANCELLED' && selectedBooking.bookingStatus !== 'EXPIRED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedBooking;
                          setDetailsModalOpen(false);
                          handleOpenCheckInConsent(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Check-In & Start Ride
                      </button>
                      {selectedBooking.customerPhone && (
                        <a
                          href={`tel:${selectedBooking.customerPhone}`}
                          className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 border border-stone-200 text-stone-700 hover:bg-stone-50 rounded-lg text-xs font-bold transition-colors"
                          title="Only rider can cancel from device. Call customer to request cancellation."
                        >
                          <Phone className="w-3.5 h-3.5 text-stone-500" />
                          Contact Rider to Cancel
                        </a>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setBookingForDrink(selectedBooking);
                      setAddDrinkModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 border border-emerald-300 bg-emerald-50 text-emerald-800 rounded-lg text-xs font-bold hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    <CupSoda className="w-3.5 h-3.5 text-emerald-700" />
                    + Add Refreshment
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsModalOpen(false)}
                  className="px-5 sm:px-6 py-2 bg-white border border-stone-200 rounded-lg text-xs sm:text-sm font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Booking Confirmation Modal */}
        {deleteModalOpen && bookingToDelete && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center animate-in zoom-in-95 duration-150">
              <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-3">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-stone-900 mb-1">Delete Booking #{bookingToDelete.bookingCode}?</h3>
              <p className="text-xs text-stone-500 mb-5">
                Are you sure you want to permanently delete rental record <strong className="text-stone-800">#{bookingToDelete.bookingCode}</strong> ({bookingToDelete.customerName} - {bookingToDelete.bikeName})? If active, the bike will be freed. This action cannot be undone.
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(false)}
                  disabled={deleting}
                  className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteBooking}
                  disabled={deleting}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition-colors shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {deleting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Deleting...
                    </>
                  ) : (
                    'Confirm Delete'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Customer Consent & PIN Check-In Modal */}
        {consentReservation && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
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

              {/* Expiration Alert */}
              {((consentReservation.rentalType === 'daily' && getBookingDateStr(consentReservation) < todayDateStr) ||
                (consentReservation.rentalType !== 'daily' && consentReservation.reservationExpiresAt && consentReservation.reservationExpiresAt.toMillis() <= Date.now())) && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>This reservation window has elapsed. Ride activation is disabled.</span>
                </div>
              )}

              {/* PIN Entry */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-800 flex items-center justify-between">
                  <span>Rider Station Pass PIN</span>
                  {consentReservation.reservationPin && (
                    <span className="text-[10px] text-emerald-700 font-mono font-semibold">PIN Protection Active</span>
                  )}
                </label>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="e.g. 123456"
                  value={consentPin}
                  onChange={(e) => {
                    setConsentPin(e.target.value.replace(/\D/g, ''));
                    setConsentError(null);
                  }}
                  className="w-full text-center tracking-widest text-lg font-mono font-bold py-2 bg-stone-50 border border-stone-200 rounded-xl focus:ring-2 focus:ring-[#174A3A] focus:outline-none"
                />
                <p className="text-[11px] text-stone-500">
                  Ask the customer for the PIN shown on their phone reservation screen.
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
              <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm(`Release reservation #${consentReservation.bookingCode} for ${consentReservation.customerName}? Bike ${consentReservation.bikeCode} will immediately be freed and set to AVAILABLE.`)) {
                      await executeAction(consentReservation.id, 'cancel-booking', { reason: 'Admin released reservation from check-in modal' });
                      showSuccess(`Reservation #${consentReservation.bookingCode} released. Bike is available.`);
                      setConsentReservation(null);
                    }
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer"
                >
                  Release Reservation
                </button>
                <div className="flex items-center gap-2">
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
                  disabled={
                    activatingReservationId === consentReservation.id ||
                    (consentReservation.rentalType === 'daily'
                      ? getBookingDateStr(consentReservation) < todayDateStr
                      : Boolean(consentReservation.reservationExpiresAt && consentReservation.reservationExpiresAt.toMillis() <= Date.now())) ||
                    (consentReservation.reservationPin ? !consentPin.trim() : !consentConfirmed)
                  }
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
        </div>
      )}

        {/* Loyalty-Aware Payment Confirmation Modal */}
        {paymentModalOpen && paymentBooking && (() => {
          const totalFare = Number(paymentBooking.totalFare || paymentBooking.amountExpected || 0);
          const extrasTotal = Number((paymentBooking as any).damageFee || 0) + Number((paymentBooking as any).drinksTotal || 0);
          const baseRentalFare = Math.max(0, totalFare - extrasTotal);

          const redemptionCalc = calculateLoyaltyRedemption({
            availablePoints: paymentCustomerPoints,
            totalFare,
            baseRentalFare,
            durationMinutes: Number(paymentBooking.durationMinutes || 0),
            rentalType: paymentBooking.rentalType,
            hourlyRate: Number(paymentBooking.hourlyRate || 50),
            rewards: loyaltyRewards,
          });

          const canRedeem = redemptionCalc.canRedeem;
          const minPointsRequired = redemptionCalc.minPointsRequired;
          const isPayingWithPoints = paymentMethod === 'loyalty_points' || paymentRedeemToggle;
          const discountToApply = isPayingWithPoints ? redemptionCalc.discountToApply : 0;
          const pointsToUse = isPayingWithPoints ? redemptionCalc.pointsToRedeem : 0;
          const cashRemaining = isPayingWithPoints ? redemptionCalc.cashRemaining : totalFare;
          const is100PercentPoints = isPayingWithPoints && redemptionCalc.isFullyCovered;

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-3 sm:p-4">
              <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl max-w-md w-full max-h-[92dvh] overflow-y-auto">
                {/* Clean Minimalist Header */}
                <div className="px-4 sm:px-5 py-3.5 border-b border-stone-100 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-stone-900 truncate">
                      {isMpesaOrg ? 'M-Pesa Checkout' : 'Confirm Payment'}
                    </h3>
                    <p className="text-xs text-stone-500 font-mono truncate mt-0.5">
                      {paymentBooking.customerName} · {paymentBooking.bookingCode}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                      Amount Due
                    </div>
                    <div className="text-base sm:text-lg font-bold text-stone-900 font-mono leading-tight">
                      KES {totalFare.toLocaleString()}
                    </div>
                  </div>
                </div>

                {isMpesaOrg ? (
                  <div className="p-4 sm:p-5">
                    <MpesaPromptCheckoutPanel
                      mode="payment"
                      businessSlug={businessSlugForMpesa}
                      booking={bookings.find((b) => b.id === paymentBooking.id) || paymentBooking}
                      totalFare={totalFare}
                      availablePoints={paymentCustomerPoints}
                      loyaltyCalc={redemptionCalc}
                      redeemLoyalty={isPayingWithPoints}
                      onToggleRedeemLoyalty={(val) => {
                        setPaymentRedeemToggle(val);
                        setPaymentMethod(val && redemptionCalc.isFullyCovered ? 'loyalty_points' : 'mpesa');
                      }}
                      isSubmittingExternal={paymentProcessing}
                      onCompleteWithLoyaltyOnly={processPaymentWithLoyalty}
                      onPaymentConfirmed={({ mpesaReceiptNumber, amountPaid }) => {
                        showSuccess(
                          mpesaReceiptNumber
                            ? `M-Pesa payment confirmed (Ref: ${mpesaReceiptNumber})!`
                            : 'M-Pesa payment confirmed!'
                        );
                        setSelectedBooking((prev) =>
                          prev?.id === paymentBooking.id
                            ? {
                                ...prev,
                                paymentStatus: 'PAID' as any,
                                bookingStatus: 'COMPLETED' as any,
                                amountPaid: amountPaid || totalFare,
                                paymentMethod: 'mpesa' as any,
                                mpesaReceiptNumber: mpesaReceiptNumber || prev.mpesaReceiptNumber,
                                mpesaReceiptPending: !mpesaReceiptNumber && !prev.mpesaReceiptNumber,
                                transactionCode: mpesaReceiptNumber || prev.transactionCode,
                                paymentReference: mpesaReceiptNumber || prev.paymentReference,
                              }
                            : prev
                        );
                        if (!mpesaReceiptNumber) return;
                        setTimeout(() => {
                          setPaymentModalOpen(false);
                          setPaymentBooking(null);
                        }, 2400);
                      }}
                      onCancel={() => {
                        setPaymentModalOpen(false);
                        setPaymentBooking(null);
                      }}
                    />
                  </div>
                ) : (
                <>
                <div className="px-6 py-5 space-y-4">
                  {/* Fare Summary */}
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-stone-600">Total Fare</span>
                    <span className="text-lg font-bold text-stone-900 font-mono">
                      KES {totalFare.toLocaleString()}
                    </span>
                  </div>

                  {/* Loyalty Points Balance & Rule Section */}
                  <div className="bg-stone-50 rounded-xl p-3.5 border border-stone-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        Customer PedalPoints Balance
                      </span>
                      {paymentLoadingPoints ? (
                        <span className="text-xs text-stone-400 animate-pulse">Checking…</span>
                      ) : (
                        <span className="text-sm font-bold font-mono text-stone-800">
                          {paymentCustomerPoints} pts
                          {canRedeem && (
                            <span className="text-[11px] text-emerald-700 font-normal ml-1">
                              (Covers KES {redemptionCalc.discountToApply})
                            </span>
                          )}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-stone-500">
                      <span>Rule: {redemptionCalc.ruleSummary}</span>
                      {canRedeem && (
                        <span className="font-semibold text-emerald-700">{redemptionCalc.rewardLabel}</span>
                      )}
                    </div>

                    {!canRedeem && !paymentLoadingPoints && (
                      <p className="text-[10px] text-stone-400">
                        {paymentCustomerPoints > 0
                          ? `Minimum ${minPointsRequired} pts required for redemption (${Math.max(0, minPointsRequired - paymentCustomerPoints)} more needed).`
                          : 'Customer has no loyalty points yet.'}
                      </p>
                    )}
                  </div>

                  {/* Payment Method Selector: Cash | M-Pesa | Points */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-stone-700">
                        Choose Payment Method:
                      </label>
                      <span className="text-xs font-bold text-stone-900 font-mono">
                        KES {cashRemaining.toLocaleString()} Due
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('cash');
                          setPaymentRedeemToggle(false);
                        }}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          paymentMethod === 'cash'
                            ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                            : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                        }`}
                      >
                        <span>💵 Cash</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('mpesa');
                          setPaymentRedeemToggle(false);
                        }}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          paymentMethod === 'mpesa'
                            ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                            : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                        }`}
                      >
                        <span>📱 M-Pesa</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('loyalty_points');
                          if (canRedeem) setPaymentRedeemToggle(true);
                        }}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          paymentMethod === 'loyalty_points'
                            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                            : canRedeem
                            ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100/70'
                            : 'bg-stone-50 text-stone-400 border-stone-200 cursor-not-allowed opacity-60'
                        }`}
                      >
                        <span>🎁 Points</span>
                      </button>
                    </div>

                    {/* Optional loyalty discount toggle when paying with Cash or M-Pesa */}
                    {paymentMethod !== 'loyalty_points' && canRedeem && (
                      <div className="pt-1">
                        <label className="flex items-center gap-2 p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl cursor-pointer hover:bg-amber-50 transition-colors">
                          <input
                            type="checkbox"
                            checked={paymentRedeemToggle}
                            onChange={(e) => setPaymentRedeemToggle(e.target.checked)}
                            className="w-4 h-4 accent-amber-600 rounded cursor-pointer"
                          />
                          <div className="flex-1 text-xs">
                            <span className="font-bold text-amber-900">
                              Also apply loyalty discount: Redeem {redemptionCalc.pointsToRedeem} pts ({redemptionCalc.rewardLabel} · Save KES {redemptionCalc.discountToApply})
                            </span>
                            {paymentRedeemToggle && (
                              <p className="text-[10px] text-amber-800 font-mono mt-0.5">
                                Remaining {paymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash'} due: <strong>KES {cashRemaining.toLocaleString()}</strong>
                              </p>
                            )}
                          </div>
                        </label>
                      </div>
                    )}

                    {/* When Points method is selected */}
                    {paymentMethod === 'loyalty_points' && (
                      <div className="space-y-2.5 pt-1">
                        {!canRedeem ? (
                          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                            <p className="font-bold">⚠️ Insufficient Points to Redeem</p>
                            <p className="text-[11px] text-amber-800">
                              Customer has <strong>{paymentCustomerPoints} pts</strong> ({minPointsRequired} pts required for {redemptionCalc.ruleSummary}). Please select <strong>Cash</strong> or <strong>M-Pesa</strong>.
                            </p>
                          </div>
                        ) : is100PercentPoints ? (
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-850 flex items-center gap-2.5">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                            <div>
                              <p className="font-bold text-emerald-900">
                                100% Settled via {pointsToUse} PedalPoints ({redemptionCalc.rewardLabel})
                              </p>
                              <p className="text-[11px] text-emerald-700">
                                No cash or M-Pesa collection required from customer.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2.5 text-xs">
                            <div className="flex items-center justify-between text-amber-950 font-bold">
                              <span>🎁 Redeeming {pointsToUse} pts ({redemptionCalc.rewardLabel}):</span>
                              <span>- KES {discountToApply.toLocaleString()}</span>
                            </div>
                            <div className="flex items-center justify-between border-t border-amber-200/80 pt-2 text-stone-900 font-bold">
                              <span>Remaining Balance Due:</span>
                              <span className="font-mono text-sm">KES {cashRemaining.toLocaleString()}</span>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-stone-700 mb-1.5">
                                Collect remaining KES {cashRemaining.toLocaleString()} via:
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                {(['cash', 'mpesa'] as const).map((rm) => (
                                  <button
                                    key={rm}
                                    type="button"
                                    onClick={() => setPaymentRemainderMethod(rm)}
                                    className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                                      paymentRemainderMethod === rm
                                        ? rm === 'mpesa'
                                          ? 'bg-emerald-700 text-white border-emerald-700'
                                          : 'bg-stone-900 text-white border-stone-900'
                                        : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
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

                    {/* M-Pesa Reference Code Input */}
                    {(paymentMethod === 'mpesa' || (paymentMethod === 'loyalty_points' && canRedeem && !is100PercentPoints && paymentRemainderMethod === 'mpesa')) && (
                      <div>
                        <label className="block text-[11px] font-medium text-stone-500 mb-1">
                          M-Pesa Receipt Code from SMS (Optional)
                        </label>
                        <input
                          type="text"
                          value={paymentRefCode}
                          maxLength={10}
                          onChange={(e) => setPaymentRefCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                          placeholder="10-char code e.g. UA28K7XYZ1"
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 uppercase"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="px-6 py-4 bg-stone-50 border-t border-stone-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentModalOpen(false);
                      setPaymentBooking(null);
                    }}
                    disabled={paymentProcessing}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={processPaymentWithLoyalty}
                    disabled={paymentProcessing || (paymentMethod === 'loyalty_points' && !canRedeem)}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shadow-xs transition-all active:scale-[0.98] flex items-center gap-1.5"
                  >
                    {paymentProcessing ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        Processing...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        {is100PercentPoints
                          ? 'Settle with PedalPoints'
                          : isPayingWithPoints && pointsToUse > 0
                          ? `Confirm with ${pointsToUse} pts`
                          : 'Confirm Payment'}
                      </>
                    )}
                  </button>
                </div>
                </>
                )}
              </div>
            </div>
          );
        })()}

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

        {/* Receipt Modal */}
        <ReceiptModal
          isOpen={receiptModalOpen}
          onClose={() => {
            setReceiptModalOpen(false);
            setReceiptBooking(null);
          }}
          booking={receiptBooking}
          businessName={currentBusiness?.name || 'CycleFlow Operations'}
          businessPhone={currentBusiness?.phone}
          businessLocation={currentBusiness?.location}
        />

        {/* Add Refreshments to Booking Modal */}
        <AddDrinkToBookingModal
          isOpen={addDrinkModalOpen}
          onClose={() => {
            setAddDrinkModalOpen(false);
            setBookingForDrink(null);
          }}
          booking={bookingForDrink}
          businessId={businessId || 'swift-pedals'}
          onSuccess={() => {
            // Real-time onSnapshot automatically refreshes bookings list
          }}
        />

        {/* Camera QR Scanner Modal */}
        <QRScannerModal
          isOpen={scannerOpen}
          onClose={() => setScannerOpen(false)}
          bikes={bikes}
          onSelectBikeForRental={(bike) => {
            setSelectedBikeId(bike.id);
            setFormOpen(true);
          }}
          onSelectBikeForReturn={(bike) => {
            const targetBooking = bookings.find(
              (b) => b.bikeId === bike.id && b.bookingStatus === 'ACTIVE'
            );
            if (targetBooking) {
              if (targetBooking.groupCheckoutId) {
                setScannerOpen(false);
                handleOpenGroupReturn(targetBooking.groupCheckoutId);
                return;
              }
              setSelectedBooking(targetBooking);
              setSelectedDrinks([]);
              setManualFareOverridden(false);
              setReturnTime(getKenyaTimeString());
              setReturnModalOpen(true);
            } else {
              showError(`Bike ${bike.bikeCode} does not have an active booking to return.`);
            }
          }}
        />

        {/* Group Return Modal triggered from table, scanner, or deep-link */}
        {selectedGroupForReturn && canViewGroupCheckouts && (
          <GroupReturnModal
            group={selectedGroupForReturn}
            onClose={() => setSelectedGroupForReturn(null)}
          />
        )}

        {/* Single Group Bike Return Modal (individual bike return from accordion) */}
        {singleBikeForReturn && hasPerm('GROUP_CHECKOUT_RETURN') && (
          <SingleGroupBikeReturnModal
            booking={singleBikeForReturn}
            isOpen={Boolean(singleBikeForReturn)}
            onClose={() => setSingleBikeForReturn(null)}
            onSuccess={() => {
              setSingleBikeForReturn(null);
            }}
          />
        )}
      </SidebarLayout>
    </AdminGuard>
  );
}
