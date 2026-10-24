'use client';

import React, { useState, useEffect } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { InventoryItem, BookingAttachedDrink } from '@/lib/types';
import { CupSoda, Plus, Minus, Trash2 } from 'lucide-react';

interface PostRideDrinksPickerProps {
  businessId: string;
  selectedDrinks: BookingAttachedDrink[];
  onChange: (drinks: BookingAttachedDrink[]) => void;
  currencyFormatter?: (amount: number) => string;
}

export default function PostRideDrinksPicker({
  businessId,
  selectedDrinks,
  onChange,
  currencyFormatter,
}: PostRideDrinksPickerProps) {
  const [availableItems, setAvailableItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const formatAmount = (val: number) => {
    if (currencyFormatter) return currencyFormatter(val);
    return `KES ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  useEffect(() => {
    if (!businessId) {
      setAvailableItems([]);
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, 'businesses', businessId, 'inventory'),
      where('category', 'in', ['drink', 'snack'])
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: InventoryItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const item = { id: docSnap.id, ...data } as InventoryItem;
          // Only offer drinks or snacks that have positive remaining stock
          if (
            (item.category === 'drink' || item.category === 'snack') &&
            (item.remainingStock || 0) > 0
          ) {
            items.push(item);
          }
        });
        // Sort alphabetically by name
        items.sort((a, b) => a.name.localeCompare(b.name));
        setAvailableItems(items);
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching drinks in PostRideDrinksPicker:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [businessId]);

  const handleAddOne = (item: InventoryItem) => {
    const price = item.sellingPrice || item.unitCost || 0;
    const existing = selectedDrinks.find((d) => d.itemId === item.id);
    if (existing) {
      if (existing.quantity >= (item.remainingStock || 0)) {
        return; // Stock limit reached
      }
      onChange(
        selectedDrinks.map((d) =>
          d.itemId === item.id
            ? {
                ...d,
                quantity: d.quantity + 1,
                total: (d.quantity + 1) * d.unitPrice,
              }
            : d
        )
      );
    } else {
      onChange([
        ...selectedDrinks,
        {
          itemId: item.id,
          name: item.name,
          quantity: 1,
          unitPrice: price,
          total: price,
        },
      ]);
    }
  };

  const handleUpdateQty = (itemId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemove(itemId);
      return;
    }
    const invItem = availableItems.find((i) => i.id === itemId);
    const maxStock = invItem?.remainingStock ?? 999;
    const finalQty = Math.min(newQty, maxStock);

    onChange(
      selectedDrinks.map((d) =>
        d.itemId === itemId
          ? {
              ...d,
              quantity: finalQty,
              total: finalQty * d.unitPrice,
            }
          : d
      )
    );
  };

  const handleRemove = (itemId?: string) => {
    onChange(selectedDrinks.filter((d) => d.itemId !== itemId));
  };

  const totalDrinksCost = selectedDrinks.reduce((sum, d) => sum + d.total, 0);
  const totalDrinksCount = selectedDrinks.reduce((sum, d) => sum + d.quantity, 0);

  return (
    <div className="bg-stone-50/80 border border-stone-200 rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <CupSoda className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider">
              Post-Ride Refreshment / Upsell
            </h4>
            <p className="text-[11px] text-stone-500">
              Ask rider if they want cold water, energy drink, or snack
            </p>
          </div>
        </div>
        {totalDrinksCount > 0 && (
          <span className="text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
            {totalDrinksCount} {totalDrinksCount === 1 ? 'item' : 'items'} added
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-3 text-center text-xs text-stone-400">Loading refreshments...</div>
      ) : availableItems.length === 0 ? (
        <div className="p-3 bg-white rounded-lg border border-dashed border-stone-200 text-center">
          <p className="text-xs text-stone-500">
            No drinks or snacks currently in stock in Inventory.
          </p>
          <p className="text-[10px] text-stone-400 mt-0.5">
            Add items with category &quot;Drink&quot; or &quot;Snack&quot; under Inventory to offer them here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Quick-add chips/cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {availableItems.map((item) => {
              const currentSelected = selectedDrinks.find((d) => d.itemId === item.id);
              const qty = currentSelected ? currentSelected.quantity : 0;
              const atMaxStock = qty >= item.remainingStock;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleAddOne(item)}
                  disabled={atMaxStock}
                  className={`text-left p-2 rounded-lg border transition-all cursor-pointer flex flex-col justify-between ${
                    qty > 0
                      ? 'bg-emerald-50/70 border-emerald-300 ring-1 ring-emerald-400/40'
                      : 'bg-white border-stone-200 hover:border-emerald-300 hover:bg-stone-50'
                  } ${atMaxStock ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-xs font-semibold text-stone-900 line-clamp-1">
                        {item.name}
                      </span>
                      {qty > 0 && (
                        <span className="text-[10px] font-mono font-bold bg-emerald-700 text-white px-1.5 py-0.2 rounded-full shrink-0">
                          x{qty}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono font-bold text-emerald-800 mt-0.5">
                      KES {(item.sellingPrice || item.unitCost || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-stone-100">
                    <span className={`text-[9px] font-mono ${
                      item.remainingStock <= 3 ? 'text-amber-700 font-bold' : 'text-stone-400'
                    }`}>
                      {item.remainingStock} in stock
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 inline-flex items-center gap-0.5">
                      <Plus className="w-2.5 h-2.5" /> Add
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Items Detail Breakdown */}
          {selectedDrinks.length > 0 && (
            <div className="bg-white rounded-lg border border-emerald-200 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-stone-700 pb-1 border-b border-stone-100">
                <span>Selected Items ({totalDrinksCount})</span>
                <span className="font-mono text-emerald-800">
                  Subtotal: {formatAmount(totalDrinksCost)}
                </span>
              </div>
              <div className="space-y-1.5">
                {selectedDrinks.map((drink) => {
                  const invItem = availableItems.find((i) => i.id === drink.itemId);
                  const maxStock = invItem?.remainingStock ?? 999;
                  const isMax = drink.quantity >= maxStock;

                  return (
                    <div
                      key={drink.itemId || drink.name}
                      className="flex items-center justify-between text-xs py-1 px-1.5 rounded bg-stone-50"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <p className="font-semibold text-stone-800 truncate">{drink.name}</p>
                        <p className="text-[10px] text-stone-500 font-mono">
                          KES {drink.unitPrice} each
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Stepper */}
                        <div className="flex items-center border border-stone-200 rounded bg-white overflow-hidden">
                          <button
                            type="button"
                            onClick={() => handleUpdateQty(drink.itemId || '', drink.quantity - 1)}
                            className="p-1 text-stone-500 hover:text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer"
                            title="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2 font-mono font-bold text-xs text-stone-900 min-w-[20px] text-center">
                            {drink.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUpdateQty(drink.itemId || '', drink.quantity + 1)}
                            disabled={isMax}
                            className={`p-1 text-stone-500 hover:text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer ${
                              isMax ? 'opacity-40 cursor-not-allowed' : ''
                            }`}
                            title={isMax ? 'Maximum stock reached' : 'Increase quantity'}
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <span className="font-mono font-bold text-stone-900 min-w-[60px] text-right">
                          KES {drink.total.toLocaleString()}
                        </span>

                        <button
                          type="button"
                          onClick={() => handleRemove(drink.itemId)}
                          className="p-1 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
