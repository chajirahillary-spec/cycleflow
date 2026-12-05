'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  getDocs,
  addDoc, 
  doc, 
  updateDoc, 
  deleteDoc,
  Timestamp 
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  Expense, 
  ExpenseCategory, 
  Booking, 
  POSSale 
} from '@/lib/types';
import { 
  Receipt, 
  Plus, 
  Search, 
  Filter, 
  Download, 
  Trash2, 
  Edit2, 
  Zap, 
  Boxes, 
  Wrench, 
  Truck, 
  UserCheck, 
  HelpCircle,
  Calendar,
  X,
  Check,
  TrendingUp,
  TrendingDown,
  Package,
  CupSoda,
  Gamepad2,
  Bike,
  Clock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  RotateCcw,
  Tag,
  ChevronDown,
  ChevronUp,
  BarChart3,
  PieChart,
  Layers,
  Sparkles,
  SlidersHorizontal,
  Wallet
} from 'lucide-react';
import { 
  format, 
  startOfDay, 
  endOfDay, 
  startOfWeek, 
  endOfWeek, 
  startOfMonth, 
  endOfMonth, 
  subDays, 
  subWeeks, 
  subMonths, 
  isSameDay, 
  parseISO 
} from 'date-fns';
import { getKenyaDateString } from '@/lib/kenyaTime';

export type ExpensePeriodFilter =
  | 'ALL'
  | 'TODAY'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'LAST_WEEK'
  | '7D'
  | '30D'
  | 'PREV_MONTH'
  | 'THIS_MONTH'
  | 'MONTH'
  | 'CUSTOM';

const CATEGORY_COLORS: Record<ExpenseCategory, { bg: string; text: string; icon: any }> = {
  Utilities: { bg: 'bg-amber-50 border border-amber-200', text: 'text-amber-800', icon: Zap },
  Stock: { bg: 'bg-emerald-50 border border-emerald-200', text: 'text-emerald-800', icon: Boxes },
  Repair: { bg: 'bg-blue-50 border border-blue-200', text: 'text-blue-800', icon: Wrench },
  Transport: { bg: 'bg-stone-100 border border-stone-200', text: 'text-stone-700', icon: Truck },
  Salary: { bg: 'bg-purple-50 border border-purple-200', text: 'text-purple-800', icon: UserCheck },
  Others: { bg: 'bg-stone-100 border border-stone-200', text: 'text-stone-700', icon: HelpCircle },
};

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
  { label: 'Mondays Only', value: 1 },
  { label: 'Tuesdays Only', value: 2 },
  { label: 'Wednesdays Only', value: 3 },
  { label: 'Thursdays Only', value: 4 },
  { label: 'Fridays Only', value: 5 },
  { label: 'Saturdays Only', value: 6 },
  { label: 'Sundays Only', value: 0 },
];

const EXPENSES_PAGE_SIZE = 25;

