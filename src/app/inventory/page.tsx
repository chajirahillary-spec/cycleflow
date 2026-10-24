'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  doc, 
  updateDoc, 
  deleteDoc,
  serverTimestamp,
  increment,
  limit
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { InventoryItem, StockInEntry, Expense } from '@/lib/types';
import { 
  Package, 
  Plus, 
  Search, 
  Filter, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle, 
  ArrowUpRight, 
  ArrowDownRight, 
  Edit2, 
  Trash2, 
  Download, 
  DollarSign, 
  Boxes, 
  RotateCcw,
  Clock,
  Check,
  X,
  PlusCircle,
  Tag
} from 'lucide-react';
import { format } from 'date-fns';
import { getKenyaDateString, getKenyaTimeString } from '@/lib/kenyaTime';
import { logAuditEvent } from '@/lib/auditLogger';

const INVENTORY_PAGE_SIZE = 25;

export default function InventoryPage() {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency } = useTenant();
  const { showSuccess, showError, showInfo } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const businessId = currentBusiness?.id;

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [stockInLogs, setStockInLogs] = useState<StockInEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter & Search States
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LOW' | 'OUT' | 'OK'>('ALL');
  const [activeView, setActiveView] = useState<'inventory' | 'stock_in_log' | 'stock_logs'>('inventory');
  const [currentPage, setCurrentPage] = useState(1);

  // New Item / Restock Modal States
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<'spare part' | 'drink' | 'snack' | 'accessory' | 'tool' | 'other'>('spare part');
  const [initialStock, setInitialStock] = useState('0');
  const [unitCost, setUnitCost] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [location, setLocation] = useState('Main Store');
  const [submitting, setSubmitting] = useState(false);

  // Quick Restock Modal States
  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [selectedRestockItem, setSelectedRestockItem] = useState<InventoryItem | null>(null);
  const [restockQty, setRestockQty] = useState('5');
  const [restockCost, setRestockCost] = useState('0');
  const [autoLogExpense, setAutoLogExpense] = useState(true);

  // 1. Sync Inventory real-time
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'businesses', businessId, 'inventory'),
      orderBy('name', 'asc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: InventoryItem[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as InventoryItem);
      });
      setItems(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching inventory:', err);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [businessId]);

  // 2. Sync Stock In Logs real-time (lazy-loaded only when activeView === 'stock_in_log' or 'stock_logs', capped at 100)
  useEffect(() => {
    if (!businessId || (activeView !== 'stock_in_log' && activeView !== 'stock_logs')) return;
    const q = query(
      collection(db, 'businesses', businessId, 'stock_in_log'),
      orderBy('date', 'desc'),
      limit(100)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: StockInEntry[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as StockInEntry);
      });
      setStockInLogs(list);
    }, (err) => {
      console.error('Error fetching stock in log:', err);
    });
    return () => unsubscribe();
  }, [businessId, activeView]);

  // Filtered Items
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      const matchSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (item.sku && item.sku.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchCat = categoryFilter === 'ALL' || item.category === categoryFilter;
      
      let matchStatus = true;
      if (statusFilter === 'LOW') {
        matchStatus = item.remainingStock > 0 && item.remainingStock <= item.reorderLevel;
      } else if (statusFilter === 'OUT') {
        matchStatus = item.remainingStock <= 0;
      } else if (statusFilter === 'OK') {
        matchStatus = item.remainingStock > item.reorderLevel;
      }

      return matchSearch && matchCat && matchStatus;
    });
  }, [items, searchTerm, categoryFilter, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, categoryFilter, statusFilter, activeView]);

  const totalInventoryPages = Math.max(1, Math.ceil(filteredItems.length / INVENTORY_PAGE_SIZE));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * INVENTORY_PAGE_SIZE;
    return filteredItems.slice(start, start + INVENTORY_PAGE_SIZE);
  }, [filteredItems, currentPage]);

  // High-Level KPIs
  const totalStockValue = useMemo(() => {
    return items.reduce((sum, item) => sum + (Math.max(0, item.remainingStock) * (item.unitCost || 0)), 0);
  }, [items]);

  const lowStockCount = useMemo(() => {
    return items.filter(i => i.remainingStock > 0 && i.remainingStock <= i.reorderLevel).length;
  }, [items]);

  const outOfStockCount = useMemo(() => {
    return items.filter(i => i.remainingStock <= 0).length;
  }, [items]);

  // Handle Save / Update Item
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !itemName.trim()) return;
    setSubmitting(true);

    try {
      const stock = parseInt(initialStock) || 0;
      const cost = parseFloat(unitCost) || 0;
      const price = parseFloat(sellingPrice) || cost;
      const reorder = parseInt(reorderLevel) || 5;

      let status: 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK' = 'OK';
      if (stock <= 0) status = 'OUT_OF_STOCK';
      else if (stock <= reorder) status = 'LOW_STOCK';

      if (editingItem) {
        // Update existing item
        const itemRef = doc(db, 'businesses', businessId, 'inventory', editingItem.id);
        await updateDoc(itemRef, {
          name: itemName.trim(),
          category,
          unitCost: cost,
          sellingPrice: price,
          reorderLevel: reorder,
          location,
          status,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Add new item
        const newItem: Omit<InventoryItem, 'id'> = {
          businessId,
          name: itemName.trim(),
          category,
          openingStock: stock,
          stockInTotal: 0,
          stockOutTotal: 0,
          remainingStock: stock,
          unitCost: cost,
          sellingPrice: price,
          reorderLevel: reorder,
          status,
          location,
          createdAt: serverTimestamp() as any,
          updatedAt: serverTimestamp() as any,
        };
        await addDoc(collection(db, 'businesses', businessId, 'inventory'), newItem);
      }

      setItemModalOpen(false);
      resetForm();
      showSuccess(editingItem ? 'Item updated successfully.' : 'Item added to inventory.');
    } catch (err) {
      console.error('Failed to save item:', err);
      showError('Error saving inventory item. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Restock Item
  const handleRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRestockItem || !businessId) return;
    setSubmitting(true);

    try {
      const qty = parseInt(restockQty) || 0;
      const cost = parseFloat(restockCost) || selectedRestockItem.unitCost || 0;
      const totalCost = qty * cost;
      const todayStr = getKenyaDateString();

      let linkedExpenseId: string = '';

      // 1. Auto-create Expense if checked
      if (autoLogExpense && totalCost > 0) {
        const expCode = `EXP-${Math.floor(1000 + Math.random() * 9000)}`;
        const expDoc = await addDoc(collection(db, 'businesses', businessId, 'expenses'), {
          businessId,
          expenseCode: expCode,
          date: serverTimestamp(),
          dateStr: todayStr,
          item: `Restock: ${selectedRestockItem.name}`,
          category: 'Stock',
          quantity: qty,
          unitPrice: cost,
          amount: totalCost,
          note: `Auto-logged from Inventory Restock (${qty} units @ KES ${cost})`,
          linkedInventoryId: selectedRestockItem.id,
          recordedBy: user?.displayName || user?.email || 'Staff',
          createdAt: serverTimestamp(),
        });
        linkedExpenseId = expDoc.id;
      }

      // 2. Add to stock_in_log
      await addDoc(collection(db, 'businesses', businessId, 'stock_in_log'), {
        businessId,
        date: serverTimestamp(),
        dateStr: todayStr,
        inventoryItemId: selectedRestockItem.id,
        itemName: selectedRestockItem.name,
        quantityAdded: qty,
        unitCost: cost,
        totalCost,
        linkedExpenseId: linkedExpenseId || '',
        recordedBy: user?.displayName || user?.email || 'Staff',
        createdAt: serverTimestamp(),
      });

      // 3. Update inventory document
      const itemRef = doc(db, 'businesses', businessId, 'inventory', selectedRestockItem.id);
      const newRemaining = selectedRestockItem.remainingStock + qty;
      let newStatus: 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK' = 'OK';
      if (newRemaining <= 0) newStatus = 'OUT_OF_STOCK';
      else if (newRemaining <= selectedRestockItem.reorderLevel) newStatus = 'LOW_STOCK';

      await updateDoc(itemRef, {
        remainingStock: increment(qty),
        stockInTotal: increment(qty),
        unitCost: cost,
        status: newStatus,
        updatedAt: serverTimestamp(),
      });

      // 4. Log Audit Event
      await logAuditEvent({
        businessId,
        action: 'INVENTORY_RESTOCK',
        performedByUid: user?.uid || 'anonymous',
        performedByEmail: user?.email || 'unknown',
        entityId: selectedRestockItem.id,
        details: {
          item: selectedRestockItem.name,
          quantityAdded: qty,
          unitCost: cost,
          totalCost,
        }
      });

      setRestockModalOpen(false);
      setSelectedRestockItem(null);
      showSuccess('Stock replenished successfully.');
    } catch (err) {
      console.error('Failed to restock item:', err);
      showError('Error restocking item. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteItem = async (itemId: string, name: string) => {
    if (!businessId) return;
    if (!confirm(`Are you sure you want to delete ${name} from inventory?`)) return;
    try {
      await deleteDoc(doc(db, 'businesses', businessId, 'inventory', itemId));
      showSuccess('Item deleted from inventory.');
    } catch (err) {
      console.error('Failed to delete item:', err);
      showError('Error deleting item. Please try again.');
    }
  };

  const openEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setItemName(item.name);
    setCategory(item.category);
    setInitialStock(String(item.remainingStock));
    setUnitCost(String(item.unitCost));
    setSellingPrice(String(item.sellingPrice || item.unitCost));
    setReorderLevel(String(item.reorderLevel));
    setLocation(item.location || 'Main Store');
    setItemModalOpen(true);
  };

  const resetForm = () => {
    setEditingItem(null);
    setItemName('');
    setCategory('spare part');
    setInitialStock('0');
    setUnitCost('0');
    setSellingPrice('0');
    setReorderLevel('5');
    setLocation('Main Store');
  };

  // Export Inventory to CSV
  const exportCSV = () => {
    if (items.length === 0) {
      showInfo('No inventory items to export.');
      return;
    }
    const headers = ['Item Name', 'Category', 'Opening Stock', 'Stock In', 'Stock Out', 'Remaining Stock', 'Unit Cost (KES)', 'Selling Price (KES)', 'Total Valuation (KES)', 'Reorder Level', 'Status'];
    const rows = items.map(i => [
      `"${i.name}"`,
      i.category,
      i.openingStock,
      i.stockInTotal,
      i.stockOutTotal,
      i.remainingStock,
      i.unitCost,
      i.sellingPrice || i.unitCost,
      i.remainingStock * i.unitCost,
      i.reorderLevel,
      i.remainingStock <= 0 ? 'OUT OF STOCK' : (i.remainingStock <= i.reorderLevel ? 'LOW STOCK' : 'OK')
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Inventory_Snapshot_${getKenyaDateString()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <AdminGuard requiredPermission="VIEW_INVENTORY">
      <SidebarLayout>
        <div className="space-y-6 pb-10">

          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">Inventory & Spare Parts</h1>
              <p className="text-[13px] text-[#68736F]">Track workshop spare parts, retail consumables, valuations, and automated reorder alerts.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={exportCSV}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-sm font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-all shadow-xs gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#087F5B]" />
                Export CSV
              </button>
              <button
                onClick={() => {
                  resetForm();
                  setItemModalOpen(true);
                }}
                className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Item
              </button>
            </div>
          </div>

          {/* Unified KPI Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Total Valuation</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                  {items.length} SKUs
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {mask(formatCurrency(totalStockValue))}
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Optimal Stock</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                  {Math.max(0, items.length - lowStockCount - outOfStockCount)} units
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                  {Math.max(0, items.length - lowStockCount - outOfStockCount)}
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#B7791F]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Low Stock Warnings</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#B7791F] bg-[#FFF6E3] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#B7791F]/20">
                  Reorder
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#B7791F] font-mono tracking-tight truncate">
                  {lowStockCount}
                </p>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#C24141]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Out of Stock</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-rose-700 bg-rose-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-rose-200">
                  Critical
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#C24141] font-mono tracking-tight truncate">
                  {outOfStockCount}
                </p>
              </div>
            </div>
          </div>

          {/* Lifecycle & Health Proportion Strip */}
          {items.length > 0 && (
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-[#68736F]">
                <span className="font-semibold text-[#17201D]">Stock Lifecycle & Health Distribution</span>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#087F5B]"></span> Optimal ({Math.max(0, items.length - lowStockCount - outOfStockCount)})</span>
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#B7791F]"></span> Low Stock ({lowStockCount})</span>
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#C24141]"></span> Depleted ({outOfStockCount})</span>
                </div>
              </div>
              <div className="w-full h-2.5 bg-stone-100 rounded-full overflow-hidden flex">
                <div style={{ width: `${(Math.max(0, items.length - lowStockCount - outOfStockCount) / (items.length || 1)) * 100}%` }} className="bg-[#087F5B] transition-all" title="Optimal"></div>
                <div style={{ width: `${(lowStockCount / (items.length || 1)) * 100}%` }} className="bg-[#B7791F] transition-all" title="Low Stock"></div>
                <div style={{ width: `${(outOfStockCount / (items.length || 1)) * 100}%` }} className="bg-[#C24141] transition-all" title="Out of Stock"></div>
              </div>
            </div>
          )}

          {/* Search, Filter & View Controls (Horizontal & Mobile UX-Friendly) */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-2 sm:p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-2">
            {/* Top Controls Row: Search + Category + View Switcher (All Horizontal on Mobile) */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search inventory, parts..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="block w-full pl-9 pr-3 py-1.5 sm:py-2 bg-stone-50/60 border border-[#E2E5E2] rounded-lg sm:rounded-xl text-xs text-[#17201D] placeholder:text-stone-400 focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] transition-all"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-28 sm:w-44 py-1.5 sm:py-2 px-2 bg-stone-50/60 border border-[#E2E5E2] rounded-lg sm:rounded-xl text-xs font-medium text-stone-700 focus:outline-none focus:border-[#087F5B] cursor-pointer shrink-0"
              >
                <option value="ALL">All Categories</option>
                <option value="spare part">Spare Parts</option>
                <option value="drink">Drinks & Snacks</option>
                <option value="accessory">Accessories</option>
                <option value="tool">Workshop Tools</option>
                <option value="other">Other Supplies</option>
              </select>

              {/* Compact View Switcher */}
              <div className="flex items-center p-0.5 bg-stone-100 rounded-lg shrink-0 border border-stone-200/60">
                <button
                  type="button"
                  onClick={() => setActiveView('inventory')}
                  className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                    activeView === 'inventory' ? 'bg-white text-[#17201D] shadow-xs' : 'text-[#68736F] hover:text-[#17201D]'
                  }`}
                  title="Stock Catalog"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Catalog</span>
                  <span className="text-[10px] font-mono ml-0.5">({items.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('stock_in_log')}
                  className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                    activeView === 'stock_in_log' || activeView === 'stock_logs' ? 'bg-white text-[#17201D] shadow-xs' : 'text-[#68736F] hover:text-[#17201D]'
                  }`}
                  title="Restock History Logs"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Restocks</span>
                  {stockInLogs.length > 0 && (
                    <span className="text-[10px] font-mono ml-0.5">({stockInLogs.length})</span>
                  )}
                </button>
              </div>
            </div>

            {/* Bottom Row: Smooth Horizontal Scrollable Status Filter Pills */}
            {activeView === 'inventory' && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 whitespace-nowrap">
                {[
                  { label: 'All Items', value: 'ALL', count: items.length },
                  { label: 'Optimal', value: 'OK', count: Math.max(0, items.length - lowStockCount - outOfStockCount) },
                  { label: 'Low Stock', value: 'LOW', count: lowStockCount },
                  { label: 'Out of Stock', value: 'OUT', count: outOfStockCount },
                ].map((tab) => {
                  const active = statusFilter === tab.value;
                  return (
                    <button
                      key={tab.label}
                      onClick={() => setStatusFilter(tab.value as any)}
                      className={`flex items-center shrink-0 px-2.5 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-semibold transition-all cursor-pointer border ${
                        active
                          ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                          : 'bg-white text-stone-600 border-stone-200 hover:border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      {tab.label}
                      <span className={`ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono leading-none ${
                        active ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-500'
                      }`}>
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* TAB 1: STOCK INVENTORY TABLE (RESPONSIVE TABLE WITH COLUMNS ON ALL SCREENS) */}
          {activeView === 'inventory' && (
            <div className="bg-white rounded-xl border border-[#E2E5E2] shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
              <div className="w-full overflow-x-auto custom-scrollbar">
                <table className="w-full text-left text-xs min-w-[880px]">
                  <thead className="bg-stone-50/80 border-b border-[#E2E5E2] text-stone-500 font-semibold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-4 py-3 whitespace-nowrap">Item Name</th>
                      <th className="px-4 py-3 whitespace-nowrap">Category</th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">Remaining</th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">In / Out</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Unit Cost</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Selling Price</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Total Valuation</th>
                      <th className="px-4 py-3 text-center whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap sticky right-0 bg-white shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-xs text-stone-600">
                    {loading ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-stone-400">
                          Loading inventory...
                        </td>
                      </tr>
                    ) : filteredItems.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-stone-400">
                          No items match your filters.
                        </td>
                      </tr>
                    ) : (
                      paginatedItems.map((item) => {
                        const isOut = item.remainingStock <= 0;
                        const isLow = item.remainingStock > 0 && item.remainingStock <= item.reorderLevel;
                        const valuation = Math.max(0, item.remainingStock) * (item.unitCost || 0);

                        return (
                          <tr key={item.id} className="hover:bg-stone-50/50 transition-colors group">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="font-semibold text-stone-900">{item.name}</div>
                              <div className="text-[10px] text-stone-400 font-mono mt-0.5">{item.location || 'Main Store'}</div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className="capitalize px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[10px] font-semibold border border-stone-200">
                                {item.category}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-center whitespace-nowrap font-mono font-bold text-sm">
                              <span className={isOut ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-[#087F5B]'}>
                                {item.remainingStock}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-center whitespace-nowrap font-mono text-[11px] text-stone-400">
                              <span className="text-emerald-600 font-medium">+{item.stockInTotal || 0}</span> / <span className="text-rose-600 font-medium">-{item.stockOutTotal || 0}</span>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap font-mono text-stone-600">
                              {mask(formatCurrency(item.unitCost))}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap font-mono font-semibold text-stone-900">
                              {mask(formatCurrency(item.sellingPrice || item.unitCost))}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap font-mono font-bold text-[#087F5B]">
                              {mask(formatCurrency(valuation))}
                            </td>
                            <td className="px-4 py-3 text-center whitespace-nowrap">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border ${
                                isOut 
                                  ? 'bg-rose-50 text-rose-800 border-rose-200' 
                                  : isLow 
                                  ? 'bg-amber-50 text-amber-800 border-amber-200' 
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              }`}>
                                {isOut ? 'OUT OF STOCK' : isLow ? 'LOW STOCK' : 'OPTIMAL'}
                              </span>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap text-right sticky right-0 bg-white group-hover:bg-stone-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)]">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => {
                                    setSelectedRestockItem(item);
                                    setRestockCost(String(item.unitCost));
                                    setRestockModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 text-[#087F5B] hover:bg-emerald-100 border border-emerald-200 rounded-lg text-xs font-bold cursor-pointer transition-colors shadow-2xs"
                                  title="Add Stock"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Restock</span>
                                </button>
                                <button
                                  onClick={() => openEditModal(item)}
                                  className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
                                  title="Edit Item"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDeleteItem(item.id, item.name)}
                                  className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Delete Item"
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

              {filteredItems.length > INVENTORY_PAGE_SIZE && (
                <div className="px-4 py-3 bg-stone-50/70 border-t border-[#E2E5E2] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
                  <span className="text-stone-500 font-mono text-[11px]">
                    Showing {(currentPage - 1) * INVENTORY_PAGE_SIZE + 1}–{Math.min(currentPage * INVENTORY_PAGE_SIZE, filteredItems.length)} of {filteredItems.length} items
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
                      Page {currentPage} of {totalInventoryPages}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= totalInventoryPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalInventoryPages, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: STOCK IN / RESTOCK AUDIT LOG (RESPONSIVE TABLE ON BOTH MOBILE & DESKTOP) */}
          {(activeView === 'stock_in_log' || activeView === 'stock_logs') && (
            <div className="bg-white rounded-xl border border-[#E2E5E2] shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
              <div className="p-4 bg-stone-50/60 border-b border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#17201D]">Stock Restocking Archive</h3>
                  <p className="text-xs text-[#68736F]">Historical inventory replenishment records and recorded unit acquisition costs.</p>
                </div>
              </div>

              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-left text-xs min-w-[620px]">
                  <thead className="bg-stone-50/60 border-b border-[#E2E5E2] text-stone-500 uppercase tracking-wider font-semibold text-[11px]">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Item Name</th>
                      <th className="px-4 py-3 text-center">Quantity Added</th>
                      <th className="px-4 py-3 text-right">Unit Cost</th>
                      <th className="px-4 py-3 text-right">Total Cost</th>
                      <th className="px-4 py-3">Recorded By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-xs text-stone-600">
                    {stockInLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-stone-400">
                          No stock-in entries logged yet. Click "Restock" on any item to log replenishment.
                        </td>
                      </tr>
                    ) : (
                      stockInLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-stone-50/50 transition-colors">
                          <td className="px-4 py-3 font-mono text-stone-600">
                            {log.dateStr || (log.date?.toDate ? format(log.date.toDate(), 'yyyy-MM-dd') : '')}
                          </td>
                          <td className="px-4 py-3 font-semibold text-stone-900">
                            {log.itemName}
                          </td>
                          <td className="px-4 py-3 text-center font-mono font-bold text-[#087F5B]">
                            +{log.quantityAdded}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-stone-600">
                            {mask(formatCurrency(log.unitCost))}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-stone-900">
                            {mask(formatCurrency(log.totalCost))}
                          </td>
                          <td className="px-4 py-3 text-stone-500">
                            {log.recordedBy || 'Staff'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODAL 1: ADD / EDIT ITEM */}
          {itemModalOpen && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[#E2E5E2] space-y-4">
                <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
                  <h3 className="text-sm font-semibold text-[#17201D]">
                    {editingItem ? 'Edit Inventory Item' : 'Add New Inventory Item'}
                  </h3>
                  <button onClick={() => setItemModalOpen(false)} className="text-stone-400 hover:text-stone-600 cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveItem} className="space-y-4 text-xs">
                  <div>
                    <label className="block text-xs font-semibold text-[#68736F] mb-1">Item Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Brake Cable 2M, Tube 700c, Soda 300ml"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Category</label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as any)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none"
                      >
                        <option value="spare part">Spare Part</option>
                        <option value="drink">Drink / Beverage</option>
                        <option value="snack">Snack / Confectionery</option>
                        <option value="accessory">Accessory</option>
                        <option value="tool">Workshop Tool</option>
                        <option value="other">Other Supply</option>
                      </select>
                    </div>

                    {!editingItem && (
                      <div>
                        <label className="block text-xs font-semibold text-[#68736F] mb-1">Opening Stock</label>
                        <input
                          type="number"
                          value={initialStock}
                          onChange={(e) => setInitialStock(e.target.value)}
                          className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                          required
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Unit Cost (KES)</label>
                      <input
                        type="number"
                        placeholder="Cost price"
                        value={unitCost}
                        onChange={(e) => setUnitCost(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Selling Price (KES)</label>
                      <input
                        type="number"
                        placeholder="Retail price in POS"
                        value={sellingPrice}
                        onChange={(e) => setSellingPrice(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Reorder Alert Level</label>
                      <input
                        type="number"
                        value={reorderLevel}
                        onChange={(e) => setReorderLevel(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Storage Location</label>
                      <input
                        type="text"
                        placeholder="e.g. Shelf B, Counter Bin"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E5E2]">
                    <button
                      type="button"
                      onClick={() => setItemModalOpen(false)}
                      className="px-4 py-2 bg-stone-100 text-[#68736F] hover:bg-stone-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? 'Saving...' : editingItem ? 'Update Item' : 'Save Item'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* MODAL 2: RESTOCK WIZARD */}
          {restockModalOpen && selectedRestockItem && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#E2E5E2] space-y-4">
                <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
                  <h3 className="text-sm font-semibold text-[#17201D]">
                    Restock {selectedRestockItem.name}
                  </h3>
                  <button onClick={() => setRestockModalOpen(false)} className="text-stone-400 hover:text-stone-600 cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleRestock} className="space-y-4 text-xs">
                  <div className="p-3 bg-stone-50 rounded-xl border border-[#E2E5E2] text-xs flex justify-between">
                    <span className="text-[#68736F]">Current Stock On Hand:</span>
                    <span className="font-mono font-bold text-[#17201D]">
                      {selectedRestockItem.remainingStock} units
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Quantity to Add</label>
                      <input
                        type="number"
                        min="1"
                        value={restockQty}
                        onChange={(e) => setRestockQty(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                        required
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Unit Cost (KES)</label>
                      <input
                        type="number"
                        value={restockCost}
                        onChange={(e) => setRestockCost(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                        required
                      />
                    </div>
                  </div>

                  <div className="p-3 bg-stone-50 rounded-xl border border-[#E2E5E2] text-xs flex justify-between font-bold">
                    <span className="text-[#68736F]">Total Purchase Outflow:</span>
                    <span className="font-mono text-rose-600">
                      {formatCurrency((parseInt(restockQty) || 0) * (parseFloat(restockCost) || 0))}
                    </span>
                  </div>

                  {/* Auto Expense Checkbox */}
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#E2E5E2] bg-stone-50/50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoLogExpense}
                      onChange={(e) => setAutoLogExpense(e.target.checked)}
                      className="mt-0.5 rounded text-[#087F5B] focus:ring-[#087F5B]"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-[#17201D]">Auto-create Expense in Outflows</span>
                      <p className="text-[11px] text-[#68736F] mt-0.5">
                        Logs this purchase under 'Stock' expenses so it reflects immediately in Net Profit calculations.
                      </p>
                    </div>
                  </label>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E5E2]">
                    <button
                      type="button"
                      onClick={() => setRestockModalOpen(false)}
                      className="px-4 py-2 bg-stone-100 text-[#68736F] hover:bg-stone-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? 'Updating...' : 'Confirm Restock'}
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
