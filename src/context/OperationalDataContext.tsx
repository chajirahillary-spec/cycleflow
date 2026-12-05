'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useMemo,
  useCallback,
  useRef,
} from 'react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { Bike, Booking } from '@/lib/types';
import { useTenant } from './TenantContext';

export interface PlatformBusinessSummary {
  id: string;
  name: string;
  codePrefix?: string;
}

export interface OperationalDataContextType {
  bikes: Bike[];
  bookings: Booking[];
  bikesReady: boolean;
  bookingsReady: boolean;
  unreadCount: number;
  allPlatformBusinesses: PlatformBusinessSummary[];
  applyOptimisticBookingPatch: (bookingId: string, patch: Partial<Booking>) => () => void;
  applyOptimisticBikePatch: (bikeId: string, patch: Partial<Bike>) => () => void;
}

interface TenantMemoryCache {
  bikes: Bike[];
  bookings: Booking[];
  bikesReady: boolean;
  bookingsReady: boolean;
  unreadCount: number;
}

const tenantMemoryStore = new Map<string, TenantMemoryCache>();
let cachedPlatformBusinesses: PlatformBusinessSummary[] = [];

const OPS_BIKES_STORAGE_PREFIX = 'cf_ops_bikes_v1:';
const OPS_BOOKINGS_STORAGE_PREFIX = 'cf_ops_bookings_v1:';

/**
 * Recursively converts serialized `{ seconds, nanoseconds }` objects back into
 * genuine Firestore `Timestamp` instances so `.toDate()` and `.toMillis()` work at 0ms.
 */
function reviveTimestamps<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Timestamp || value instanceof Date) return value;

  if (Array.isArray(value)) {
    return value.map((item) => reviveTimestamps(item)) as unknown as T;
  }

  const obj = value as Record<string, any>;
  if (
    typeof obj.seconds === 'number' &&
    typeof obj.nanoseconds === 'number' &&
    Object.keys(obj).length <= 3
  ) {
    try {
      return new Timestamp(obj.seconds, obj.nanoseconds) as unknown as T;
    } catch {
      return value;
    }
  }

  const clone: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    clone[key] = reviveTimestamps(obj[key]);
  }
  return clone as T;
}

function readInitialTenantCache(businessId: string | null | undefined): TenantMemoryCache {
  if (!businessId) {
    return {
      bikes: [],
      bookings: [],
      bikesReady: false,
      bookingsReady: false,
      unreadCount: 0,
    };
  }

  const mem = tenantMemoryStore.get(businessId);
  if (mem) return mem;

  if (typeof window !== 'undefined') {
    try {
      const rawBikes = sessionStorage.getItem(OPS_BIKES_STORAGE_PREFIX + businessId);
      const rawBookings = sessionStorage.getItem(OPS_BOOKINGS_STORAGE_PREFIX + businessId);
      const parsedBikes = rawBikes ? reviveTimestamps<Bike[]>(JSON.parse(rawBikes)) : [];
      const parsedBookings = rawBookings ? reviveTimestamps<Booking[]>(JSON.parse(rawBookings)) : [];
      const hydrated: TenantMemoryCache = {
        bikes: parsedBikes,
        bookings: parsedBookings,
        bikesReady: Boolean(rawBikes),
        bookingsReady: Boolean(rawBookings),
        unreadCount: 0,
      };
      if (hydrated.bikesReady || hydrated.bookingsReady) {
        tenantMemoryStore.set(businessId, hydrated);
      }
      return hydrated;
    } catch {
      // Ignore storage errors
    }
  }

  return {
    bikes: [],
    bookings: [],
    bikesReady: false,
    bookingsReady: false,
    unreadCount: 0,
  };
}

