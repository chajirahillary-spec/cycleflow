'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { collection, onSnapshot, query, where, orderBy, limit, getDocs, doc, updateDoc, serverTimestamp, getCountFromServer } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase/client';
import { Customer, Booking } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { TableSkeleton } from '@/components/common/Skeleton';
import { 
  Search, 
  User, 
  History, 
  X, 
  TrendingUp, 
  Phone, 
  Mail, 
  CalendarDays,
  FileSpreadsheet,
  Edit2,
  Check,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Lock,
  Award,
  Wallet,
  GraduationCap,
  Sparkles
} from 'lucide-react';
import { format } from 'date-fns';
import { formatKenyaDate } from '@/lib/kenyaTime';
import { phoneMatchesQuery, matchCustomerQuery, formatPhoneDisplay, generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { getCanonicalTier } from '@/lib/metrics/definitions';

import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import { getCachedSWR, setCachedSWR, invalidateSWR, getFastIdToken } from '@/lib/swrCache';
import StudentRiskBadge from '@/components/common/StudentRiskBadge';
import CustomerReliabilityCard from '@/components/intelligence/CustomerReliabilityCard';

// Unified Loyalty Tier helper (aligned with loyaltyEngine & Portal: Platinum 500+, Gold 250+, Silver 100+, Bronze <100)
function getLoyaltyTier(pointsOrLifetime: number): { label: string; color: string } {
  const tier = getCanonicalTier(pointsOrLifetime);
  if (tier === 'Platinum') return { label: 'Platinum', color: 'bg-purple-100 text-purple-800 border-purple-200' };
  if (tier === 'Gold') return { label: 'Gold', color: 'bg-amber-100 text-amber-800 border-amber-200' };
  if (tier === 'Silver') return { label: 'Silver', color: 'bg-slate-100 text-slate-700 border-slate-200' };
  return { label: 'Bronze', color: 'bg-orange-50 text-orange-700 border-orange-200' };
}

/**
 * Safely parses any date value (Firestore Timestamp, serialized {seconds, nanoseconds},
 * ISO string, number, or Date) into a valid Date object or null.
 * Prevents "TypeError: c.lastRentalAt.toDate is not a function" crashes.
 */
function parseToDate(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val?.toDate === 'function') {
    try {
      const d = val.toDate();
      return isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?._seconds === 'number') {
    const d = new Date(val._seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

export default function CustomersPage() {
  const { currentBusiness, formatCurrency, hasPerm, currentRole } = useTenant();
  const { showSuccess, showError, showInfo } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const isStaff = !hasPerm('VIEW_FINANCIAL_METRICS');
  const [customers, setCustomers] = useState<Customer[]>(() =>
    currentBusiness?.id ? (getCachedSWR<Customer[]>(`customers:list:${currentBusiness.id}`) || []) : []
  );
  const [customerLimit, setCustomerLimit] = useState(200);
  const [loading, setLoading] = useState<boolean>(() =>
    currentBusiness?.id ? !getCachedSWR(`customers:list:${currentBusiness.id}`) : true
  );
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [segmentTab, setSegmentTab] = useState<'ALL' | 'FREQUENT' | 'DEBT' | 'INACTIVE'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [serverMatchedCustomers, setServerMatchedCustomers] = useState<Customer[]>([]);
  const [serverSearching, setServerSearching] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 200);
    return () => clearTimeout(t);
  }, [search]);
  
  // Modal / Detailed View states
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerBookings, setCustomerBookings] = useState<Booking[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);

  // Edit profile state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRegNumber, setEditRegNumber] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Delete customer state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const businessId = currentBusiness?.id;

  // Accurate real-time stats directly from Firestore
  const [firestoreStats, setFirestoreStats] = useState<{
    totalCustomers: number;
    totalTripsAll: number;
    totalRevenueAll: number;
    repeatRentersCount: number;
    segmentCounts: {
      ALL: number;
      FREQUENT: number;
      DEBT: number;
      INACTIVE: number;
    };
  } | null>(null);

  // Direct live counts from Firestore client SDK (ensures instant live counts without 200 ceiling)
  const [directFirestoreCounts, setDirectFirestoreCounts] = useState<{
    totalCustomers?: number;
    totalTrips?: number;
  }>({});

  useEffect(() => {
    if (!businessId) return;
    let isCancelled = false;

    const fetchLiveCounts = async () => {
      try {
        const [custSnap, tripsSnap] = await Promise.all([
          getCountFromServer(query(collection(db, 'customers'), where('businessId', '==', businessId))),
          getCountFromServer(
            query(collection(db, 'bookings'), where('businessId', '==', businessId), where('bookingStatus', '==', 'COMPLETED'))
          ).catch(() => null),
        ]);
        if (!isCancelled) {
          setDirectFirestoreCounts({
            totalCustomers: custSnap.data().count,
            totalTrips: tripsSnap?.data()?.count,
          });
        }
      } catch (e) {
        console.error('Direct Firestore customer count error:', e);
      }
    };

    fetchLiveCounts();
    return () => {
      isCancelled = true;
    };
  }, [businessId]);

  const fetchCustomerStats = useCallback(async () => {
    if (!businessId) return;
    try {
      let token: string | null = await getFastIdToken(auth.currentUser);
      if (!token && auth.currentUser) {
        token = await auth.currentUser.getIdToken(true).catch(() => null);
      }
      const headers: Record<string, string> = {
        'x-business-id': businessId,
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`/api/customers?stats=true`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.stats) {
          setFirestoreStats(data.stats);
        }
      }
    } catch (err) {
      console.error('Error fetching customer stats from Firestore:', err);
    }
  }, [businessId]);

  useEffect(() => {
    fetchCustomerStats();
    const unsub = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchCustomerStats();
      }
    });
    return () => unsub();
  }, [fetchCustomerStats]);

  const handleDeleteCustomer = async () => {
    if (!selectedCustomer) return;
    setDeleting(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch(`/api/customers?id=${selectedCustomer.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete customer');
      }

      invalidateSWR('customers:');
      invalidateSWR('loyalty:customers:');
      setSelectedCustomer(null);
      setDeleteModalOpen(false);
      showSuccess('Customer deleted successfully.');
      fetchCustomerStats();
    } catch (err: any) {
      showError(err.message || 'Error deleting customer. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const [recalculatingCustomer, setRecalculatingCustomer] = useState(false);
  const [syncingIntelligence, setSyncingIntelligence] = useState(false);

  const handleSyncIntelligence = async () => {
    if (!businessId || !auth.currentUser || syncingIntelligence) return;
    setSyncingIntelligence(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/intelligence/backfill', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      showSuccess(
        `Synced ${data.profilesRecomputed || 0} customer reliability profiles & ${data.preferencesRecomputed || 0} preference profiles (${data.importedDamageReports || 0} historical damage flags preserved unverified).`
      );
    } catch (err: any) {
      showError(err.message || 'Could not sync intelligence data');
    } finally {
      setSyncingIntelligence(false);
    }
  };

  const handleRecalculateSelectedCustomer = async () => {
    if (!selectedCustomer) return;
    setRecalculatingCustomer(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/recalculate-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
        body: JSON.stringify({ customerId: selectedCustomer.id, dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to recalculate points');
      invalidateSWR('loyalty:');
      const item = data.customers?.[0];
      if (item) {
        setSelectedCustomer((prev) => prev ? {
          ...prev,
          loyaltyPoints: item.newLoyaltyPoints,
          lifetimePoints: item.newLifetimePoints,
          membershipTier: item.newTier,
          totalRentals: item.qualifyingRidesCount,
        } : null);
        if (item.pointDiff !== 0) {
          showSuccess(`Recalculated! ${item.newLoyaltyPoints} pts (${item.pointDiff > 0 ? '+' : ''}${item.pointDiff} diff).`);
        } else {
          showInfo(`Points already accurate (${item.newLoyaltyPoints} pts).`);
        }
        fetchCustomerStats();
      } else {
        showSuccess('Loyalty points recalculation completed.');
        fetchCustomerStats();
      }
    } catch (err: any) {
      showError(err.message || 'Error recalculating points');
    } finally {
      setRecalculatingCustomer(false);
    }
  };

  // Reset page when search or pageSize changes
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, pageSize]);

  // Sync Customer records (scoped by businessId and bounded by customerLimit, with 0ms SWR cache)
  useEffect(() => {
    if (!businessId) return;
    const swrKey = `customers:list:${businessId}`;
    const cached = getCachedSWR<Customer[]>(swrKey);
    if (cached && cached.length > 0) {
      setCustomers(cached);
      setLoading(false);
    }

    const q = query(
      collection(db, 'customers'),
      where('businessId', '==', businessId),
      orderBy('name', 'asc'),
      limit(customerLimit)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Customer[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        if (data?.status !== 'ARCHIVED') {
          list.push({ id: doc.id, ...data } as Customer);
        }
      });
      setCustomers(list);
      setLoading(false);
      setCachedSWR(swrKey, list);
    }, (err) => {
      console.error('Error fetching customers:', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [businessId, customerLimit]);

  // Fetch Booking History when a customer is selected (by customerId AND phone lookup keys, deduplicated)
  useEffect(() => {
    if (!selectedCustomer || !businessId) {
      setCustomerBookings([]);
      return;
    }

    const fetchHistory = async () => {
      setBookingsLoading(true);
      try {
        const byIdQ = query(
          collection(db, 'bookings'),
          where('businessId', '==', businessId),
          where('customerId', '==', selectedCustomer.id),
          orderBy('createdAt', 'desc'),
          limit(50)
        );
        const phoneKeys = selectedCustomer.phone
          ? generatePhoneLookupKeys(selectedCustomer.phone).slice(0, 30)
          : [];
        const byPhoneQ =
          phoneKeys.length > 0
            ? query(
                collection(db, 'bookings'),
                where('businessId', '==', businessId),
                where('customerPhone', 'in', phoneKeys),
                limit(50)
              )
            : null;

        const [byIdSnap, byPhoneSnap] = await Promise.all([
          getDocs(byIdQ),
          byPhoneQ ? getDocs(byPhoneQ).catch(() => null) : Promise.resolve(null),
        ]);

        const seen = new Map<string, Booking>();
        byIdSnap.forEach((doc) => {
          seen.set(doc.id, { id: doc.id, ...doc.data() } as Booking);
        });
        if (byPhoneSnap) {
          byPhoneSnap.forEach((doc) => {
            if (!seen.has(doc.id)) {
              seen.set(doc.id, { id: doc.id, ...doc.data() } as Booking);
            }
          });
        }

        const toMs = (ts: any): number => {
          if (!ts) return 0;
          if (typeof ts.toMillis === 'function') return ts.toMillis();
          if (typeof ts.seconds === 'number') return ts.seconds * 1000;
          return 0;
        };
        const list = Array.from(seen.values()).sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
        setCustomerBookings(list);
      } catch (err) {
        console.error('Error fetching customer bookings:', err);
      } finally {
        setBookingsLoading(false);
      }
    };

    fetchHistory();
  }, [selectedCustomer, businessId]);

  // Debounced canonical server directory search when query has 2+ characters
  useEffect(() => {
    if (!businessId || search.trim().length < 2) {
      setServerMatchedCustomers([]);
      return;
    }

    const abortController = new AbortController();
    const timer = setTimeout(async () => {
      setServerSearching(true);
      try {
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (businessId) headers['x-business-id'] = businessId;

        const res = await fetch(
          `/api/customers/directory?module=customers&q=${encodeURIComponent(search.trim())}`,
          { headers, signal: abortController.signal }
        );
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data.customers) ? data.customers : [];
          setServerMatchedCustomers(
            list.map((dc: {
              customerId: string;
              name: string;
              phone: string;
              registrationNumber?: string;
              email?: string;
              nationalId?: string;
              nationalIdMasked?: string;
              totalRentals?: number;
              loyaltyPoints?: number;
              membershipTier?: string;
              lastRentalAt?: string | null;
              status?: string;
              wallet?: { availableBalanceKes?: number };
            }) => ({
              id: dc.customerId,
              name: dc.name,
              phone: dc.phone,
              registrationNumber: dc.registrationNumber || undefined,
              email: dc.email || undefined,
              nationalId: dc.nationalId || dc.nationalIdMasked || undefined,
              totalRentals: dc.totalRentals || 0,
              totalSpent: 0,
              loyaltyPoints: dc.loyaltyPoints || 0,
              membershipTier: (dc.membershipTier as Customer['membershipTier']) || 'Bronze',
              lastRentalAt: dc.lastRentalAt || undefined,
              status: dc.status,
              walletBalance: dc.wallet?.availableBalanceKes,
            }))
          );
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          console.error('Server customer search error:', err);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setServerSearching(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      abortController.abort();
    };
  }, [search, businessId]);

  const serverMatchedIds = useMemo(
    () => new Set(serverMatchedCustomers.map((c) => c.id)),
    [serverMatchedCustomers]
  );

  // Merge loaded snapshot with canonical directory search results to break the 200-doc client ceiling
  const mergedCustomers = useMemo(() => {
    if (serverMatchedCustomers.length === 0) return customers;
    const byId = new Map(customers.map((c) => [c.id, c]));
    const merged = [...customers];
    for (const sc of serverMatchedCustomers) {
      if (!byId.has(sc.id)) {
        merged.push(sc);
      }
    }
    return merged;
  }, [customers, serverMatchedCustomers]);

  // Filtering & Pagination
  const filteredCustomers = useMemo(() => {
    return mergedCustomers.filter((c) => {
      const matchesSearch =
        !debouncedSearch.trim() ||
        serverMatchedIds.has(c.id) ||
        matchCustomerQuery(c, debouncedSearch);
      if (!matchesSearch) return false;

      if (segmentTab === 'FREQUENT') return (c.totalRentals || 0) >= 10;
      if (segmentTab === 'DEBT') return (c.notes && c.notes.toLowerCase().includes('unpaid')) || (c.notes && c.notes.toLowerCase().includes('debt')) || (typeof c.walletBalance === 'number' && c.walletBalance < 0);
      if (segmentTab === 'INACTIVE') {
        const lastRentalDate = parseToDate(c.lastRentalAt);
        if (!lastRentalDate) return true;
        const daysSince = (Date.now() - lastRentalDate.getTime()) / (1000 * 3600 * 24);
        return daysSince > 30;
      }

      return true;
    });
  }, [mergedCustomers, debouncedSearch, segmentTab]);

  const totalPages = Math.ceil(filteredCustomers.length / pageSize) || 1;
  const paginatedCustomers = useMemo(
    () => filteredCustomers.slice((page - 1) * pageSize, page * pageSize),
    [filteredCustomers, page, pageSize]
  );

  const handleExportCustomersCSV = () => {
    if (filteredCustomers.length === 0) {
      showInfo('No customers to export yet.');
      return;
    }
    const headers = ['Customer Name', 'Phone', 'Reg No', 'Email', 'Total Trips', 'Total Spent (KES)', 'Last Rental Date', 'Notes'];
    const rows = filteredCustomers.map((c) => {
      const lastDate = parseToDate(c.lastRentalAt);
      return [
        `"${c.name}"`,
        c.phone,
        c.registrationNumber || '',
        c.email || '',
        c.totalRentals || 0,
        c.totalSpent || 0,
        lastDate ? format(lastDate, 'yyyy-MM-dd') : 'Never',
        `"${c.notes || ''}"`,
      ];
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CycleFlow_Customers_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const saveCustomerEdit = async () => {
    if (!selectedCustomer) return;
    setEditSaving(true);
    try {
      const token = await getFastIdToken();
      if (!token) {
        showError('Authentication required to update customer.');
        return;
      }
      const res = await fetch(`/api/customers/${selectedCustomer.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(currentBusiness?.id ? { 'x-business-id': currentBusiness.id } : {}),
        },
        body: JSON.stringify({
          name: editName.trim() || selectedCustomer.name,
          email: editEmail.trim() || null,
          registrationNumber: editRegNumber.trim() || null,
          notes: editNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to update customer profile.');
      }
      setIsEditing(false);
      invalidateSWR('customers:');
      invalidateSWR('loyalty:customers:');
      fetchCustomerStats();
      showSuccess('Customer profile updated.');
    } catch (err: any) {
      console.error('Failed to save customer edits:', err);
      showError(err?.message || 'Failed to save customer edits.');
    } finally {
      setEditSaving(false);
    }
  };


  // Customer Directory Metrics (authoritative live data from Firestore)
  const { totalCustomers, totalTripsAll, totalRevenueAll, repeatRentersCount, segmentCounts } = useMemo(() => {
    let trips = 0;
    let rev = 0;
    let repeat = 0;
    let frequent = 0;
    let debt = 0;
    let inactive = 0;
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

    for (const c of customers) {
      const r = c.totalRentals || 0;
      trips += r;
      rev += c.totalSpent || 0;
      if (r >= 5) repeat++;
      if (r >= 10) frequent++;
      if (
        (c.notes && c.notes.toLowerCase().includes('unpaid')) ||
        (c.notes && c.notes.toLowerCase().includes('debt')) ||
        (typeof c.walletBalance === 'number' && c.walletBalance < 0)
      ) {
        debt++;
      }
      const lastDate = parseToDate(c.lastRentalAt);
      if (!lastDate || lastDate.getTime() <= thirtyDaysAgo) {
        inactive++;
      }
    }

    const authoritativeTotalCust =
      firestoreStats?.totalCustomers ??
      directFirestoreCounts.totalCustomers ??
      customers.length;

    const authoritativeTrips =
      firestoreStats?.totalTripsAll ??
      directFirestoreCounts.totalTrips ??
      trips;

    const authoritativeRevenue =
      firestoreStats?.totalRevenueAll ?? rev;

    const authoritativeRepeat =
      firestoreStats?.repeatRentersCount ?? repeat;

    return {
      totalCustomers: authoritativeTotalCust,
      totalTripsAll: authoritativeTrips,
      totalRevenueAll: authoritativeRevenue,
      repeatRentersCount: authoritativeRepeat,
      segmentCounts: {
        ALL: firestoreStats?.segmentCounts.ALL ?? authoritativeTotalCust,
        FREQUENT: firestoreStats?.segmentCounts.FREQUENT ?? frequent,
        DEBT: firestoreStats?.segmentCounts.DEBT ?? debt,
        INACTIVE: firestoreStats?.segmentCounts.INACTIVE ?? inactive,
      },
    };
  }, [customers, firestoreStats, directFirestoreCounts]);

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6 pb-10">
          {/* Header Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">Customer Directory</h1>
              <p className="text-[13px] text-[#68736F]">View client profiles, track loyalty tiers, and audit rental histories.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hasPerm('MANAGE_BIKE_CLASSIFICATIONS') && (
                <button
                  type="button"
                  onClick={handleSyncIntelligence}
                  disabled={syncingIntelligence}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EAF7F2] hover:bg-emerald-100 text-[#087F5B] border border-[#087F5B]/20 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
                  title="Recompute customer reliability profiles, preferences & import historical damage reports safely"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingIntelligence ? 'animate-spin' : ''}`} />
                  <span>{syncingIntelligence ? 'Syncing...' : 'Sync Intelligence'}</span>
                </button>
              )}
              <a
                href="/loyalty?action=recalculate"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-bold transition-all shadow-xs"
                title="Audit and recalculate loyalty points across all platform customers"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                <span>Recalculate Loyalty Points</span>
              </a>
            </div>
          </div>

          {/* Unified KPI Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Registered Clients</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                  Roster
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {totalCustomers} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">clients</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Lifetime Trips</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                  Completed
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {totalTripsAll} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">trips</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Total Spend</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                  All Time
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                {isStaff ? (
                  <div className="flex items-center gap-1.5 text-stone-400" title="Restricted to Managers / Owners">
                    <span className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight select-none">KES ••••••</span>
                    <Lock className="w-3.5 h-3.5 text-stone-400" />
                  </div>
                ) : (
                  <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                    {mask(`KES ${totalRevenueAll.toLocaleString()}`)}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-purple-600"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Repeat Riders</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-purple-800 bg-purple-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-purple-200">
                  ≥ 5 rides
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {repeatRentersCount} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">VIPs</span>
                </p>
              </div>
            </div>
          </div>


          {/* Search and Segmentation Controls */}
          <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Segment Tabs */}
            <div className="flex flex-wrap gap-1.5 p-1 bg-stone-100 rounded-xl w-fit">
              {[
                { id: 'ALL', label: 'All Students', count: segmentCounts.ALL },
                { id: 'FREQUENT', label: 'Frequent (10+)', count: segmentCounts.FREQUENT },
                { id: 'DEBT', label: 'Unpaid Debts', count: segmentCounts.DEBT },
                { id: 'INACTIVE', label: 'Inactive (>30d)', count: segmentCounts.INACTIVE },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSegmentTab(t.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    segmentTab === t.id
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none ${
                        segmentTab === t.id
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Search input & Export CSV */}
            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-72">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-stone-400">
                  {serverSearching ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Search name, phone, reg no..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="block w-full pl-9 pr-8 py-1.5 border border-stone-300 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-stone-400 hover:text-stone-600 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {hasPerm('EXPORT_DATA') && (
                <button
                  onClick={handleExportCustomersCSV}
                  className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV
                </button>
              )}
            </div>
          </div>

          {/* Customer Grid/Table */}
          {loading ? (
            <TableSkeleton rows={8} cols={8} />
          ) : filteredCustomers.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs">
              <p className="text-sm font-semibold text-stone-800">No customers found</p>
              <p className="text-xs text-stone-400 mt-1">Try switching filters or recording new rentals.</p>
            </div>
          ) : (
            <div className="bg-white border border-stone-200 rounded-lg shadow-xs overflow-hidden">
              <div className="overflow-x-auto custom-scrollbar">
                <table className="min-w-full divide-y divide-stone-200">
                  <thead className="bg-stone-50/50">
                    <tr>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Customer Name</th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Phone Number</th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Reg / Student No</th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Reliability Tier</th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Total Trips</th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">
                        <span className="flex items-center gap-1"><Award className="w-3.5 h-3.5 text-amber-500" />Points</span>
                      </th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Spent Total</th>
                      <th scope="col" className="px-6 py-3.5 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider">Last Rental Date</th>
                      <th scope="col" className="relative px-6 py-3.5"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-stone-100 text-xs text-stone-600">
                    {paginatedCustomers.map((c) => {
                      const tier = getLoyaltyTier(c.lifetimePoints ?? c.loyaltyPoints ?? 0);
                      return (
                      <tr 
                        key={c.id} 
                        onClick={() => { 
                          setSelectedCustomer(c); 
                          setIsEditing(false);
      fetchCustomerStats(); 
                          setEditName(c.name); 
                          setEditEmail(c.email || ''); 
                          setEditRegNumber(c.registrationNumber || '');
                          setEditNotes(c.notes || ''); 
                        }}
                        className="hover:bg-stone-50/50 transition-colors cursor-pointer group"
                      >
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center space-x-3">
                            <div className="flex items-center justify-center w-8 h-8 rounded-full bg-stone-100 text-stone-600 font-semibold uppercase">
                              {c.name.slice(0, 2)}
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-stone-900 group-hover:text-[#1A4335] transition-colors">{c.name}</span>
                                <StudentRiskBadge totalRentals={c.totalRentals || 0} />
                              </div>
                              {c.email && (
                                <p className="text-[10px] text-stone-400 font-mono mt-0.5">{c.email}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap font-mono">{formatPhoneDisplay(c.phone)}</td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          {c.registrationNumber || (c as any).customerRegNumber || (c as any).studentId ? (
                            <span className="inline-flex px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono text-[11px] font-bold">
                              {c.registrationNumber || (c as any).customerRegNumber || (c as any).studentId}
                            </span>
                          ) : (
                            <span className="text-stone-400 font-mono">—</span>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${tier.color}`}>{tier.label}</span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap font-mono font-bold text-stone-800">{c.totalRentals}</td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 border border-amber-200 text-amber-800 font-mono">
                            <Award className="w-3 h-3" />{(c.loyaltyPoints || 0).toLocaleString()} pts
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap font-mono font-bold text-emerald-800">
                          {isStaff ? (
                            <span className="text-stone-400 font-normal select-none">KES ••••••</span>
                          ) : (
                            mask(`KES ${(c.totalSpent || 0).toLocaleString()}`)
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-stone-500">
                          {(() => {
                            const d = parseToDate(c.lastRentalAt);
                            return d ? (
                              formatKenyaDate(d)
                            ) : (
                              <span className="text-stone-400 font-mono">—</span>
                            );
                          })()}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-right text-stone-400 group-hover:text-stone-700 font-semibold transition-colors">
                          View History
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              {filteredCustomers.length > 0 && (
                <div className="bg-stone-50 border-t border-stone-200 px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-600">
                  <div className="flex items-center gap-2">
                    <span>
                      Showing <strong className="text-stone-900">{Math.min(filteredCustomers.length, (page - 1) * pageSize + 1)}</strong> to <strong className="text-stone-900">{Math.min(filteredCustomers.length, page * pageSize)}</strong> of <strong className="text-stone-900">{filteredCustomers.length}</strong> customers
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
                    {customers.length >= customerLimit && (
                      <button
                        type="button"
                        onClick={() => setCustomerLimit((prev) => prev + 200)}
                        className="ml-2 px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold transition-colors cursor-pointer"
                        title="Load more customers from server"
                      >
                        Load More (+200)
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </SidebarLayout>

      {/* Customer Booking History Modal Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-end p-0 bg-stone-900/40 backdrop-blur-xs">
          {/* Backdrop click closer */}
          <div className="absolute inset-0" onClick={() => setSelectedCustomer(null)}></div>
          
          <div className="relative flex flex-col w-full max-w-lg bg-white h-full shadow-2xl border-l border-stone-200">
            {/* Header info */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50/50">
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest font-mono">Customer Profile</span>
                <h3 className="text-lg font-bold text-stone-900 leading-none">{selectedCustomer.name}</h3>
                <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${getLoyaltyTier(selectedCustomer.totalRentals).color}`}>
                  {getLoyaltyTier(selectedCustomer.totalRentals).label}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="p-1.5 rounded-md hover:bg-stone-200 text-stone-400 hover:text-stone-700 transition-all cursor-pointer"
                  title="Edit profile"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                {hasPerm('MANAGE_CUSTOMERS') && (
                  <button
                    onClick={() => setDeleteModalOpen(true)}
                    className="p-1.5 rounded-md hover:bg-red-50 text-stone-400 hover:text-red-600 transition-all cursor-pointer"
                    title="Delete customer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button 
                  onClick={() => setSelectedCustomer(null)}
                  className="p-1 rounded-md hover:bg-stone-200 text-stone-400 hover:text-stone-600 transition-all cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Edit Profile Form (inline) */}
            {isEditing && (
              <div className="px-6 py-4 border-b border-amber-100 bg-amber-50 space-y-3">
                <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Edit Profile</p>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase">Name</label>
                  <input type="text" value={editName} onChange={e => setEditName(e.target.value)}
                    className="mt-1 block w-full px-3 py-1.5 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800" />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase">University Registration Number</label>
                  <input type="text" value={editRegNumber} onChange={e => setEditRegNumber(e.target.value)}
                    className="mt-1 block w-full px-3 py-1.5 border border-stone-300 rounded-md text-sm font-mono uppercase focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800" placeholder="e.g. SC211-0042/2022" />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase">Email</label>
                  <input type="email" value={editEmail} onChange={e => setEditEmail(e.target.value)}
                    className="mt-1 block w-full px-3 py-1.5 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800" placeholder="Optional" />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase">Notes</label>
                  <textarea value={editNotes} onChange={e => setEditNotes(e.target.value)} rows={2}
                    className="mt-1 block w-full px-3 py-1.5 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800" />
                </div>
                <div className="flex justify-end gap-2">
                  <button onClick={() => setIsEditing(false)} className="px-3 py-1.5 text-xs font-semibold bg-white border border-stone-200 rounded-md text-stone-600 hover:bg-stone-50 cursor-pointer">
                    Cancel
                  </button>
                  <button onClick={saveCustomerEdit} disabled={editSaving}
                    className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1 cursor-pointer">
                    {editSaving ? <><RefreshCw className="w-3 h-3 animate-spin" /> Saving...</> : <><Check className="w-3 h-3" /> Save</>}
                  </button>
                </div>
              </div>
            )}

            {/* Quick overview panels */}
            <div className="p-6 border-b border-stone-100 grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-stone-50 border border-stone-100 rounded-xl">
                <p className="text-stone-400 font-semibold uppercase text-[10px]">Total Spend</p>
                {isStaff ? (
                  <p className="text-lg font-bold text-stone-400 font-mono mt-1 select-none">KES ••••••</p>
                ) : (
                  <p className="text-lg font-bold text-emerald-800 font-mono mt-1">{mask(`KES ${(selectedCustomer.totalSpent || 0).toLocaleString()}`)}</p>
                )}
              </div>
              <div className="p-3 bg-stone-50 border border-stone-100 rounded-xl">
                <p className="text-stone-400 font-semibold uppercase text-[10px]">Total Rides</p>
                <p className="text-lg font-bold text-stone-800 font-mono mt-1">{selectedCustomer.totalRentals || 0} rentals</p>
              </div>

              {/* PedalPoints Loyalty Card */}
              <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl">
                <div className="flex items-center justify-between">
                  <p className="text-amber-800 font-semibold uppercase text-[10px]">Loyalty Points</p>
                  <Award className="w-3.5 h-3.5 text-amber-700" />
                </div>
                <p className="text-lg font-bold text-amber-900 font-mono mt-1">
                  {(selectedCustomer.loyaltyPoints || 0).toLocaleString()} <span className="text-xs font-normal text-amber-700">pts</span>
                </p>
                <p className="text-[10px] text-amber-700 mt-0.5 font-medium">
                  Tier: {selectedCustomer.membershipTier || getLoyaltyTier(selectedCustomer.lifetimePoints ?? selectedCustomer.loyaltyPoints ?? 0).label}
                </p>
                <div className="mt-2 flex items-center justify-between gap-1 flex-wrap pt-1 border-t border-amber-200/60">
                  <a
                    href={`/loyalty?customerId=${selectedCustomer.id}&search=${encodeURIComponent(selectedCustomer.phone || selectedCustomer.name)}`}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 hover:text-amber-900 underline underline-offset-2"
                  >
                    <TrendingUp className="w-3 h-3" /> Loyalty Hub ↗
                  </a>
                  <button
                    type="button"
                    onClick={handleRecalculateSelectedCustomer}
                    disabled={recalculatingCustomer}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-200/80 hover:bg-amber-300/80 px-2 py-0.5 rounded-md border border-amber-300 transition-all cursor-pointer disabled:opacity-50"
                    title="Recalculate points from completed rides & group rides"
                  >
                    <Sparkles className={`w-3 h-3 ${recalculatingCustomer ? 'animate-spin' : ''}`} />
                    <span>{recalculatingCustomer ? 'Recalculating...' : 'Recalculate'}</span>
                  </button>
                </div>
              </div>

              {/* Digital Wallet Card */}
              <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl">
                <div className="flex items-center justify-between">
                  <p className="text-emerald-800 font-semibold uppercase text-[10px]">Digital Wallet</p>
                  <Wallet className="w-3.5 h-3.5 text-emerald-700" />
                </div>
                <p className="text-lg font-bold text-emerald-900 font-mono mt-1">
                  KES {(selectedCustomer.walletBalance || 0).toLocaleString()}
                </p>
                <p className="text-[10px] text-emerald-700 mt-0.5 font-medium">Available balance</p>
              </div>

              <div className="col-span-2 space-y-2 pt-2 border-t border-stone-100/50">
                <p className="text-stone-600 flex items-center gap-2"><Phone className="w-4 h-4 text-stone-400 shrink-0" /> <span className="font-mono">{formatPhoneDisplay(selectedCustomer.phone)}</span></p>
                {(selectedCustomer.registrationNumber || (selectedCustomer as any).customerRegNumber || (selectedCustomer as any).studentId) && (
                  <p className="text-indigo-800 flex items-center gap-2 font-mono font-bold bg-indigo-50/70 border border-indigo-100 p-2 rounded-md">
                    <span>🎓 Reg No: {selectedCustomer.registrationNumber || (selectedCustomer as any).customerRegNumber || (selectedCustomer as any).studentId}</span>
                  </p>
                )}
                {selectedCustomer.email && (
                  <p className="text-stone-600 flex items-center gap-2"><Mail className="w-4 h-4 text-stone-400 shrink-0" /> {selectedCustomer.email}</p>
                )}
                {selectedCustomer.notes && (
                  <p className="text-stone-500 text-xs italic bg-stone-50 border border-stone-100 rounded p-2">{selectedCustomer.notes}</p>
                )}
              </div>
            </div>

            {/* Bike-Care Reliability & Preferences */}
            {businessId && (
              <div className="px-6 py-4 border-b border-stone-100">
                <CustomerReliabilityCard businessId={businessId} customerId={selectedCustomer.id} />
              </div>
            )}

            {/* Bookings History list */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
              <h4 className="text-xs font-bold text-stone-400 uppercase tracking-widest flex items-center gap-1.5 mb-2 font-mono">
                <History className="w-4 h-4 text-stone-400" />
                Trip Records
              </h4>

              {bookingsLoading ? (
                <div className="space-y-3 animate-pulse">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="p-3 bg-stone-50 border border-stone-200/80 rounded-xl space-y-2">
                      <div className="flex justify-between items-center">
                        <div className="h-3 bg-stone-200 rounded w-28" />
                        <div className="h-4 bg-stone-100 rounded-full w-14" />
                      </div>
                      <div className="h-2.5 bg-stone-200 rounded w-36" />
                    </div>
                  ))}
                </div>
              ) : customerBookings.length === 0 ? (
                <div className="text-center text-xs text-stone-400 py-8">
                  No bookings recorded for this customer.
                </div>
              ) : (
                <div className="space-y-3">
                  {customerBookings.map((b) => (
                    <div key={b.id} className="p-4 border border-stone-200 rounded-lg space-y-2 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-bold text-[#1A4335]">{b.bookingCode}</span>
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          b.bookingStatus === 'COMPLETED' ? 'bg-emerald-50 text-emerald-800 border-emerald-100' :
                          b.bookingStatus === 'ACTIVE' ? 'bg-indigo-50 text-indigo-800 border-indigo-100' :
                          b.bookingStatus === 'CONFIRMED' ? 'bg-blue-50 text-blue-800 border-blue-100' :
                          b.bookingStatus === 'CANCELLED' ? 'bg-stone-100 text-stone-500 border-stone-200' :
                          'bg-amber-50 text-amber-800 border-amber-100'
                        }`}>
                          {b.bookingStatus}
                        </span>
                      </div>
                      <div className="text-stone-800 font-medium">{b.bikeCode} • {b.bikeName}</div>
                      <div className="text-stone-500 flex items-center gap-1 font-mono text-[10px]">
                        <CalendarDays className="w-3.5 h-3.5 text-stone-400" />
                        {(() => {
                          const startDate = parseToDate(b.scheduledStartAt) || new Date();
                          const returnDate = parseToDate(b.actualReturnAt);
                          return (
                            <>
                              {format(startDate, 'dd MMM yyyy')} |{' '}
                              {format(startDate, 'HH:mm')}
                              {returnDate && ` - ${format(returnDate, 'HH:mm')}`}
                            </>
                          );
                        })()}
                      </div>
                      {b.totalFare !== null && (
                        <div className="flex justify-between items-center pt-2 border-t border-stone-50 text-[11px] font-mono">
                          <span className="text-stone-400">Total Charged:</span>
                          <span className="font-bold text-stone-800">KES {b.totalFare}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Customer Confirmation Modal */}
      {deleteModalOpen && selectedCustomer && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-3">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-stone-900 mb-1">Delete Customer {selectedCustomer.name}?</h3>
            <p className="text-xs text-stone-500 mb-5">
              Are you sure you want to permanently delete <strong className="text-stone-800">{selectedCustomer.name}</strong> ({selectedCustomer.phone})? This will delete their customer profile. Note: customers with ongoing active rentals cannot be deleted.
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
                onClick={handleDeleteCustomer}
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
    </AdminGuard>
  );
}
