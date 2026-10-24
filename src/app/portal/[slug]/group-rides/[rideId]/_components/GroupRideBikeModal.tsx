'use client';

import React, { useState, useEffect } from 'react';
import {
  Bike,
  CheckCircle2,
  AlertCircle,
  X,
  Sparkles,
  Clock,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  Star,
} from 'lucide-react';

interface BikeOption {
  id: string;
  bikeCode: string;
  name: string;
  category: string;
  imageUrl: string | null;
  hourlyRate: number;
  dailyRate: number;
  availability: 'AVAILABLE' | 'RENTED' | 'MAINTENANCE';
  ratingAverage?: number;
}

interface GroupRideBikeModalProps {
  isOpen: boolean;
  onClose: () => void;
  slug: string;
  rideId: string;
  rideTitle: string;
  rideDurationMinutes: number;
  scheduledAt?: string;
  customerPhone: string;
  customerName: string;
  onBikeSelected: (result: {
    bikeCode: string;
    bikeName: string;
    bookingCode: string;
    pin: string;
  }) => void;
}

export default function GroupRideBikeModal({
  isOpen,
  onClose,
  slug,
  rideId,
  rideTitle,
  rideDurationMinutes,
  scheduledAt,
  customerPhone,
  customerName,
  onBikeSelected,
}: GroupRideBikeModalProps) {
  const [bikes, setBikes] = useState<BikeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedBikeId, setSelectedBikeId] = useState<string | null>(null);
  const [rentalType, setRentalType] = useState<'hourly' | 'daily'>('hourly');

  // Compute East Africa Time (UTC+3) calendar date string YYYY-MM-DD
  const rideDateStr = scheduledAt
    ? new Date(new Date(scheduledAt).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10)
    : '';

  const fetchBikes = async () => {
    setLoading(true);
    setError(null);
    try {
      const queryParams = new URLSearchParams({
        limit: '50',
        rentalType,
      });
      if (rideDateStr) queryParams.set('scheduledDate', rideDateStr);
      if (rideId) queryParams.set('rideId', rideId);

      const res = await fetch(`/api/portal/${slug}/bikes?${queryParams.toString()}`);
      if (!res.ok) throw new Error('Could not load fleet bicycles.');
      const data = await res.json();
      // Only show available bikes for group ride allocation on this date
      const available = (data.bikes || []).filter((b: BikeOption) => b.availability === 'AVAILABLE');
      setBikes(available);
      if (available.length > 0) {
        setSelectedBikeId((prev) => (available.some((b: BikeOption) => b.id === prev) ? prev : available[0].id));
      } else {
        setSelectedBikeId(null);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load bikes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    fetchBikes();
  }, [isOpen, slug, rideDateStr, rentalType]);

  if (!isOpen) return null;

  const selectedBike = bikes.find((b) => b.id === selectedBikeId) || null;
  const expectedHours = Math.ceil(rideDurationMinutes / 60);
  const estimatedCost = selectedBike
    ? rentalType === 'daily'
      ? selectedBike.dailyRate
      : expectedHours * selectedBike.hourlyRate
    : 0;

  const handleConfirm = async () => {
    if (!selectedBikeId || !customerPhone) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/select-bike`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bikeId: selectedBikeId,
          customerPhone,
          customerName,
          rentalType,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reserve bicycle');

      onBikeSelected({
        bikeCode: data.bikeCode,
        bikeName: data.bikeName,
        bookingCode: data.bookingCode,
        pin: data.reservationPin,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Error confirming bike allocation');
      fetchBikes();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-200 shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200">
              <Sparkles className="w-3 h-3 text-emerald-600" />
              <span>Special Group Ride Flow</span>
            </div>
            <h2 className="text-base font-bold font-heading text-stone-900 mt-1">
              Select Your Group Ride Bike
            </h2>
            <p className="text-[11px] text-stone-500">
              Allocating for <strong className="text-stone-800">{rideTitle}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Rental Type Selector (Section 35 & 36) */}
        <div className="space-y-1.5 shrink-0">
          <label className="block text-xs font-semibold text-stone-700">Rental Duration Type</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setRentalType('hourly')}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                rentalType === 'hourly'
                  ? 'bg-emerald-50/80 border-emerald-600 ring-2 ring-emerald-500/20 shadow-2xs'
                  : 'bg-stone-50 border-stone-200 hover:bg-stone-100'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">Hourly Rate</span>
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
              </div>
              <p className="text-[10px] text-stone-500 mt-0.5">
                Exact duration meter ({expectedHours}h scheduled)
              </p>
            </button>

            <button
              type="button"
              onClick={() => setRentalType('daily')}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                rentalType === 'daily'
                  ? 'bg-emerald-50/80 border-emerald-600 ring-2 ring-emerald-500/20 shadow-2xs'
                  : 'bg-stone-50 border-stone-200 hover:bg-stone-100'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">Full Day Pass</span>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              </div>
              <p className="text-[10px] text-stone-500 mt-0.5">
                Keep the bicycle until station closing
              </p>
            </button>
          </div>
        </div>

        {/* Bike Selection List (Scrollable) */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 custom-scrollbar min-h-[160px]">
          {loading ? (
            <div className="py-12 text-center space-y-2">
              <RefreshCw className="w-6 h-6 text-stone-400 animate-spin mx-auto" />
              <p className="text-xs text-stone-500">Checking available bikes...</p>
            </div>
          ) : bikes.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-500 bg-stone-50 rounded-2xl border border-stone-200 p-4">
              All fleet bicycles are currently rented or reserved. You can still join the group ride with your own personal bike!
            </div>
          ) : (
            bikes.map((bike) => {
              const isSelected = selectedBikeId === bike.id;
              const rateDisplay =
                rentalType === 'hourly'
                  ? `KES ${bike.hourlyRate}/hr`
                  : `KES ${bike.dailyRate}/day`;

              return (
                <div
                  key={bike.id}
                  onClick={() => setSelectedBikeId(bike.id)}
                  className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-emerald-50/70 border-emerald-600 ring-2 ring-emerald-500/20 shadow-xs'
                      : 'bg-white border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-stone-100 flex items-center justify-center shrink-0">
                      {bike.imageUrl ? (
                        <img
                          src={bike.imageUrl}
                          alt={bike.name}
                          className="w-full h-full object-cover rounded-xl"
                        />
                      ) : (
                        <Bike className="w-5 h-5 text-stone-400" />
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-stone-900 leading-tight">
                        {bike.name}
                      </h4>
                      <p className="text-[10px] text-stone-500 font-mono mt-0.5">
                        {bike.bikeCode} · {bike.category}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-xs font-bold font-mono text-emerald-800">
                      {rateDisplay}
                    </span>
                    <p className="text-[9px] text-stone-400 font-medium">Available</p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Summary & Confirm Button */}
        {selectedBike && (
          <div className="pt-3 border-t border-stone-200 shrink-0 space-y-3">
            <div className="bg-stone-50 p-3 rounded-xl border border-stone-200 flex items-center justify-between text-xs">
              <span className="text-stone-600">
                Estimated Fare ({rentalType === 'daily' ? 'Full Day' : `${expectedHours}h ride`})
              </span>
              <span className="font-bold font-mono text-stone-900 text-sm">
                KES {estimatedCost.toLocaleString()}
              </span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={submitting || !selectedBikeId}
                className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Reserving...</span>
                  </>
                ) : (
                  <>
                    <span>Confirm Bike Allocation</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
