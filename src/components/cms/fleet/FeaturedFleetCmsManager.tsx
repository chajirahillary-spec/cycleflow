'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Bike as BikeIcon,
  Search,
  Check,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  AlertTriangle,
  Info,
  Layers,
  Gauge,
  ShieldCheck,
  Star,
  Eye,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import { FeaturedFleetConfig, BikeSpecField } from '@/lib/cms/types';
import { RankedBikeItem, FeaturedFleetResult } from '@/lib/cms/featuredFleetService';
import { db } from '@/lib/firebase/client';
import { collection, query, where, getDocs } from 'firebase/firestore';

interface FeaturedFleetCmsManagerProps {
  config: FeaturedFleetConfig;
  onChange: (updated: FeaturedFleetConfig) => void;
  orgId: string;
}

export default function FeaturedFleetCmsManager({
  config,
  onChange,
  orgId,
}: FeaturedFleetCmsManagerProps) {
  const [allFleetBikes, setAllFleetBikes] = useState<any[]>([]);
  const [rankingData, setRankingData] = useState<FeaturedFleetResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewTab, setPreviewTab] = useState<'settings' | 'ranking' | 'preview'>('settings');

  // Load all bikes and current ranking
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      try {
        setLoading(true);

        // 1. Fetch all fleet bikes for selection
        if (db) {
          const q = query(collection(db, 'bikes'), where('businessId', '==', orgId));
          const snap = await getDocs(q);
          const bikes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (isMounted) setAllFleetBikes(bikes);
        }

        // 2. Fetch live ranking
        const res = await fetch(`/api/portal/${orgId}/featured-bikes?preview=true`);
        if (res.ok) {
          const json: FeaturedFleetResult = await res.json();
          if (isMounted) setRankingData(json);
        }
      } catch (err) {
        console.error('[FeaturedFleetCmsManager] Failed to load data:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [orgId, config.selectionStrategy, config.manualBikeIds]);

  const updateConfig = (patch: Partial<FeaturedFleetConfig>) => {
    onChange({
      ...config,
      ...patch,
    });
  };

  const toggleSpec = (spec: BikeSpecField) => {
    const current = new Set(config.visibleSpecs || []);
    if (current.has(spec)) {
      current.delete(spec);
    } else {
      current.add(spec);
    }
    updateConfig({ visibleSpecs: Array.from(current) });
  };

  // Filtered bikes for manual selection search
  const filteredBikes = useMemo(() => {
    if (!searchQuery.trim()) return allFleetBikes;
    const q = searchQuery.toLowerCase();
    return allFleetBikes.filter(
      (b) =>
        (b.name && b.name.toLowerCase().includes(q)) ||
        (b.bikeCode && b.bikeCode.toLowerCase().includes(q)) ||
        (b.category && b.category.toLowerCase().includes(q))
    );
  }, [allFleetBikes, searchQuery]);

  // Selected manual bikes in ordered sequence
  const selectedBikes = useMemo(() => {
    const map = new Map<string, any>(allFleetBikes.map((b) => [b.id, b]));
    return (config.manualBikeIds || []).map((id) => map.get(id) || { id, name: `Unknown (${id})`, status: 'UNKNOWN' });
  }, [allFleetBikes, config.manualBikeIds]);

  const handleSelectBike = (bikeId: string) => {
    const current = config.manualBikeIds || [];
    if (!current.includes(bikeId)) {
      updateConfig({ manualBikeIds: [...current, bikeId] });
    }
  };

  const handleDeselectBike = (bikeId: string) => {
    const current = config.manualBikeIds || [];
    updateConfig({ manualBikeIds: current.filter((id) => id !== bikeId) });
  };

  const moveManualBike = (index: number, direction: 'up' | 'down') => {
    const current = [...(config.manualBikeIds || [])];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= current.length) return;
    const temp = current[index];
    current[index] = current[targetIndex];
    current[targetIndex] = temp;
    updateConfig({ manualBikeIds: current });
  };

  return (
    <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-6 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      {/* Section Header */}
      <div className="border-b border-[#E2E5E2] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BikeIcon className="w-5 h-5 text-[#087F5B]" />
            <h3 className="text-base font-semibold text-[#17201D]">
              Featured Cruiser Showcase Configuration
            </h3>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20">
              CMS Dynamic Section
            </span>
          </div>
          <p className="text-xs text-[#68736F] mt-1">
            Configure the homepage showcase beneath the hero with real-time fleet rankings, specifications, and curation rules.
          </p>
        </div>

        {/* View Toggle */}
        <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setPreviewTab('settings')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              previewTab === 'settings' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Configuration
          </button>
          <button
            type="button"
            onClick={() => setPreviewTab('ranking')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              previewTab === 'ranking' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Ranking Engine
          </button>
          <button
            type="button"
            onClick={() => setPreviewTab('preview')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              previewTab === 'preview' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Live Card Preview
          </button>
        </div>
      </div>

      {/* Warnings Banner */}
      {rankingData?.ineligibleWarnings && rankingData.ineligibleWarnings.length > 0 && (
        <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Curated Fleet Eligibility Notice:</span>
          </div>
          <ul className="list-disc pl-5 text-xs text-amber-700 space-y-0.5">
            {rankingData.ineligibleWarnings.map((warning, i) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* TAB 1: SETTINGS */}
      {previewTab === 'settings' && (
        <div className="space-y-6">
          {/* Main Visibility & Strategy */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#68736F]">Section Visibility</label>
              <button
                type="button"
                onClick={() => updateConfig({ enabled: !config.enabled })}
                className={`w-full py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  config.enabled
                    ? 'bg-[#EAF7F2] border-[#087F5B]/30 text-[#087F5B]'
                    : 'bg-stone-50 border-stone-200 text-stone-500'
                }`}
              >
                <span>{config.enabled ? 'Section Visible on Homepage' : 'Section Hidden from Visitors'}</span>
                <span className={`w-2 h-2 rounded-full ${config.enabled ? 'bg-[#087F5B]' : 'bg-stone-300'}`} />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#68736F]">Selection Strategy</label>
              <select
                value={config.selectionStrategy || 'automatic'}
                onChange={(e) => updateConfig({ selectionStrategy: e.target.value as any })}
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2.5 text-xs text-[#17201D] font-medium outline-none focus:border-[#087F5B]"
              >
                <option value="automatic">Automatic (Real Completed Rentals & Rating Score)</option>
                <option value="manual">Manual Curation (Strict Admin Ordering)</option>
                <option value="hybrid">Hybrid (Manual Picks First, Auto Fills Remainder)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#68736F]">Max Cards Displayed</label>
              <select
                value={config.displayCount || 3}
                onChange={(e) => updateConfig({ displayCount: parseInt(e.target.value, 10) })}
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2.5 text-xs text-[#17201D] font-medium outline-none focus:border-[#087F5B]"
              >
                <option value="3">3 Bikes (Standard Grid)</option>
                <option value="4">4 Bikes (Wide Grid)</option>
                <option value="6">6 Bikes (Two Rows)</option>
                <option value="8">8 Bikes (Full Carousel)</option>
              </select>
            </div>
          </div>

          {/* Section Headings */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#68736F]">Eyebrow Badge</label>
              <input
                type="text"
                value={config.badge || ''}
                onChange={(e) => updateConfig({ badge: e.target.value })}
                placeholder="Ranked by Real Cruiser Popularity"
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              />
            </div>

            <div className="space-y-1 md:col-span-2">
              <label className="text-xs font-semibold text-[#68736F]">Section Heading</label>
              <input
                type="text"
                value={config.heading || ''}
                onChange={(e) => updateConfig({ heading: e.target.value })}
                placeholder="Top-Performing Campus & Trail Fleet"
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              />
            </div>

            <div className="space-y-1 md:col-span-3">
              <label className="text-xs font-semibold text-[#68736F]">Supporting Description</label>
              <textarea
                rows={2}
                value={config.description || ''}
                onChange={(e) => updateConfig({ description: e.target.value })}
                placeholder="Description of the featured cruisers..."
                className="w-full bg-white border border-[#E2E5E2] rounded-xl p-3 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              />
            </div>
          </div>

          {/* Card Specifications Checklist */}
          <div className="space-y-2 pt-2 border-t border-[#E2E5E2]">
            <label className="text-xs font-semibold text-[#17201D] block">
              Visible Specifications on Public Cards
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {[
                { key: 'gears', label: 'Gearing' },
                { key: 'suspension', label: 'Suspension' },
                { key: 'wheelSize', label: 'Wheel Size' },
                { key: 'brakeType', label: 'Brakes' },
                { key: 'frameMaterial', label: 'Frame' },
                { key: 'rate', label: 'Rental Rates' },
                { key: 'status', label: 'Availability Pill' },
              ].map((spec) => {
                const isChecked = (config.visibleSpecs || []).includes(spec.key as any);
                return (
                  <button
                    key={spec.key}
                    type="button"
                    onClick={() => toggleSpec(spec.key as any)}
                    className={`p-2.5 rounded-xl border text-xs font-medium text-left transition-colors cursor-pointer flex items-center justify-between ${
                      isChecked
                        ? 'bg-[#EAF7F2] border-[#087F5B]/30 text-[#087F5B]'
                        : 'bg-stone-50 border-stone-200 text-stone-500'
                    }`}
                  >
                    <span>{spec.label}</span>
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center text-[10px] ${
                        isChecked ? 'bg-[#087F5B] text-white border-[#087F5B]' : 'bg-white border-stone-300'
                      }`}
                    >
                      {isChecked ? <Check className="w-3 h-3" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card Button Customization */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#E2E5E2]">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#68736F]">Card Primary CTA Label</label>
              <input
                type="text"
                value={config.cardCtaText || ''}
                onChange={(e) => updateConfig({ cardCtaText: e.target.value })}
                placeholder="Rent This Bike"
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#68736F]">Card Click Destination</label>
              <select
                value={config.cardCtaTarget || 'details'}
                onChange={(e) => updateConfig({ cardCtaTarget: e.target.value as any })}
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              >
                <option value="details">Bike Details Page (/portal/[slug]/bikes/[bikeId])</option>
                <option value="reserve">Direct Reservation Flow (/portal/[slug]/bikes/[bikeId]/reserve)</option>
              </select>
            </div>
          </div>

          {/* Manual Selection & Ordering Area (if manual or hybrid) */}
          {(config.selectionStrategy === 'manual' || config.selectionStrategy === 'hybrid') && (
            <div className="space-y-4 pt-4 border-t border-[#E2E5E2]">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#17201D]">
                    Manually Selected Bikes Order ({selectedBikes.length} selected)
                  </h4>
                  <p className="text-[11px] text-[#68736F]">
                    {config.selectionStrategy === 'hybrid'
                      ? 'These bikes appear first. Top automatic performers will fill any remaining spots up to the maximum count.'
                      : 'These exact bikes appear on the homepage in the sequence ordered below.'}
                  </p>
                </div>
              </div>

              {/* Selected List */}
              {selectedBikes.length === 0 ? (
                <div className="p-4 bg-stone-50 border border-dashed border-stone-200 rounded-xl text-center text-xs text-stone-500">
                  No bikes selected yet. Search and choose bikes from the fleet repository below.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedBikes.map((bike, idx) => {
                    const isIneligible = ['RETIRED', 'MAINTENANCE', 'DAMAGED', 'LOST'].includes(bike.status);
                    return (
                      <div
                        key={bike.id || idx}
                        className={`flex items-center justify-between p-3 rounded-xl border text-xs ${
                          isIneligible ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-white border-[#E2E5E2]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-stone-400">#{idx + 1}</span>
                          {bike.imageUrl && (
                            <img src={bike.imageUrl} alt="" className="w-10 h-10 object-cover rounded-lg border border-stone-200" />
                          )}
                          <div>
                            <span className="font-semibold block text-stone-900">{bike.name}</span>
                            <span className="text-[11px] text-stone-500">
                              Code: {bike.bikeCode} • Status: {bike.status}
                            </span>
                            {isIneligible && (
                              <span className="text-[10px] text-rose-600 font-semibold block">
                                Ineligible for display (in {bike.status})
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveManualBike(idx, 'up')}
                            className="p-1 text-stone-400 hover:text-stone-700 disabled:opacity-30 cursor-pointer"
                            title="Move Up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedBikes.length - 1}
                            onClick={() => moveManualBike(idx, 'down')}
                            className="p-1 text-stone-400 hover:text-stone-700 disabled:opacity-30 cursor-pointer"
                            title="Move Down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeselectBike(bike.id)}
                            className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer ml-1"
                            title="Remove from featured list"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Fleet Browser & Selector */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-stone-700">Add Bikes from Fleet</span>
                  <div className="relative w-64">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search bikes by name or code..."
                      className="w-full bg-white border border-[#E2E5E2] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#17201D] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto p-1">
                  {filteredBikes.map((b) => {
                    const isSelected = (config.manualBikeIds || []).includes(b.id);
                    const isEligible = !['RETIRED', 'MAINTENANCE', 'DAMAGED', 'LOST'].includes(b.status);

                    return (
                      <div
                        key={b.id}
                        className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                          isSelected
                            ? 'bg-[#EAF7F2] border-[#087F5B]/30'
                            : isEligible
                            ? 'bg-white border-[#E2E5E2]'
                            : 'bg-stone-50 border-stone-200 opacity-60'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <span className="font-semibold block truncate text-[#17201D]">{b.name}</span>
                          <span className="text-[10px] text-stone-500">
                            {b.bikeCode} • KES {b.hourlyRate}/hr
                          </span>
                        </div>

                        {isSelected ? (
                          <button
                            type="button"
                            onClick={() => handleDeselectBike(b.id)}
                            className="px-2 py-1 rounded-md bg-stone-200 text-stone-700 text-[10px] font-semibold hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                          >
                            Remove
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!isEligible}
                            onClick={() => handleSelectBike(b.id)}
                            className="px-2 py-1 rounded-md bg-[#087F5B] text-white text-[10px] font-semibold hover:bg-[#075E4A] disabled:opacity-40 cursor-pointer"
                          >
                            Select
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RANKING ENGINE EXPLANATION */}
      {previewTab === 'ranking' && (
        <div className="space-y-4">
          <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-1.5 text-xs text-emerald-900">
            <h4 className="font-semibold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#087F5B]" />
              <span>Transparent Performance Ranking Engine</span>
            </h4>
            <p className="leading-relaxed">
              Every bike is scored using genuine Firestore activity: completed rentals in the last 30 days (weighted 3.0x), lifetime completed rentals (weighted 1.0x), and Bayesian confidence-adjusted customer ratings (weighted 2.0x). Cancelled, expired, and pending bookings are never counted as completed rentals.
            </p>
          </div>

          <div className="border border-[#E2E5E2] rounded-xl overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-stone-50 border-b border-[#E2E5E2] text-stone-600 font-semibold">
                  <th className="p-3">Rank</th>
                  <th className="p-3">Bike Details</th>
                  <th className="p-3">Recent (30d)</th>
                  <th className="p-3">Lifetime Rides</th>
                  <th className="p-3">Rating</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Status Today</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E2]">
                {(!rankingData?.bikes || rankingData.bikes.length === 0) ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-stone-500">
                      No ranked eligible bikes available.
                    </td>
                  </tr>
                ) : (
                  rankingData.bikes.map((bike, i) => (
                    <tr key={bike.id} className="hover:bg-stone-50/50">
                      <td className="p-3 font-mono font-bold text-[#087F5B]">#{i + 1}</td>
                      <td className="p-3">
                        <span className="font-semibold block text-[#17201D]">{bike.name}</span>
                        <span className="text-[11px] text-[#68736F]">{bike.bikeCode} • {bike.category}</span>
                      </td>
                      <td className="p-3 font-semibold text-stone-800">{bike.recentCompletedRentals} completed</td>
                      <td className="p-3 text-stone-700">{bike.totalRentals} rides</td>
                      <td className="p-3">
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                          {bike.ratingAverage.toFixed(1)} ({bike.reviewCount})
                        </span>
                      </td>
                      <td className="p-3 font-mono font-bold text-stone-900">{bike.performanceScore.toFixed(1)}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            bike.availability === 'AVAILABLE'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : bike.availability === 'RENTED'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-blue-50 text-blue-800 border border-blue-200'
                          }`}
                        >
                          {bike.availability}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: LIVE PREVIEW */}
      {previewTab === 'preview' && (
        <div className="space-y-4">
          <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-600 flex items-center justify-between">
            <span>This live preview displays the exact layout and real-time data shown on the public homepage.</span>
            <span className="font-mono text-[11px] font-bold text-[#087F5B]">
              Strategy: {config.selectionStrategy.toUpperCase()}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(!rankingData?.bikes || rankingData.bikes.length === 0) ? (
              <div className="col-span-3 p-8 text-center text-stone-500 text-xs">
                No bikes match the current selection strategy.
              </div>
            ) : (
              rankingData.bikes.map((bike) => (
                <div key={bike.id} className="bg-stone-50 border border-stone-200 rounded-2xl p-4 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="h-36 rounded-xl overflow-hidden bg-stone-200 mb-3 relative">
                      <img src={bike.imageUrl} alt="" className="w-full h-full object-cover" />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/60 text-white">
                        {bike.availability}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs mb-1">
                      <span className="font-bold text-[#174D3A]">{bike.type}</span>
                      <span className="font-extrabold text-[#F47A20]">KES {bike.hourlyRate}/hr</span>
                    </div>
                    <h4 className="text-sm font-bold text-stone-900 truncate">{bike.name}</h4>
                    <p className="text-[11px] text-stone-500 line-clamp-1">{bike.rankingExplanation}</p>
                  </div>

                  <div className="pt-2 border-t border-stone-200 text-center">
                    <span className="text-xs font-semibold text-[#087F5B]">
                      {config.cardCtaText || 'Rent This Bike'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