export default function ExpensesPage() {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError, showInfo } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const businessId = currentBusiness?.id;

  // Real-time collections state
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [posSales, setPosSales] = useState<POSSale[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter States
  const now = new Date();
  const [periodFilter, setPeriodFilter] = useState<ExpensePeriodFilter>('THIS_MONTH');
  const [selectedYear, setSelectedYear] = useState<number>(() => now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => (now.getMonth() === 0 ? 11 : now.getMonth() - 1));
  const [monthWeek, setMonthWeek] = useState<'ALL' | 'W1' | 'W2' | 'W3' | 'W4' | 'W5'>('ALL');
  const [selectedDayOfWeek, setSelectedDayOfWeek] = useState<'ALL' | number>('ALL');
  const [customStartDate, setCustomStartDate] = useState<string>(() => format(subDays(now, 30), 'yyyy-MM-dd'));
  const [customEndDate, setCustomEndDate] = useState<string>(() => format(now, 'yyyy-MM-dd'));
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [activeTab, setActiveTab] = useState<'all' | 'pnl' | 'records'>('all');
  const [currentPage, setCurrentPage] = useState(1);

  // 250ms debounce for searchTerm
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reconciliation view controls & quick token state
  const [reconciliationView, setReconciliationView] = useState<'both' | 'inflows' | 'outflows'>('both');
  const [reconciliationExpanded, setReconciliationExpanded] = useState<boolean>(true);
  const [quickTokenMenuOpen, setQuickTokenMenuOpen] = useState(false);
  const quickTokenRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (quickTokenRef.current && !quickTokenRef.current.contains(event.target as Node)) {
        setQuickTokenMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Form Modal States
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [item, setItem] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Utilities');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('100');
  const [expenseDate, setExpenseDate] = useState(() => getKenyaDateString());
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Available Years
  const availableYears = useMemo(() => {
    const yr = new Date().getFullYear();
    return [yr - 3, yr - 2, yr - 1, yr, yr + 1];
  }, []);

  // Compute date bounds for Bookings & POS Sales queries (with 90-day cap when periodFilter === 'ALL')
  const queryDateBounds = useMemo(() => {
    const current = new Date();
    switch (periodFilter) {
      case 'TODAY':
        return { start: startOfDay(current), end: endOfDay(current) };
      case 'YESTERDAY': {
        const yest = subDays(current, 1);
        return { start: startOfDay(yest), end: endOfDay(yest) };
      }
      case 'THIS_WEEK':
        return {
          start: startOfWeek(current, { weekStartsOn: 1 }),
          end: endOfWeek(current, { weekStartsOn: 1 }),
        };
      case 'LAST_WEEK': {
        const lw = subWeeks(current, 1);
        return {
          start: startOfWeek(lw, { weekStartsOn: 1 }),
          end: endOfWeek(lw, { weekStartsOn: 1 }),
        };
      }
      case '7D':
        return { start: startOfDay(subDays(current, 6)), end: endOfDay(current) };
      case '30D':
        return { start: startOfDay(subDays(current, 29)), end: endOfDay(current) };
      case 'PREV_MONTH': {
        const prevM = subMonths(current, 1);
        return { start: startOfMonth(prevM), end: endOfMonth(prevM) };
      }
      case 'THIS_MONTH':
        return { start: startOfMonth(current), end: endOfMonth(current) };
      case 'MONTH': {
        const mDate = new Date(selectedYear, selectedMonth, 1);
        return { start: startOfMonth(mDate), end: endOfMonth(mDate) };
      }
      case 'CUSTOM': {
        try {
          const s = startOfDay(parseISO(customStartDate));
          const e = endOfDay(parseISO(customEndDate));
          if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
            return { start: s, end: e };
          }
        } catch {}
        return { start: startOfDay(subDays(current, 30)), end: endOfDay(current) };
      }
      case 'ALL':
      default:
        // 90-day cap when dateFilter === 'ALL' to prevent unbounded reads
        return { start: startOfDay(subDays(current, 90)), end: endOfDay(current) };
    }
  }, [periodFilter, selectedYear, selectedMonth, customStartDate, customEndDate]);

  // 1. Sync Expenses real-time
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'businesses', businessId, 'expenses'),
      orderBy('date', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Expense[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Expense);
      });
      setExpenses(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching expenses:', err);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [businessId]);

  // 2. Fetch Bookings & POS Sales bounded by active dateFilter window (with 90-day cap on ALL)
  useEffect(() => {
    if (!businessId) return;
    let cancelled = false;

    const fetchBoundedInflows = async () => {
      try {
        const startTs = Timestamp.fromDate(queryDateBounds.start);
        const endTs = Timestamp.fromDate(queryDateBounds.end);

        const bookingsQuery = query(
          collection(db, 'bookings'),
          where('businessId', '==', businessId),
          where('createdAt', '>=', startTs),
          where('createdAt', '<=', endTs)
        );

        const posQuery = query(
          collection(db, 'businesses', businessId, 'pos_sales'),
          where('createdAt', '>=', startTs),
          where('createdAt', '<=', endTs),
          orderBy('createdAt', 'desc')
        );

        const [bookingsSnap, posSnap] = await Promise.all([
          getDocs(bookingsQuery),
          getDocs(posQuery),
        ]);

        if (cancelled) return;

        const bList: Booking[] = [];
        bookingsSnap.forEach((d) => {
          bList.push({ id: d.id, ...d.data() } as Booking);
        });
        setBookings(bList);

        const sList: POSSale[] = [];
        posSnap.forEach((d) => {
          sList.push({ id: d.id, ...d.data() } as POSSale);
        });
        setPosSales(sList);
      } catch (err) {
        console.error('Error fetching bounded bookings/POS sales for financials:', err);
      }
    };

    fetchBoundedInflows();
    return () => {
      cancelled = true;
    };
  }, [businessId, queryDateBounds]);

  // Helper date checker
  const matchesFilter = (dateStr?: string, timestamp?: Timestamp | null): boolean => {
    let d: Date | null = null;
    if (timestamp?.toDate) {
      d = timestamp.toDate();
    } else if (dateStr) {
      try {
        d = parseISO(dateStr);
      } catch {
        d = null;
      }
    }
    if (!d || isNaN(d.getTime())) return false;

    const current = new Date();

    // 1. Day of week filter
    if (selectedDayOfWeek !== 'ALL') {
      if (d.getDay() !== selectedDayOfWeek) return false;
    }

    // 2. Timeframe & Week-of-Month filter
    switch (periodFilter) {
      case 'TODAY':
        return isSameDay(d, current);

      case 'YESTERDAY':
        return isSameDay(d, subDays(current, 1));

      case 'THIS_WEEK': {
        const sw = startOfWeek(current, { weekStartsOn: 1 });
        const ew = endOfWeek(current, { weekStartsOn: 1 });
        return d >= sw && d <= ew;
      }

      case 'LAST_WEEK': {
        const lw = subWeeks(current, 1);
        const sw = startOfWeek(lw, { weekStartsOn: 1 });
        const ew = endOfWeek(lw, { weekStartsOn: 1 });
        return d >= sw && d <= ew;
      }

      case '7D': {
        const start = startOfDay(subDays(current, 6));
        const end = endOfDay(current);
        return d >= start && d <= end;
      }

      case '30D': {
        const start = startOfDay(subDays(current, 29));
        const end = endOfDay(current);
        return d >= start && d <= end;
      }

      case 'PREV_MONTH': {
        const prevM = subMonths(current, 1);
        const isMonthMatch = d.getFullYear() === prevM.getFullYear() && d.getMonth() === prevM.getMonth();
        if (!isMonthMatch) return false;

        if (monthWeek !== 'ALL') {
          const dom = d.getDate();
          if (monthWeek === 'W1') return dom >= 1 && dom <= 7;
          if (monthWeek === 'W2') return dom >= 8 && dom <= 14;
          if (monthWeek === 'W3') return dom >= 15 && dom <= 21;
          if (monthWeek === 'W4') return dom >= 22 && dom <= 28;
          if (monthWeek === 'W5') return dom >= 29;
        }
        return true;
      }

      case 'THIS_MONTH': {
        const isMonthMatch = d.getFullYear() === current.getFullYear() && d.getMonth() === current.getMonth();
        if (!isMonthMatch) return false;

        if (monthWeek !== 'ALL') {
          const dom = d.getDate();
          if (monthWeek === 'W1') return dom >= 1 && dom <= 7;
          if (monthWeek === 'W2') return dom >= 8 && dom <= 14;
          if (monthWeek === 'W3') return dom >= 15 && dom <= 21;
          if (monthWeek === 'W4') return dom >= 22 && dom <= 28;
          if (monthWeek === 'W5') return dom >= 29;
        }
        return true;
      }

      case 'MONTH': {
        const isMonthMatch = d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
        if (!isMonthMatch) return false;

        if (monthWeek !== 'ALL') {
          const dom = d.getDate();
          if (monthWeek === 'W1') return dom >= 1 && dom <= 7;
          if (monthWeek === 'W2') return dom >= 8 && dom <= 14;
          if (monthWeek === 'W3') return dom >= 15 && dom <= 21;
          if (monthWeek === 'W4') return dom >= 22 && dom <= 28;
          if (monthWeek === 'W5') return dom >= 29;
        }
        return true;
      }

      case 'CUSTOM': {
        try {
          const s = startOfDay(parseISO(customStartDate));
          const e = endOfDay(parseISO(customEndDate));
          return d >= s && d <= e;
        } catch {
          return true;
        }
      }

      case 'ALL':
      default:
        return true;
    }
  };

  // Active filter label
  const activeFilterLabel = useMemo(() => {
    let pLabel = '';
    const cur = new Date();
    switch (periodFilter) {
      case 'TODAY': pLabel = `Today (${format(cur, 'dd MMM')})`; break;
      case 'YESTERDAY': pLabel = `Yesterday (${format(subDays(cur, 1), 'dd MMM')})`; break;
      case 'THIS_WEEK': pLabel = 'This Week'; break;
      case 'LAST_WEEK': pLabel = 'Past Week'; break;
      case '7D': pLabel = 'Past 7 Days'; break;
      case '30D': pLabel = 'Past 30 Days'; break;
      case 'PREV_MONTH': pLabel = `1 Month Ago (${format(subMonths(cur, 1), 'MMM yyyy')})`; break;
      case 'THIS_MONTH': pLabel = `This Month (${format(cur, 'MMM yyyy')})`; break;
      case 'MONTH': pLabel = `${MONTH_NAMES[selectedMonth]} ${selectedYear}`; break;
      case 'CUSTOM': pLabel = `${customStartDate} to ${customEndDate}`; break;
      case 'ALL': default: pLabel = 'All Time'; break;
    }

    let wLabel = '';
    if (monthWeek !== 'ALL') {
      const wMap = { W1: 'Week 1', W2: 'Week 2', W3: 'Week 3', W4: 'Week 4', W5: 'Week 5' };
      wLabel = ` • ${wMap[monthWeek]}`;
    }

    let dLabel = '';
    if (selectedDayOfWeek !== 'ALL') {
      const match = DAYS_OF_WEEK.find(d => d.value === selectedDayOfWeek);
      dLabel = ` • ${match?.label || ''}`;
    }

    return `${pLabel}${wLabel}${dLabel}`;
  }, [periodFilter, monthWeek, selectedDayOfWeek, selectedYear, selectedMonth, customStartDate, customEndDate]);

  const stepPrevMonth = () => {
    setPeriodFilter('MONTH');
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear(y => y - 1);
    } else {
      setSelectedMonth(m => m - 1);
    }
  };

  const stepNextMonth = () => {
    setPeriodFilter('MONTH');
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear(y => y + 1);
    } else {
      setSelectedMonth(m => m + 1);
    }
  };

  const resetAllFilters = () => {
    setPeriodFilter('THIS_MONTH');
    setMonthWeek('ALL');
    setSelectedDayOfWeek('ALL');
    setCategoryFilter('ALL');
    setSearchTerm('');
    setSortBy('date_desc');
  };

  // ── INFLOWS CALCULATION ──────────────────────────────────────────────────────
  const financialInflows = useMemo(() => {
    const validBookings = bookings.filter(b => {
      const anyB = b as any;
      if (b.bookingStatus === 'CANCELLED' || anyB.status === 'CANCELLED') return false;
      return matchesFilter(anyB.dateStr, b.scheduledStartAt || b.createdAt);
    });
    const rentalRevenue = validBookings.reduce((sum, b) => {
      const anyB = b as any;
      const amt = Number(b.totalFare || b.amountPaid || anyB.actualTotalCost || anyB.totalCost || 0);
      return sum + amt;
    }, 0);

    const validSales = posSales.filter(s => {
      return matchesFilter(s.dateStr, s.createdAt);
    });

    let workshopRepairsIncome = 0;
    let sparePartsIncome = 0;
    let gamingIncome = 0;
    let drinksIncome = 0;
    let otherPosIncome = 0;

    validSales.forEach(s => {
      const total = Number(s.totalAmount) || 0;
      if (s.saleType === 'repair') {
        workshopRepairsIncome += total;
      } else if (s.saleType === 'spare_part') {
        sparePartsIncome += total;
      } else if (s.saleType === 'spare_and_repair') {
        if (s.items && s.items.length > 0) {
          s.items.forEach(it => {
            if (it.category === 'repair') workshopRepairsIncome += Number(it.total) || 0;
            else if (it.category === 'spare_part') sparePartsIncome += Number(it.total) || 0;
            else otherPosIncome += Number(it.total) || 0;
          });
        } else {
          workshopRepairsIncome += total;
        }
      } else if (s.saleType === 'playstation') {
        gamingIncome += total;
      } else if (s.saleType === 'drink') {
        drinksIncome += total;
      } else {
        if (s.items && s.items.length > 0) {
          s.items.forEach(it => {
            const itAmt = Number(it.total) || 0;
            if (it.category === 'repair') workshopRepairsIncome += itAmt;
            else if (it.category === 'spare_part') sparePartsIncome += itAmt;
            else if (it.category === 'gaming') gamingIncome += itAmt;
            else if (it.category === 'drink') drinksIncome += itAmt;
            else otherPosIncome += itAmt;
          });
        } else {
          otherPosIncome += total;
        }
      }
    });

    const posTotalRevenue = workshopRepairsIncome + sparePartsIncome + gamingIncome + drinksIncome + otherPosIncome;
    const grossInflow = rentalRevenue + posTotalRevenue;
    const totalTransactions = validBookings.length + validSales.length;

    return {
      rentalRevenue,
      workshopRepairsIncome,
      sparePartsIncome,
      gamingIncome,
      drinksIncome,
      otherPosIncome,
      posTotalRevenue,
      grossInflow,
      totalTransactions,
      bookingsCount: validBookings.length,
      salesCount: validSales.length,
    };
  }, [bookings, posSales, periodFilter, monthWeek, selectedDayOfWeek, selectedYear, selectedMonth, customStartDate, customEndDate]);

  // ── OUTFLOWS CALCULATION ─────────────────────────────────────────────────────
  const filteredExpenses = useMemo(() => {
    const q = debouncedSearchTerm.toLowerCase();
    return expenses
      .filter(exp => {
        const matchSearch = !q || exp.item.toLowerCase().includes(q) ||
                            (exp.note && exp.note.toLowerCase().includes(q)) ||
                            (exp.expenseCode && exp.expenseCode.toLowerCase().includes(q));
        const matchCat = categoryFilter === 'ALL' || exp.category === categoryFilter;
        const matchTime = matchesFilter(exp.dateStr, exp.date);
        return matchSearch && matchCat && matchTime;
      })
      .sort((a, b) => {
        if (sortBy === 'date_asc') {
          const tA = a.date?.toDate ? a.date.toDate().getTime() : 0;
          const tB = b.date?.toDate ? b.date.toDate().getTime() : 0;
          return tA - tB;
        }
        if (sortBy === 'amount_desc') {
          return (Number(b.amount) || 0) - (Number(a.amount) || 0);
        }
        if (sortBy === 'amount_asc') {
          return (Number(a.amount) || 0) - (Number(b.amount) || 0);
        }
        // Default: date_desc (newest first)
        const tA = a.date?.toDate ? a.date.toDate().getTime() : 0;
        const tB = b.date?.toDate ? b.date.toDate().getTime() : 0;
        return tB - tA;
      });
  }, [expenses, debouncedSearchTerm, categoryFilter, periodFilter, monthWeek, selectedDayOfWeek, selectedYear, selectedMonth, customStartDate, customEndDate, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchTerm, categoryFilter, periodFilter, monthWeek, selectedDayOfWeek, selectedYear, selectedMonth, customStartDate, customEndDate, sortBy]);

  const totalExpensePages = Math.max(1, Math.ceil(filteredExpenses.length / EXPENSES_PAGE_SIZE));
  const paginatedExpenses = useMemo(() => {
    const start = (currentPage - 1) * EXPENSES_PAGE_SIZE;
    return filteredExpenses.slice(start, start + EXPENSES_PAGE_SIZE);
  }, [filteredExpenses, currentPage]);

  const categoryTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    filteredExpenses.forEach(e => {
      totals[e.category] = (totals[e.category] || 0) + (Number(e.amount) || 0);
    });
    return totals;
  }, [filteredExpenses]);

  const totalCashOutflow = useMemo(() => {
    return filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [filteredExpenses]);

  // ── NET PROFIT & MARGIN ───────────────────────────────────────────────────────
  const { netOperatingProfit, profitMarginPct, isProfitable } = useMemo(() => {
    const net = financialInflows.grossInflow - totalCashOutflow;
    const margin = financialInflows.grossInflow > 0
      ? Math.round((net / financialInflows.grossInflow) * 100)
      : 0;
    return {
      netOperatingProfit: net,
      profitMarginPct: margin,
      isProfitable: net >= 0,
    };
  }, [financialInflows.grossInflow, totalCashOutflow]);

  // Stream percentage shares for clean progress bars and badges
  const streamShares = useMemo(() => {
    const gross = financialInflows.grossInflow;
    const out = totalCashOutflow;

    return {
      inflows: {
        rental: gross > 0 ? Math.round((financialInflows.rentalRevenue / gross) * 100) : 0,
        workshop: gross > 0 ? Math.round((financialInflows.workshopRepairsIncome / gross) * 100) : 0,
        spareParts: gross > 0 ? Math.round((financialInflows.sparePartsIncome / gross) * 100) : 0,
        gaming: gross > 0 ? Math.round((financialInflows.gamingIncome / gross) * 100) : 0,
        drinks: gross > 0 ? Math.round(((financialInflows.drinksIncome + financialInflows.otherPosIncome) / gross) * 100) : 0,
      },
      outflows: {
        stock: out > 0 ? Math.round(((categoryTotals['Stock'] || 0) / out) * 100) : 0,
        utilities: out > 0 ? Math.round(((categoryTotals['Utilities'] || 0) / out) * 100) : 0,
        repair: out > 0 ? Math.round(((categoryTotals['Repair'] || 0) / out) * 100) : 0,
        salary: out > 0 ? Math.round(((categoryTotals['Salary'] || 0) / out) * 100) : 0,
        transport: out > 0 ? Math.round(((categoryTotals['Transport'] || 0) / out) * 100) : 0,
        others: out > 0 ? Math.round(((categoryTotals['Others'] || 0) / out) * 100) : 0,
      }
    };
  }, [financialInflows, totalCashOutflow, categoryTotals]);

  // Handle Save Expense
  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !item.trim()) return;
    setSubmitting(true);

    try {
      const token = await user?.getIdToken();
      if (!token) throw new Error('Authentication required');

      const qNum = parseInt(quantity, 10) || 1;
      const uNum = parseFloat(unitPrice) || 0;

      if (editingExpense) {
        const res = await fetch('/api/expenses', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            id: editingExpense.id,
            item: item.trim(),
            category,
            quantity: qNum,
            unitPrice: uNum,
            dateStr: expenseDate,
            note: note.trim() || '',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to update expense');
        showSuccess(`Expense "${item}" updated.`);
      } else {
        const res = await fetch('/api/expenses', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            item: item.trim(),
            category,
            quantity: qNum,
            unitPrice: uNum,
            dateStr: expenseDate,
            note: note.trim() || '',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to record expense');
        showSuccess(`Expense "${item}" recorded successfully.`);
      }

      setModalOpen(false);
      resetForm();
    } catch (err) {
      console.error('Failed to save expense:', err);
      showError(err instanceof Error ? err.message : 'Error saving expense record. Please verify fields.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteExpense = async (id: string, name: string) => {
    if (!businessId) return;
    if (!window.confirm(`Are you sure you want to delete expense "${name}"?`)) return;

    try {
      const token = await user?.getIdToken();
      if (!token) throw new Error('Authentication required');
      const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete expense');
      showSuccess(`Deleted expense "${name}".`);
    } catch (err) {
      console.error('Failed to delete expense:', err);
      showError(err instanceof Error ? err.message : 'Could not delete expense.');
    }
  };

  const handleEditClick = (exp: Expense) => {
    setEditingExpense(exp);
    setItem(exp.item);
    setCategory(exp.category);
    setQuantity(String(exp.quantity));
    setUnitPrice(String(exp.unitPrice));
    setExpenseDate(exp.dateStr || (exp.date?.toDate ? format(exp.date.toDate(), 'yyyy-MM-dd') : getKenyaDateString()));
    setNote(exp.note || '');
    setModalOpen(true);
  };

  const handleQuickToken = async (amount: number) => {
    setQuickTokenMenuOpen(false);
    if (!businessId) return;
    try {
      const token = await user?.getIdToken();
      if (!token) throw new Error('Authentication required');
      const todayStr = getKenyaDateString();
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          item: `KPLC Prepaid Tokens KES ${amount}`,
          category: 'Utilities',
          quantity: 1,
          unitPrice: amount,
          dateStr: todayStr,
          note: `Instant meter token top-up (${amount} KES)`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to record token expense');
      showSuccess(`KES ${amount} prepaid token recorded.`);
    } catch (err) {
      console.error('Failed to log quick token:', err);
      showError('Error recording electricity token. Please try again.');
    }
  };

  const resetForm = () => {
    setEditingExpense(null);
    setItem('');
    setCategory('Utilities');
    setQuantity('1');
    setUnitPrice('100');
    setExpenseDate(getKenyaDateString());
    setNote('');
  };

  // Export Expenses CSV
  const exportCSV = () => {
    if (filteredExpenses.length === 0) {
      showInfo('No expenses to export.');
      return;
    }
    const headers = ['Date', 'Item', 'Quantity', 'Unit Price', 'Category', 'Amount (KES)', 'Note', 'Recorded By'];
    const rows = filteredExpenses.map(e => [
      e.dateStr || (e.date?.toDate ? format(e.date.toDate(), 'yyyy-MM-dd') : ''),
      `"${e.item}"`,
      e.quantity,
      e.unitPrice,
      e.category,
      e.amount,
      `"${e.note || ''}"`,
      `"${e.recordedBy || ''}"`
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Expenses_${getKenyaDateString()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const isMonthMode = periodFilter === 'MONTH' || periodFilter === 'PREV_MONTH' || periodFilter === 'THIS_MONTH';
  const isFiltered = periodFilter !== 'THIS_MONTH' || monthWeek !== 'ALL' || selectedDayOfWeek !== 'ALL' || categoryFilter !== 'ALL' || searchTerm !== '';

  return (
    <AdminGuard requiredPermission="VIEW_EXPENSES">
      <SidebarLayout>
        <div className="space-y-5 pb-10">

          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-[#17201D]">Financial Performance & Expenses</h1>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-[#087F5B] border border-emerald-200">
                  Live Reconciliation
                </span>
              </div>
              <p className="text-xs text-[#68736F] mt-0.5">
                Executive P&L tracking across Bike Rentals, Workshop Repairs, Spare Parts, PlayStation Zone, and Operational Outflows.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
              {hasPerm('MANAGE_EXPENSES') && (
                <div className="relative" ref={quickTokenRef}>
                  <button
                    type="button"
                    onClick={() => setQuickTokenMenuOpen(!quickTokenMenuOpen)}
                    className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-800 bg-amber-50/90 border border-amber-200 hover:bg-amber-100 transition-all shadow-xs gap-1.5 cursor-pointer"
                    title="Quick Prepaid Electricity Token"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
                    <span>Quick Utilities</span>
                    <ChevronDown className="w-3 h-3 text-amber-700" />
                  </button>

                  {quickTokenMenuOpen && (
                    <div className="absolute right-0 mt-1.5 w-60 bg-white border border-stone-200 rounded-xl shadow-lg p-2.5 z-50 animate-in fade-in zoom-in-95 duration-150 space-y-2">
                      <div className="border-b border-stone-100 pb-1.5 px-1">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                          <Zap className="w-3.5 h-3.5 text-amber-600" />
                          <span>Prepaid Electricity</span>
                        </div>
                        <p className="text-[10px] text-stone-500">1-tap KPLC meter token recording</p>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {[100, 200, 500, 1000].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => handleQuickToken(amt)}
                            className="py-1.5 px-2 bg-stone-50 hover:bg-amber-50 hover:border-amber-300 border border-stone-200 rounded-lg text-xs font-semibold text-stone-800 hover:text-amber-900 transition-colors text-center cursor-pointer flex items-center justify-between"
                          >
                            <span>+{amt}</span>
                            <span className="text-[10px] text-stone-400 font-normal">KES</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Export CSV */}
              {hasPerm('EXPORT_DATA') && (
                <button
                  type="button"
                  onClick={exportCSV}
                  className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-all shadow-xs gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span className="hidden sm:inline">Export CSV</span>
                </button>
              )}

              {/* Log Expense */}
              {hasPerm('MANAGE_EXPENSES') && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Log Expense</span>
                </button>
              )}
            </div>
          </div>

          {/* VIEW NAVIGATION TABS */}
          <div className="flex items-center p-1 bg-stone-100/90 rounded-xl overflow-x-auto no-scrollbar gap-1 max-w-lg w-full">
            <button
              type="button"
              onClick={() => setActiveTab('pnl')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 text-center ${
                activeTab === 'pnl'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Executive P&L</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('records')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 text-center ${
                activeTab === 'records'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 text-stone-500" />
              <span>Expense Ledger</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-stone-200/80 text-stone-700">
                {filteredExpenses.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 text-center ${
                activeTab === 'all'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-stone-500" />
              <span>All In One</span>
            </button>
          </div>

          {/* STREAMLINED FILTER CONTROL STATION */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3 sm:p-4 shadow-xs space-y-3">
            {/* Row 1: Fast One-Tap Shortcuts + Active Status Pill + Reset */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 no-scrollbar">
                <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider shrink-0 mr-0.5">Quick:</span>
                {[
                  { id: 'TODAY', label: 'Today' },
                  { id: 'YESTERDAY', label: 'Yesterday' },
                  { id: 'THIS_WEEK', label: 'This Week' },
                  { id: 'THIS_MONTH', label: 'This Month' },
                  { id: 'PREV_MONTH', label: `1 Month Ago (${format(subMonths(now, 1), 'MMM')})` },
                ].map((preset) => {
                  const isActive = periodFilter === preset.id && monthWeek === 'ALL' && selectedDayOfWeek === 'ALL';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setPeriodFilter(preset.id as any);
                        setMonthWeek('ALL');
                        setSelectedDayOfWeek('ALL');
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#087F5B] text-white shadow-xs'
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
                <span className="text-[11px] font-mono font-medium text-[#087F5B] bg-[#EAF7F2] border border-[#087F5B]/20 px-2 py-0.5 rounded-md truncate max-w-[260px]">
                  {activeFilterLabel}
                </span>
                {isFiltered && (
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

            {/* Row 2: Structured Dropdown Controls Grid (2 cols on mobile, 4 on desktop) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 pt-2.5 border-t border-stone-100">
              {/* 1. Timeframe */}
              <div>
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#087F5B]" />
                  <span>Timeframe</span>
                </label>
                <select
                  value={periodFilter}
                  onChange={(e) => {
                    setPeriodFilter(e.target.value as any);
                    setMonthWeek('ALL');
                  }}
                  className="w-full py-1.5 px-2.5 bg-stone-50/80 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] font-medium focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] cursor-pointer"
                >
                  <optgroup label="Relative Timeframes">
                    <option value="TODAY">Today</option>
                    <option value="YESTERDAY">Yesterday</option>
                    <option value="THIS_WEEK">This Week (Mon–Sun)</option>
                    <option value="LAST_WEEK">Past Week (Mon–Sun)</option>
                    <option value="7D">Past 7 Days</option>
                    <option value="30D">Past 30 Days</option>
                  </optgroup>
                  <optgroup label="Months">
                    <option value="THIS_MONTH">This Month ({format(now, 'MMMM yyyy')})</option>
                    <option value="PREV_MONTH">1 Month Ago ({format(subMonths(now, 1), 'MMMM yyyy')})</option>
                    <option value="MONTH">Select Specific Month...</option>
                  </optgroup>
                  <optgroup label="Full Range">
                    <option value="ALL">All Time</option>
                    <option value="CUSTOM">Custom Date Range...</option>
                  </optgroup>
                </select>
              </div>

              {/* 2. Category Filter */}
              <div>
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Tag className="w-3 h-3 text-[#087F5B]" />
                  <span>Category</span>
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full py-1.5 px-2.5 bg-stone-50/80 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] font-medium focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] cursor-pointer"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Utilities">Utilities (Power/Water)</option>
                  <option value="Stock">Stock Replenishment</option>
                  <option value="Repair">Asset Repairs</option>
                  <option value="Transport">Transport</option>
                  <option value="Salary">Salaries & Labor</option>
                  <option value="Others">Others</option>
                </select>
              </div>

              {/* 3. Month Weeks (Enabled only when viewing a month) */}
              <div>
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <CalendarDays className="w-3 h-3 text-[#087F5B]" />
                  <span>Week of Month</span>
                </label>
                <select
                  disabled={!isMonthMode}
                  value={monthWeek}
                  onChange={(e) => setMonthWeek(e.target.value as any)}
                  className={`w-full py-1.5 px-2.5 border rounded-lg text-xs font-medium focus:outline-none focus:border-[#087F5B] cursor-pointer ${
                    isMonthMode 
                      ? 'bg-stone-50/80 border-[#E2E5E2] text-[#17201D]' 
                      : 'bg-stone-100 border-stone-200 text-stone-400 cursor-not-allowed'
                  }`}
                >
                  <option value="ALL">Full Month (All Days)</option>
                  <option value="W1">Week 1 (Days 1–7)</option>
                  <option value="W2">Week 2 (Days 8–14)</option>
                  <option value="W3">Week 3 (Days 15–21)</option>
                  <option value="W4">Week 4 (Days 22–28)</option>
                  <option value="W5">Week 5 (Days 29+)</option>
                </select>
              </div>

              {/* 4. Day of Week */}
              <div>
                <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-[#087F5B]" />
                  <span>Day of Week</span>
                </label>
                <select
                  value={selectedDayOfWeek}
                  onChange={(e) => setSelectedDayOfWeek(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                  className="w-full py-1.5 px-2.5 bg-stone-50/80 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] font-medium focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] cursor-pointer"
                >
                  {DAYS_OF_WEEK.map((d) => (
                    <option key={String(d.value)} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Inline Sub-Row: When 'Select Specific Month' is chosen */}
            {periodFilter === 'MONTH' && (
              <div className="flex flex-wrap items-center gap-3 pt-2.5 border-t border-stone-100 bg-stone-50/60 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-stone-600">Month & Year:</span>
                <div className="flex items-center gap-2">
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

                <div className="flex items-center gap-1.5 ml-auto">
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

            {/* Inline Sub-Row: When 'Custom Range' is chosen */}
            {periodFilter === 'CUSTOM' && (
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

          {/* FINANCIAL P&L & RECONCILIATION SECTION */}
          {(activeTab === 'all' || activeTab === 'pnl') && (
            <div className="space-y-4">
              {/* PRIMARY EXECUTIVE FINANCIAL P&L METRIC CARDS */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                
                {/* 1. TOTAL GROSS INFLOWS */}
                <div className="bg-white p-3.5 sm:p-4 border border-[#E2E5E2] rounded-2xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#087F5B]"></div>
                  <div className="flex items-center justify-between gap-1 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-bold text-[#68736F] uppercase tracking-wider flex items-center gap-1 truncate">
                      <TrendingUp className="w-3.5 h-3.5 text-[#087F5B]" />
                      <span>Gross Inflow</span>
                    </p>
                    <span className="text-[9px] sm:text-[10px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/15 font-mono">
                      {financialInflows.totalTransactions} events
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <p className="text-base sm:text-2xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                      {mask(formatCurrency(financialInflows.grossInflow))}
                    </p>
                    <div className="flex items-center gap-1.5 text-[10px] text-[#68736F] mt-1.5 truncate">
                      <span className="px-1.5 py-0.5 bg-stone-100 rounded text-stone-700 font-mono font-medium">
                        Rentals: {mask(formatCurrency(financialInflows.rentalRevenue))}
                      </span>
                      <span className="px-1.5 py-0.5 bg-stone-100 rounded text-stone-700 font-mono font-medium">
                        POS: {mask(formatCurrency(financialInflows.posTotalRevenue))}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. TOTAL CASH OUTFLOW */}
                <div className="bg-white p-3.5 sm:p-4 border border-[#E2E5E2] rounded-2xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#C24141]"></div>
                  <div className="flex items-center justify-between gap-1 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-bold text-[#68736F] uppercase tracking-wider flex items-center gap-1 truncate">
                      <TrendingDown className="w-3.5 h-3.5 text-rose-600" />
                      <span>Cash Outflow</span>
                    </p>
                    <span className="text-[9px] sm:text-[10px] font-semibold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-full whitespace-nowrap border border-rose-200 font-mono">
                      {filteredExpenses.length} records
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <p className="text-base sm:text-2xl font-bold text-rose-700 font-mono tracking-tight truncate">
                      {mask(formatCurrency(totalCashOutflow))}
                    </p>
                    <div className="flex items-center gap-1.5 text-[10px] text-[#68736F] mt-1.5 truncate">
                      <span className="px-1.5 py-0.5 bg-stone-100 rounded text-stone-700 font-mono font-medium">
                        Stock: {mask(formatCurrency(categoryTotals['Stock'] || 0))}
                      </span>
                      <span className="px-1.5 py-0.5 bg-stone-100 rounded text-stone-700 font-mono font-medium">
                        Ops: {mask(formatCurrency(totalCashOutflow - (categoryTotals['Stock'] || 0)))}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 3. NET OPERATING PROFIT / LOSS */}
                <div className="bg-white p-3.5 sm:p-4 border border-[#E2E5E2] rounded-2xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                  <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${isProfitable ? 'bg-[#087F5B]' : 'bg-[#C24141]'}`}></div>
                  <div className="flex items-center justify-between gap-1 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-bold text-[#68736F] uppercase tracking-wider truncate">
                      Net Profit
                    </p>
                    <span className={`text-[9px] sm:text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap border ${
                      isProfitable
                        ? 'text-[#087F5B] bg-[#EAF7F2] border-[#087F5B]/20'
                        : 'text-rose-700 bg-rose-50 border-rose-200'
                    }`}>
                      {isProfitable ? 'NET PROFIT' : 'NET LOSS'}
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <p className={`text-base sm:text-2xl font-bold font-mono tracking-tight truncate ${
                      isProfitable ? 'text-[#087F5B]' : 'text-rose-600'
                    }`}>
                      {isRevealed ? `${isProfitable ? '+' : ''}${formatCurrency(netOperatingProfit)}` : '••••••'}
                    </p>
                    <p className="text-[10px] text-[#68736F] mt-1.5 flex items-center gap-1 truncate">
                      {isProfitable ? (
                        <TrendingUp className="w-3 h-3 text-[#087F5B] shrink-0" />
                      ) : (
                        <TrendingDown className="w-3 h-3 text-rose-600 shrink-0" />
                      )}
                      <span>Inflows minus Outflows</span>
                    </p>
                  </div>
                </div>

                {/* 4. OPERATING PROFIT MARGIN */}
                <div className="bg-white p-3.5 sm:p-4 border border-[#E2E5E2] rounded-2xl shadow-2xs relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#2563A6]"></div>
                  <div className="flex items-center justify-between gap-1 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-bold text-[#68736F] uppercase tracking-wider truncate">
                      Profit Margin
                    </p>
                    <span className="text-[9px] sm:text-[10px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10 font-mono">
                      Yield
                    </span>
                  </div>
                  <div className="mt-2.5">
                    <p className="text-base sm:text-2xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                      {isRevealed ? `${profitMarginPct}%` : '•••%'}
                    </p>
                    <p className="text-[10px] text-[#68736F] mt-1.5 truncate">
                      Status: <span className="font-semibold text-[#17201D]">{profitMarginPct >= 25 ? 'Strong Margin (≥25%)' : profitMarginPct > 0 ? 'Positive Yield' : 'Operating Deficit'}</span>
                    </p>
                  </div>
                </div>

              </div>

              {/* FINANCIAL RECONCILIATION & ATTRIBUTION DASHBOARD CARD */}
              <div className="bg-white border border-[#E2E5E2] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
                {/* Header with Title + Controls (View Dropdown & Collapse Toggle) */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-[#087F5B]" />
                      <h2 className="text-sm font-bold text-[#17201D]">
                        Financial Reconciliation & Cash Attribution
                      </h2>
                    </div>
                    <p className="text-[11px] text-[#68736F] mt-0.5">
                      Attribution across 5 revenue channels against 6 categorized operating expenditure streams.
                    </p>
                  </div>

                  {/* Clean Dropdown Selector + Expand/Collapse Switch */}
                  <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                    {/* View Dropdown */}
                    <div className="flex items-center gap-1.5 bg-stone-50 border border-stone-200 rounded-lg px-2 py-1">
                      <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider hidden sm:inline">View:</span>
                      <select
                        value={reconciliationView}
                        onChange={(e) => setReconciliationView(e.target.value as any)}
                        className="bg-transparent text-xs font-semibold text-stone-800 focus:outline-none cursor-pointer"
                      >
                        <option value="both">Both Channels (Comparison)</option>
                        <option value="inflows">Inflow Streams Only (5 channels)</option>
                        <option value="outflows">Expense Outflows Only (6 categories)</option>
                      </select>
                    </div>

                    {/* Expand / Collapse Button */}
                    <button
                      type="button"
                      onClick={() => setReconciliationExpanded(!reconciliationExpanded)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200/80 transition-all cursor-pointer"
                    >
                      {reconciliationExpanded ? (
                        <>
                          <span>Collapse</span>
                          <ChevronUp className="w-3.5 h-3.5 text-stone-500" />
                        </>
                      ) : (
                        <>
                          <span>Expand Details</span>
                          <ChevronDown className="w-3.5 h-3.5 text-stone-500" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Distribution Bar (Always visible for quick visual reference) */}
                <div className="space-y-1.5 bg-stone-50/70 p-3 rounded-xl border border-stone-100">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-700 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#087F5B]"></span>
                      <span>Gross Inflow: <strong className="font-mono text-[#087F5B]">{mask(formatCurrency(financialInflows.grossInflow))}</strong></span>
                    </span>
                    <span className="font-semibold text-stone-700 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                      <span>Outflow: <strong className="font-mono text-rose-600">{mask(formatCurrency(totalCashOutflow))}</strong></span>
                    </span>
                  </div>

                  <div className="h-2.5 w-full bg-stone-200/80 rounded-full overflow-hidden flex">
                    <div 
                      className="bg-[#087F5B] transition-all duration-500"
                      style={{
                        width: `${financialInflows.grossInflow + totalCashOutflow > 0 
                          ? Math.min(100, Math.max(5, (financialInflows.grossInflow / (financialInflows.grossInflow + totalCashOutflow)) * 100)) 
                          : 50}%`
                      }}
                      title={isRevealed ? `Gross Inflows: ${formatCurrency(financialInflows.grossInflow)}` : 'Gross Inflows: ••••••'}
                    />
                    <div 
                      className="bg-rose-500 transition-all duration-500"
                      style={{
                        width: `${financialInflows.grossInflow + totalCashOutflow > 0 
                          ? Math.min(100, Math.max(5, (totalCashOutflow / (financialInflows.grossInflow + totalCashOutflow)) * 100)) 
                          : 50}%`
                      }}
                      title={isRevealed ? `Total Outflows: ${formatCurrency(totalCashOutflow)}` : 'Total Outflows: ••••••'}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#68736F] font-mono pt-0.5">
                    <span>Cash Margin Retention: <strong>{isRevealed ? `${profitMarginPct}%` : '•••%'}</strong></span>
                    <span>Net Operating Spread: <strong className={isProfitable ? 'text-[#087F5B]' : 'text-rose-600'}>{isRevealed ? `${isProfitable ? '+' : ''}${formatCurrency(netOperatingProfit)}` : '••••••'}</strong></span>
                  </div>
                </div>

                {/* Collapsed State Summary Pill */}
                {!reconciliationExpanded && (
                  <div className="flex items-center justify-between p-3 bg-stone-50/60 rounded-xl border border-dashed border-stone-200 text-xs">
                    <div className="flex items-center gap-2 text-stone-600">
                      <Sparkles className="w-3.5 h-3.5 text-[#087F5B]" />
                      <span>Showing high-level executive reconciliation. Stream details collapsed.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReconciliationExpanded(true)}
                      className="text-xs font-semibold text-[#087F5B] hover:underline cursor-pointer flex items-center gap-1"
                    >
                      <span>Show 11 attribution streams</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Expanded Attribution Grid */}
                {reconciliationExpanded && (
                  <div className={`grid gap-4 ${reconciliationView === 'both' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
                    
                    {/* COLUMN 1: INFLOW REVENUE STREAMS */}
                    {(reconciliationView === 'both' || reconciliationView === 'inflows') && (
                      <div className="bg-stone-50/60 border border-stone-200/80 rounded-xl p-3.5 space-y-3">
                        <div className="flex items-center justify-between border-b border-stone-200/60 pb-2">
                          <span className="text-xs font-bold text-[#17201D] flex items-center gap-1.5">
                            <TrendingUp className="w-4 h-4 text-[#087F5B]" />
                            <span>Inflow Revenue Streams</span>
                          </span>
                          <span className="text-xs font-bold font-mono text-[#087F5B] bg-[#EAF7F2] px-2 py-0.5 rounded-md border border-[#087F5B]/20">
                            {mask(formatCurrency(financialInflows.grossInflow))}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {/* Bike Rentals */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-[#087F5B] flex items-center justify-center shrink-0 border border-emerald-100">
                                  <Bike className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Bike Rentals</span>
                                  <span className="text-[10px] text-stone-400">Tariffs & reservation fares ({financialInflows.bookingsCount} rides)</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-[#17201D] block">
                                  {mask(formatCurrency(financialInflows.rentalRevenue))}
                                </span>
                                <span className="text-[10px] font-semibold text-[#087F5B] font-mono">
                                  {streamShares.inflows.rental}% of inflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-[#087F5B] rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.inflows.rental}%` }} 
                              />
                            </div>
                          </div>

                          {/* Workshop Repairs */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 border border-blue-100">
                                  <Wrench className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Workshop Repairs</span>
                                  <span className="text-[10px] text-stone-400">Labor & mechanical service charges</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-[#17201D] block">
                                  {mask(formatCurrency(financialInflows.workshopRepairsIncome))}
                                </span>
                                <span className="text-[10px] font-semibold text-blue-700 font-mono">
                                  {streamShares.inflows.workshop}% of inflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-blue-600 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.inflows.workshop}%` }} 
                              />
                            </div>
                          </div>

                          {/* Spare Parts */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-100">
                                  <Package className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Spare Parts</span>
                                  <span className="text-[10px] text-stone-400">Tubes, tires, chains & accessories</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-[#17201D] block">
                                  {mask(formatCurrency(financialInflows.sparePartsIncome))}
                                </span>
                                <span className="text-[10px] font-semibold text-emerald-700 font-mono">
                                  {streamShares.inflows.spareParts}% of inflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-emerald-600 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.inflows.spareParts}%` }} 
                              />
                            </div>
                          </div>

                          {/* PlayStation Zone */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0 border border-purple-100">
                                  <Gamepad2 className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">PlayStation Zone</span>
                                  <span className="text-[10px] text-stone-400">Hourly console gaming passes</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-[#17201D] block">
                                  {mask(formatCurrency(financialInflows.gamingIncome))}
                                </span>
                                <span className="text-[10px] font-semibold text-purple-700 font-mono">
                                  {streamShares.inflows.gaming}% of inflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-purple-600 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.inflows.gaming}%` }} 
                              />
                            </div>
                          </div>

                          {/* Drinks & Retail */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-100">
                                  <CupSoda className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Drinks & Retail</span>
                                  <span className="text-[10px] text-stone-400">Refreshments, sodas & snack sales</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-[#17201D] block">
                                  {mask(formatCurrency(financialInflows.drinksIncome + financialInflows.otherPosIncome))}
                                </span>
                                <span className="text-[10px] font-semibold text-amber-700 font-mono">
                                  {streamShares.inflows.drinks}% of inflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-amber-500 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.inflows.drinks}%` }} 
                              />
                            </div>
                          </div>

                        </div>
                      </div>
                    )}

                    {/* COLUMN 2: CASH OUTFLOW BREAKDOWN */}
                    {(reconciliationView === 'both' || reconciliationView === 'outflows') && (
                      <div className="bg-stone-50/60 border border-stone-200/80 rounded-xl p-3.5 space-y-3">
                        <div className="flex items-center justify-between border-b border-stone-200/60 pb-2">
                          <span className="text-xs font-bold text-[#17201D] flex items-center gap-1.5">
                            <TrendingDown className="w-4 h-4 text-rose-600" />
                            <span>Cash Outflow Breakdown</span>
                          </span>
                          <span className="text-xs font-bold font-mono text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                            {mask(formatCurrency(totalCashOutflow))}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {/* Stock Replenishment */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-100">
                                  <Boxes className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Stock Replenishment</span>
                                  <span className="text-[10px] text-stone-400">Inventory restock & wholesale goods</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-rose-700 block">
                                  {mask(formatCurrency(categoryTotals['Stock'] || 0))}
                                </span>
                                <span className="text-[10px] font-semibold text-rose-600 font-mono">
                                  {streamShares.outflows.stock}% of outflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.outflows.stock}%` }} 
                              />
                            </div>
                          </div>

                          {/* Utilities (Power/Water) */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-100">
                                  <Zap className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Utilities (Power/Water)</span>
                                  <span className="text-[10px] text-stone-400">Electricity tokens, water & connectivity</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-rose-700 block">
                                  {mask(formatCurrency(categoryTotals['Utilities'] || 0))}
                                </span>
                                <span className="text-[10px] font-semibold text-rose-600 font-mono">
                                  {streamShares.outflows.utilities}% of outflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.outflows.utilities}%` }} 
                              />
                            </div>
                          </div>

                          {/* Asset Repairs */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 border border-blue-100">
                                  <Wrench className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Asset & Fleet Repairs</span>
                                  <span className="text-[10px] text-stone-400">Bicycle servicing, tools & equipment</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-rose-700 block">
                                  {mask(formatCurrency(categoryTotals['Repair'] || 0))}
                                </span>
                                <span className="text-[10px] font-semibold text-rose-600 font-mono">
                                  {streamShares.outflows.repair}% of outflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.outflows.repair}%` }} 
                              />
                            </div>
                          </div>

                          {/* Salaries & Labor */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0 border border-purple-100">
                                  <UserCheck className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Salaries & Labor</span>
                                  <span className="text-[10px] text-stone-400">Staff wages & contractor allowances</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-rose-700 block">
                                  {mask(formatCurrency(categoryTotals['Salary'] || 0))}
                                </span>
                                <span className="text-[10px] font-semibold text-rose-600 font-mono">
                                  {streamShares.outflows.salary}% of outflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                                style={{ width: `${streamShares.outflows.salary}%` }} 
                              />
                            </div>
                          </div>

                          {/* Transport & Others */}
                          <div className="p-2.5 rounded-lg bg-white border border-stone-100 hover:border-stone-200 transition-all space-y-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-stone-100 text-stone-700 flex items-center justify-center shrink-0 border border-stone-200">
                                  <Truck className="w-3.5 h-3.5" />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-[#17201D] block leading-tight">Transport & Operations</span>
                                  <span className="text-[10px] text-stone-400">Logistics, deliveries & incidental expenses</span>
                                </div>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold font-mono text-rose-700 block">
                                  {mask(formatCurrency((categoryTotals['Transport'] || 0) + (categoryTotals['Others'] || 0)))}
                                </span>
                                <span className="text-[10px] font-semibold text-rose-600 font-mono">
                                  {streamShares.outflows.transport + streamShares.outflows.others}% of outflows
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full bg-stone-100 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-rose-500 rounded-full transition-all duration-500" 
                                style={{ width: `${Math.min(100, streamShares.outflows.transport + streamShares.outflows.others)}%` }} 
                              />
                            </div>
                          </div>

                          {/* Contextual 1-Tap Quick Token Bar */}
                          <div className="pt-2 border-t border-stone-200/60 flex items-center justify-between text-xs">
                            <span className="text-[11px] font-semibold text-stone-500 flex items-center gap-1">
                              <Zap className="w-3 h-3 text-amber-600" />
                              <span>Log KPLC Power:</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              {[100, 200, 500].map((amt) => (
                                <button
                                  key={amt}
                                  type="button"
                                  onClick={() => handleQuickToken(amt)}
                                  className="px-2 py-0.5 bg-white hover:bg-amber-50 border border-stone-200 hover:border-amber-300 rounded text-[11px] font-bold text-stone-700 hover:text-amber-800 transition-colors cursor-pointer"
                                >
                                  +{amt}
                                </button>
                              ))}
                            </div>
                          </div>

                        </div>
                      </div>
                    )}

                  </div>
                )}

              </div>
            </div>
          )}

          {/* EXPENSE RECORDS SECTION */}
          {(activeTab === 'all' || activeTab === 'records') && (
            <div className="space-y-3">
              {/* SEARCH & SORT BAR */}
              <div className="bg-white border border-[#E2E5E2] p-2.5 sm:p-3 rounded-xl shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search expense description, note or code..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="block w-full pl-9 pr-8 py-1.5 sm:py-2 bg-stone-50/70 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] placeholder:text-stone-400 focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] transition-all"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 w-full sm:w-auto">
                    <ArrowUpDown className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="w-full sm:w-44 py-1.5 sm:py-2 px-2.5 bg-stone-50/70 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] font-medium focus:outline-none focus:border-[#087F5B] cursor-pointer"
                    >
                      <option value="date_desc">Newest First</option>
                      <option value="date_asc">Oldest First</option>
                      <option value="amount_desc">Amount: High to Low</option>
                      <option value="amount_asc">Amount: Low to High</option>
                    </select>
                  </div>

                  <span className="text-[11px] font-mono text-stone-500 whitespace-nowrap bg-stone-100 px-2 py-1 rounded-md hidden sm:inline">
                    {filteredExpenses.length} records
                  </span>
                </div>
              </div>

              {/* RESPONSIVE EXPENSES DISPLAY: DESKTOP TABLE + MOBILE CARDS */}
              <div className="bg-white rounded-xl border border-[#E2E5E2] shadow-2xs overflow-hidden">
                {/* 1. Desktop Table View (>= sm) */}
                <div className="hidden sm:block w-full overflow-x-auto custom-scrollbar">
                  <table className="w-full text-left text-xs min-w-[850px]">
                    <thead className="bg-stone-50/80 border-b border-[#E2E5E2] text-[#68736F] font-semibold uppercase tracking-wider text-[11px]">
                      <tr>
                        <th className="px-4 py-3 whitespace-nowrap">Date</th>
                        <th className="px-4 py-3 whitespace-nowrap">Expense Item / Description</th>
                        <th className="px-4 py-3 whitespace-nowrap">Category</th>
                        <th className="px-3 py-3 text-center whitespace-nowrap">Qty</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Unit Price</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">Total Outflow</th>
                        <th className="px-4 py-3 whitespace-nowrap">Note / Memo</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap sticky right-0 bg-stone-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {loading ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                            Loading platform expenses...
                          </td>
                        </tr>
                      ) : filteredExpenses.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                            No operational expenses match your search or filter.
                          </td>
                        </tr>
                      ) : (
                        paginatedExpenses.map((exp) => {
                          const CatConfig = CATEGORY_COLORS[exp.category] || CATEGORY_COLORS.Others;
                          const IconComponent = CatConfig.icon;

                          return (
                            <tr key={exp.id} className="hover:bg-stone-50/70 transition-colors group">
                              <td className="px-4 py-3 font-mono text-stone-600 whitespace-nowrap">
                                {exp.dateStr || (exp.date?.toDate ? format(exp.date.toDate(), 'yyyy-MM-dd') : '')}
                              </td>
                              <td className="px-4 py-3 font-semibold text-[#17201D] whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span>{exp.item}</span>
                                  {exp.linkedMaintenanceId && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-blue-50 text-blue-700 border border-blue-200">
                                      <Wrench className="w-2.5 h-2.5" /> Fleet Servicing
                                    </span>
                                  )}
                                  {exp.linkedInventoryId && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      <Boxes className="w-2.5 h-2.5" /> Restock
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-stone-400 font-mono block">
                                  {exp.expenseCode}
                                </span>
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${CatConfig.bg} ${CatConfig.text}`}>
                                  <IconComponent className="w-3 h-3" />
                                  <span>{exp.category}</span>
                                </span>
                              </td>
                              <td className="px-3 py-3 text-center font-mono text-stone-600">
                                {exp.quantity}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-stone-600">
                                {mask(formatCurrency(exp.unitPrice))}
                              </td>
                              <td className="px-4 py-3 text-right font-bold font-mono text-rose-700">
                                {mask(formatCurrency(exp.amount))}
                              </td>
                              <td className="px-4 py-3 text-stone-500 max-w-xs truncate" title={exp.note || ''}>
                                {exp.note || '—'}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-stone-50 transition-colors shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleEditClick(exp)}
                                    className="p-1.5 text-stone-400 hover:text-[#087F5B] hover:bg-[#EAF7F2] rounded-lg transition-colors cursor-pointer"
                                    title="Edit Expense"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteExpense(exp.id, exp.item)}
                                    className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    title="Delete Expense"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* 2. Mobile Card View (< sm) */}
                <div className="block sm:hidden divide-y divide-stone-100">
                  {loading ? (
                    <div className="p-6 text-center text-stone-400 text-xs">
                      Loading platform expenses...
                    </div>
                  ) : filteredExpenses.length === 0 ? (
                    <div className="p-6 text-center text-stone-400 text-xs">
                      No operational expenses match your search or filter.
                    </div>
                  ) : (
                    paginatedExpenses.map((exp) => {
                      const CatConfig = CATEGORY_COLORS[exp.category] || CATEGORY_COLORS.Others;
                      const IconComponent = CatConfig.icon;

                      return (
                        <div key={exp.id} className="p-3.5 space-y-2 bg-white">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${CatConfig.bg} ${CatConfig.text}`}>
                              <IconComponent className="w-3 h-3" />
                              <span>{exp.category}</span>
                            </span>
                            <span className="font-bold font-mono text-sm text-rose-700">
                              {mask(formatCurrency(exp.amount))}
                            </span>
                          </div>

                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-xs text-[#17201D]">{exp.item}</span>
                              {exp.linkedMaintenanceId && (
                                <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[9px] font-mono bg-blue-50 text-blue-700 border border-blue-200">
                                  <Wrench className="w-2.5 h-2.5" /> Fleet
                                </span>
                              )}
                              {exp.linkedInventoryId && (
                                <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[9px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <Boxes className="w-2.5 h-2.5" /> Stock
                                </span>
                              )}
                            </div>
                            {exp.note && (
                              <p className="text-[11px] text-stone-500 mt-0.5 italic line-clamp-2">{exp.note}</p>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-1.5 border-t border-stone-100 text-[10px] text-stone-400 font-mono">
                            <span>{exp.dateStr || (exp.date?.toDate ? format(exp.date.toDate(), 'yyyy-MM-dd') : '')} • {exp.expenseCode}</span>
                            <div className="flex items-center gap-1 font-sans">
                              <button
                                type="button"
                                onClick={() => handleEditClick(exp)}
                                className="px-2.5 py-1 text-stone-700 bg-stone-100 hover:bg-stone-200 rounded-md text-xs font-semibold cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExpense(exp.id, exp.item)}
                                className="px-2.5 py-1 text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-md text-xs font-semibold cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pagination Bar */}
                {filteredExpenses.length > EXPENSES_PAGE_SIZE && (
                  <div className="px-4 py-3 bg-stone-50/70 border-t border-[#E2E5E2] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
                    <span className="text-stone-500 font-mono text-[11px]">
                      Showing {(currentPage - 1) * EXPENSES_PAGE_SIZE + 1}–{Math.min(currentPage * EXPENSES_PAGE_SIZE, filteredExpenses.length)} of {filteredExpenses.length} expenses
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={currentPage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                      >
                        Previous
                      </button>
                      <span className="px-2 font-mono text-[11px] text-stone-600">
                        Page {currentPage} of {totalExpensePages}
                      </span>
                      <button
                        type="button"
                        disabled={currentPage >= totalExpensePages}
                        onClick={() => setCurrentPage((p) => Math.min(totalExpensePages, p + 1))}
                        className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ADD / EDIT EXPENSE MODAL */}
          {modalOpen && (
            <div className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-stone-200 shadow-xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-[#087F5B]" />
                    <h3 className="text-sm font-semibold text-[#17201D]">
                      {editingExpense ? 'Edit Expense Record' : 'Record New Operational Outflow'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setModalOpen(false);
                      resetForm();
                    }}
                    className="text-stone-400 hover:text-stone-600 p-1 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveExpense} className="p-5 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#17201D] mb-1">
                      Expense Item / Description *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. KPLC Tokens, Inner Tubes 26'', Cleaning Supplies"
                      value={item}
                      onChange={(e) => setItem(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#17201D] mb-1">
                        Category *
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B]"
                      >
                        <option value="Utilities">Utilities</option>
                        <option value="Stock">Stock Replenishment</option>
                        <option value="Repair">Asset Repairs</option>
                        <option value="Transport">Transport</option>
                        <option value="Salary">Salaries & Labor</option>
                        <option value="Others">Others</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#17201D] mb-1">
                        Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={expenseDate}
                        onChange={(e) => setExpenseDate(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono text-[#17201D] focus:outline-none focus:border-[#087F5B]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#17201D] mb-1">
                        Quantity *
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono text-[#17201D] focus:outline-none focus:border-[#087F5B]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#17201D] mb-1">
                        Unit Price (KES) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={unitPrice}
                        onChange={(e) => setUnitPrice(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono text-[#17201D] focus:outline-none focus:border-[#087F5B]"
                      />
                    </div>
                  </div>

                  {/* Calculated total outflow badge */}
                  <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 flex items-center justify-between text-xs font-mono">
                    <span className="text-[#68736F]">Total Outflow Amount:</span>
                    <span className="font-bold text-rose-700 text-sm">
                      {formatCurrency((parseInt(quantity, 10) || 1) * (parseFloat(unitPrice) || 0))}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#17201D] mb-1">
                      Note / Memo (Optional)
                    </label>
                    <textarea
                      rows={2}
                      placeholder="e.g. Receipt #84092, Paid via M-Pesa to vendor"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B] resize-none"
                    />
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-100">
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        resetForm();
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? 'Saving...' : editingExpense ? 'Update Expense' : 'Save Expense'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
