'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import {
  MapPin,
  Clock,
  Phone,
  Info,
  Navigation,
  RefreshCw,
  AlertCircle,
  Building,
  CheckCircle2,
  Sparkles,
  ChevronRight,
} from 'lucide-react';

interface Station {
  id: string;
  name: string;
  description: string;
  address: string;
  latitude: number;
  longitude: number;
  phone: string;
  openingHours: string;
  isActive: boolean;
  isMain?: boolean;
}

export default function StationsPage() {
  const params = useParams();
  const slug = params.slug as string;

  const [stations, setStations] = useState<Station[]>([]);
  const [mainStation, setMainStation] = useState<Station | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStations = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/stations`);
      if (!res.ok) throw new Error('Could not load station hubs.');
      const data = await res.json();
      setStations(data.stations || []);
      setMainStation(data.mainStation || null);
    } catch (err: any) {
      setError(err.message || 'Failed to load station information.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (slug) {
      fetchStations();
    }
  }, [slug]);

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <h1 className="text-xl font-bold font-heading text-stone-900">Station Hubs & Docks</h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Verified Cycleflow pick-up stations, operating hours, and live attendant desks.
          </p>
        </div>
        <button
          onClick={fetchStations}
          disabled={loading}
          className="px-3 py-1.5 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-800 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center space-y-3">
          <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-stone-500 font-mono">Loading station locations...</p>
        </div>
      ) : stations.length === 0 ? (
        <div className="py-16 text-center bg-white border border-stone-200 rounded-2xl p-8 space-y-2">
          <MapPin className="w-10 h-10 text-stone-300 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-stone-800">No Stations Found</h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto">
            This organization does not currently have active station locations configured.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Main Station Highlight (Section 91) */}
          {mainStation && (
            <div className="bg-white border border-stone-200 rounded-3xl overflow-hidden shadow-2xs">
              <div className="h-36 bg-gradient-to-br from-stone-900 via-stone-800 to-emerald-950 p-6 flex flex-col justify-between text-white relative">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/30">
                    <Sparkles className="w-3 h-3" />
                    <span>Primary Hub / Group Ride Meeting Point</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-[11px] font-semibold text-emerald-300">Station Active</span>
                  </div>
                </div>

                <div>
                  <h2 className="text-lg sm:text-xl font-bold font-heading">{mainStation.name}</h2>
                  <p className="text-xs text-stone-300 mt-0.5">{mainStation.address}</p>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                <p className="text-xs text-stone-600 leading-relaxed">{mainStation.description}</p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-stone-50 p-4 rounded-2xl border border-stone-100">
                  <div className="flex items-center gap-2.5">
                    <Clock className="w-4 h-4 text-stone-500 shrink-0" />
                    <div>
                      <p className="text-[10px] uppercase font-bold text-stone-400">Hours</p>
                      <p className="font-semibold text-stone-800">{mainStation.openingHours}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Phone className="w-4 h-4 text-stone-500 shrink-0" />
                    <div>
                      <p className="text-[10px] uppercase font-bold text-stone-400">Desk Phone</p>
                      <p className="font-semibold text-stone-800">{mainStation.phone}</p>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <a
                    href={`tel:${mainStation.phone}`}
                    className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-xl text-xs font-bold text-center transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Hub Desk</span>
                  </a>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${mainStation.latitude},${mainStation.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 bg-[#174A3A] hover:bg-[#11382B] text-white rounded-xl text-xs font-bold text-center transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Get Directions</span>
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* All Stations Grid (if more than 1) */}
          {stations.length > 1 && (
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-[#17201D]">Other Network Hubs</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {stations
                  .filter((s) => s.id !== mainStation?.id)
                  .map((st) => (
                    <div
                      key={st.id}
                      className="bg-white border border-[#E2E5E2] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#17201D]">{st.name}</h3>
                          <span className="w-2 h-2 rounded-full bg-[#087F5B]" />
                        </div>
                        <p className="text-xs text-[#68736F] mt-0.5">{st.address}</p>
                      </div>

                      <p className="text-xs text-[#17201D]/80 leading-relaxed">{st.description}</p>

                      <div className="flex items-center justify-between text-xs text-[#68736F] pt-2 border-t border-[#E2E5E2]/80">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#68736F]" />
                          <span>{st.openingHours}</span>
                        </span>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${st.latitude},${st.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#087F5B] font-bold hover:underline flex items-center gap-0.5"
                        >
                          <span>Directions</span>
                          <ChevronRight className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Station Procedures Guide */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="flex items-center gap-2 text-[#17201D]">
              <Info className="w-4 h-4 text-[#087F5B]" />
              <h3 className="text-xs font-bold uppercase tracking-wider">Station Pickup & Return Rules</h3>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div className="space-y-1 bg-[#FDFBF7] border border-[#E2E5E2]/80 p-3 rounded-xl">
                <span className="font-bold text-[#17201D] block">1. PIN Authorization</span>
                <p className="text-[#68736F] leading-relaxed text-[11px]">
                  When you arrive at the hub, present your 4-digit PIN pass to the attendant to verify the reserved bike.
                </p>
              </div>
              <div className="space-y-1 bg-[#FDFBF7] border border-[#E2E5E2]/80 p-3 rounded-xl">
                <span className="font-bold text-[#17201D] block">2. Quick Inspection</span>
                <p className="text-[#68736F] leading-relaxed text-[11px]">
                  Check the brakes, saddle height, and tires before riding off. Staff will assist with any seat adjustment.
                </p>
              </div>
              <div className="space-y-1 bg-[#FDFBF7] border border-[#E2E5E2]/80 p-3 rounded-xl">
                <span className="font-bold text-[#17201D] block">3. Desk Settlement</span>
                <p className="text-[#68736F] leading-relaxed text-[11px]">
                  Return the bike to any hub within operating hours. Attendants finalize fare and confirm payment on the terminal.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}