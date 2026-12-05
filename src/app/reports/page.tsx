'use client';

import { useState, useEffect, useMemo } from 'react';
import { collection, getDocs, query, where, orderBy, Timestamp, limit } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { Booking, Bike, MaintenanceRecord } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  FileText, 
  Download, 
  Calendar,
  Bike as BikeIcon,
  DollarSign,
  Wrench,
  ShieldCheck,
  TrendingUp,
  ShoppingCart,
  Receipt,
  Package
} from 'lucide-react';
import { format } from 'date-fns';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import {
  getBookingGrossFare,
  getBookingOutstandingBalance,
  getBookingPaidCashAmount,
  isPosSaleDoubleCountedWithBookingDrinks,
} from '@/lib/metrics/definitions';

const REPORT_TYPES = [
  { id: 'pnl-statement', label: 'Multi-Service P&L Statement', icon: TrendingUp },
  { id: 'pos-sales', label: 'Workshop & Retail POS Sales', icon: ShoppingCart },
  { id: 'expenses-breakdown', label: 'Operational Expenses Outflows', icon: Receipt },
  { id: 'inventory-valuation', label: 'Inventory Stock & Reorder Report', icon: Package },
  { id: 'daily', label: 'Daily Rental Report', icon: Calendar },
  { id: 'shift-reconciliation', label: 'Shift End Reconciliation', icon: ShieldCheck },
  { id: 'fleet', label: 'Fleet Status Report', icon: BikeIcon },
  { id: 'bike-performance', label: 'Bike Performance Report', icon: DollarSign },
  { id: 'revenue', label: 'Revenue Report', icon: DollarSign },
  { id: 'maintenance', label: 'Maintenance Cost Report', icon: Wrench },
  { id: 'audit', label: 'Activity Audit Trail', icon: ShieldCheck },
];

const REPORT_PAGE_SIZE = 50;