function persistTenantSessionCache(businessId: string, keyPrefix: string, data: unknown) {
  if (typeof window === 'undefined' || !businessId) return;
  try {
    sessionStorage.setItem(keyPrefix + businessId, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

const OperationalDataContext = createContext<OperationalDataContextType>({
  bikes: [],
  bookings: [],
  bikesReady: false,
  bookingsReady: false,
  unreadCount: 0,
  allPlatformBusinesses: [],
  applyOptimisticBookingPatch: () => () => {},
  applyOptimisticBikePatch: () => () => {},
});

interface OperationalDataProviderProps {
  children: React.ReactNode;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isPlatformAdmin: boolean;
}

export function OperationalDataProvider({
  children,
  isAuthenticated,
  isAdmin,
  isPlatformAdmin,
}: OperationalDataProviderProps) {
  const { currentBusiness } = useTenant();
  const businessId = currentBusiness?.id || '';

  const initialCache = useMemo(() => readInitialTenantCache(businessId), [businessId]);

  const [bikes, setBikes] = useState<Bike[]>(() => initialCache.bikes);
  const [bookings, setBookings] = useState<Booking[]>(() => initialCache.bookings);
  const [bikesReady, setBikesReady] = useState<boolean>(() => initialCache.bikesReady);
  const [bookingsReady, setBookingsReady] = useState<boolean>(() => initialCache.bookingsReady);
  const [unreadCount, setUnreadCount] = useState<number>(() => initialCache.unreadCount);
  const [allPlatformBusinesses, setAllPlatformBusinesses] = useState<PlatformBusinessSummary[]>(
    () => cachedPlatformBusinesses
  );

  const activeBizRef = useRef(businessId);
  useEffect(() => {
    activeBizRef.current = businessId;
  }, [businessId]);

  // Sync state immediately when switching businesses
  useEffect(() => {
    if (!businessId) {
      setBikes([]);
      setBookings([]);
      setBikesReady(false);
      setBookingsReady(false);
      setUnreadCount(0);
      return;
    }
    const cached = readInitialTenantCache(businessId);
    setBikes(cached.bikes);
    setBookings(cached.bookings);
    setBikesReady(cached.bikesReady);
    setBookingsReady(cached.bookingsReady);
    setUnreadCount(cached.unreadCount);
  }, [businessId]);

  // Shared real-time listeners for active business (Bikes, Recent Bookings, Unread Notifications)
  useEffect(() => {
    if (!isAuthenticated || !isAdmin || !businessId) return;

    const updateMemStore = (patch: Partial<TenantMemoryCache>) => {
      const existing = tenantMemoryStore.get(businessId) || {
        bikes: [],
        bookings: [],
        bikesReady: false,
        bookingsReady: false,
        unreadCount: 0,
      };
      tenantMemoryStore.set(businessId, { ...existing, ...patch });
    };

    // 1. Bikes listener
    const bikesQuery = query(collection(db, 'bikes'), where('businessId', '==', businessId));
    const unsubBikes = onSnapshot(
      bikesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Bike));
        setBikes(list);
        setBikesReady(true);
        updateMemStore({ bikes: list, bikesReady: true });
        persistTenantSessionCache(businessId, OPS_BIKES_STORAGE_PREFIX, list);
      },
      (err) => {
        console.error('OperationalDataContext bikes listener error:', err);
        setBikesReady(true);
      }
    );

    // 2. Recent Bookings listener (200 most recent)
    const bookingsQuery = query(
      collection(db, 'bookings'),
      where('businessId', '==', businessId),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const unsubBookings = onSnapshot(
      bookingsQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Booking));
        setBookings(list);
        setBookingsReady(true);
        updateMemStore({ bookings: list, bookingsReady: true });
        // Persist top 60 bookings in sessionStorage for instant 0ms cold refresh
        persistTenantSessionCache(businessId, OPS_BOOKINGS_STORAGE_PREFIX, list.slice(0, 60));
      },
      (err) => {
        console.error('OperationalDataContext bookings listener error:', err);
        setBookingsReady(true);
      }
    );

    // 3. Unread notifications count listener (shared across SidebarLayout)
    const notifQuery = query(
      collection(db, 'notifications'),
      where('businessId', '==', businessId),
      where('read', '==', false),
      limit(99)
    );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snapshot) => {
        setUnreadCount(snapshot.size);
        updateMemStore({ unreadCount: snapshot.size });
      },
      (err) => {
        console.error('OperationalDataContext notifications listener error:', err);
      }
    );

    return () => {
      unsubBikes();
      unsubBookings();
      unsubNotifs();
    };
  }, [isAuthenticated, isAdmin, businessId]);

  // Platform Super-Admin businesses listener (shared across SidebarLayout)
  useEffect(() => {
    if (!isAuthenticated || !isPlatformAdmin) return;

    const unsubPlatform = onSnapshot(
      query(collection(db, 'businesses'), limit(100)),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          name: d.data().name || d.id,
          codePrefix: d.data().codePrefix || '',
        }));
        cachedPlatformBusinesses = list;
        setAllPlatformBusinesses(list);
      },
      (err) => {
        console.error('OperationalDataContext platform businesses error:', err);
      }
    );

    return () => unsubPlatform();
  }, [isAuthenticated, isPlatformAdmin]);

  // Optimistic mutation helper for bookings (returns rollback function)
  const applyOptimisticBookingPatch = useCallback(
    (bookingId: string, patch: Partial<Booking>) => {
      let previousBooking: Booking | undefined;

      setBookings((prev) => {
        const next = prev.map((b) => {
          if (b.id === bookingId) {
            previousBooking = b;
            return { ...b, ...patch };
          }
          return b;
        });
        if (activeBizRef.current) {
          const existing = tenantMemoryStore.get(activeBizRef.current);
          if (existing) {
            tenantMemoryStore.set(activeBizRef.current, { ...existing, bookings: next });
          }
        }
        return next;
      });

      return () => {
        if (!previousBooking) return;
        const restored = previousBooking;
        setBookings((prev) => {
          const rolledBack = prev.map((b) => (b.id === bookingId ? restored : b));
          if (activeBizRef.current) {
            const existing = tenantMemoryStore.get(activeBizRef.current);
            if (existing) {
              tenantMemoryStore.set(activeBizRef.current, { ...existing, bookings: rolledBack });
            }
          }
          return rolledBack;
        });
      };
    },
    []
  );

  // Optimistic mutation helper for bikes (returns rollback function)
  const applyOptimisticBikePatch = useCallback((bikeId: string, patch: Partial<Bike>) => {
    let previousBike: Bike | undefined;

    setBikes((prev) => {
      const next = prev.map((b) => {
        if (b.id === bikeId) {
          previousBike = b;
          return { ...b, ...patch };
        }
        return b;
      });
      if (activeBizRef.current) {
        const existing = tenantMemoryStore.get(activeBizRef.current);
        if (existing) {
          tenantMemoryStore.set(activeBizRef.current, { ...existing, bikes: next });
        }
      }
      return next;
    });

    return () => {
      if (!previousBike) return;
      const restored = previousBike;
      setBikes((prev) => {
        const rolledBack = prev.map((b) => (b.id === bikeId ? restored : b));
        if (activeBizRef.current) {
          const existing = tenantMemoryStore.get(activeBizRef.current);
          if (existing) {
            tenantMemoryStore.set(activeBizRef.current, { ...existing, bikes: rolledBack });
          }
        }
        return rolledBack;
      });
    };
  }, []);

  const contextValue = useMemo(
    () => ({
      bikes,
      bookings,
      bikesReady,
      bookingsReady,
      unreadCount,
      allPlatformBusinesses,
      applyOptimisticBookingPatch,
      applyOptimisticBikePatch,
    }),
    [
      bikes,
      bookings,
      bikesReady,
      bookingsReady,
      unreadCount,
      allPlatformBusinesses,
      applyOptimisticBookingPatch,
      applyOptimisticBikePatch,
    ]
  );

  return (
    <OperationalDataContext.Provider value={contextValue}>
      {children}
    </OperationalDataContext.Provider>
  );
}

export const useOperationalData = () => useContext(OperationalDataContext);
