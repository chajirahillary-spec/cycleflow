'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { collection, getDocs, query, where, Timestamp, limit } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { Booking, Bike, MaintenanceRecord, POSSale, Expense } from '@/lib/types';
import {
  getBookingPaidCashAmount,
  isPosSaleDoubleCountedWithBookingDrinks,
} from '@/lib/metrics/definitions';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  LineChart, 
  Line,
  Legend
} from 'recharts';
import { 
  TrendingUp, 
  Calendar, 
  Clock, 
  AlertTriangle, 
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Wrench,
  Layers,
  DollarSign,
  Lightbulb,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Sparkles,
  BarChart3,
  Filter,
  Check,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import IntelligenceDashboardTab from '@/components/intelligence/IntelligenceDashboardTab';
import { 
  format, 
  startOfDay, 
  endOfDay, 
  startOfWeek,
  endOfWeek,
  startOfMonth, 
  endOfMonth, 
  startOfYear, 
  endOfYear, 
  subDays, 
  subWeeks,
  subMonths, 
  subYears, 
  eachDayOfInterval, 
  eachMonthOfInterval,
  differenceInDays,
  parseISO
} from 'date-fns';
import { useTenant } from '@/context/TenantContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';

type FilterType = 
  | 'yesterday' 
  | 'today' 
  | 'this_week'
  | 'last_week'
  | '7d' 
  | '30d' 
  | 'prev_month' 
  | 'this_month' 
  | 'month' 
  | 'year' 
  | 'custom';

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DAYS_OF_WEEK = [
  { label: 'All 7 Days', value: 'ALL' },
  { label: 'Mon', fullName: 'Monday', value: 1 },
  { label: 'Tue', fullName: 'Tuesday', value: 2 },
  { label: 'Wed', fullName: 'Wednesday', value: 3 },
  { label: 'Thu', fullName: 'Thursday', value: 4 },
  { label: 'Fri', fullName: 'Friday', value: 5 },
  { label: 'Sat', fullName: 'Saturday', value: 6 },
  { label: 'Sun', fullName: 'Sunday', value: 0 },
];

interface AssetYieldItem {
  id: string;
  bikeCode: string;
  name: string;
  category: string;
  periodRentals: number;
  periodRevenue: number;
  periodMaintenanceCost: number;
  periodNetYield: number;
  lifetimeRentals: number;
  lifetimeRevenue: number;
  lifetimeMaintenanceCost: number;
  lifetimeNetYield: number;
}

export default function AnalyticsPage() {
  const { currentBusiness, formatCurrency } = useTenant();
  const { isRevealed, mask } = useFinancialPrivacy();

  // Timeframe, Weekly, and Day-of-Week Filter States
  const now = new Date();
  const [filterType, setFilterType] = useState<FilterType>('30d');
  const [selectedYear, setSelectedYear] = useState<number>(() => now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => (now.getMonth() === 0 ? 11 : now.getMonth() - 1));
  const [monthWeek, setMonthWeek] = useState<'ALL' | 'W1' | 'W2' | 'W3' | 'W4' | 'W5'>('ALL');
  const [selectedDayOfWeek, setSelectedDayOfWeek] = useState<'ALL' | number>('ALL');
  const [customStartDate, setCustomStartDate] = useState<string>(() => format(subDays(now, 30), 'yyyy-MM-dd'));
  const [customEndDate, setCustomEndDate] = useState<string>(() => format(now, 'yyyy-MM-dd'));
  const [activeTab, setActiveTab] = useState<'overview' | 'operations' | 'fleet' | 'intelligence' | 'damage-queue' | 'all'>('overview');

  // Raw Data from Firestore (unfiltered by selectedDayOfWeek so day pills filter client-side)
  const [rawBookings, setRawBookings] = useState<Booking[]>([]);
  const [rawPosSales, setRawPosSales] = useState<POSSale[]>([]);
  const [rawExpenses, setRawExpenses] = useState<Expense[]>([]);
  const [allMaintenance, setAllMaintenance] = useState<MaintenanceRecord[]>([]);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const bikesCacheRef = useRef<Record<string, Bike[]>>({});
  const [loading, setLoading] = useState(true);

  const businessId = currentBusiness?.id;

  // Available Years for Selection
  const availableYears = useMemo(() => {
    const currentYr = new Date().getFullYear();
    return [currentYr - 3, currentYr - 2, currentYr - 1, currentYr, currentYr + 1];
  }, []);

  // Compute active date boundaries, comparison period, granularity, and base labels (decoupled from selectedDayOfWeek)
  const baseDateRangeMeta = useMemo(() => {
    const current = new Date();
    let start: Date;
    let end: Date;
    let priorStart: Date;
    let priorEnd: Date;
    let granularity: 'hourly' | 'daily' | 'monthly' = 'daily';
    let baseRangeLabel = '';
    let priorLabel = '';

    switch (filterType) {
      case 'yesterday': {
        const yest = subDays(current, 1);
        start = startOfDay(yest);
        end = endOfDay(yest);
        priorStart = startOfDay(subDays(yest, 1));
        priorEnd = endOfDay(subDays(yest, 1));
        granularity = 'hourly';
        baseRangeLabel = `Yesterday (${format(start, 'dd MMM yyyy')})`;
        priorLabel = `Day Before (${format(priorStart, 'dd MMM')})`;
        break;
      }
      case 'today': {
        start = startOfDay(current);
        end = endOfDay(current);
        priorStart = startOfDay(subDays(current, 1));
        priorEnd = endOfDay(subDays(current, 1));
        granularity = 'hourly';
        baseRangeLabel = `Today (${format(start, 'dd MMM yyyy')})`;
        priorLabel = `Yesterday (${format(priorStart, 'dd MMM')})`;
        break;
      }
      case 'this_week': {
        start = startOfWeek(current, { weekStartsOn: 1 });
        end = endOfWeek(current, { weekStartsOn: 1 });
        const lastWk = subWeeks(current, 1);
        priorStart = startOfWeek(lastWk, { weekStartsOn: 1 });
        priorEnd = endOfWeek(lastWk, { weekStartsOn: 1 });
        granularity = 'daily';
        baseRangeLabel = `This Week (${format(start, 'dd MMM')} – ${format(end, 'dd MMM yyyy')})`;
        priorLabel = 'Past Week';
        break;
      }
      case 'last_week': {
        const lastWk = subWeeks(current, 1);
        start = startOfWeek(lastWk, { weekStartsOn: 1 });
        end = endOfWeek(lastWk, { weekStartsOn: 1 });
        const twoWksAgo = subWeeks(lastWk, 1);
        priorStart = startOfWeek(twoWksAgo, { weekStartsOn: 1 });
        priorEnd = endOfWeek(twoWksAgo, { weekStartsOn: 1 });
        granularity = 'daily';
        baseRangeLabel = `Past Week (${format(start, 'dd MMM')} – ${format(end, 'dd MMM yyyy')})`;
        priorLabel = 'Prior Week';
        break;
      }
      case 'prev_month': {
        const prevM = subMonths(current, 1);
        const fullMStart = startOfMonth(prevM);
        const fullMEnd = endOfMonth(prevM);

        if (monthWeek !== 'ALL') {
          const maxDay = fullMEnd.getDate();
          let sDay = 1, eDay = 7;
          if (monthWeek === 'W2') { sDay = 8; eDay = 14; }
          if (monthWeek === 'W3') { sDay = 15; eDay = 21; }
          if (monthWeek === 'W4') { sDay = 22; eDay = 28; }
          if (monthWeek === 'W5') { sDay = 29; eDay = maxDay; }
          start = startOfDay(new Date(prevM.getFullYear(), prevM.getMonth(), sDay));
          end = endOfDay(new Date(prevM.getFullYear(), prevM.getMonth(), eDay));
          priorStart = startOfDay(subDays(start, 7));
          priorEnd = endOfDay(subDays(start, 1));
          baseRangeLabel = `Previous Month (${format(fullMStart, 'MMMM yyyy')}) • Week ${monthWeek.slice(1)}`;
          priorLabel = 'Prior 7 Days';
        } else {
          start = fullMStart;
          end = fullMEnd;
          const twoMonthsAgo = subMonths(prevM, 1);
          priorStart = startOfMonth(twoMonthsAgo);
          priorEnd = endOfMonth(twoMonthsAgo);
          baseRangeLabel = `Previous Month (${format(start, 'MMMM yyyy')})`;
          priorLabel = `Prior Month (${format(priorStart, 'MMM yyyy')})`;
        }
        granularity = 'daily';
        break;
      }
      case 'this_month': {
        const fullMStart = startOfMonth(current);
        const fullMEnd = endOfMonth(current);

        if (monthWeek !== 'ALL') {
          const maxDay = fullMEnd.getDate();
          let sDay = 1, eDay = 7;
          if (monthWeek === 'W2') { sDay = 8; eDay = 14; }
          if (monthWeek === 'W3') { sDay = 15; eDay = 21; }
          if (monthWeek === 'W4') { sDay = 22; eDay = 28; }
          if (monthWeek === 'W5') { sDay = 29; eDay = maxDay; }
          start = startOfDay(new Date(current.getFullYear(), current.getMonth(), sDay));
          end = endOfDay(new Date(current.getFullYear(), current.getMonth(), eDay));
          priorStart = startOfDay(subDays(start, 7));
          priorEnd = endOfDay(subDays(start, 1));
          baseRangeLabel = `This Month (${format(fullMStart, 'MMMM yyyy')}) • Week ${monthWeek.slice(1)}`;
          priorLabel = 'Prior 7 Days';
        } else {
          start = fullMStart;
          end = endOfDay(current);
          const prevM = subMonths(current, 1);
          priorStart = startOfMonth(prevM);
          priorEnd = endOfMonth(prevM);
          baseRangeLabel = `This Month (${format(start, 'MMMM yyyy')})`;
          priorLabel = `Last Month (${format(priorStart, 'MMM yyyy')})`;
        }
        granularity = 'daily';
        break;
      }
      case 'month': {
        const monthRef = new Date(selectedYear, selectedMonth, 1);
        const fullMStart = startOfMonth(monthRef);
        const fullMEnd = endOfMonth(monthRef);

        if (monthWeek !== 'ALL') {
          const maxDay = fullMEnd.getDate();
          let sDay = 1, eDay = 7;
          if (monthWeek === 'W2') { sDay = 8; eDay = 14; }
          if (monthWeek === 'W3') { sDay = 15; eDay = 21; }
          if (monthWeek === 'W4') { sDay = 22; eDay = 28; }
          if (monthWeek === 'W5') { sDay = 29; eDay = maxDay; }
          start = startOfDay(new Date(selectedYear, selectedMonth, sDay));
          end = endOfDay(new Date(selectedYear, selectedMonth, eDay));
          priorStart = startOfDay(subDays(start, 7));
          priorEnd = endOfDay(subDays(start, 1));
          baseRangeLabel = `${FULL_MONTH_NAMES[selectedMonth]} ${selectedYear} • Week ${monthWeek.slice(1)}`;
          priorLabel = 'Prior 7 Days';
        } else {
          start = fullMStart;
          end = fullMEnd;
          const priorMonthRef = subMonths(monthRef, 1);
          priorStart = startOfMonth(priorMonthRef);
          priorEnd = endOfMonth(priorMonthRef);
          baseRangeLabel = `${FULL_MONTH_NAMES[selectedMonth]} ${selectedYear}`;
          priorLabel = `vs ${format(priorStart, 'MMMM yyyy')}`;
        }
        granularity = 'daily';
        break;
      }
      case 'year': {
        const yearRef = new Date(selectedYear, 0, 1);
        start = startOfYear(yearRef);
        end = endOfYear(yearRef);
        const priorYearRef = subYears(yearRef, 1);
        priorStart = startOfYear(priorYearRef);
        priorEnd = endOfYear(priorYearRef);
        granularity = 'monthly';
        baseRangeLabel = `Full Year ${selectedYear} (Jan – Dec)`;
        priorLabel = `vs Year ${selectedYear - 1}`;
        break;
      }
      case '7d': {
        start = startOfDay(subDays(current, 6));
        end = endOfDay(current);
        priorStart = startOfDay(subDays(start, 7));
        priorEnd = endOfDay(subDays(start, 1));
        granularity = 'daily';
        baseRangeLabel = `Past 7 Days (${format(start, 'dd MMM')} – ${format(end, 'dd MMM yyyy')})`;
        priorLabel = 'Prior 7 Days';
        break;
      }
      case 'custom': {
        try {
          const parsedStart = parseISO(customStartDate);
          const parsedEnd = parseISO(customEndDate);
          start = startOfDay(parsedStart);
          end = endOfDay(parsedEnd);
          const diffDays = Math.max(1, differenceInDays(end, start) + 1);
          priorStart = startOfDay(subDays(start, diffDays));
          priorEnd = endOfDay(subDays(start, 1));
          granularity = diffDays <= 2 ? 'hourly' : (diffDays > 90 ? 'monthly' : 'daily');
          baseRangeLabel = `${format(start, 'dd MMM yyyy')} – ${format(end, 'dd MMM yyyy')}`;
          priorLabel = `Prior ${diffDays} Days`;
        } catch {
          start = startOfDay(subDays(current, 30));
          end = endOfDay(current);
          priorStart = startOfDay(subDays(start, 30));
          priorEnd = endOfDay(subDays(start, 1));
          granularity = 'daily';
          baseRangeLabel = 'Past 30 Days';
          priorLabel = 'Prior 30 Days';
        }
        break;
      }
      case '30d':
      default: {
        start = startOfDay(subDays(current, 29));
        end = endOfDay(current);
        priorStart = startOfDay(subDays(start, 30));
        priorEnd = endOfDay(subDays(start, 1));
        granularity = 'daily';
        baseRangeLabel = `Past 30 Days (${format(start, 'dd MMM')} – ${format(end, 'dd MMM yyyy')})`;
        priorLabel = 'Prior 30 Days';
        break;
      }
    }

    return {
      startDate: start,
      endDate: end,
      priorStartDate: priorStart,
      priorEndDate: priorEnd,
      granularity,
      baseRangeLabel,
      priorLabel,
    };
  }, [filterType, selectedYear, selectedMonth, monthWeek, customStartDate, customEndDate]);

  const dateRangeMeta = useMemo(() => {
    let rangeLabel = baseDateRangeMeta.baseRangeLabel;
    if (selectedDayOfWeek !== 'ALL') {
      const match = DAYS_OF_WEEK.find(d => d.value === selectedDayOfWeek);
      rangeLabel += ` • ${match?.fullName || 'Day'}s Only`;
    }
    return {
      ...baseDateRangeMeta,
      rangeLabel,
    };
  }, [baseDateRangeMeta, selectedDayOfWeek]);

  // Step Month Navigation
  const stepPrevMonth = () => {
    setFilterType('month');
    setMonthWeek('ALL');
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear(y => y - 1);
    } else {
      setSelectedMonth(m => m - 1);
    }
  };

  const stepNextMonth = () => {
    setFilterType('month');
    setMonthWeek('ALL');
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear(y => y + 1);
    } else {
      setSelectedMonth(m => m + 1);
    }
  };

  const resetAllFilters = () => {
    setFilterType('30d');
    setMonthWeek('ALL');
    setSelectedDayOfWeek('ALL');
  };

  // Cache bikes per businessId instead of re-fetching on every date filter change
  useEffect(() => {
    if (!businessId) return;
    let isMounted = true;

    if (bikesCacheRef.current[businessId]) {
      setBikes(bikesCacheRef.current[businessId]);
      return;
    }

    const fetchBikesForBusiness = async () => {
      try {
        const bikesQuery = query(
          collection(db, 'bikes'),
          where('businessId', '==', businessId)
        );
        const bikesSnap = await getDocs(bikesQuery);
        const bikesList: Bike[] = [];
        bikesSnap.forEach((doc) => {
          bikesList.push({ id: doc.id, ...doc.data() } as Bike);
        });
        bikesCacheRef.current[businessId] = bikesList;
        if (isMounted) setBikes(bikesList);
      } catch (err) {
        console.error('Failed to load fleet bikes for analytics:', err);
      }
    };

    fetchBikesForBusiness();
    return () => {
      isMounted = false;
    };
  }, [businessId]);

  // Fetch Analytics Data (decoupled from selectedDayOfWeek)
  useEffect(() => {
    if (!businessId) return;

    let isMounted = true;

    const fetchAnalytics = async () => {
      setLoading(true);
      try {
        const { endDate, priorStartDate } = baseDateRangeMeta;

        // 1. Fetch Bookings, Maintenance (capped at 300), POS Sales, and Expenses in parallel
        const bookingsQuery = query(
          collection(db, 'bookings'),
          where('businessId', '==', businessId),
          where('createdAt', '>=', Timestamp.fromDate(priorStartDate)),
          where('createdAt', '<=', Timestamp.fromDate(endDate))
        );

        const maintQuery = query(
          collection(db, 'maintenance'),
          where('businessId', '==', businessId),
          limit(300)
        );

        const posQuery = query(
          collection(db, 'businesses', businessId, 'pos_sales'),
          where('createdAt', '>=', Timestamp.fromDate(priorStartDate)),
          where('createdAt', '<=', Timestamp.fromDate(endDate))
        );

        const expQuery = query(
          collection(db, 'businesses', businessId, 'expenses'),
          where('date', '>=', Timestamp.fromDate(priorStartDate)),
          where('date', '<=', Timestamp.fromDate(endDate))
        );

        const [bookingsSnap, maintSnap, posSnap, expSnap] = await Promise.all([
          getDocs(bookingsQuery),
          getDocs(maintQuery),
          getDocs(posQuery),
          getDocs(expQuery),
        ]);

        if (!isMounted) return;

        const fetchedBookings: Booking[] = [];
        bookingsSnap.forEach((doc) => {
          fetchedBookings.push({ id: doc.id, ...doc.data() } as Booking);
        });
        setRawBookings(fetchedBookings);

        const fetchedMaint: MaintenanceRecord[] = [];
        maintSnap.forEach((doc) => {
          fetchedMaint.push({ id: doc.id, ...doc.data() } as MaintenanceRecord);
        });
        setAllMaintenance(fetchedMaint);

        const fetchedPos: POSSale[] = [];
        posSnap.forEach((doc) => {
          fetchedPos.push({ id: doc.id, ...doc.data() } as POSSale);
        });
        setRawPosSales(fetchedPos);

        const fetchedExp: Expense[] = [];
        expSnap.forEach((doc) => {
          fetchedExp.push({ id: doc.id, ...doc.data() } as Expense);
        });
        setRawExpenses(fetchedExp);
      } catch (err) {
        console.error('Failed to load analytics data:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchAnalytics();

    return () => {
      isMounted = false;
    };
  }, [businessId, baseDateRangeMeta]);

  // Filter raw collections by date range & selectedDayOfWeek via useMemo
  const { currentBookings, priorBookings } = useMemo(() => {
    const { startDate, endDate, priorStartDate } = baseDateRangeMeta;
    const cur: Booking[] = [];
    const pri: Booking[] = [];

    rawBookings.forEach((b) => {
      const dt = b.createdAt?.toDate ? b.createdAt.toDate() : (b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null);
      if (!dt) return;
      if (selectedDayOfWeek !== 'ALL' && dt.getDay() !== selectedDayOfWeek) return;

      if (dt >= startDate && dt <= endDate) {
        cur.push(b);
      } else if (dt >= priorStartDate && dt < startDate) {
        pri.push(b);
      }
    });

    return { currentBookings: cur, priorBookings: pri };
  }, [rawBookings, baseDateRangeMeta, selectedDayOfWeek]);

  const { periodMaintenance, priorMaintenance } = useMemo(() => {
    const { startDate, endDate, priorStartDate } = baseDateRangeMeta;
    const cur: MaintenanceRecord[] = [];
    const pri: MaintenanceRecord[] = [];

    allMaintenance.forEach((m) => {
      const dt = m.dateReported?.toDate ? m.dateReported.toDate() : (m.createdAt?.toDate ? m.createdAt.toDate() : null);
      if (!dt) return;
      if (selectedDayOfWeek !== 'ALL' && dt.getDay() !== selectedDayOfWeek) return;

      if (dt >= startDate && dt <= endDate) {
        cur.push(m);
      } else if (dt >= priorStartDate && dt < startDate) {
        pri.push(m);
      }
    });

    return { periodMaintenance: cur, priorMaintenance: pri };
  }, [allMaintenance, baseDateRangeMeta, selectedDayOfWeek]);

  const { currentPosSales, priorPosSales } = useMemo(() => {
    const { startDate, endDate, priorStartDate } = baseDateRangeMeta;
    const cur: POSSale[] = [];
    const pri: POSSale[] = [];

    rawPosSales.forEach((s) => {
      const dt = s.createdAt?.toDate ? s.createdAt.toDate() : null;
      if (!dt) return;
      if (selectedDayOfWeek !== 'ALL' && dt.getDay() !== selectedDayOfWeek) return;

      if (dt >= startDate && dt <= endDate) {
        cur.push(s);
      } else if (dt >= priorStartDate && dt < startDate) {
        pri.push(s);
      }
    });

    return { currentPosSales: cur, priorPosSales: pri };
  }, [rawPosSales, baseDateRangeMeta, selectedDayOfWeek]);

  const { currentExpenses, priorExpenses } = useMemo(() => {
    const { startDate, endDate, priorStartDate } = baseDateRangeMeta;
    const cur: Expense[] = [];
    const pri: Expense[] = [];

    rawExpenses.forEach((e) => {
      const dt = e.date?.toDate ? e.date.toDate() : null;
      if (!dt) return;
      if (selectedDayOfWeek !== 'ALL' && dt.getDay() !== selectedDayOfWeek) return;

      if (dt >= startDate && dt <= endDate) {
        cur.push(e);
      } else if (dt >= priorStartDate && dt < startDate) {
        pri.push(e);
      }
    });

    return { currentExpenses: cur, priorExpenses: pri };
  }, [rawExpenses, baseDateRangeMeta, selectedDayOfWeek]);

  // Aggregate Trends (Hourly, Daily, or Monthly based on granularity)
  const trendsData = useMemo(() => {
    const { startDate, endDate, granularity } = dateRangeMeta;

    if (granularity === 'hourly') {
      const hoursMap: Record<number, { date: string; revenue: number; rentals: number }> = {};
      for (let hr = 6; hr <= 22; hr++) {
        const label = `${String(hr).padStart(2, '0')}:00`;
        hoursMap[hr] = { date: label, revenue: 0, rentals: 0 };
      }

      currentBookings.forEach((b) => {
        if (b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID') {
          const retTime = b.actualReturnAt?.toDate ? b.actualReturnAt.toDate() : b.scheduledStartAt?.toDate?.();
          if (retTime) {
            const hr = retTime.getHours();
            if (hoursMap[hr]) {
              hoursMap[hr].revenue += getBookingPaidCashAmount(b);
            }
          }
        }
        const startTime = b.actualStartAt?.toDate ? b.actualStartAt.toDate() : b.scheduledStartAt?.toDate?.();
        if (startTime) {
          const hr = startTime.getHours();
          if (hoursMap[hr]) {
            hoursMap[hr].rentals += 1;
          }
        }
      });

      currentPosSales.forEach((s) => {
        if (s.isInternal || s.saleType === 'internal_maintenance' || s.paymentStatus !== 'PAID' || isPosSaleDoubleCountedWithBookingDrinks(s)) return;
        const dt = s.createdAt?.toDate ? s.createdAt.toDate() : null;
        if (dt) {
          const hr = dt.getHours();
          if (hoursMap[hr]) {
            hoursMap[hr].revenue += Number(s.totalAmount) || 0;
          }
        }
      });

      return Object.values(hoursMap);
    }

    if (granularity === 'monthly') {
      const months = eachMonthOfInterval({ start: startDate, end: endDate });
      const trendsMap: Record<string, { date: string; revenue: number; rentals: number }> = {};

      months.forEach((m) => {
        const key = format(m, 'yyyy-MM');
        const label = format(m, 'MMM');
        trendsMap[key] = { date: label, revenue: 0, rentals: 0 };
      });

      currentBookings.forEach((b) => {
        if (b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID') {
          const ret = b.actualReturnAt?.toDate ? b.actualReturnAt.toDate() : b.scheduledStartAt?.toDate?.();
          if (ret) {
            const k = format(ret, 'yyyy-MM');
            if (trendsMap[k]) {
              trendsMap[k].revenue += getBookingPaidCashAmount(b);
            }
          }
        }
        const st = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null;
        if (st) {
          const k = format(st, 'yyyy-MM');
          if (trendsMap[k]) {
            trendsMap[k].rentals += 1;
          }
        }
      });

      currentPosSales.forEach((s) => {
        if (s.isInternal || s.saleType === 'internal_maintenance' || s.paymentStatus !== 'PAID' || isPosSaleDoubleCountedWithBookingDrinks(s)) return;
        const dt = s.createdAt?.toDate ? s.createdAt.toDate() : null;
        if (dt) {
          const k = format(dt, 'yyyy-MM');
          if (trendsMap[k]) {
            trendsMap[k].revenue += Number(s.totalAmount) || 0;
          }
        }
      });

      return Object.values(trendsMap);
    }

    // Default: Daily Interval
    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const trendsMap: Record<string, { date: string; revenue: number; rentals: number }> = {};

    days.forEach((day) => {
      // If Day-of-week is selected, only seed matching days
      if (selectedDayOfWeek !== 'ALL' && day.getDay() !== selectedDayOfWeek) return;

      const key = format(day, 'yyyy-MM-dd');
      const label = format(day, 'MMM d');
      trendsMap[key] = { date: label, revenue: 0, rentals: 0 };
    });

    currentBookings.forEach((b) => {
      if (b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID') {
        const ret = b.actualReturnAt?.toDate ? b.actualReturnAt.toDate() : b.scheduledStartAt?.toDate?.();
        if (ret) {
          const k = format(ret, 'yyyy-MM-dd');
          if (trendsMap[k]) {
            trendsMap[k].revenue += getBookingPaidCashAmount(b);
          }
        }
      }
      const st = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null;
      if (st) {
        const k = format(st, 'yyyy-MM-dd');
        if (trendsMap[k]) {
          trendsMap[k].rentals += 1;
        }
      }
    });

    currentPosSales.forEach((s) => {
      if (s.isInternal || s.saleType === 'internal_maintenance' || s.paymentStatus !== 'PAID' || isPosSaleDoubleCountedWithBookingDrinks(s)) return;
      const dt = s.createdAt?.toDate ? s.createdAt.toDate() : null;
      if (dt) {
        const k = format(dt, 'yyyy-MM-dd');
        if (trendsMap[k]) {
          trendsMap[k].revenue += Number(s.totalAmount) || 0;
        }
      }
    });

    return Object.values(trendsMap);
  }, [dateRangeMeta, currentBookings, currentPosSales, selectedDayOfWeek]);

  // Peak Rental Hours
  const peakHoursData = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, i) => ({
      hour: `${String(i).padStart(2, '0')}:00`,
      count: 0
    }));

    currentBookings.forEach((b) => {
      let start: Date | null = null;
      if (b.actualStartAt?.toDate) {
        start = b.actualStartAt.toDate();
      } else if (b.scheduledStartAt?.toDate) {
        start = b.scheduledStartAt.toDate();
      }
      if (start) {
        const hr = start.getHours();
        if (hours[hr]) {
          hours[hr].count += 1;
        }
      }
    });

    return hours.slice(6, 23);
  }, [currentBookings]);

  // Peak Days of Week
  const peakDaysData = useMemo(() => {
    const daysMap = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const days = daysMap.map(day => ({ day, count: 0 }));

    currentBookings.forEach((b) => {
      const start = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null;
      if (start) {
        const dayIndex = start.getDay();
        days[dayIndex].count += 1;
      }
    });

    return [days[1], days[2], days[3], days[4], days[5], days[6], days[0]];
  }, [currentBookings]);

  // Duration Distribution Breakdown
  const durationData = useMemo(() => {
    const buckets = [
      { label: '< 30 min', min: 0, max: 30, count: 0, revenue: 0 },
      { label: '30-60 min', min: 30, max: 60, count: 0, revenue: 0 },
      { label: '1-2 hrs', min: 60, max: 120, count: 0, revenue: 0 },
      { label: '2-4 hrs', min: 120, max: 240, count: 0, revenue: 0 },
      { label: '4+ hrs', min: 240, max: Infinity, count: 0, revenue: 0 },
    ];

    currentBookings.forEach((b) => {
      if (b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID' && b.actualStartAt && b.actualReturnAt) {
        const diffMin = (b.actualReturnAt.toDate().getTime() - b.actualStartAt.toDate().getTime()) / 60000;
        const fare = getBookingPaidCashAmount(b);
        const bucket = buckets.find(bk => diffMin >= bk.min && diffMin < bk.max);
        if (bucket) {
          bucket.count += 1;
          bucket.revenue += fare;
        }
      }
    });

    return buckets;
  }, [currentBookings]);

  // Daypart Revenue & Demand Analysis
  const daypartData = useMemo(() => {
    const dayparts = [
      { name: 'Morning (6am-12pm)', startHour: 6, endHour: 12, rentals: 0, revenue: 0 },
      { name: 'Afternoon (12pm-5pm)', startHour: 12, endHour: 17, rentals: 0, revenue: 0 },
      { name: 'Evening (5pm-10pm)', startHour: 17, endHour: 22, rentals: 0, revenue: 0 },
      { name: 'Night / Off-Peak', startHour: 22, endHour: 6, rentals: 0, revenue: 0 },
    ];

    currentBookings.forEach((b) => {
      const start = b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null;
      if (!start) return;
      const hr = start.getHours();
      const fare = b.paymentStatus === 'PAID' ? getBookingPaidCashAmount(b) : 0;

      let dp = dayparts.find(d => {
        if (d.startHour < d.endHour) return hr >= d.startHour && hr < d.endHour;
        return hr >= d.startHour || hr < d.endHour;
      });
      if (dp) {
        dp.rentals += 1;
        if (b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID') dp.revenue += fare;
      }
    });

    return dayparts.filter(d => d.rentals > 0 || d.revenue > 0);
  }, [currentBookings]);

  // Fleet Net Asset Yield
  const assetYieldData = useMemo(() => {
    const periodMaintCostMap: Record<string, number> = {};
    periodMaintenance.forEach(m => {
      if (m.bikeId) {
        periodMaintCostMap[m.bikeId] = (periodMaintCostMap[m.bikeId] || 0) + (Number(m.totalCost) || 0);
      }
    });

    const lifetimeMaintCostMap: Record<string, number> = {};
    allMaintenance.forEach(m => {
      if (m.bikeId) {
        lifetimeMaintCostMap[m.bikeId] = (lifetimeMaintCostMap[m.bikeId] || 0) + (Number(m.totalCost) || 0);
      }
    });

    const periodBikeRevenueMap: Record<string, number> = {};
    const periodBikeRentalsMap: Record<string, number> = {};

    currentBookings.forEach(b => {
      if (b.bikeId) {
        periodBikeRentalsMap[b.bikeId] = (periodBikeRentalsMap[b.bikeId] || 0) + 1;
        if (b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID') {
          periodBikeRevenueMap[b.bikeId] = (periodBikeRevenueMap[b.bikeId] || 0) + getBookingPaidCashAmount(b);
        }
      }
    });

    return bikes
      .filter(b => b.status !== 'RETIRED')
      .map(b => {
        const periodRev = periodBikeRevenueMap[b.id] || 0;
        const periodMaint = periodMaintCostMap[b.id] || 0;
        const periodNet = periodRev - periodMaint;

        const lifeRev = b.totalRevenue || 0;
        const lifeMaint = lifetimeMaintCostMap[b.id] || 0;
        const lifeNet = lifeRev - lifeMaint;

        return {
          id: b.id,
          bikeCode: b.bikeCode,
          name: b.name,
          category: b.category,
          periodRentals: periodBikeRentalsMap[b.id] || 0,
          periodRevenue: periodRev,
          periodMaintenanceCost: periodMaint,
          periodNetYield: periodNet,
          lifetimeRentals: b.totalRentals || 0,
          lifetimeRevenue: lifeRev,
          lifetimeMaintenanceCost: lifeMaint,
          lifetimeNetYield: lifeNet,
        };
      })
      .sort((a, b) => b.periodRevenue !== a.periodRevenue ? b.periodRevenue - a.periodRevenue : b.periodNetYield - a.periodNetYield);
  }, [bikes, currentBookings, periodMaintenance, allMaintenance]);

  // Top Performing & Under-utilized bikes in current period
  const { topBikes, isTopFallback, bottomBikes } = useMemo(() => {
    const yieldData = assetYieldData;

    const topByPeriod = [...yieldData]
      .filter(b => b.periodRevenue > 0)
      .sort((a, b) => b.periodRevenue - a.periodRevenue)
      .slice(0, 3);

    const fallbackTop = [...yieldData]
      .sort((a, b) => b.lifetimeRevenue - a.lifetimeRevenue)
      .slice(0, 3);

    const bottomByPeriod = [...yieldData]
      .sort((a, b) => a.periodRentals - b.periodRentals)
      .slice(0, 3);

    return {
      topBikes: topByPeriod.length > 0 ? topByPeriod : fallbackTop,
      isTopFallback: topByPeriod.length === 0,
      bottomBikes: bottomByPeriod,
    };
  }, [assetYieldData]);

  // Current Period Financials (strictly count verified PAID monetary collections, never double-counting booking drinks)
  const completedBookings = currentBookings.filter(b => b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID');
  const rentalRevenue = completedBookings.reduce((sum, b) => sum + getBookingPaidCashAmount(b), 0);
  const posRevenue = currentPosSales
    .filter(s => !s.isInternal && s.saleType !== 'internal_maintenance' && s.paymentStatus === 'PAID' && !isPosSaleDoubleCountedWithBookingDrinks(s))
    .reduce((sum, s) => sum + (Number(s.totalAmount) || 0), 0);
  const totalRevenue = rentalRevenue + posRevenue;

  const totalMaintenanceCost = periodMaintenance.reduce(
    (sum, m) => sum + (Number(m.totalCost) || ((Number(m.laborCost) || 0) + (Number(m.partsCost) || 0))), 
    0
  );
  const totalOperatingExpenses = currentExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const totalOutflow = totalOperatingExpenses + totalMaintenanceCost;
  const netRevenue = totalRevenue - totalOutflow;
  const totalEvents = currentBookings.length + currentPosSales.filter(s => !s.isInternal && s.saleType !== 'internal_maintenance').length;

  // Fleet Utilization
  const activeBikes = bikes.filter(b => b.status !== 'RETIRED');
  const rentedBikesCount = activeBikes.filter(b => b.status === 'RENTED').length;
  const currentUtilization = activeBikes.length > 0 
    ? Math.round((rentedBikesCount / activeBikes.length) * 100) 
    : 0;

  // Prior Period Comparison (Velocity)
  const priorCompletedBookings = priorBookings.filter(b => b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'PAID');
  const priorRentalRevenue = priorCompletedBookings.reduce((sum, b) => sum + getBookingPaidCashAmount(b), 0);
  const priorPosRevenue = priorPosSales
    .filter(s => !s.isInternal && s.saleType !== 'internal_maintenance' && s.paymentStatus === 'PAID' && !isPosSaleDoubleCountedWithBookingDrinks(s))
    .reduce((sum, s) => sum + (Number(s.totalAmount) || 0), 0);
  const priorTotalRevenue = priorRentalRevenue + priorPosRevenue;

  const revenueChange = priorTotalRevenue > 0 
    ? Math.round(((totalRevenue - priorTotalRevenue) / priorTotalRevenue) * 100) 
    : null;
  const rentalsChange = priorBookings.length > 0 
    ? Math.round(((currentBookings.length - priorBookings.length) / priorBookings.length) * 100) 
    : null;

  const prevMonthDate = subMonths(new Date(), 1);
  const prevMonthName = format(prevMonthDate, 'MMM yyyy');
  const isMonthMode = filterType === 'month' || filterType === 'prev_month' || filterType === 'this_month';

  return (
    <AdminGuard requiredPermission="VIEW_ANALYTICS">
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-stone-900 font-heading flex items-center gap-2">
                <span>Analytics & Intelligence</span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold border border-emerald-200">
                  Live Audit
                </span>
              </h1>
              <p className="text-xs text-stone-500 font-mono mt-0.5">
                Trace revenue trajectories, operational peaks, fleet yield, and period-over-period performance.
              </p>
            </div>
          </div>

          {/* VIEW NAVIGATION TABS */}
          <div className="flex items-center p-1 bg-stone-100/90 rounded-xl overflow-x-auto no-scrollbar gap-1 max-w-3xl w-full">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'overview'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5 text-emerald-700" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('operations')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'operations'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-amber-600" />
              <span>Operations</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('fleet')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'fleet'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <DollarSign className="w-3.5 h-3.5 text-blue-600" />
              <span>Fleet Yield</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('intelligence')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'intelligence'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>Intelligence</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('damage-queue')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'damage-queue'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
              <span>Damage Queue</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`hidden sm:flex py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer items-center justify-center gap-1.5 ${
                activeTab === 'all'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-stone-500" />
              <span>All Views</span>
            </button>
          </div>

          {/* SIMPLE, DIRECT & READABLE FILTER CONTROL PANEL */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3 sm:p-4 shadow-xs space-y-3">
            {/* Row 1: Fast One-Tap Shortcuts + Active Filter Badge + Reset */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 no-scrollbar">
                <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider shrink-0 mr-0.5">Quick:</span>
                {[
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: 'this_week', label: 'This Week' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'prev_month', label: `1 Month Ago (${prevMonthName})` },
                ].map((preset) => {
                  const isActive = filterType === preset.id && monthWeek === 'ALL' && selectedDayOfWeek === 'ALL';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setFilterType(preset.id as any);
                        setMonthWeek('ALL');
                        setSelectedDayOfWeek('ALL');
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isActive
                          ? 'bg-emerald-800 text-white shadow-xs'
                          : 'bg-stone-100 text-stone-600 hover:bg-stone-200/80 hover:text-stone-900'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Active Filter Badge & Reset */}
              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                <span className="text-[11px] font-mono font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md truncate max-w-[280px]">
                  {dateRangeMeta.rangeLabel}
                </span>
                {(filterType !== '30d' || monthWeek !== 'ALL' || selectedDayOfWeek !== 'ALL') && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-xs text-stone-400 hover:text-stone-700 flex items-center gap-0.5 cursor-pointer transition-colors"
                    title="Reset to default"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: Structured Dropdown Controls Grid (2 cols on mobile, 3 on desktop) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 pt-2.5 border-t border-stone-100">
              {/* 1. Timeframe */}
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-emerald-700" />
                  <span>Timeframe</span>
                </label>
                <select
                  value={filterType}
                  onChange={(e) => {
                    setFilterType(e.target.value as any);
                    setMonthWeek('ALL');
                  }}
                  className="w-full py-1.5 px-2.5 bg-stone-50/80 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] font-medium focus:outline-none focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 cursor-pointer"
                >
                  <optgroup label="Relative Timeframes">
                    <option value="today">Today</option>
                    <option value="yesterday">Yesterday</option>
                    <option value="this_week">This Week (Mon–Sun)</option>
                    <option value="last_week">Past Week (Mon–Sun)</option>
                    <option value="7d">Past 7 Days</option>
                    <option value="30d">Past 30 Days</option>
                  </optgroup>
                  <optgroup label="Months & Years">
                    <option value="this_month">This Month ({format(now, 'MMMM yyyy')})</option>
                    <option value="prev_month">1 Month Ago ({prevMonthName})</option>
                    <option value="month">Select Specific Month...</option>
                    <option value="year">Full Year (Jan–Dec)...</option>
                  </optgroup>
                  <optgroup label="Custom Range">
                    <option value="custom">Custom Date Range...</option>
                  </optgroup>
                </select>
              </div>

              {/* 2. Week of Month (Enabled only when viewing a month) */}
              <div>
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <CalendarDays className="w-3 h-3 text-emerald-700" />
                  <span>Week of Month</span>
                </label>
                <select
                  disabled={!isMonthMode}
                  value={monthWeek}
                  onChange={(e) => setMonthWeek(e.target.value as any)}
                  className={`w-full py-1.5 px-2.5 border rounded-lg text-xs font-medium focus:outline-none focus:border-emerald-700 cursor-pointer ${
                    isMonthMode 
                      ? 'bg-stone-50/80 border-[#E2E5E2] text-[#17201D]' 
                      : 'bg-stone-100 border-stone-200 text-stone-400 cursor-not-allowed'
                  }`}
                >
                  <option value="ALL">Full Month (All)</option>
                  <option value="W1">Week 1 (1–7)</option>
                  <option value="W2">Week 2 (8–14)</option>
                  <option value="W3">Week 3 (15–21)</option>
                  <option value="W4">Week 4 (22–28)</option>
                  <option value="W5">Week 5 (29+)</option>
                </select>
              </div>

              {/* 3. Day of Week */}
              <div>
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-emerald-700" />
                  <span>Day of Week</span>
                </label>
                <select
                  value={selectedDayOfWeek}
                  onChange={(e) => setSelectedDayOfWeek(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                  className="w-full py-1.5 px-2.5 bg-stone-50/80 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] font-medium focus:outline-none focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 cursor-pointer"
                >
                  {DAYS_OF_WEEK.map((d) => (
                    <option key={String(d.value)} value={d.value}>
                      {d.value === 'ALL' ? 'All 7 Days' : `${d.fullName}s`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Inline Sub-Row: When 'Select Specific Month' is chosen */}
            {filterType === 'month' && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-stone-100 bg-stone-50/60 p-2.5 rounded-lg">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-stone-600">Month & Year:</span>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="py-1 px-2.5 bg-white border border-[#E2E5E2] rounded-md text-xs font-bold text-stone-800 cursor-pointer"
                  >
                    {availableYears.map(yr => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="py-1 px-2.5 bg-white border border-[#E2E5E2] rounded-md text-xs font-semibold text-stone-800 cursor-pointer"
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={name} value={idx}>{FULL_MONTH_NAMES[idx]}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={stepPrevMonth}
                    className="px-2 py-1 text-xs font-semibold text-stone-600 bg-white hover:bg-stone-100 border border-stone-200 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" />
                    <span>Prev Month</span>
                  </button>
                  <button
                    type="button"
                    onClick={stepNextMonth}
                    className="px-2 py-1 text-xs font-semibold text-stone-600 bg-white hover:bg-stone-100 border border-stone-200 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span>Next Month</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Inline Sub-Row: When 'Full Year' is chosen */}
            {filterType === 'year' && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-stone-100 bg-stone-50/60 p-2.5 rounded-lg">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-stone-600">Select Year:</span>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="py-1 px-2.5 bg-white border border-[#E2E5E2] rounded-md text-xs font-bold text-stone-800 cursor-pointer"
                  >
                    {availableYears.map(yr => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-stone-500 font-mono">
                  Aggregating all 12 months: 1 Jan {selectedYear} – 31 Dec {selectedYear}
                </p>
              </div>
            )}

            {/* Inline Sub-Row: When 'Custom Range' is chosen */}
            {filterType === 'custom' && (
              <div className="flex flex-wrap items-center gap-3 pt-2.5 border-t border-stone-100 bg-stone-50/60 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-stone-600">Custom Date Interval:</span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-stone-500">From:</span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="px-2 py-1 bg-white border border-stone-300 rounded-md text-xs font-mono"
                  />
                  <span className="text-[11px] text-stone-500">To:</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="px-2 py-1 bg-white border border-stone-300 rounded-md text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {loading ? (
            <div className="py-16 text-center bg-white border border-[#E2E5E2] rounded-xl">
              <div className="w-8 h-8 border-3 border-emerald-600/20 border-t-emerald-600 rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-sm text-stone-600 font-mono font-medium">Aggregating historical operations logs for {dateRangeMeta.rangeLabel}...</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* TAB 1: OVERVIEW & REVENUE */}
              {(activeTab === 'all' || activeTab === 'overview') && (
                <div className="space-y-5">
                  {/* Unified KPI Metrics Grid */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                    <div className="bg-white p-3 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                        <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Gross Revenue</p>
                        <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                          {totalEvents} events
                        </span>
                      </div>
                      <div className="mt-2 sm:mt-3">
                        <p className="text-base sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                          {mask(`KES ${totalRevenue.toLocaleString()}`)}
                        </p>
                        <p className="text-[10px] text-[#68736F] mt-0.5 truncate">
                          Rentals: {mask(`KES ${rentalRevenue.toLocaleString()}`)} • POS: {mask(`KES ${posRevenue.toLocaleString()}`)}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white p-3 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#C24141]"></div>
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                        <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Total Outflows</p>
                        <span className="text-[9px] sm:text-[11px] font-semibold text-rose-700 bg-rose-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-rose-200">
                          Cash Out
                        </span>
                      </div>
                      <div className="mt-2 sm:mt-3">
                        <p className="text-base sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                          {mask(`KES ${totalOutflow.toLocaleString()}`)}
                        </p>
                        <p className="text-[10px] text-[#68736F] mt-0.5 truncate">
                          Expenses: {mask(`KES ${totalOperatingExpenses.toLocaleString()}`)} • Maint: {mask(`KES ${totalMaintenanceCost.toLocaleString()}`)}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white p-3 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                      <div className={`absolute left-0 top-0 bottom-0 w-1 ${netRevenue >= 0 ? 'bg-[#087F5B]' : 'bg-[#C24141]'}`}></div>
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                        <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Net Profit</p>
                        <span className={`text-[9px] sm:text-[11px] font-semibold px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border ${
                          netRevenue >= 0 ? 'text-[#087F5B] bg-[#EAF7F2] border-[#087F5B]/20' : 'text-rose-700 bg-rose-50 border-rose-200'
                        }`}>
                          {netRevenue >= 0 ? 'Surplus' : 'Deficit'}
                        </span>
                      </div>
                      <div className="mt-2 sm:mt-3">
                        <p className={`text-base sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight truncate ${netRevenue >= 0 ? 'text-[#087F5B]' : 'text-rose-600'}`}>
                          {isRevealed ? `${netRevenue >= 0 ? '+' : ''}KES ${netRevenue.toLocaleString()}` : '••••••'}
                        </p>
                        <p className="text-[10px] text-[#68736F] mt-0.5 truncate">
                          Margin: {isRevealed ? `${totalRevenue > 0 ? Math.round((netRevenue / totalRevenue) * 100) : 0}%` : '•••%'}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white p-3 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                        <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Fleet Utilization</p>
                        <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                          {rentedBikesCount} active now
                        </span>
                      </div>
                      <div className="mt-2 sm:mt-3">
                        <p className="text-base sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                          {currentUtilization}%
                        </p>
                        <p className="text-[10px] text-[#68736F] mt-0.5 truncate">
                          Period Rides: {currentBookings.length}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Dynamic Period-over-Period Velocity Comparison Card */}
                  <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
                      <h3 className="text-xs font-bold text-stone-600 uppercase tracking-wider flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-emerald-600" />
                        <span>Period-over-Period Velocity</span>
                      </h3>
                      <span className="text-[11px] font-mono text-stone-500 font-medium">
                        {dateRangeMeta.rangeLabel} <span className="font-semibold text-emerald-800 font-sans">vs</span> {dateRangeMeta.priorLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      <div className="p-3.5 bg-stone-50/70 rounded-xl border border-stone-200/60 flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-center">
                            <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Revenue in Period</p>
                            <span className="text-[10px] font-mono text-stone-500">Prior: {mask(`KES ${priorTotalRevenue.toLocaleString()}`)}</span>
                          </div>
                          <p className="text-lg sm:text-xl font-bold text-emerald-800 font-mono mt-1">{mask(`KES ${totalRevenue.toLocaleString()}`)}</p>
                        </div>
                        {revenueChange !== null ? (
                          <p className={`text-xs font-semibold mt-2 flex items-center gap-1 ${revenueChange >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                            <ArrowUpRight className={`w-3.5 h-3.5 ${revenueChange < 0 ? 'rotate-180' : ''}`} />
                            {revenueChange >= 0 ? '+' : ''}{revenueChange}% vs {dateRangeMeta.priorLabel}
                          </p>
                        ) : (
                          <p className="text-xs text-stone-400 mt-2 font-mono">No prior period activity</p>
                        )}
                      </div>

                      <div className="p-3.5 bg-stone-50/70 rounded-xl border border-stone-200/60 flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-center">
                            <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Trips Started in Period</p>
                            <span className="text-[10px] font-mono text-stone-500">Prior: {priorBookings.length} trips</span>
                          </div>
                          <p className="text-lg sm:text-xl font-bold text-stone-800 font-mono mt-1">{currentBookings.length} trips</p>
                        </div>
                        {rentalsChange !== null ? (
                          <p className={`text-xs font-semibold mt-2 flex items-center gap-1 ${rentalsChange >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                            <ArrowUpRight className={`w-3.5 h-3.5 ${rentalsChange < 0 ? 'rotate-180' : ''}`} />
                            {rentalsChange >= 0 ? '+' : ''}{rentalsChange}% vs {dateRangeMeta.priorLabel}
                          </p>
                        ) : (
                          <p className="text-xs text-stone-400 mt-2 font-mono">No prior period activity</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Core Charts Section */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                    {/* Revenue trends */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs min-w-0">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                          <TrendingUp className="w-4 h-4 text-emerald-700" />
                          <span>{dateRangeMeta.granularity === 'hourly' ? 'Hourly Revenue (KES)' : dateRangeMeta.granularity === 'monthly' ? 'Monthly Revenue (KES)' : 'Daily Revenue (KES)'}</span>
                        </h3>
                        <span className="text-[10px] font-mono font-semibold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-full">
                          {dateRangeMeta.granularity.toUpperCase()}
                        </span>
                      </div>
                      <div className="h-56 sm:h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={trendsData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                            <XAxis dataKey="date" tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" interval="preserveStartEnd" minTickGap={15} />
                            <YAxis tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" />
                            <Tooltip 
                              formatter={(value: any) => [`KES ${Number(value).toLocaleString()}`, 'Revenue']}
                              contentStyle={{ fontSize: '11px', borderRadius: '8px' }} 
                            />
                            <Line type="monotone" dataKey="revenue" stroke="#1A4335" strokeWidth={2.5} dot={{ r: 2.5, fill: '#1A4335' }} name="Revenue" />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Rental counts */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs min-w-0">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                          <Calendar className="w-4 h-4 text-stone-400" />
                          <span>{dateRangeMeta.granularity === 'hourly' ? 'Hourly Rental Volumes' : dateRangeMeta.granularity === 'monthly' ? 'Monthly Rental Volumes' : 'Daily Rental Volumes'}</span>
                        </h3>
                        <span className="text-[10px] font-mono font-semibold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-full">
                          {dateRangeMeta.granularity.toUpperCase()}
                        </span>
                      </div>
                      <div className="h-56 sm:h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={trendsData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                            <XAxis dataKey="date" tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" interval="preserveStartEnd" minTickGap={15} />
                            <YAxis tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" />
                            <Tooltip 
                              formatter={(value: any) => [`${value} rides`, 'Bikes Rented']}
                              contentStyle={{ fontSize: '11px', borderRadius: '8px' }} 
                            />
                            <Bar dataKey="rentals" fill="#1A4335" radius={[4, 4, 0, 0]} name="Bikes Rented" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: OPERATIONS & SHIFTS */}
              {(activeTab === 'all' || activeTab === 'operations') && (
                <div className="space-y-5">
                  {/* Trip Duration Breakdown & Daypart Demand */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                    {/* Duration Breakdown Chart */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs min-w-0">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                          <Clock className="w-4 h-4 text-[#2563A6]" />
                          <span>Trip Duration Distribution</span>
                        </h3>
                        <span className="text-[10px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-2 py-0.5 rounded-full">
                          Duration Buckets
                        </span>
                      </div>
                      <div className="h-56 sm:h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={durationData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                            <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" interval="preserveStartEnd" minTickGap={10} />
                            <YAxis tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" />
                            <Tooltip 
                              formatter={(value: any, name: any) => [name === 'revenue' ? `KES ${Number(value).toLocaleString()}` : `${value} rides`, name === 'revenue' ? 'Revenue' : 'Ride Count']}
                              contentStyle={{ fontSize: '11px', borderRadius: '8px' }} 
                            />
                            <Legend wrapperStyle={{ fontSize: '11px' }} />
                            <Bar dataKey="count" fill="#2563A6" radius={[4, 4, 0, 0]} name="Rides" />
                            <Bar dataKey="revenue" fill="#087F5B" radius={[4, 4, 0, 0]} name="Revenue (KES)" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Daypart Revenue & Shift Breakdown */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                            <Activity className="w-4 h-4 text-amber-600" />
                            <span>Daypart Shift Demand</span>
                          </h3>
                          <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full">
                            Gate Scheduling
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 mb-3">Distribution of rental activity and revenue in selected period:</p>

                        <div className="space-y-3">
                          {daypartData.length === 0 ? (
                            <p className="text-xs text-stone-400 italic py-6 text-center font-mono">No rides logged in this timeframe.</p>
                          ) : (
                            daypartData.map((dp) => {
                              const totalDaypartRentals = daypartData.reduce((s, d) => s + d.rentals, 0) || 1;
                              const pct = Math.round((dp.rentals / totalDaypartRentals) * 100);
                              return (
                                <div key={dp.name} className="space-y-1">
                                  <div className="flex justify-between items-center text-xs">
                                    <span className="font-semibold text-stone-800">{dp.name}</span>
                                    <span className="font-mono text-stone-600 font-semibold">{dp.rentals} rides ({pct}%) • KES {dp.revenue.toLocaleString()}</span>
                                  </div>
                                  <div className="w-full h-2 bg-stone-100 rounded-full overflow-hidden">
                                    <div style={{ width: `${pct}%` }} className="h-full bg-[#087F5B] rounded-full transition-all"></div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-stone-100 text-[11px] text-stone-500 flex items-center gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0 inline" />
                        <span>Tip: Allocate staff and battery charging ahead of peak shift.</span>
                      </div>
                    </div>
                  </div>

                  {/* Peak Hours & Days */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                    {/* Peak Hours */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-stone-400" />
                        <span>Peak Rental Hours (Starts)</span>
                      </h3>
                      <div className="h-56 sm:h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={peakHoursData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                            <XAxis dataKey="hour" tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" interval="preserveStartEnd" minTickGap={12} />
                            <YAxis tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" />
                            <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px' }} />
                            <Bar dataKey="count" fill="#3B82F6" radius={[4, 4, 0, 0]} name="Ride Starts" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Peak Days */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                        <Activity className="w-4 h-4 text-stone-400" />
                        <span>Peak Rental Days of Week</span>
                      </h3>
                      <div className="h-56 sm:h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={peakDaysData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                            <XAxis dataKey="day" tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" />
                            <YAxis tick={{ fontSize: 9, fill: '#888' }} stroke="#D6D3D1" />
                            <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px' }} />
                            <Bar dataKey="count" fill="#818CF8" radius={[4, 4, 0, 0]} name="Trips Started" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: FLEET YIELD & ASSETS */}
              {(activeTab === 'all' || activeTab === 'fleet') && (
                <div className="space-y-5">
                  {/* Fleet Net Asset Yield & Payback Ranking */}
                  <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <div>
                        <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                          <DollarSign className="w-4 h-4 text-emerald-700" />
                          <span>Fleet Net Asset Yield Scorecard</span>
                        </h3>
                        <p className="text-xs text-stone-500 mt-0.5">
                          Bike profitability in {dateRangeMeta.rangeLabel} factoring revenue earned against maintenance incurred.
                        </p>
                      </div>
                      <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full self-start sm:self-auto border border-emerald-200">
                        Top 10 Assets
                      </span>
                    </div>

                    {/* Desktop Table View (>= sm) */}
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="min-w-full divide-y divide-stone-100 text-xs">
                        <thead>
                          <tr className="text-stone-400 uppercase tracking-wider text-left">
                            <th className="py-2.5 px-3">Rank</th>
                            <th className="py-2.5 px-3">Bike</th>
                            <th className="py-2.5 px-3">Category</th>
                            <th className="py-2.5 px-3">Period Rides</th>
                            <th className="py-2.5 px-3">Period Revenue</th>
                            <th className="py-2.5 px-3">Period Maint</th>
                            <th className="py-2.5 px-3 text-right">Period Yield</th>
                            <th className="py-2.5 px-3 text-right">Lifetime Net</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 font-mono">
                          {assetYieldData.slice(0, 10).map((bike: AssetYieldItem, idx: number) => (
                            <tr key={bike.id} className="hover:bg-stone-50/50">
                              <td className="py-2.5 px-3 font-bold text-stone-400">#{idx + 1}</td>
                              <td className="py-2.5 px-3">
                                <span className="font-bold text-emerald-950">{bike.bikeCode}</span>
                                <span className="text-stone-500 font-sans ml-2">({bike.name})</span>
                              </td>
                              <td className="py-2.5 px-3 text-stone-600 font-sans">{bike.category}</td>
                              <td className="py-2.5 px-3 text-stone-800 font-bold">{bike.periodRentals}</td>
                              <td className="py-2.5 px-3 text-emerald-800">{mask(`KES ${bike.periodRevenue.toLocaleString()}`)}</td>
                              <td className="py-2.5 px-3 text-amber-700">{mask(`KES ${bike.periodMaintenanceCost.toLocaleString()}`)}</td>
                              <td className="py-2.5 px-3 text-right font-bold">
                                <span className={bike.periodNetYield >= 0 ? 'text-emerald-800' : 'text-red-600'}>
                                  {mask(`KES ${bike.periodNetYield.toLocaleString()}`)}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right text-stone-500">
                                {mask(`KES ${bike.lifetimeNetYield.toLocaleString()}`)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Card List View (< sm) */}
                    <div className="block sm:hidden divide-y divide-stone-100">
                      {assetYieldData.slice(0, 10).map((bike: AssetYieldItem, idx: number) => (
                        <div key={bike.id} className="py-3 space-y-1.5 font-mono text-xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold text-stone-400 font-sans">#{idx + 1}</span>
                              <span className="font-bold text-emerald-950 font-sans">{bike.bikeCode}</span>
                              <span className="text-stone-500 font-sans text-[11px]">({bike.name})</span>
                            </div>
                            <span className={`font-bold ${bike.periodNetYield >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {mask(`KES ${bike.periodNetYield.toLocaleString()}`)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-stone-500 font-sans">
                            <span>{bike.category} • {bike.periodRentals} rides</span>
                            <span>Rev: {mask(`KES ${bike.periodRevenue.toLocaleString()}`)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-stone-400 font-sans">
                            <span>Maint: {mask(`KES ${bike.periodMaintenanceCost.toLocaleString()}`)}</span>
                            <span>Lifetime: {mask(`KES ${bike.lifetimeNetYield.toLocaleString()}`)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Performance Rankings (Top vs Underutilized) */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                    {/* Top Performing */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                          <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                          <span>Top Performing Bicycles (Revenue)</span>
                        </h3>
                        {isTopFallback && (
                          <span className="text-[10px] text-stone-400 font-mono">All-time</span>
                        )}
                      </div>
                      <div className="divide-y divide-stone-100">
                        {topBikes.map((bike: AssetYieldItem, idx: number) => (
                          <div key={bike.id} className="py-2.5 flex justify-between items-center text-xs">
                            <div className="flex items-center space-x-2.5">
                              <span className="font-mono text-stone-400 text-[11px]">#{idx + 1}</span>
                              <div>
                                <p className="font-bold text-emerald-950 font-mono">{bike.bikeCode}</p>
                                <p className="text-stone-600 font-semibold text-[11px]">{bike.name}</p>
                              </div>
                            </div>
                            <div className="text-right font-mono">
                              <p className="font-bold text-emerald-800">
                                {mask(`KES ${(isTopFallback ? bike.lifetimeRevenue : bike.periodRevenue).toLocaleString()}`)}
                              </p>
                              <p className="text-stone-400 text-[10px]">
                                {isTopFallback ? bike.lifetimeRentals : bike.periodRentals} runs
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Under-utilized */}
                    <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs sm:text-sm font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                          <ArrowDownRight className="w-4 h-4 text-amber-600" />
                          <span>Least Rented Bicycles (Runs)</span>
                        </h3>
                        <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                          Wear Balance
                        </span>
                      </div>
                      <div className="divide-y divide-stone-100">
                        {bottomBikes.map((bike: AssetYieldItem, idx: number) => (
                          <div key={bike.id} className="py-2.5 flex justify-between items-center text-xs">
                            <div className="flex items-center space-x-2.5">
                              <span className="font-mono text-stone-400 text-[11px]">#{idx + 1}</span>
                              <div>
                                <p className="font-bold text-emerald-950 font-mono">{bike.bikeCode}</p>
                                <p className="text-stone-600 font-semibold text-[11px]">{bike.name}</p>
                              </div>
                            </div>
                            <div className="text-right font-mono">
                              <p className="font-bold text-stone-800">{bike.periodRentals} runs</p>
                              <p className="text-stone-400 text-[10px]">
                                {mask(`KES ${bike.periodRevenue.toLocaleString()}`)}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4 & 5: INTELLIGENCE & DAMAGE REVIEW QUEUE */}
              {(activeTab === 'intelligence' || activeTab === 'damage-queue' || activeTab === 'all') && businessId && (
                <div className="space-y-6">
                  {(activeTab === 'intelligence' || activeTab === 'all') && (
                    <IntelligenceDashboardTab
                      businessId={businessId}
                      mode="intelligence"
                      startDate={format(dateRangeMeta.startDate, 'yyyy-MM-dd')}
                      endDate={format(dateRangeMeta.endDate, 'yyyy-MM-dd')}
                    />
                  )}
                  {(activeTab === 'damage-queue' || activeTab === 'all') && (
                    <IntelligenceDashboardTab
                      businessId={businessId}
                      mode="damage-queue"
                      startDate={format(dateRangeMeta.startDate, 'yyyy-MM-dd')}
                      endDate={format(dateRangeMeta.endDate, 'yyyy-MM-dd')}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