export default function ReportsPage() {
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError, showInfo } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const [activeReport, setActiveReport] = useState('daily');
  const [dateFrom, setDateFrom] = useState(format(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), 'yyyy-MM-dd'));
  const [dateTo, setDateTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [loading, setLoading] = useState(false);
  const [reportData, setReportData] = useState<any[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);

  const businessId = currentBusiness?.id;

  // Pre-load bikes for fleet and performance reports (scoped by businessId)
  useEffect(() => {
    if (!businessId) return;
    const fetchBikes = async () => {
      const q = query(collection(db, 'bikes'), where('businessId', '==', businessId), limit(500));
      const snap = await getDocs(q);
      const list: Bike[] = [];
      snap.forEach(doc => list.push({ id: doc.id, ...doc.data() } as Bike));
      setBikes(list);
    };
    fetchBikes();
  }, [businessId]);

  const runReport = async () => {
    if (!businessId) return;
    setLoading(true);
    setReportData([]);
    setCurrentPage(1);
    try {
      const fromDate = new Date(dateFrom);
      fromDate.setHours(0, 0, 0, 0);
      const toDate = new Date(dateTo);
      toDate.setHours(23, 59, 59, 999);

      if (activeReport === 'shift-reconciliation') {
        const q = query(
          collection(db, 'bookings'),
          where('businessId', '==', businessId),
          where('createdAt', '>=', Timestamp.fromDate(fromDate)),
          where('createdAt', '<=', Timestamp.fromDate(toDate)),
          orderBy('createdAt', 'desc'),
          limit(500)
        );
        const snap = await getDocs(q);
        const byDate: Record<string, { date: string; ridesHandled: number; completedRides: number; cashCollected: number; unpaidPending: number; status: string }> = {};
        snap.forEach(doc => {
          const b = doc.data() as Booking;
          const dStr = b.scheduledStartAt ? format(b.scheduledStartAt.toDate(), 'yyyy-MM-dd') : 'Unknown';
          if (!byDate[dStr]) {
            byDate[dStr] = { date: dStr, ridesHandled: 0, completedRides: 0, cashCollected: 0, unpaidPending: 0, status: 'Reconciled' };
          }
          byDate[dStr].ridesHandled++;
          if (b.bookingStatus === 'COMPLETED' || b.bookingStatus === 'PAYMENT_PENDING') {
            byDate[dStr].completedRides++;
            if (b.paymentStatus === 'PAID') {
              byDate[dStr].cashCollected += getBookingPaidCashAmount(b);
            } else {
              byDate[dStr].unpaidPending += getBookingOutstandingBalance(b);
            }
          }
        });
        setReportData(Object.values(byDate).map(s => ({
          ...s,
          status: s.unpaidPending > 0 ? `Unpaid Pending (KES ${s.unpaidPending})` : 'Balanced (100% Paid)',
        })));
      } else if (activeReport === 'pnl-statement') {
        const bQuery = query(
          collection(db, 'bookings'),
          where('businessId', '==', businessId),
          where('createdAt', '>=', Timestamp.fromDate(fromDate)),
          where('createdAt', '<=', Timestamp.fromDate(toDate)),
          orderBy('createdAt', 'asc'),
          limit(500)
        );
        const posQuery = query(
          collection(db, 'businesses', businessId, 'pos_sales'),
          where('createdAt', '>=', Timestamp.fromDate(fromDate)),
          where('createdAt', '<=', Timestamp.fromDate(toDate)),
          orderBy('createdAt', 'asc'),
          limit(500)
        );
        const expQuery = query(
          collection(db, 'businesses', businessId, 'expenses'),
          where('date', '>=', Timestamp.fromDate(fromDate)),
          where('date', '<=', Timestamp.fromDate(toDate)),
          orderBy('date', 'asc'),
          limit(500)
        );

        const [bSnap, posSnap, expSnap] = await Promise.all([
          getDocs(bQuery),
          getDocs(posQuery),
          getDocs(expQuery),
        ]);

        let bikeRentalsIncome = 0;
        let repairsAndPartsIncome = 0;
        let playstationIncome = 0;
        let drinksIncome = 0;

        bSnap.forEach((d) => {
          const b = d.data() as any;
          if (b.paymentStatus === 'PAID') {
            bikeRentalsIncome += getBookingPaidCashAmount(b);
          }
        });

        posSnap.forEach((d) => {
          const s = d.data();
          // Exclude internal fleet maintenance and drinks already attached to booking payments
          if (s.isInternal || s.saleType === 'internal_maintenance' || s.paymentStatus !== 'PAID' || isPosSaleDoubleCountedWithBookingDrinks(s)) {
            return;
          }
          const amt = Number(s.totalAmount) || 0;
          if (s.saleType === 'repair' || s.saleType === 'spare_part' || s.saleType === 'spare_and_repair') {
            repairsAndPartsIncome += amt;
          } else if (s.saleType === 'playstation') {
            playstationIncome += amt;
          } else if (s.saleType === 'drink') {
            drinksIncome += amt;
          } else {
            // Check individual items
            if (s.items && Array.isArray(s.items)) {
              s.items.forEach((it: any) => {
                const itAmt = Number(it.total) || 0;
                if (it.category === 'repair' || it.category === 'spare_part') repairsAndPartsIncome += itAmt;
                else if (it.category === 'gaming') playstationIncome += itAmt;
                else if (it.category === 'drink') drinksIncome += itAmt;
                else repairsAndPartsIncome += itAmt;
              });
            } else {
              repairsAndPartsIncome += amt;
            }
          }
        });

        let utilitiesExp = 0;
        let stockExp = 0;
        let repairExp = 0;
        let otherExp = 0;

        expSnap.forEach((d) => {
          const e = d.data();
          const amt = Number(e.amount) || 0;

          if (e.category === 'Utilities') utilitiesExp += amt;
          else if (e.category === 'Stock') stockExp += amt;
          else if (e.category === 'Repair') repairExp += amt;
          else otherExp += amt;
        });

        const totalIncome = bikeRentalsIncome + repairsAndPartsIncome + playstationIncome + drinksIncome;
        const totalExpenses = utilitiesExp + stockExp + repairExp + otherExp;
        const netProfit = totalIncome - totalExpenses;
        const marginPct = totalIncome > 0 ? Math.round((netProfit / totalIncome) * 100) : 0;

        setReportData([{
          ReportingPeriod: `${format(fromDate, 'yyyy-MM-dd')} to ${format(toDate, 'yyyy-MM-dd')}`,
          BikeRentalsIncome: bikeRentalsIncome,
          RepairsAndPartsIncome: repairsAndPartsIncome,
          PlayStationZoneIncome: playstationIncome,
          DrinksAndRetailIncome: drinksIncome,
          TOTAL_GROSS_INCOME: totalIncome,
          UtilitiesExpenses: utilitiesExp,
          StockReplenishmentExpenses: stockExp,
          RepairAndMaintenanceExpenses: repairExp,
          OtherOperationalExpenses: otherExp,
          TOTAL_EXPENSES: totalExpenses,
          NET_PROFIT: netProfit,
          ProfitMarginPercent: `${marginPct}%`,
        }]);
      } else if (activeReport === 'pos-sales') {
        const posQuery = query(
          collection(db, 'businesses', businessId, 'pos_sales'),
          where('createdAt', '>=', Timestamp.fromDate(fromDate)),
          where('createdAt', '<=', Timestamp.fromDate(toDate)),
          orderBy('createdAt', 'desc'),
          limit(500)
        );
        const snap = await getDocs(posQuery);
        setReportData(snap.docs.map((doc) => {
          const d = doc.data();
          return {
            SaleCode: d.saleCode,
            Date: d.dateStr || (d.createdAt?.toDate ? format(d.createdAt.toDate(), 'yyyy-MM-dd HH:mm') : '—'),
            Customer: d.customerName || 'Walk-in',
            Phone: d.customerPhone || '—',
            SaleType: d.saleType,
            ItemsCount: d.items?.length || 0,
            ItemsSummary: d.items?.map((i: any) => `${i.name} (x${i.quantity})`).join(', ') || '—',
            PaymentMethod: (d.paymentMethod || 'cash').toUpperCase(),
            TotalAmount: d.totalAmount || 0,
            ServedBy: d.servedBy || 'Staff',
          };
        }));
      } else if (activeReport === 'expenses-breakdown') {
        const expQuery = query(
          collection(db, 'businesses', businessId, 'expenses'),
          where('date', '>=', Timestamp.fromDate(fromDate)),
          where('date', '<=', Timestamp.fromDate(toDate)),
          orderBy('date', 'desc'),
          limit(500)
        );
        const snap = await getDocs(expQuery);
        setReportData(snap.docs.map((doc) => {
          const d = doc.data();
          return {
            ExpenseCode: d.expenseCode,
            Date: d.dateStr || (d.date?.toDate ? format(d.date.toDate(), 'yyyy-MM-dd') : '—'),
            Item: d.item,
            Category: d.category,
            Quantity: d.quantity,
            UnitPrice: d.unitPrice,
            TotalAmount: d.amount,
            Note: d.note || '—',
            RecordedBy: d.recordedBy || 'Staff',
          };
        }));
      } else if (activeReport === 'inventory-valuation') {
        const invQuery = query(collection(db, 'businesses', businessId, 'inventory'), limit(500));
        const snap = await getDocs(invQuery);
        setReportData(snap.docs.map((doc) => {
          const d = doc.data();
          const rem = Number(d.remainingStock) || 0;
          const cost = Number(d.unitCost) || 0;
          return {
            ItemName: d.name,
            Category: d.category,
            RemainingStock: rem,
            UnitCost: cost,
            SellingPrice: d.sellingPrice || cost,
            TotalValuation: rem * cost,
            ReorderLevel: d.reorderLevel || 5,
            Status: d.status || (rem <= 0 ? 'OUT_OF_STOCK' : rem <= (d.reorderLevel || 5) ? 'LOW_STOCK' : 'OK'),
            Location: d.location || 'Main Store',
          };
        }));
      } else if (activeReport === 'daily' || activeReport === 'revenue') {
        const q = query(
          collection(db, 'bookings'),
          where('businessId', '==', businessId),
          where('createdAt', '>=', Timestamp.fromDate(fromDate)),
          where('createdAt', '<=', Timestamp.fromDate(toDate)),
          orderBy('createdAt', 'asc'),
          limit(500)
        );
        const snap = await getDocs(q);
        const bookings: Booking[] = [];
        snap.forEach(doc => bookings.push({ id: doc.id, ...doc.data() } as Booking));

        if (activeReport === 'daily') {
          // Group by date
          const byDate: Record<string, { date: string; total: number; completed: number; active: number; overdue: number; cancelled: number; revenue: number }> = {};
          bookings.forEach(b => {
            const dateStr = b.scheduledStartAt.toDate().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
            if (!byDate[dateStr]) {
              byDate[dateStr] = { date: dateStr, total: 0, completed: 0, active: 0, overdue: 0, cancelled: 0, revenue: 0 };
            }
            byDate[dateStr].total++;
            if (b.bookingStatus === 'COMPLETED') {
              byDate[dateStr].completed++;
              byDate[dateStr].revenue += b.totalFare || 0;
            } else if (b.bookingStatus === 'ACTIVE') {
              byDate[dateStr].active++;
            } else if (b.bookingStatus === 'CANCELLED') {
              byDate[dateStr].cancelled++;
            }
          });
          setReportData(Object.values(byDate));
        } else {
          // Revenue breakdown
          setReportData(
            bookings
              .filter(b => b.bookingStatus === 'COMPLETED')
              .map(b => ({
                bookingCode: b.bookingCode,
                customer: b.customerName,
                bike: b.bikeCode,
                date: format(b.scheduledStartAt.toDate(), 'dd MMM yyyy HH:mm'),
                duration: b.durationMinutes != null ? `${Math.round(b.durationMinutes)} min` : '—',
                rate: `${b.hourlyRate}/hr`,
                amount: b.totalFare || 0,
                paymentStatus: b.paymentStatus,
              }))
          );
        }
      } else if (activeReport === 'fleet') {
        setReportData(
          bikes.map(b => ({
            code: b.bikeCode,
            name: b.name,
            category: b.category,
            status: b.status,
            condition: b.condition,
            location: b.location,
            totalRentals: b.totalRentals || 0,
            totalRevenue: b.totalRevenue || 0,
          }))
        );
      } else if (activeReport === 'bike-performance') {
        const sorted = [...bikes].sort((a, b) => (b.totalRevenue || 0) - (a.totalRevenue || 0));
        setReportData(
          sorted.map((b, idx) => ({
            rank: idx + 1,
            code: b.bikeCode,
            name: b.name,
            category: b.category,
            rentals: b.totalRentals || 0,
            revenue: b.totalRevenue || 0,
            avgPerRental: b.totalRentals ? Math.round((b.totalRevenue || 0) / b.totalRentals) : 0,
            utilizationStatus: (b.totalRentals || 0) >= 10 ? 'High' : (b.totalRentals || 0) >= 4 ? 'Moderate' : 'Low',
          }))
        );
      } else if (activeReport === 'maintenance') {
        const q = query(
          collection(db, 'maintenance'),
          where('businessId', '==', businessId),
          where('dateReported', '>=', Timestamp.fromDate(fromDate)),
          where('dateReported', '<=', Timestamp.fromDate(toDate)),
          orderBy('dateReported', 'desc'),
          limit(500)
        );
        const snap = await getDocs(q);
        const records: MaintenanceRecord[] = [];
        snap.forEach(doc => records.push({ id: doc.id, ...doc.data() } as MaintenanceRecord));
        setReportData(
          records.map(r => ({
            bikeCode: r.bikeCode,
            bikeName: r.bikeName,
            issue: r.issue,
            status: r.status,
            dateReported: format(r.dateReported.toDate(), 'dd MMM yyyy'),
            dateCompleted: r.dateCompleted ? format(r.dateCompleted.toDate(), 'dd MMM yyyy') : '—',
            laborCost: r.laborCost,
            partsCost: r.partsCost,
            totalCost: r.totalCost,
          }))
        );
      } else if (activeReport === 'audit') {
        const q = query(
          collection(db, 'notifications'),
          where('businessId', '==', businessId),
          where('createdAt', '>=', Timestamp.fromDate(fromDate)),
          where('createdAt', '<=', Timestamp.fromDate(toDate)),
          orderBy('createdAt', 'desc'),
          limit(500)
        );
        const snap = await getDocs(q);
        const logs: any[] = [];
        snap.forEach(doc => {
          const d = doc.data();
          logs.push({
            date: d.createdAt ? format(d.createdAt.toDate(), 'dd MMM yyyy HH:mm') : '—',
            eventType: d.type || 'SYSTEM',
            priority: d.priority || 'INFO',
            message: d.message || '—',
            relatedBookingId: d.relatedBookingId || '—',
          });
        });
        setReportData(logs);
      }
      showSuccess('Report generated successfully.');
    } catch (err) {
      console.error('Failed to run report:', err);
      showError('Failed to generate report. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const exportCSV = () => {
    if (reportData.length === 0) {
      showInfo('No report data to export.');
      return;
    }
    const headers = Object.keys(reportData[0]).join(',');
    const rows = reportData.map(row =>
      Object.values(row)
        .map(v => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const csvContent = [headers, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${currentBusiness?.slug || 'fleet'}-${activeReport}-${dateFrom}-to-${dateTo}.csv`);
    link.click();
    URL.revokeObjectURL(url);
  };

  const reportColumns = reportData.length > 0 ? Object.keys(reportData[0]) : [];
  const totalReportPages = Math.max(1, Math.ceil(reportData.length / REPORT_PAGE_SIZE));
  const paginatedReportData = useMemo(() => {
    const start = (currentPage - 1) * REPORT_PAGE_SIZE;
    return reportData.slice(start, start + REPORT_PAGE_SIZE);
  }, [reportData, currentPage]);

  return (
    <AdminGuard requiredPermission="VIEW_REPORTS">
      <SidebarLayout>
        <div className="space-y-6 pb-10">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">Operational Reports</h1>
              <p className="text-[13px] text-[#68736F]">Generate business logs, export custom CSVs, and audit rental operations.</p>
            </div>
          </div>

          {/* Report Builder Controls */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-6 shadow-xs space-y-5">
            {/* Report Type Selection */}
            <div>
              <p className="text-[11px] font-semibold text-[#68736F] uppercase tracking-wider mb-3">Select Report Type</p>
              <div className="flex flex-wrap gap-2">
                {REPORT_TYPES.map(rt => {
                  const Icon = rt.icon;
                  const active = activeReport === rt.id;
                  return (
                    <button
                      key={rt.id}
                      onClick={() => { setActiveReport(rt.id); setReportData([]); setCurrentPage(1); }}
                      className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer gap-2 ${
                        active
                          ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                          : 'bg-white text-stone-600 border-[#E2E5E2] hover:bg-stone-50 hover:text-stone-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {rt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Date Range (not shown for fleet/bike-performance which use all-time data) */}
            {!['fleet', 'bike-performance'].includes(activeReport) && (
              <div className="flex flex-col sm:flex-row items-start sm:items-end gap-4 pt-2 border-t border-stone-100">
                <div>
                  <label className="block text-[11px] font-semibold text-[#68736F] uppercase tracking-wider mb-1">From Date</label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="block px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#087F5B]/20 focus:border-[#087F5B] font-mono transition-all"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#68736F] uppercase tracking-wider mb-1">To Date</label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="block px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#087F5B]/20 focus:border-[#087F5B] font-mono transition-all"
                  />
                </div>
                <button
                  onClick={runReport}
                  disabled={loading}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {loading ? 'Generating...' : 'Run Report'}
                </button>
              </div>
            )}

            {['fleet', 'bike-performance'].includes(activeReport) && (
              <div className="pt-2 border-t border-stone-100">
                <button
                  onClick={runReport}
                  disabled={loading}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {loading ? 'Generating...' : 'Run Report'}
                </button>
              </div>
            )}

            {/* Intelligence & Reliability CSV Downloads */}
            {businessId && hasPerm('EXPORT_DATA') && (
              <div className="pt-4 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold text-[#17201D] uppercase tracking-wider">
                    Fleet &amp; Reliability Intelligence CSV Exports
                  </p>
                  <p className="text-[11px] text-[#68736F]">
                    Download audited reliability profiles, damage attribution ledger, allocation overrides, and popularity yield metrics.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { type: 'bike-intelligence', label: 'Bike Intelligence CSV' },
                    { type: 'customer-reliability', label: 'Customer Reliability CSV' },
                    { type: 'damage-incidents', label: 'Damage Ledger CSV' },
                    { type: 'allocation-audit', label: 'Allocation Audit CSV' },
                  ].map((exp) => (
                    <button
                      key={exp.type}
                      type="button"
                      onClick={async () => {
                        try {
                          const { auth } = await import('@/lib/firebase/client');
                          const token = await auth.currentUser?.getIdToken();
                          const res = await fetch(
                            `/api/reports/intelligence?type=${exp.type}&startDate=${encodeURIComponent(dateFrom)}&endDate=${encodeURIComponent(dateTo)}`,
                            {
                              headers: {
                                Authorization: `Bearer ${token || ''}`,
                                'x-business-id': businessId,
                              },
                            }
                          );
                          if (!res.ok) {
                            const err = await res.json().catch(() => ({}));
                            throw new Error(err.error || 'Export failed');
                          }
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `CycleFlow_${exp.type}_${dateFrom}_to_${dateTo}.csv`;
                          a.click();
                          URL.revokeObjectURL(url);
                        } catch (err: any) {
                          showError(err?.message || 'Failed to download intelligence CSV');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] hover:border-[#087F5B] text-xs font-semibold text-[#17201D] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#087F5B]" />
                      {exp.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Results Table */}
          {loading && (
            <div className="py-16 text-center">
              <div className="w-8 h-8 border-3 border-primary-brand border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-sm text-stone-500 font-mono">Compiling report data...</p>
            </div>
          )}

          {!loading && reportData.length === 0 && (
            <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs">
              <FileText className="w-8 h-8 text-stone-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-stone-800">No data generated yet.</p>
              <p className="text-xs text-stone-400 mt-1">Select a report type and click "Run Report" to generate results.</p>
            </div>
          )}

          {!loading && reportData.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-stone-600 font-mono">{reportData.length} records found</p>
                {hasPerm('EXPORT_DATA') && (
                  <button
                    onClick={exportCSV}
                    className="inline-flex items-center px-3 py-1.5 border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 text-xs font-semibold rounded-md transition-colors gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export as CSV
                  </button>
                )}
              </div>

              <div className="bg-white border border-stone-200 rounded-lg shadow-xs overflow-hidden">
                <div className="overflow-x-auto custom-scrollbar">
                  <table className="min-w-full divide-y divide-stone-200">
                    <thead className="bg-stone-50/50">
                      <tr>
                        {reportColumns.map(col => (
                          <th
                            key={col}
                            scope="col"
                            className="px-4 py-3 text-left text-xs font-semibold text-stone-500 uppercase tracking-wider whitespace-nowrap"
                          >
                            {col.replace(/([A-Z])/g, ' $1').trim()}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-stone-100 text-xs text-stone-700">
                      {paginatedReportData.map((row, idx) => (
                        <tr key={idx} className="hover:bg-stone-50/30">
                          {reportColumns.map(col => (
                            <td key={col} className="px-4 py-3 whitespace-nowrap font-mono">
                              {col.toLowerCase().includes('revenue') || col.toLowerCase().includes('fare') || col.toLowerCase().includes('cost') || col.toLowerCase().includes('rate')
                                ? typeof row[col] === 'number'
                                  ? mask(`KES ${Number(row[col]).toLocaleString()}`)
                                  : mask(String(row[col]))
                                : String(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {reportData.length > REPORT_PAGE_SIZE && (
                  <div className="px-4 py-3 bg-stone-50/70 border-t border-stone-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
                    <span className="text-stone-500 font-mono text-[11px]">
                      Showing {(currentPage - 1) * REPORT_PAGE_SIZE + 1}–{Math.min(currentPage * REPORT_PAGE_SIZE, reportData.length)} of {reportData.length} records (CSV export includes all {reportData.length})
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
                        Page {currentPage} of {totalReportPages}
                      </span>
                      <button
                        type="button"
                        disabled={currentPage >= totalReportPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalReportPages, p + 1))}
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
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
