'use client';

import { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { collection, onSnapshot, query, where, orderBy, doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { Bike as BikeType, BikeStatus, BIKE_STATUS_STYLES } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import { 
  Plus, 
  Search, 
  MapPin, 
  Gauge, 
  ArrowRight, 
  ChevronLeft, 
  ChevronRight,
  RotateCw,
  Sparkles,
  QrCode,
  Camera,
  Printer,
  TrendingUp,
  X,
  CheckSquare,
  Square,
  Wrench,
  RefreshCw,
} from 'lucide-react';
import { useToast } from '@/context/ToastContext';

const PrintableQRModal = dynamic(() => import('@/components/common/PrintableQRModal'), { ssr: false });
const QRScannerModal = dynamic(() => import('@/components/common/QRScannerModal'), { ssr: false });
const FleetIntelligencePanel = dynamic(() => import('@/components/fleet/FleetIntelligencePanel'), { ssr: false });

const STATUS_FILTERS: { label: string; value: BikeStatus | 'ALL' | 'LOW_UTIL' }[] = [
  { label: 'All Fleet', value: 'ALL' },
  { label: 'Available', value: 'AVAILABLE' },
  { label: 'Low Utilization (<3 rides)', value: 'LOW_UTIL' },
  { label: 'Reserved', value: 'RESERVED' },
  { label: 'Group Ride Reserved', value: 'GROUP_RIDE_RESERVED' },
  { label: 'Rented', value: 'RENTED' },
  { label: 'In Maintenance', value: 'MAINTENANCE' },
  { label: 'Damaged', value: 'DAMAGED' },
  { label: 'Lost', value: 'LOST' },
  { label: 'Retired', value: 'RETIRED' },
];

export default function FleetPage() {
  const router = useRouter();
  const { user, isPlatformAdmin } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm, currentRole } = useTenant();
  const { bikes, bikesReady } = useOperationalData();
  const { showSuccess, showError } = useToast();

  const isStaff = !hasPerm('VIEW_FINANCIAL_METRICS');
  const { isRevealed, mask } = useFinancialPrivacy();

  const loading = !bikesReady && bikes.length === 0;
  const [fleetView, setFleetView] = useState<'inventory' | 'intelligence'>('inventory');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BikeStatus | 'ALL' | 'LOW_UTIL'>('ALL');
  const [sortBy, setSortBy] = useState<'bikeCode' | 'name' | 'totalRevenue' | 'totalRentals'>('bikeCode');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Bulk action selection states
  const [selectedBikeIds, setSelectedBikeIds] = useState<string[]>([]);
  const [bulkActionInProgress, setBulkActionInProgress] = useState(false);

  const businessId = currentBusiness?.id;

  // Reset page when search or statusFilter changes
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sortBy, pageSize]);

  // Filtering & Sorting Logic
  const filteredBikes = useMemo(() => {
    const q = search.toLowerCase();
    return bikes
      .filter((bike) => {
        const matchesSearch =
          !q ||
          bike.bikeCode.toLowerCase().includes(q) ||
          bike.name.toLowerCase().includes(q) ||
          bike.category.toLowerCase().includes(q);

        let matchesStatus = true;
        if (statusFilter === 'LOW_UTIL') {
          matchesStatus = (bike.totalRentals || 0) < 3 && bike.status !== 'RETIRED';
        } else if (statusFilter !== 'ALL') {
          matchesStatus = bike.status === statusFilter;
        }

        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'totalRevenue') return (b.totalRevenue || 0) - (a.totalRevenue || 0);
        if (sortBy === 'totalRentals') return (b.totalRentals || 0) - (a.totalRentals || 0);
        return a.bikeCode.localeCompare(b.bikeCode);
      });
  }, [bikes, search, statusFilter, sortBy]);

  const totalPages = Math.ceil(filteredBikes.length / pageSize) || 1;
  const paginatedBikes = useMemo(
    () => filteredBikes.slice((page - 1) * pageSize, page * pageSize),
    [filteredBikes, page, pageSize]
  );

  const toggleSelectBike = (bikeId: string) => {
    setSelectedBikeIds(prev => 
      prev.includes(bikeId) ? prev.filter(id => id !== bikeId) : [...prev, bikeId]
    );
  };

  const handleSelectAllVisible = () => {
    const visibleIds = paginatedBikes.map(b => b.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedBikeIds.includes(id));
    if (allSelected) {
      setSelectedBikeIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedBikeIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBulkAction = async (action: 'MAINTENANCE' | 'AVAILABLE' | 'RETIRE' | 'REACTIVATE' | 'DELETE') => {
    if (selectedBikeIds.length === 0) return;

    const actionLabels: Record<string, string> = {
      MAINTENANCE: 'move selected bikes to MAINTENANCE',
      AVAILABLE: 'mark selected bikes as AVAILABLE',
      RETIRE: 'RETIRE selected bikes from active service',
      REACTIVATE: 'REACTIVATE selected retired bikes',
      DELETE: 'PERMANENTLY DELETE selected bikes',
    };

    if (!confirm(`Are you sure you want to ${actionLabels[action]} (${selectedBikeIds.length} bicycle(s))?`)) {
      return;
    }

    setBulkActionInProgress(true);
    try {
      if (!user) throw new Error('Not authenticated');
      const token = await user.getIdToken();
      const res = await fetch('/api/bikes/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          action,
          bikeIds: selectedBikeIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to complete bulk action.');
      }

      showSuccess(data.message || `Bulk action completed for ${data.updatedCount} bike(s).`);
      if (data.skippedCount > 0 && data.safetyViolations) {
        showError(`Skipped ${data.skippedCount} bike(s) due to safety rules: ${data.safetyViolations.join('; ')}`);
      }
      setSelectedBikeIds([]);
    } catch (err: any) {
      console.error('Bulk action error:', err);
      showError(err.message || 'Bulk action failed.');
    } finally {
      setBulkActionInProgress(false);
    }
  };

  const {
    availableCount,
    reservedCount,
    rentedCount,
    maintenanceCount,
    totalFleetCount,
    statusTabCounts,
  } = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: bikes.length,
      LOW_UTIL: 0,
      AVAILABLE: 0,
      RESERVED: 0,
      GROUP_RIDE_RESERVED: 0,
      RENTED: 0,
      MAINTENANCE: 0,
      DAMAGED: 0,
      LOST: 0,
      RETIRED: 0,
    };

    for (const b of bikes) {
      counts[b.status] = (counts[b.status] || 0) + 1;
      if ((b.totalRentals || 0) < 3 && b.status !== 'RETIRED') {
        counts.LOW_UTIL += 1;
      }
    }

    return {
      availableCount: counts.AVAILABLE,
      reservedCount: counts.RESERVED + counts.GROUP_RIDE_RESERVED,
      rentedCount: counts.RENTED,
      maintenanceCount: counts.MAINTENANCE + counts.DAMAGED,
      totalFleetCount: bikes.length,
      statusTabCounts: counts,
    };
  }, [bikes]);

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#17201D]">Fleet Inventory</h1>
              <p className="text-sm text-[#68736F]">
                Manage bikes, generate QR sticker codes, and track fleet yields for {currentBusiness?.name || 'your fleet'}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setScannerOpen(true)}
                className="px-3.5 py-2.5 bg-white border border-stone-200 text-stone-700 font-semibold rounded-lg shadow-xs hover:bg-stone-50 transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <Camera className="w-4 h-4 text-emerald-700" />
                Scan QR
              </button>
              <button
                onClick={() => setQrModalOpen(true)}
                className="px-3.5 py-2.5 bg-white border border-stone-200 text-stone-700 font-semibold rounded-lg shadow-xs hover:bg-stone-50 transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <Printer className="w-4 h-4 text-stone-600" />
                Print QR Badges
              </button>
              {hasPerm('MANAGE_FLEET') && (
                <button
                  onClick={() => router.push('/fleet/register')}
                  className="px-4 py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg shadow-sm hover:bg-[#075E4A] transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Register Bike
                </button>
              )}
            </div>
          </div>

          {/* View Switcher (Inventory vs Fleet Intelligence) */}
          {!isStaff && (
            <div className="inline-flex items-center gap-1 p-1 bg-stone-100 rounded-xl border border-[#E2E5E2]">
              <button
                type="button"
                onClick={() => setFleetView('inventory')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  fleetView === 'inventory'
                    ? 'bg-white text-[#17201D] shadow-xs font-bold'
                    : 'text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                Fleet Inventory ({totalFleetCount})
              </button>
              <button
                type="button"
                onClick={() => setFleetView('intelligence')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  fleetView === 'intelligence'
                    ? 'bg-white text-[#174A3A] shadow-xs font-bold'
                    : 'text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                Fleet Intelligence & Rankings
              </button>
            </div>
          )}

          {fleetView === 'intelligence' && !isStaff ? (
            <FleetIntelligencePanel />
          ) : (
            <>
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-xs">
              <p className="text-[10px] font-semibold text-[#68736F] uppercase tracking-wider">Total Fleet</p>
              <p className="text-xl font-bold text-[#17201D] font-mono mt-1">{totalFleetCount}</p>
            </div>
            <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-xs">
              <p className="text-[10px] font-semibold text-[#087F5B] uppercase tracking-wider">Available</p>
              <p className="text-xl font-bold text-[#087F5B] font-mono mt-1">{availableCount}</p>
            </div>
            <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-xs">
              <p className="text-[10px] font-semibold text-blue-600 uppercase tracking-wider">Reserved</p>
              <p className="text-xl font-bold text-blue-700 font-mono mt-1">{reservedCount}</p>
            </div>
            <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-xs">
              <p className="text-[10px] font-semibold text-[#2563A6] uppercase tracking-wider">On Rent</p>
              <p className="text-xl font-bold text-[#2563A6] font-mono mt-1">{rentedCount}</p>
            </div>
            <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-xs">
              <p className="text-[10px] font-semibold text-amber-700 uppercase tracking-wider">Maintenance</p>
              <p className="text-xl font-bold text-amber-700 font-mono mt-1">{maintenanceCount}</p>
            </div>
          </div>

          {/* Filter and Search Bar */}
          <div className="bg-white border border-stone-200/80 rounded-2xl shadow-sm p-2 flex flex-col gap-2">
            <div className="flex flex-col md:flex-row gap-2">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-stone-400">
                  <Search className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  placeholder="Search bike code, model, category..."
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
                  <option value="bikeCode">Sort by Code</option>
                  <option value="name">Sort by Name</option>
                  {!isStaff && <option value="totalRevenue">Sort by Revenue</option>}
                  <option value="totalRentals">Sort by Usage</option>
                </select>
              </div>
            </div>

            {/* Scrollable Status Filters */}
            <div className="flex overflow-x-auto sidebar-scrollbar gap-2 px-2 pb-2 pt-1 items-center">
              {STATUS_FILTERS.map((tab) => {
                const active = statusFilter === tab.value;
                const count = statusTabCounts[tab.value] ?? 0;

                return (
                  <button
                    key={tab.label}
                    onClick={() => setStatusFilter(tab.value)}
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

            {/* Multi-Select Bar for Visible Bikes */}
            {hasPerm('MANAGE_FLEET') && filteredBikes.length > 0 && (
              <div className="flex items-center justify-between px-3 py-2 bg-stone-50 border-t border-stone-200/80 rounded-b-xl text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAllVisible}
                    className="inline-flex items-center gap-1.5 font-semibold text-stone-700 hover:text-emerald-800 transition-colors cursor-pointer"
                  >
                    {paginatedBikes.length > 0 && paginatedBikes.every(b => selectedBikeIds.includes(b.id)) ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Square className="w-4 h-4 text-stone-400" />
                    )}
                    <span>
                      {paginatedBikes.length > 0 && paginatedBikes.every(b => selectedBikeIds.includes(b.id))
                        ? 'Deselect Page'
                        : `Select All on Page (${paginatedBikes.length})`}
                    </span>
                  </button>
                  {selectedBikeIds.length > 0 && (
                    <span className="text-stone-500 font-mono">
                      • {selectedBikeIds.length} selected
                    </span>
                  )}
                </div>
                {selectedBikeIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedBikeIds([])}
                    className="text-stone-500 hover:text-rose-600 font-medium transition-colors cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Bike Grid */}
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center">
              <div className="w-8 h-8 border-3 border-emerald-600/20 border-t-emerald-600 rounded-full animate-spin mb-4"></div>
              <p className="text-sm text-stone-500 font-medium">Loading Fleet Inventory...</p>
            </div>
          ) : filteredBikes.length === 0 ? (
            <div className="bg-stone-50/50 border-2 border-dashed border-stone-200 rounded-2xl p-16 text-center flex flex-col items-center justify-center">
              <h3 className="text-lg font-bold text-stone-800">No bikes match your filters</h3>
              <p className="text-sm text-stone-500 mt-1 max-w-sm">Try adjusting your search criteria or register a new bike.</p>
              <button 
                onClick={() => { setSearch(''); setStatusFilter('ALL'); }}
                className="mt-6 px-4 py-2 text-sm font-semibold text-[#174A3A] bg-emerald-50 rounded-full hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {paginatedBikes.map((bike) => {
                const statusStyle = BIKE_STATUS_STYLES[bike.status] || BIKE_STATUS_STYLES.AVAILABLE;
                return (
                  <div
                    key={bike.id}
                    onClick={() => router.push(`/fleet/${bike.id}`)}
                    className={`bg-white border ${
                      selectedBikeIds.includes(bike.id)
                        ? 'border-emerald-600 ring-2 ring-emerald-600/30 shadow-md'
                        : 'border-[#E2E5E2]'
                    } rounded-xl shadow-xs overflow-hidden flex flex-col hover:shadow-md transition-all cursor-pointer group`}
                  >
                    {/* Bike Image Container */}
                    <div className="relative aspect-16/10 bg-[#F8F7F3] overflow-hidden border-b border-[#E2E5E2]">
                      <img
                        src={
                          bike.imageUrl ||
                          'data:image/svg+xml;utf8,' +
                            encodeURIComponent(
                              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 375"><rect width="600" height="375" fill="#F0F5F2"/><circle cx="210" cy="235" r="56" fill="none" stroke="#087F5B" stroke-width="10"/><circle cx="390" cy="235" r="56" fill="none" stroke="#087F5B" stroke-width="10"/><path d="M210 235 L280 155 L350 155 L390 235 M280 155 L300 235 L390 235 M268 140 L294 140 M340 138 L368 138" fill="none" stroke="#17201D" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>'
                            )
                        }
                        alt={bike.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (img.dataset.fallbackApplied) return;
                          img.dataset.fallbackApplied = '1';
                          img.src =
                            'data:image/svg+xml;utf8,' +
                            encodeURIComponent(
                              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 375"><rect width="600" height="375" fill="#F0F5F2"/><circle cx="210" cy="235" r="56" fill="none" stroke="#087F5B" stroke-width="10"/><circle cx="390" cy="235" r="56" fill="none" stroke="#087F5B" stroke-width="10"/><path d="M210 235 L280 155 L350 155 L390 235 M280 155 L300 235 L390 235 M268 140 L294 140 M340 138 L368 138" fill="none" stroke="#17201D" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>'
                            );
                        }}
                      />
                      {/* Selection Checkbox */}
                      {hasPerm('MANAGE_FLEET') && (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectBike(bike.id);
                          }}
                          className="absolute top-3 left-3 z-10 p-1.5 bg-white/95 backdrop-blur-xs rounded-lg shadow-sm border border-stone-200 hover:bg-stone-50 transition-colors cursor-pointer"
                          title={selectedBikeIds.includes(bike.id) ? 'Deselect bike' : 'Select bike for bulk actions'}
                        >
                          <input
                            type="checkbox"
                            checked={selectedBikeIds.includes(bike.id)}
                            onChange={() => {}}
                            className="w-4 h-4 rounded text-emerald-700 focus:ring-emerald-600 cursor-pointer pointer-events-none"
                          />
                        </div>
                      )}
                      <div className={`absolute top-3 ${hasPerm('MANAGE_FLEET') ? 'left-12' : 'left-3'}`}>
                        <span className="px-2.5 py-1 rounded-md font-mono text-xs font-bold bg-white/95 text-[#17201D] shadow-sm backdrop-blur-xs">
                          {bike.bikeCode}
                        </span>
                      </div>
                      <div className="absolute top-3 right-3">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border} shadow-sm`}>
                          {bike.status === 'GROUP_RIDE_RESERVED' ? 'Group Ride Reserved' : bike.status}
                        </span>
                      </div>
                    </div>

                    {/* Bike Info */}
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <p className="text-[11px] font-semibold text-[#68736F] uppercase tracking-wider">
                          {bike.category} • {bike.type}
                        </p>
                        <h3 className="text-base font-bold text-[#17201D] group-hover:text-[#087F5B] transition-colors mt-0.5 truncate">
                          {bike.name}
                        </h3>
                        <p className="text-xs text-[#68736F] flex items-center gap-1 mt-1">
                          <MapPin className="w-3 h-3 text-[#087F5B]" />
                          <span className="truncate">{bike.location || currentBusiness?.location || 'Main Station'}</span>
                        </p>
                      </div>

                      {/* Group Ride Reservation Context (Section 38 & 79) */}
                      {bike.status === 'GROUP_RIDE_RESERVED' && (
                        <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2 text-[11px] text-indigo-900 space-y-0.5">
                          <p className="font-bold truncate">
                            Reserved for: {bike.reservedForGroupRideTitle || 'Group Ride'}
                          </p>
                          <p className="text-stone-600">
                            Rider: <strong className="text-stone-800">{bike.reservedRiderName || 'Community Rider'}</strong>
                          </p>
                          {bike.reservedRideStartAt && (
                            <p className="text-stone-500 font-mono text-[10px]">
                              Starts:{' '}
                              {(bike.reservedRideStartAt as any)?.toDate
                                ? (bike.reservedRideStartAt as any).toDate().toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'Scheduled'}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Standard Reservation Context */}
                      {bike.status === 'RESERVED' && (
                        <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 text-[11px] text-blue-900 space-y-0.5">
                          <p className="font-bold truncate">
                            Active Reservation Pass
                          </p>
                          <p className="text-stone-600">
                            Claimed for today&apos;s session
                          </p>
                        </div>
                      )}

                      {/* Advance Scheduled Bookings Context */}
                      {bike.status === 'AVAILABLE' && Array.isArray(bike.scheduledDates) && bike.scheduledDates.length > 0 && (
                        <div className="bg-stone-50 border border-stone-200 rounded-lg px-2 py-1 text-[10px] text-stone-600 flex items-center justify-between">
                          <span className="font-medium text-stone-500">Upcoming:</span>
                          <span className="font-mono font-semibold text-emerald-800">
                            {bike.scheduledDates.slice(0, 2).join(', ')}
                          </span>
                        </div>
                      )}

                      <div className="pt-3 border-t border-[#E2E5E2] flex items-center justify-between text-xs">
                        <div>
                          <span className="text-[#68736F]">Rate: </span>
                          <span className="font-bold text-[#17201D] font-mono">{formatCurrency(bike.hourlyRate)}/hr</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[#68736F]">Gross Rev: </span>
                          <span className="font-bold text-emerald-800 font-mono">
                            {isStaff ? 'KES ••••••' : mask(`KES ${(bike.totalRevenue || 0).toLocaleString()}`)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          {filteredBikes.length > 0 && (
            <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-600 shadow-xs">
              <div>
                Showing <strong className="text-stone-900">{Math.min(filteredBikes.length, (page - 1) * pageSize + 1)}</strong> to <strong className="text-stone-900">{Math.min(filteredBikes.length, page * pageSize)}</strong> of <strong className="text-stone-900">{filteredBikes.length}</strong> bikes
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="p-1.5 rounded border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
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
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
            </>
          )}

          {/* Printable Fleet QR Stickers Modal */}
          {qrModalOpen && (
            <PrintableQRModal
              isOpen={qrModalOpen}
              onClose={() => setQrModalOpen(false)}
              bikes={bikes}
              businessName={currentBusiness?.name || 'CycleFlow Fleet'}
              businessId={businessId || 'swift-pedals'}
            />
          )}

          {/* Camera QR Scanner Modal */}
          {scannerOpen && (
            <QRScannerModal
              isOpen={scannerOpen}
              onClose={() => setScannerOpen(false)}
              bikes={bikes}
              onSelectBikeForRental={(bike) => router.push(`/bookings?quickRentBikeId=${bike.id}`)}
              onSelectBikeForReturn={(bike) => router.push(`/bookings?quickReturnBikeId=${bike.id}`)}
            />
          )}
          {/* Floating Bulk Action Bar */}
          {selectedBikeIds.length > 0 && hasPerm('MANAGE_FLEET') && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-[#17201D] text-white px-5 py-3 rounded-2xl shadow-2xl border border-stone-700/60 flex flex-wrap items-center gap-3 animate-in fade-in slide-in-from-bottom-5 duration-200">
              <div className="flex items-center gap-2 pr-3 border-r border-stone-700">
                <span className="w-6 h-6 rounded-full bg-emerald-500 text-stone-900 font-bold text-xs flex items-center justify-center font-mono">
                  {selectedBikeIds.length}
                </span>
                <span className="text-xs font-medium text-stone-300">
                  {selectedBikeIds.length === 1 ? 'bike selected' : 'bikes selected'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={bulkActionInProgress}
                  onClick={() => handleBulkAction('AVAILABLE')}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  title="Mark as Available"
                >
                  Mark Available
                </button>
                <button
                  type="button"
                  disabled={bulkActionInProgress}
                  onClick={() => handleBulkAction('MAINTENANCE')}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  title="Move to Maintenance"
                >
                  Maintenance
                </button>
                <button
                  type="button"
                  disabled={bulkActionInProgress}
                  onClick={() => handleBulkAction('RETIRE')}
                  className="px-3 py-1.5 bg-stone-700 hover:bg-stone-600 text-stone-200 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  title="Retire from Active Service"
                >
                  Retire
                </button>
                <button
                  type="button"
                  disabled={bulkActionInProgress}
                  onClick={() => handleBulkAction('REACTIVATE')}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  title="Reactivate Retired Bikes"
                >
                  Reactivate
                </button>
                {isPlatformAdmin && (
                  <button
                    type="button"
                    disabled={bulkActionInProgress}
                    onClick={() => handleBulkAction('DELETE')}
                    className="px-3 py-1.5 bg-rose-700 hover:bg-rose-600 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                    title="Permanently Delete Bikes"
                  >
                    Delete
                  </button>
                )}
              </div>

              <div className="pl-2 border-l border-stone-700 flex items-center">
                <button
                  type="button"
                  onClick={() => setSelectedBikeIds([])}
                  className="p-1 hover:bg-stone-800 rounded-lg text-stone-400 hover:text-white transition-colors cursor-pointer"
                  title="Clear selection"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
