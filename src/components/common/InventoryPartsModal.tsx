'use client';

import React, { useState, useEffect } from 'react';
import { 
  X, 
  Package, 
  Plus, 
  Trash2, 
  Edit2, 
  AlertCircle, 
  Check, 
  RefreshCw,
  Wrench,
  DollarSign
} from 'lucide-react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/client';

export interface SparePart {
  id: string;
  businessId: string;
  name: string;
  category: string;
  quantity: number;
  unitCost: number;
  minAlertLevel: number;
  location?: string;
  updatedAt?: any;
}

interface InventoryPartsModalProps {
  isOpen: boolean;
  onClose: () => void;
  businessId: string;
  formatCurrency: (amount: number) => string;
}

const DEFAULT_PARTS: Omit<SparePart, 'id' | 'businessId'>[] = [
  { name: '28" Inner Tube (Presta/Schrader)', category: 'Tires & Tubes', quantity: 12, unitCost: 350, minAlertLevel: 4 },
  { name: 'Hydraulic Disc Brake Pads (Set)', category: 'Brakes', quantity: 8, unitCost: 600, minAlertLevel: 2 },
  { name: '7-Speed Shimano Chain', category: 'Drivetrain', quantity: 5, unitCost: 850, minAlertLevel: 2 },
  { name: 'Standard Aluminum Platform Pedals (Pair)', category: 'Drivetrain', quantity: 4, unitCost: 500, minAlertLevel: 2 },
  { name: 'Gear Shifter Cable & Housing', category: 'Cables', quantity: 10, unitCost: 200, minAlertLevel: 3 },
  { name: 'Chain Lubricant 120ml Bottle', category: 'Supplies', quantity: 3, unitCost: 400, minAlertLevel: 1 },
];

