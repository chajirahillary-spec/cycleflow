'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { 
  collection, 
  onSnapshot, 
  query, 
  where,
  orderBy,
  limit
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { MaintenanceRecord, MaintenanceStatus, Bike, InventoryItem, MaintenancePartConsumed } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  Plus, 
  Minus,
  Search, 
  Wrench, 
  Check, 
  X, 
  Play, 
  AlertCircle,
  Clock,
  DollarSign,
  Package,
  Trash2
} from 'lucide-react';
import { format } from 'date-fns';

import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';

const STATUS_FILTERS: { label: string; value: MaintenanceStatus | 'ALL' }[] = [
  { label: 'All Tickets', value: 'ALL' },
  { label: 'Open / Pending', value: 'OPEN' },
  { label: 'In Progress', value: 'IN_PROGRESS' },
  { label: 'Completed', value: 'COMPLETED' },
];

const MAINTENANCE_PAGE_SIZE = 25;

export default function MaintenancePage() {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const router = useRouter();

  // Core Data States
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const businessId = currentBusiness?.id;

  // Filter States
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MaintenanceStatus | 'ALL'>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  // Form Panel toggles
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Complete Work Modal States
  const [completeModalOpen, setCompleteModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<MaintenanceRecord | null>(null);
  const [partsUsed, setPartsUsed] = useState('');
  const [laborCost, setLaborCost] = useState('0');
  const [partsCost, setPartsCost] = useState('0');
  const [completionNotes, setCompletionNotes] = useState('');
  const [isOutsideRepair, setIsOutsideRepair] = useState(false);
  const [outsideVendor, setOutsideVendor] = useState('');

  // Inventory Parts Picker states (for internal fleet servicing)
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [partsConsumed, setPartsConsumed] = useState<MaintenancePartConsumed[]>([]);
  const [inventorySearch, setInventorySearch] = useState('');


  const [selectedBikeId, setSelectedBikeId] = useState('');
  const [issue, setIssue] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedCompletionDate, setEstimatedCompletionDate] = useState('');

  // Delete Record Modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [recordToDelete, setRecordToDelete] = useState<MaintenanceRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Release Orphaned Bike state
  const [releasingBikeId, setReleasingBikeId] = useState<string | null>(null);

  // Sync Maintenance records (Real-time, scoped by businessId, capped at 200)
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'maintenance'),
      where('businessId', '==', businessId),
      orderBy('dateReported', 'desc'),
      limit(200)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: MaintenanceRecord[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() } as MaintenanceRecord);
      });
      setRecords(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching maintenance logs:', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [businessId]);

  // Sync Bikes (unrented, scoped by businessId)
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'bikes'),
      where('businessId', '==', businessId),
      orderBy('bikeCode', 'asc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Bike[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        if (data.status !== 'RENTED') {
          list.push({ ...data, id: doc.id } as Bike);
        }
      });
      setBikes(list);
    });
    return () => unsubscribe();
  }, [businessId]);

  // Sync Inventory items (spare parts & accessories) for the parts picker
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'businesses', businessId, 'inventory'),
      where('category', 'in', ['spare part', 'accessory', 'tool']),
      orderBy('name', 'asc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: InventoryItem[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() } as InventoryItem);
      });
      setInventoryItems(list);
    });
    return () => unsubscribe();
  }, [businessId]);


  const handleReportIssue = async (e: React.FormEvent) => {

    e.preventDefault();
    if (!selectedBikeId || !issue || !description) {
      setError('Please fill in all required fields.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      if (!user) throw new Error('Authentication token missing');
      const token = await user.getIdToken();

      const res = await fetch('/api/maintenance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          bikeId: selectedBikeId,
          issue,
          description,
          estimatedCompletionDate: estimatedCompletionDate || null,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to submit maintenance log.');
      }

      setFormOpen(false);
      resetForm();
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'An error occurred.');
    } finally {
      setSubmitting(false);
    }
  };

  const executeAction = async (recordId: string, action: string, additionalArgs = {}) => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/maintenance/${recordId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({ action, ...additionalArgs }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Action ${action} failed.`);
      }
    } catch (err: any) {
      console.error(err);
      showError(err.message || 'Operation failed. Please try again.');
    }
  };

  const handleDeleteRecord = async () => {
    if (!recordToDelete || !user) return;
    setDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/maintenance/${recordToDelete.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete record');
      }
      showSuccess('Maintenance record deleted successfully.');
      setDeleteModalOpen(false);
      setRecordToDelete(null);
    } catch (err: any) {
      console.error(err);
      showError(err.message || 'Failed to delete maintenance record.');
    } finally {
      setDeleting(false);
    }
  };

  const handleReleaseBike = async (bikeId: string) => {
    if (!user) return;
    setReleasingBikeId(bikeId);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/maintenance', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || 'swift-pedals',
        },
        body: JSON.stringify({
          action: 'release-bike',
          bikeId,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to release bike');
      }
      showSuccess('Bike restored to AVAILABLE status successfully.');
    } catch (err: any) {
      console.error(err);
      showError(err.message || 'Failed to restore bike.');
    } finally {
      setReleasingBikeId(null);
    }
  };

  const handleCompleteWorkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;

    setSubmitting(true);
    // Compute parts cost from structured parts if available, else from manual entry
    const computedPartsCost = partsConsumed.length > 0
      ? partsConsumed.reduce((sum, p) => sum + p.totalCost, 0)
      : Number(partsCost) || 0;

    await executeAction(selectedRecord.id, 'complete-work', {
      partsUsed,
      partsConsumed,          // Structured inventory-linked parts (at acquisition cost)
      laborCost: Number(laborCost) || 0,
      partsCost: computedPartsCost,
      isOutsideRepair,
      outsideVendor: isOutsideRepair ? outsideVendor.trim() : null,
      notes: completionNotes
    });
    setCompleteModalOpen(false);
    setSelectedRecord(null);
    setSubmitting(false);
    setPartsConsumed([]);
    setPartsUsed('');
    setLaborCost('0');
    setPartsCost('0');
    setIsOutsideRepair(false);
    setOutsideVendor('');
    setCompletionNotes('');
    showSuccess('Maintenance work completed successfully.');
  };

  const handleAddPart = (item: InventoryItem) => {
    setPartsConsumed((prev) => {
      const existing = prev.find((p) => p.itemId === item.id);
      const unitCost = Number(item.unitCost) || 0;
      if (existing) {
        return prev.map((p) =>
          p.itemId === item.id
            ? { ...p, quantity: p.quantity + 1, totalCost: (p.quantity + 1) * unitCost }
            : p
        );
      }
      return [
        ...prev,
        {
          itemId: item.id,
          name: item.name,
          quantity: 1,
          unitCost,
          totalCost: unitCost,
        },
      ];
    });
  };

  const handleUpdatePartQty = (itemId: string, delta: number) => {
    setPartsConsumed((prev) =>
      prev
        .map((p) => {
          if (p.itemId === itemId) {
            const nextQty = p.quantity + delta;
            if (nextQty <= 0) return null;
            return { ...p, quantity: nextQty, totalCost: nextQty * p.unitCost };
          }
          return p;
        })
        .filter(Boolean) as MaintenancePartConsumed[]
    );
  };

  const handleRemovePart = (itemId: string) => {
    setPartsConsumed((prev) => prev.filter((p) => p.itemId !== itemId));
  };

  const resetForm = () => {
    setSelectedBikeId('');
    setIssue('');
    setDescription('');
    setEstimatedCompletionDate('');
    setError(null);
  };

  // Compute Metrics
  const openCount = records.filter((r) => r.status === 'OPEN').length;
  const inProgressCount = records.filter((r) => r.status === 'IN_PROGRESS').length;
  const totalCost = records
    .filter((r) => r.status === 'COMPLETED')
    .reduce((sum, r) => sum + (r.totalCost || 0), 0);

  // Orphaned Maintenance Bikes: Bikes whose status is MAINTENANCE, but have no open or in-progress tickets
  const orphanedMaintenanceBikes = bikes.filter(
    (b) => b.status === 'MAINTENANCE' && !records.some((r) => r.bikeId === b.id && r.status !== 'COMPLETED')
  );

  // Filters
  const filteredRecords = useMemo(() => {
    const q = search.toLowerCase();
    return records.filter((r) => {
      const matchesSearch =
        !q ||
        r.bikeCode.toLowerCase().includes(q) ||
        r.bikeName.toLowerCase().includes(q) ||
        r.issue.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [records, search, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter]);

  const totalMaintenancePages = Math.max(1, Math.ceil(filteredRecords.length / MAINTENANCE_PAGE_SIZE));
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * MAINTENANCE_PAGE_SIZE;
    return filteredRecords.slice(start, start + MAINTENANCE_PAGE_SIZE);
  }, [filteredRecords, currentPage]);

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-stone-900 font-heading">Maintenance Ledger</h1>
              <p className="text-sm text-stone-500 font-mono">Log bicycle issues, track repairs in progress, and manage maintenance costs.</p>
            </div>
            <div className="flex items-center gap-2">
              {hasPerm('VIEW_INVENTORY') && (
                <button
                  onClick={() => router.push('/inventory')}
                  className="inline-flex items-center justify-center px-3.5 py-2 border border-stone-300 rounded-lg text-xs font-semibold text-stone-700 bg-white hover:bg-stone-50 transition-all cursor-pointer shadow-xs gap-1.5"
                >
                  <Package className="w-4 h-4 text-[#087F5B]" />
                  Spare Parts Inventory
                </button>
              )}
              {(hasPerm('CREATE_MAINTENANCE') || hasPerm('MANAGE_MAINTENANCE')) && (
                <button
                  onClick={() => { setFormOpen(true); resetForm(); }}
                  className="inline-flex items-center justify-center px-4 py-2 border border-transparent rounded-lg text-xs font-bold text-white bg-[#174A3A] hover:bg-[#123B30] transition-all cursor-pointer shadow-xs gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Report Issue
                </button>
              )}
            </div>
          </div>

          {/* Orphaned Maintenance Bikes Alert Banner */}
          {orphanedMaintenanceBikes.length > 0 && (
            <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-4 sm:p-5 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                  <AlertCircle className="w-5 h-5 text-amber-700" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <h3 className="text-sm font-bold text-amber-950 font-heading">
                      Maintenance Status Discrepancy ({orphanedMaintenanceBikes.length} {orphanedMaintenanceBikes.length === 1 ? 'Bike' : 'Bikes'})
                    </h3>
                    <span className="text-[11px] font-mono text-amber-700 font-semibold">
                      No active tickets in ledger
                    </span>
                  </div>
                  <p className="text-xs text-amber-800/90 mt-1">
                    These bicycles are currently flagged as <span className="font-semibold">MAINTENANCE</span>, but have no open ticket in this ledger. You can restore them to <span className="font-semibold text-emerald-800">AVAILABLE</span> with one click, or open a new maintenance ticket to log repairs.
                  </p>

                  <div className="mt-3 divide-y divide-amber-200/60 border border-amber-200/80 rounded-lg bg-white/80 overflow-hidden">
                    {orphanedMaintenanceBikes.map((bike) => (
                      <div key={bike.id} className="p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono font-bold text-xs bg-amber-100 text-amber-900 px-2 py-0.5 rounded border border-amber-300">
                            {bike.bikeCode}
                          </span>
                          <span className="text-xs font-semibold text-stone-800 truncate">{bike.name}</span>
                          {bike.location && (
                            <span className="text-[11px] text-stone-400 truncate hidden sm:inline">• {bike.location}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={releasingBikeId === bike.id}
                            onClick={() => handleReleaseBike(bike.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                          >
                            {releasingBikeId === bike.id ? (
                              <>
                                <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                <span>Restoring...</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Restore to Available</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              resetForm();
                              setSelectedBikeId(bike.id);
                              setIssue('Post-Swap Inspection / Repair');
                              setFormOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-amber-300 hover:bg-amber-100 text-amber-900 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Open Ticket</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Unified KPI Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#C24141]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Open Tickets</p>
                <span className={`text-[9px] sm:text-[11px] font-semibold px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border ${
                  openCount > 0 ? 'text-[#C24141] bg-[#FDECEC] border-[#C24141]/20' : 'text-emerald-800 bg-emerald-50 border-emerald-200'
                }`}>
                  {openCount > 0 ? 'Action' : 'Clear'}
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className={`text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight truncate ${openCount > 0 ? 'text-[#C24141]' : 'text-[#17201D]'}`}>
                  {openCount} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">issues</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">In Progress</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                  Active
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {inProgressCount} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">units</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Resolved</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                  Fixed
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {records.filter(r => r.status === 'COMPLETED').length} <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans">done</span>
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#B7791F]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Total Costs</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#B7791F] bg-[#FFF6E3] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#B7791F]/30">
                  Spent
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {mask(`KES ${totalCost.toLocaleString()}`)}
                </p>
              </div>
            </div>
          </div>


          {/* Filters & Search list */}
          <div className="bg-white border border-stone-200 rounded-lg shadow-xs p-4 space-y-4">
            <div className="flex flex-col md:flex-row items-center gap-3">
              {/* Search */}
              <div className="relative w-full md:flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-stone-400">
                  <Search className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  placeholder="Search by bike code, model, issue, description..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="block w-full pl-9 pr-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                />
              </div>
            </div>

            {/* Filter Tabs */}
            <div className="border-t border-stone-100 pt-3 flex flex-wrap gap-1">
              {STATUS_FILTERS.map((tab) => {
                const active = statusFilter === tab.value;
                const count = tab.value === 'ALL'
                  ? records.length
                  : records.filter(r => r.status === tab.value).length;
                return (
                  <button
                    key={tab.label}
                    onClick={() => setStatusFilter(tab.value)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#1A4335] text-white border-emerald-950 shadow-xs'
                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50 hover:text-stone-900'
                    }`}
                  >
                    {tab.label}
                    <span className={`ml-1.5 px-1 py-0.25 rounded-full text-[10px] font-mono ${
                      active ? 'bg-emerald-800 text-emerald-100' : 'bg-stone-100 text-stone-500'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Records List Layout */}
          {loading ? (
            <div className="py-16 text-center">
              <div className="w-8 h-8 border-3 border-primary-brand border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-sm text-stone-500 font-mono">Synchronizing Maintenance Records...</p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs">
              <p className="text-sm font-semibold text-stone-800">No maintenance tickets found</p>
              <p className="text-xs text-stone-400 mt-1">Bikes can be flagged when returned damaged or when logging issues.</p>
            </div>
          ) : (
            <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
              <div className="w-full overflow-x-auto custom-scrollbar">
                <table className="min-w-[780px] w-full divide-y divide-stone-200 text-left text-xs">
                  <thead className="bg-stone-50/80 border-b border-stone-200">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider whitespace-nowrap">Bike</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider whitespace-nowrap">Date Reported</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider whitespace-nowrap">Issue</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider whitespace-nowrap">Cost</th>
                      <th className="px-4 py-3 text-right text-xs font-semibold text-stone-400 uppercase tracking-wider sticky right-0 bg-white shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)] whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-xs text-stone-600">
                    {paginatedRecords.map((r) => {
                      const statusStyle = r.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-800 border-emerald-100' :
                                          r.status === 'IN_PROGRESS' ? 'bg-indigo-50 text-indigo-800 border-indigo-100' :
                                          'bg-rose-50 text-rose-800 border-rose-100';
                                          
                      return (
                        <tr key={r.id} className="hover:bg-stone-50/50 transition-colors group">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-[#1A4335] text-xs">{r.bikeCode}</div>
                            <div className="text-[10px] text-stone-400 font-semibold mt-0.5">{r.bikeName}</div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {r.dateReported ? (
                              <div className="text-xs text-stone-600 font-mono">
                                {format(r.dateReported.toDate(), 'dd MMM yyyy')}
                                <div className="text-[10px] text-stone-400 mt-0.5">{format(r.dateReported.toDate(), 'HH:mm')}</div>
                              </div>
                            ) : (
                              <span className="text-[10px] text-stone-400">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-stone-900 text-xs">{r.issue}</div>
                            {r.description && (
                              <div className="text-[10px] text-stone-500 mt-0.5 line-clamp-1 max-w-xs" title={r.description}>
                                {r.description}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border ${statusStyle}`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {r.status === 'COMPLETED' ? (
                              <div>
                                <div className="font-mono font-bold text-emerald-800 text-xs">{mask(`KES ${r.totalCost?.toLocaleString()}`)}</div>
                                <div className="text-[9px] text-stone-400 font-medium">
                                  {r.isOutsideRepair ? 'External expense' : 'Stock only (no expense)'}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[10px] text-stone-400 italic">-</div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-right sticky right-0 bg-white group-hover:bg-stone-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">
                            <div className="flex justify-end gap-1.5">
                              {r.status === 'OPEN' && hasPerm('MANAGE_MAINTENANCE') && (
                                <button
                                  onClick={() => executeAction(r.id, 'start-work')}
                                  className="inline-flex items-center justify-center px-3 py-1.5 bg-emerald-600 border border-emerald-600 rounded-lg text-xs font-bold text-white hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer gap-1.5 active:scale-95"
                                >
                                  <Play className="w-3 h-3 fill-white" /> Start
                                </button>
                              )}
                              {r.status === 'IN_PROGRESS' && (hasPerm('CLOSE_MAINTENANCE') || hasPerm('MANAGE_MAINTENANCE')) && (
                                <button
                                  onClick={() => {
                                    setSelectedRecord(r);
                                    setPartsUsed('');
                                    setLaborCost('0');
                                    setPartsCost('0');
                                    setCompletionNotes('');
                                    setIsOutsideRepair(false);
                                    setOutsideVendor('');
                                    setPartsConsumed([]);
                                    setCompleteModalOpen(true);
                                  }}
                                  className="inline-flex items-center justify-center px-3 py-1.5 bg-emerald-700 border border-emerald-700 rounded-lg text-xs font-bold text-white hover:bg-emerald-800 transition-colors shadow-xs cursor-pointer gap-1.5 active:scale-95"
                                >
                                  <Wrench className="w-3 h-3" /> Repaired / Complete
                                </button>
                              )}
                              {r.status === 'COMPLETED' && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 font-bold uppercase tracking-wider bg-emerald-50 px-2 py-1 rounded-md border border-emerald-100">
                                  <Check className="w-3 h-3" /> Repaired
                                </span>
                              )}
                              {hasPerm('MANAGE_MAINTENANCE') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRecordToDelete(r);
                                    setDeleteModalOpen(true);
                                  }}
                                  className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                  title="Delete maintenance record"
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

              {filteredRecords.length > MAINTENANCE_PAGE_SIZE && (
                <div className="px-4 py-3 bg-stone-50/70 border-t border-stone-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
                  <span className="text-stone-500 font-mono text-[11px]">
                    Showing {(currentPage - 1) * MAINTENANCE_PAGE_SIZE + 1}–{Math.min(currentPage * MAINTENANCE_PAGE_SIZE, filteredRecords.length)} of {filteredRecords.length} tickets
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
                      Page {currentPage} of {totalMaintenancePages}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= totalMaintenancePages}
                      onClick={() => setCurrentPage((p) => Math.min(totalMaintenancePages, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </SidebarLayout>

      {/* Complete Maintenance Ticket Modal */}
      {completeModalOpen && selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          {/* Clickable Backdrop */}
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => {
              if (!submitting) setCompleteModalOpen(false);
            }}
          />

          {/* Modal Dialog Card */}
          <form
            onSubmit={handleCompleteWorkSubmit}
            className="bg-white border border-stone-200 rounded-2xl shadow-2xl max-w-xl w-full max-h-[92dvh] sm:max-h-[88vh] flex flex-col relative z-10 animate-in fade-in zoom-in-95 duration-150 overflow-hidden"
          >
            {/* Pinned Header (shrink-0) */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-200 bg-stone-50/80 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 shadow-xs">
                  <Wrench className="w-4 h-4 text-emerald-700" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-stone-950 text-base sm:text-lg leading-tight">
                    Complete Servicing Ticket
                  </h3>
                  <p className="text-xs text-stone-500 font-mono mt-0.5">
                    {selectedRecord.bikeCode} • {selectedRecord.bikeName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCompleteModalOpen(false)}
                disabled={submitting}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body (flex-1 overflow-y-auto custom-scrollbar) */}
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 custom-scrollbar">
              {/* Bike & Issue Card */}
              <div className="bg-stone-50 p-3.5 rounded-xl border border-stone-200/80 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500 font-semibold uppercase tracking-wider text-[10px]">Servicing Target:</span>
                  <span className="font-mono font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60">
                    {selectedRecord.bikeCode}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 font-semibold uppercase tracking-wider text-[10px]">Logged Issue:</span>
                  <p className="font-bold text-stone-800 text-sm mt-0.5">{selectedRecord.issue}</p>
                </div>
                {selectedRecord.description && (
                  <p className="text-stone-500 text-[11px] leading-relaxed pt-0.5 border-t border-stone-200/40">
                    {selectedRecord.description}
                  </p>
                )}
              </div>

              {/* Service Location: In-Shop vs Outside Repair */}
              <div className="bg-stone-50/60 p-3.5 rounded-xl border border-stone-200 space-y-2.5">
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider">
                  Service Location &amp; Expense Accounting
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsOutsideRepair(false)}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      !isOutsideRepair
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-600/30'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${!isOutsideRepair ? 'bg-emerald-600' : 'bg-stone-300'}`} />
                      In-Shop Workshop
                    </div>
                    <div className="text-[11px] text-stone-500 mt-1">Deducts inventory • Zero expense</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsOutsideRepair(true)}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      isOutsideRepair
                        ? 'border-amber-600 bg-amber-50 text-amber-950 ring-2 ring-amber-600/30'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${isOutsideRepair ? 'bg-amber-600' : 'bg-stone-300'}`} />
                      Outside Repair
                    </div>
                    <div className="text-[11px] text-amber-800 font-semibold mt-1">External mechanic • Logs expense</div>
                  </button>
                </div>

                {isOutsideRepair && (
                  <div className="pt-2 animate-in fade-in duration-150">
                    <label className="block text-[11px] font-semibold text-amber-900 uppercase tracking-wider mb-1">
                      External Mechanic / Workshop Name
                    </label>
                    <input
                      type="text"
                      value={outsideVendor}
                      onChange={(e) => setOutsideVendor(e.target.value)}
                      placeholder="e.g. Juja Garage, Fundi Maina..."
                      className="block w-full px-3 py-2 border border-amber-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>
                )}
              </div>

              {/* Spare Parts Picker */}
              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-emerald-700" />
                    Spare Parts from Inventory (At Cost)
                  </label>
                  <button
                    type="button"
                    onClick={() => router.push('/inventory')}
                    className="text-[11px] text-[#087F5B] font-semibold hover:underline cursor-pointer"
                  >
                    View Inventory
                  </button>
                </div>

                {/* Inventory Search */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search spare parts in stock..."
                    value={inventorySearch}
                    onChange={(e) => setInventorySearch(e.target.value)}
                    className="block w-full px-3 py-2 text-xs bg-stone-50 border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                  />
                  {inventorySearch.trim() && (
                    <div className="absolute z-30 top-full left-0 right-0 mt-1 bg-white border border-stone-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-stone-100 text-xs custom-scrollbar">
                      {inventoryItems
                        .filter(i => i.name.toLowerCase().includes(inventorySearch.toLowerCase()) && (i.remainingStock ?? 0) > 0)
                        .slice(0, 8)
                        .map(item => (
                          <div
                            key={item.id}
                            onClick={() => {
                              handleAddPart(item);
                              setInventorySearch('');
                            }}
                            className="p-2.5 hover:bg-emerald-50 cursor-pointer flex justify-between items-center transition-colors"
                          >
                            <div>
                              <span className="font-semibold text-stone-900">{item.name}</span>
                              <span className="text-[10px] text-stone-400 ml-2">Stock: {item.remainingStock}</span>
                            </div>
                            <span className="font-mono text-emerald-800 font-bold text-xs">
                              Cost: KES {item.unitCost || 0}
                            </span>
                          </div>
                        ))}
                      {inventoryItems.filter(i => i.name.toLowerCase().includes(inventorySearch.toLowerCase()) && (i.remainingStock ?? 0) > 0).length === 0 && (
                        <div className="p-3 text-stone-400 text-center text-xs">No matching spare parts in stock</div>
                      )}
                    </div>
                  )}
                </div>

                {/* Selected Parts List */}
                {partsConsumed.length > 0 ? (
                  <div className="space-y-1.5 bg-stone-50 p-3 rounded-xl border border-stone-200">
                    <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider">Parts to Consume &amp; Deduct from Stock:</p>
                    {partsConsumed.map((part) => (
                      <div key={part.itemId} className="flex items-center justify-between text-xs bg-white p-2.5 rounded-lg border border-stone-200 shadow-xs">
                        <div className="flex-1 pr-2">
                          <p className="font-semibold text-stone-900">{part.name}</p>
                          <p className="text-[10px] text-stone-400 font-mono">
                            Cost: KES {part.unitCost} ea • Subtotal: KES {part.totalCost}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleUpdatePartQty(part.itemId, -1)}
                            className="p-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono font-bold text-xs w-6 text-center">{part.quantity}</span>
                          <button
                            type="button"
                            onClick={() => handleUpdatePartQty(part.itemId, 1)}
                            className="p-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePart(part.itemId)}
                            className="p-1 rounded hover:bg-red-50 text-stone-400 hover:text-red-600 ml-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <p className="text-[10px] text-emerald-800 font-medium pt-1">
                      ℹ️ Platform Policy: Spare parts will be deducted from inventory stock. Zero expense and zero profit are recorded because materials and bikes belong to the platform.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {inventoryItems
                      .filter(i => (i.remainingStock ?? 0) > 0)
                      .slice(0, 6)
                      .map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleAddPart(item)}
                          className="px-2.5 py-1 bg-stone-100 hover:bg-emerald-50 hover:text-emerald-800 border border-stone-200 rounded-lg text-[10px] font-bold text-stone-600 transition-colors cursor-pointer"
                        >
                          + {item.name} (KES {item.unitCost || 0})
                        </button>
                      ))}
                  </div>
                )}

                {/* Additional manual parts description */}
                <div>
                  <label className="block text-[10px] font-semibold text-stone-400 uppercase tracking-wider mt-2 mb-0.5">
                    Other / Custom Parts Description (Optional)
                  </label>
                  <input
                    type="text"
                    value={partsUsed}
                    onChange={(e) => setPartsUsed(e.target.value)}
                    className="block w-full px-3 py-2 border border-stone-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                    placeholder="e.g. Salvaged cable, grease, workshop supplies..."
                  />
                </div>
              </div>

              {/* Costs */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider">Labor Cost (KES)</label>
                  <input
                    type="number"
                    min="0"
                    value={laborCost}
                    onChange={(e) => setLaborCost(e.target.value)}
                    className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider">Parts Cost (KES)</label>
                  <input
                    type="number"
                    min="0"
                    value={partsConsumed.length > 0 ? partsConsumed.reduce((sum, p) => sum + p.totalCost, 0) : partsCost}
                    onChange={(e) => setPartsCost(e.target.value)}
                    disabled={partsConsumed.length > 0}
                    className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800 font-mono disabled:bg-stone-100 disabled:text-stone-700"
                  />
                  {partsConsumed.length > 0 && (
                    <p className="text-[10px] text-stone-400 mt-0.5">Auto-calculated from items at cost</p>
                  )}
                </div>
              </div>

              {/* Completion Notes */}
              <div>
                <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider">Repair Notes</label>
                <textarea
                  rows={2}
                  value={completionNotes}
                  onChange={(e) => setCompletionNotes(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                  placeholder="Additional details about service performed..."
                />
              </div>

              {/* Dynamic Accounting Notice */}
              {isOutsideRepair ? (
                <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl flex items-center gap-2.5 text-xs text-amber-900">
                  <DollarSign className="w-4 h-4 shrink-0 text-amber-700" />
                  <span>
                    Outside cash cost (KES {((Number(laborCost) || 0) + (partsConsumed.length > 0 ? partsConsumed.reduce((s, p) => s + p.totalCost, 0) : (Number(partsCost) || 0))).toLocaleString()}) will be recorded to platform Expenses under &quot;Repair&quot;.
                  </span>
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl flex items-center gap-2.5 text-xs text-emerald-900">
                  <Package className="w-4 h-4 shrink-0 text-emerald-700" />
                  <span>
                    In-shop servicing: Spare parts are deducted from shop inventory. Zero business expense incurred.
                  </span>
                </div>
              )}
            </div>

            {/* Pinned Footer - ALWAYS VISIBLE & CLICKABLE ON MOBILE AND DESKTOP */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-stone-200 bg-stone-50/95 backdrop-blur-xs flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <span className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold block">Total Cost</span>
                <span className="font-mono font-bold text-stone-900 text-sm sm:text-base">
                  KES {((Number(laborCost) || 0) + (partsConsumed.length > 0 ? partsConsumed.reduce((s, p) => s + p.totalCost, 0) : (Number(partsCost) || 0))).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setCompleteModalOpen(false)}
                  disabled={submitting}
                  className="px-3.5 sm:px-4 py-2 sm:py-2.5 border border-stone-300 rounded-xl text-xs font-semibold text-stone-700 bg-white hover:bg-stone-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 transition-all shadow-md hover:shadow-lg flex items-center gap-2 cursor-pointer active:scale-98"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Completing...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Resolve Ticket &amp; Complete</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Report Issue Side Drawer */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-stone-900/40 backdrop-blur-xs transition-opacity"
            onClick={() => setFormOpen(false)}
          />

          {/* Drawer Panel */}
          <div className="relative w-full max-w-md sm:max-w-lg bg-white h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-right duration-300">
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-stone-200 bg-stone-50/80 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center border border-emerald-200 shadow-xs font-bold">
                  <Wrench className="w-4 h-4 text-emerald-700" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 font-heading">Report Bicycle Issue</h3>
                  <p className="text-xs text-stone-500 font-mono">Open a new maintenance ticket</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="w-8 h-8 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/50 flex items-center justify-center transition-colors cursor-pointer"
                title="Close drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body Form */}
            <form onSubmit={handleReportIssue} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
                {error && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-100 flex items-start space-x-2 text-red-800 text-xs">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Select Bike */}
                <div>
                  <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider mb-1.5">
                    Select Bicycle *
                  </label>
                  <select
                    required
                    value={selectedBikeId}
                    onChange={(e) => setSelectedBikeId(e.target.value)}
                    className="block w-full px-3 py-2.5 border border-stone-300 rounded-lg text-xs sm:text-sm bg-white focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800 font-mono shadow-xs"
                  >
                    <option value="">-- Choose Bicycle --</option>
                    {bikes.map((bike) => (
                      <option key={bike.id} value={bike.id}>
                        {bike.bikeCode} - {bike.name} ({bike.status})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Issue title */}
                <div>
                  <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider mb-1.5">
                    Issue Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={issue}
                    onChange={(e) => setIssue(e.target.value)}
                    className="block w-full px-3 py-2.5 border border-stone-300 rounded-lg text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800 shadow-xs"
                    placeholder="e.g. Broken brake cable, rear puncture"
                  />
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider mb-1.5">
                    Details / Description *
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="block w-full px-3 py-2.5 border border-stone-300 rounded-lg text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800 shadow-xs"
                    placeholder="Describe specific symptoms or details about what needs to be repaired..."
                  />
                </div>

                {/* Estimated Completion Date */}
                <div>
                  <label className="block text-xs font-semibold text-stone-600 uppercase tracking-wider mb-1.5">
                    Estimated Completion Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={estimatedCompletionDate}
                    onChange={(e) => setEstimatedCompletionDate(e.target.value)}
                    min={format(new Date(), 'yyyy-MM-dd')}
                    className="block w-full px-3 py-2.5 border border-stone-300 rounded-lg text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800 font-mono shadow-xs"
                  />
                  <p className="text-[11px] text-stone-400 mt-1">Helps schedule fleet capacity and rider bookings.</p>
                </div>
              </div>

              {/* Drawer Pinned Footer */}
              <div className="px-6 py-4 border-t border-stone-200 bg-stone-50/80 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  disabled={submitting}
                  className="px-4 py-2.5 border border-stone-300 rounded-xl text-xs font-semibold text-stone-700 bg-white hover:bg-stone-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 border border-transparent rounded-xl text-xs font-bold text-white bg-[#174A3A] hover:bg-[#123B30] disabled:opacity-50 transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  {submitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Submit Ticket</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Maintenance Ticket Modal */}
      {deleteModalOpen && recordToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => {
              if (!deleting) setDeleteModalOpen(false);
            }}
          />
          <div className="bg-white border border-stone-200 rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 relative z-10 animate-in fade-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="font-heading font-bold text-stone-950 text-base sm:text-lg leading-tight">
                  Delete Maintenance Record
                </h3>
                <p className="text-xs text-stone-500 font-mono mt-0.5">
                  {recordToDelete.bikeCode} • {recordToDelete.bikeName}
                </p>
              </div>
            </div>

            <div className="bg-stone-50 p-3.5 rounded-xl border border-stone-200/80 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-stone-500 font-medium">Issue:</span>
                <span className="font-semibold text-stone-900">{recordToDelete.issue}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500 font-medium">Current Status:</span>
                <span className="font-mono font-bold text-xs uppercase">{recordToDelete.status}</span>
              </div>
            </div>

            <p className="text-xs text-stone-600 leading-relaxed">
              Are you sure you want to delete this maintenance record? If this bicycle has no other pending or open repair tickets, it will automatically be returned to <span className="font-semibold text-emerald-800">AVAILABLE</span> status.
            </p>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-stone-100">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteModalOpen(false)}
                className="px-4 py-2 border border-stone-200 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteRecord}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                {deleting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminGuard>
  );
}