export default function InventoryPartsModal({
  isOpen,
  onClose,
  businessId,
  formatCurrency,
}: InventoryPartsModalProps) {
  const [parts, setParts] = useState<SparePart[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingPart, setAddingPart] = useState(false);
  const [editingPartId, setEditingPartId] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Tires & Tubes');
  const [quantity, setQuantity] = useState('10');
  const [unitCost, setUnitCost] = useState('300');
  const [minAlertLevel, setMinAlertLevel] = useState('3');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !businessId) return;

    const q = query(
      collection(db, 'businesses', businessId, 'inventory')
    );

    const unsubscribe = onSnapshot(q, async (snapshot) => {
      if (snapshot.empty) {
        try {
          const token = await auth.currentUser?.getIdToken();
          if (token) {
            await fetch('/api/inventory', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ action: 'seed_defaults' }),
            });
          }
        } catch {
          // Read-only users without MANAGE_INVENTORY won't seed
        }
        setParts([]);
      } else {
        const list: SparePart[] = [];
        snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as SparePart));
        setParts(list);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [isOpen, businessId]);

  if (!isOpen) return null;

  const handleSavePart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !businessId) return;
    setSaving(true);

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication required');
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'save',
          id: editingPartId || undefined,
          name: name.trim(),
          category,
          quantity: Number(quantity) || 0,
          unitCost: Number(unitCost) || 0,
          minAlertLevel: Number(minAlertLevel) || 2,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save part');
      }

      setAddingPart(false);
      setEditingPartId(null);
      setName('');
      setQuantity('10');
      setUnitCost('300');
      setMinAlertLevel('3');
    } catch (err) {
      console.error('Failed to save part:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePart = async (partId: string) => {
    if (!confirm('Are you sure you want to remove this spare part from inventory?')) return;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Authentication required');
      const res = await fetch(`/api/inventory?id=${encodeURIComponent(partId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to delete part');
      }
    } catch (err) {
      console.error('Failed to delete part:', err);
    }
  };

  const startEdit = (part: SparePart) => {
    setEditingPartId(part.id);
    setName(part.name);
    setCategory(part.category);
    setQuantity(String(part.quantity));
    setUnitCost(String(part.unitCost));
    setMinAlertLevel(String(part.minAlertLevel));
    setAddingPart(true);
  };

  const totalInventoryValue = parts.reduce((sum, p) => sum + (p.quantity * p.unitCost), 0);
  const lowStockCount = parts.filter(p => p.quantity <= p.minAlertLevel).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden bg-stone-900/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col relative animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900 font-heading">Spare Parts & Workshop Inventory</h3>
              <p className="text-xs text-stone-500 font-mono">Stock control & unit replacement values</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Summary Banner */}
        <div className="px-5 py-3 bg-stone-50/70 border-b border-stone-100 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex gap-4">
            <div>
              <span className="text-stone-500">Total Stock Value:</span>{' '}
              <span className="font-mono font-bold text-stone-900">{formatCurrency(totalInventoryValue)}</span>
            </div>
            <div>
              <span className="text-stone-500">Tracked Items:</span>{' '}
              <span className="font-mono font-bold text-stone-900">{parts.length} items</span>
            </div>
          </div>
          {lowStockCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold border border-rose-200 animate-pulse">
              <AlertCircle className="w-3 h-3 text-rose-600" />
              {lowStockCount} Items Low in Stock
            </span>
          )}
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto flex-1 custom-scrollbar space-y-4">
          {/* Add / Edit Form Toggle */}
          {!addingPart ? (
            <button
              onClick={() => {
                setEditingPartId(null);
                setName('');
                setQuantity('10');
                setUnitCost('300');
                setMinAlertLevel('3');
                setAddingPart(true);
              }}
              className="w-full py-2.5 px-4 border-2 border-dashed border-stone-300 rounded-xl text-stone-600 hover:text-[#174A3A] hover:border-[#174A3A] hover:bg-emerald-50/50 transition-all text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add New Spare Part to Inventory
            </button>
          ) : (
            <form onSubmit={handleSavePart} className="p-4 bg-stone-50 rounded-xl border border-stone-200 space-y-3">
              <div className="flex justify-between items-center pb-1">
                <h4 className="text-xs font-bold text-stone-800">{editingPartId ? 'Edit Spare Part' : 'New Spare Part'}</h4>
                <button
                  type="button"
                  onClick={() => setAddingPart(false)}
                  className="text-xs text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Part Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder='e.g. 28" Inner Tube'
                    className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
                  >
                    <option>Tires & Tubes</option>
                    <option>Brakes</option>
                    <option>Drivetrain</option>
                    <option>Cables</option>
                    <option>Wheels</option>
                    <option>Supplies</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Quantity in Stock *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">Unit Purchase Cost (KES) *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddingPart(false)}
                  className="px-3 py-1.5 text-xs font-bold text-stone-600 bg-white border border-stone-200 rounded-lg hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#174A3A] rounded-lg hover:bg-[#123B30] transition-colors cursor-pointer shadow-sm"
                >
                  {saving ? 'Saving...' : editingPartId ? 'Update Part' : 'Add to Stock'}
                </button>
              </div>
            </form>
          )}

          {/* Parts Table */}
          <div className="border border-stone-200 rounded-xl overflow-hidden shadow-xs">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 font-semibold uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3">Part Details</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-center">In Stock</th>
                  <th className="py-2.5 px-3 text-right">Unit Cost</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 font-mono">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-stone-400 font-sans">Loading parts inventory...</td>
                  </tr>
                ) : parts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-stone-400 font-sans">No spare parts recorded. Click "Add New Spare Part" above.</td>
                  </tr>
                ) : (
                  parts.map((p) => {
                    const isLow = p.quantity <= p.minAlertLevel;
                    return (
                      <tr key={p.id} className="hover:bg-stone-50/50 transition-colors">
                        <td className="py-2.5 px-3 font-sans font-bold text-stone-900">
                          {p.name}
                        </td>
                        <td className="py-2.5 px-3 font-sans text-stone-500 text-[11px]">
                          {p.category}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black ${isLow ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-stone-100 text-stone-800'}`}>
                            {p.quantity} units
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right text-stone-800 font-bold">
                          {formatCurrency(p.unitCost)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex items-center justify-end gap-1 font-sans">
                            <button
                              onClick={() => startEdit(p)}
                              className="p-1 rounded text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
                              title="Edit Part"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeletePart(p.id)}
                              className="p-1 rounded text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete Part"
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
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-stone-50 border-t border-stone-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-white border border-stone-200 rounded-xl text-xs font-bold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
