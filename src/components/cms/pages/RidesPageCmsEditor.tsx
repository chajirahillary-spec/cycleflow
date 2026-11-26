'use client';

import React, { useState } from 'react';
import {
  Compass,
  MapPin,
  Mountain,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Upload,
  RefreshCw,
  Copy,
  CheckCircle2,
  Shield,
  Sliders,
  Image as ImageIcon,
  Search,
} from 'lucide-react';
import {
  EgertonRidesPageContent,
  GalleryMediaItem,
  HeroContrastMode,
  RideDossierItem,
} from '@/lib/cms/types';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';

interface RidesPageCmsEditorProps {
  ridesData: EgertonRidesPageContent;
  setRidesData: React.Dispatch<React.SetStateAction<EgertonRidesPageContent>>;
  handleImageFileUpload: (
    file: File,
    targetKey: string,
    onSuccess: (url: string) => void
  ) => Promise<void>;
  uploadingKey: string | null;
  uploadProgress: Record<string, number>;
  galleryItems?: GalleryMediaItem[];
  orgId?: string;
}

type RidesPickerTarget = { kind: 'heroBg' } | { kind: 'ride'; id: string } | null;

export default function RidesPageCmsEditor({
  ridesData,
  setRidesData,
  handleImageFileUpload,
  uploadingKey,
  uploadProgress,
  galleryItems,
  orgId,
}: RidesPageCmsEditorProps) {
  const [expandedRideId, setExpandedRideId] = useState<string | null>(
    ridesData.rides?.[0]?.id || null
  );
  const [gradeFilter, setGradeFilter] = useState<'all' | 'grade-a' | 'grade-b' | 'grade-c'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newKitInput, setNewKitInput] = useState<Record<string, string>>({});
  const [newLogisticInput, setNewLogisticInput] = useState<Record<string, string>>({});
  const [pickerTarget, setPickerTarget] = useState<RidesPickerTarget>(null);

  const rides = ridesData.rides || [];

  const filteredRides = rides.filter((ride) => {
    const matchesGrade = gradeFilter === 'all' || ride.gradeKey === gradeFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      ride.title.toLowerCase().includes(q) ||
      ride.location.toLowerCase().includes(q) ||
      ride.description.toLowerCase().includes(q);
    return matchesGrade && matchesSearch;
  });

  const updateRide = (id: string, updater: (ride: RideDossierItem) => RideDossierItem) => {
    setRidesData((prev) => ({
      ...prev,
      rides: (prev.rides || []).map((r) => (r.id === id ? updater(r) : r)),
    }));
  };

  const handleAddRide = () => {
    const newId = `route-${Date.now().toString().slice(-5)}`;
    const resolvedGrade: 'grade-a' | 'grade-b' | 'grade-c' =
      gradeFilter === 'all' ? 'grade-b' : gradeFilter;
    const defaultGradeBadge =
      resolvedGrade === 'grade-c'
        ? 'Tier 3 - Highland Climbs'
        : resolvedGrade === 'grade-b'
        ? 'Tier 2 - Scenic Outings'
        : 'Tier 1 - Campus Loops';
    const defaultBadgeBg =
      resolvedGrade === 'grade-c'
        ? 'bg-amber-950/80'
        : resolvedGrade === 'grade-b'
        ? 'bg-[#F47A20]/90'
        : 'bg-[#087F5B]/90';
    const newRide: RideDossierItem = {
      id: newId,
      title: 'New Highland Trail Route',
      gradeKey: resolvedGrade,
      gradeBadge: defaultGradeBadge,
      gradeBadgeBg: defaultBadgeBg,
      gradeBadgeText: 'text-white',
      distance: '18.0 km',
      elevation: '+260 m',
      location: 'Njoro / Mau Escarpment',
      description:
        'Describe the route terrain, scenic overlooks, riding pace, and what makes this expedition memorable for riders.',
      surfaceSummary: '50% Tarmac / 40% Gravel / 10% Singletrack',
      surfacePcts: [
        { label: 'Tarmac', pct: 50, colorClass: 'bg-stone-700' },
        { label: 'Gravel', pct: 40, colorClass: 'bg-[#F47A20]' },
        { label: 'Singletrack', pct: 10, colorClass: 'bg-[#087F5B]' },
      ],
      kit: ['24-Speed Trail Cruiser', 'Safety Helmet', 'Hydration Bottle'],
      schedule: 'Saturdays - 07:30 AM from Kilimo Hall',
      image: '',
      alt: 'Highland cycling route in Njoro',
      logistics: [
        'Assemble at Kilimo Hall Archway 15 minutes before departure.',
        'Pre-ride mechanical inspection and tire pressure check.',
        'Lead sweep and support rider accompany all participants.',
      ],
    };

    setRidesData((prev) => ({
      ...prev,
      rides: [newRide, ...(prev.rides || [])],
    }));
    setExpandedRideId(newId);
  };

  const handleDuplicateRide = (ride: RideDossierItem) => {
    const copyId = `${ride.id}-copy-${Date.now().toString().slice(-4)}`;
    const duplicated: RideDossierItem = {
      ...ride,
      id: copyId,
      title: `${ride.title} (Copy)`,
      surfacePcts: Array.isArray(ride.surfacePcts)
        ? ride.surfacePcts.map((s) => ({ ...s }))
        : [],
      kit: [...(ride.kit || [])],
      logistics: [...(ride.logistics || [])],
    };
    setRidesData((prev) => {
      const idx = (prev.rides || []).findIndex((r) => r.id === ride.id);
      const next = [...(prev.rides || [])];
      next.splice(idx + 1, 0, duplicated);
      return { ...prev, rides: next };
    });
    setExpandedRideId(copyId);
  };

  const handleDeleteRide = (id: string, title: string) => {
    if (!window.confirm(`Delete route dossier "${title}"? Save changes to make this permanent.`)) {
      return;
    }
    setRidesData((prev) => ({
      ...prev,
      rides: (prev.rides || []).filter((r) => r.id !== id),
    }));
    if (expandedRideId === id) {
      setExpandedRideId(null);
    }
  };

  const handleMoveRide = (id: string, direction: 'up' | 'down') => {
    setRidesData((prev) => {
      const list = [...(prev.rides || [])];
      const index = list.findIndex((r) => r.id === id);
      if (index === -1) return prev;
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= list.length) return prev;
      const temp = list[index];
      list[index] = list[targetIndex];
      list[targetIndex] = temp;
      return { ...prev, rides: list };
    });
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* 1. HERO & BACKGROUND BANNER */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#087F5B]" />
              Rides &amp; Trails Hero Banner
            </h2>
            <p className="text-xs text-[#68736F]">
              Configure the top introduction banner, eyebrow badge, and panoramic background photograph on /egerton/rides.
            </p>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] self-start sm:self-center">
            Public Route: /egerton/rides
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Hero Eyebrow Badge</label>
            <input
              type="text"
              value={ridesData.heroBadge || ''}
              onChange={(e) => setRidesData((prev) => ({ ...prev, heroBadge: e.target.value }))}
              placeholder="e.g. Official Route Dossier - Rift Valley"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Hero Main Headline</label>
            <input
              type="text"
              value={ridesData.heroHeadline || ''}
              onChange={(e) => setRidesData((prev) => ({ ...prev, heroHeadline: e.target.value }))}
              placeholder="e.g. Mapped For Adventure. Graded For Every Rider."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-[#17201D]">Hero Supporting Description</label>
            <textarea
              rows={3}
              value={ridesData.heroDescription || ''}
              onChange={(e) => setRidesData((prev) => ({ ...prev, heroDescription: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-2 md:col-span-2 pt-1">
            <label className="text-xs font-semibold text-[#17201D]">Hero Background Photograph</label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {ridesData.heroBackgroundImage && (
                <div className="w-full sm:w-28 h-20 rounded-xl overflow-hidden border border-[#E2E5E2] bg-stone-100 shrink-0">
                  <img
                    src={ridesData.heroBackgroundImage}
                    alt="Rides Hero Preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-2">
                <input
                  type="text"
                  value={ridesData.heroBackgroundImage || ''}
                  onChange={(e) =>
                    setRidesData((prev) => ({ ...prev, heroBackgroundImage: e.target.value }))
                  }
                  placeholder="https://firebasestorage.googleapis.com/..."
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D] focus:border-[#087F5B] outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerTarget({ kind: 'heroBg' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Choose from Gallery</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer transition-colors">
                    {uploadingKey === 'rides-hero-bg' ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Uploading ({uploadProgress['rides-hero-bg'] || 0}%)</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Hero Image</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) {
                          handleImageFileUpload(file, 'rides-hero-bg', (url) =>
                            setRidesData((prev) => ({ ...prev, heroBackgroundImage: url }))
                          );
                        }
                      }}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-[#68736F]">
                      Hero Focal Point
                    </label>
                    <select
                      value={ridesData.heroFocalPoint || 'center center'}
                      onChange={(e) =>
                        setRidesData((prev) => ({ ...prev, heroFocalPoint: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                    >
                      <option value="center center">Center</option>
                      <option value="center top">Top Center</option>
                      <option value="center bottom">Bottom Center</option>
                      <option value="left center">Left</option>
                      <option value="right center">Right</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-[#68736F]">
                      Scrim Contrast
                    </label>
                    <select
                      value={ridesData.heroContrastMode || 'auto'}
                      onChange={(e) =>
                        setRidesData((prev) => ({
                          ...prev,
                          heroContrastMode: e.target.value as HeroContrastMode,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                    >
                      <option value="auto">Auto (Luminance)</option>
                      <option value="medium">Medium Overlay</option>
                      <option value="high">High Overlay</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. LIVE FIELD STATUS & TELEMETRY WIDGET */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h2 className="text-base font-semibold text-[#17201D]">
            Live Field Status &amp; Highland Telemetry Card
          </h2>
          <p className="text-xs text-[#68736F]">
            Controls the telemetry card displayed in the Rides hero (trail status, weekend peloton count, and altitude).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Status Header Label</label>
            <input
              type="text"
              value={ridesData.statusBadge || ''}
              onChange={(e) => setRidesData((prev) => ({ ...prev, statusBadge: e.target.value }))}
              placeholder="Live Field Status"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Trail Condition Summary</label>
            <input
              type="text"
              value={ridesData.fieldStatusLabel || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, fieldStatusLabel: e.target.value }))
              }
              placeholder="Dry Hardpack - Optimal Grip"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Weekend Riders Count</label>
            <input
              type="text"
              value={ridesData.weekendRidersCount || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, weekendRidersCount: e.target.value }))
              }
              placeholder="85+"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Rift Altitude Metric</label>
            <input
              type="text"
              value={ridesData.riftAltitude || ''}
              onChange={(e) => setRidesData((prev) => ({ ...prev, riftAltitude: e.target.value }))}
              placeholder="2,250m"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>
      </div>

      {/* 3. TRAIL CLASSIFICATION INTRO */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h2 className="text-base font-semibold text-[#17201D]">
            Trail Classification &amp; Filter Bar Heading
          </h2>
          <p className="text-xs text-[#68736F]">
            Introductory heading and subtext displayed directly beside the Tier 1 / Tier 2 / Tier 3 route filter tabs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Classification Heading</label>
            <input
              type="text"
              value={ridesData.cultureHeading || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, cultureHeading: e.target.value }))
              }
              placeholder="Select Your Riding Tier"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Classification Subtitle</label>
            <input
              type="text"
              value={ridesData.cultureDescription || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, cultureDescription: e.target.value }))
              }
              placeholder="Filter routes by terrain difficulty, distance, and rider experience."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>
      </div>

      {/* 4. ROUTE & TRAIL DOSSIERS MANAGER */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
              <Mountain className="w-4 h-4 text-[#087F5B]" />
              Trail &amp; Route Dossiers ({rides.length})
            </h2>
            <p className="text-xs text-[#68736F]">
              Add, edit, reorder, or remove individual route dossiers including elevation, terrain split, kit tags, and logistics.
            </p>
          </div>

          <button
            type="button"
            onClick={handleAddRide}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold transition-all cursor-pointer shadow-xs shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Route Dossier</span>
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 min-w-0">
            {[
              { id: 'all', label: `All Routes (${rides.length})` },
              {
                id: 'grade-a',
                label: `Tier 1: Casual (${rides.filter((r) => r.gradeKey === 'grade-a').length})`,
              },
              {
                id: 'grade-b',
                label: `Tier 2: Scenic (${rides.filter((r) => r.gradeKey === 'grade-b').length})`,
              },
              {
                id: 'grade-c',
                label: `Tier 3: Endurance (${rides.filter((r) => r.gradeKey === 'grade-c').length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setGradeFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  gradeFilter === tab.id
                    ? 'bg-[#087F5B] text-white'
                    : 'bg-stone-100 text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#68736F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter dossiers by name..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D] focus:bg-white focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>

        {/* Dossiers List */}
        {filteredRides.length === 0 ? (
          <div className="text-center py-10 bg-stone-50 rounded-xl border border-dashed border-[#E2E5E2] space-y-2">
            <Compass className="w-8 h-8 text-[#68736F] mx-auto stroke-[1.5]" />
            <p className="text-sm font-semibold text-[#17201D]">No route dossiers match this filter</p>
            <p className="text-xs text-[#68736F]">
              Click &ldquo;Add Route Dossier&rdquo; above to create a new cycling trail card.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRides.map((ride) => {
              const isExpanded = expandedRideId === ride.id;
              const globalIdx = rides.findIndex((r) => r.id === ride.id);
              const surfaceList = Array.isArray(ride.surfacePcts) ? ride.surfacePcts : [];
              const surfaceSum = surfaceList.reduce(
                (acc, item) => acc + (Number(item?.pct) || 0),
                0
              );

              return (
                <div
                  key={ride.id}
                  className={`border rounded-xl transition-all overflow-hidden ${
                    isExpanded
                      ? 'border-[#087F5B] bg-white shadow-sm'
                      : 'border-[#E2E5E2] bg-stone-50/50 hover:bg-white'
                  }`}
                >
                  {/* Card Summary Header */}
                  <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div
                      onClick={() => setExpandedRideId(isExpanded ? null : ride.id)}
                      className="flex items-center gap-3 cursor-pointer min-w-0 flex-1"
                    >
                      <div className="w-14 h-12 rounded-lg overflow-hidden bg-stone-200 border border-[#E2E5E2] shrink-0">
                        {ride.image ? (
                          <img
                            src={ride.image}
                            alt={ride.alt || ride.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#68736F]">
                            <ImageIcon className="w-4 h-4" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#17201D] truncate">
                            {ride.title || 'Untitled Route'}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              ride.gradeKey === 'grade-c'
                                ? 'bg-amber-100 text-amber-800'
                                : ride.gradeKey === 'grade-b'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {ride.gradeBadge || ride.gradeKey}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#68736F] mt-0.5">
                          <span>{ride.distance}</span>
                          <span>&bull;</span>
                          <span>{ride.elevation}</span>
                          <span>&bull;</span>
                          <span className="truncate">{ride.location}</span>
                        </div>
                      </div>
                    </div>

                    {/* Action Controls */}
                    <div className="flex items-center justify-end gap-1.5 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-[#E2E5E2]">
                      <button
                        type="button"
                        disabled={globalIdx <= 0}
                        onClick={() => handleMoveRide(ride.id, 'up')}
                        title="Move route up"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={globalIdx === -1 || globalIdx >= rides.length - 1}
                        onClick={() => handleMoveRide(ride.id, 'down')}
                        title="Move route down"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateRide(ride)}
                        title="Duplicate route dossier"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-[#087F5B] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRide(ride.id, ride.title)}
                        title="Delete route dossier"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedRideId(isExpanded ? null : ride.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-[#17201D] cursor-pointer"
                      >
                        <span>{isExpanded ? 'Collapse' : 'Edit'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expanded Full Editor */}
                  {isExpanded && (
                    <div className="p-4 sm:p-5 border-t border-[#E2E5E2] bg-stone-50/40 space-y-5">
                      {/* Row 1: Identity & Classification */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className="space-y-1 sm:col-span-2">
                          <label className="text-xs font-semibold text-[#17201D]">Route Title</label>
                          <input
                            type="text"
                            value={ride.title}
                            onChange={(e) =>
                              updateRide(ride.id, (r) => ({ ...r, title: e.target.value }))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Difficulty Tier</label>
                          <select
                            value={ride.gradeKey}
                            onChange={(e) => {
                              const gradeKey = e.target.value as
                                | 'grade-a'
                                | 'grade-b'
                                | 'grade-c';
                              const defaultBadge =
                                gradeKey === 'grade-c'
                                  ? 'Tier 3 - Highland Climbs'
                                  : gradeKey === 'grade-b'
                                  ? 'Tier 2 - Scenic Outings'
                                  : 'Tier 1 - Campus Loops';
                              updateRide(ride.id, (r) => ({
                                ...r,
                                gradeKey,
                                gradeBadge: r.gradeBadge || defaultBadge,
                              }));
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          >
                            <option value="grade-a">Tier 1: Casual &amp; Campus Loops</option>
                            <option value="grade-b">Tier 2: Scenic Intermediate</option>
                            <option value="grade-c">Tier 3: Endurance Highland Climb</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Grade Badge Label</label>
                          <input
                            type="text"
                            value={ride.gradeBadge}
                            onChange={(e) =>
                              updateRide(ride.id, (r) => ({ ...r, gradeBadge: e.target.value }))
                            }
                            placeholder="Tier 1 - Campus Loops"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>
                      </div>

                      {/* Row 2: Telemetry Metrics & Schedule */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Total Distance</label>
                          <input
                            type="text"
                            value={ride.distance}
                            onChange={(e) =>
                              updateRide(ride.id, (r) => ({ ...r, distance: e.target.value }))
                            }
                            placeholder="e.g. 24.0 km"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Elevation Gain</label>
                          <input
                            type="text"
                            value={ride.elevation}
                            onChange={(e) =>
                              updateRide(ride.id, (r) => ({ ...r, elevation: e.target.value }))
                            }
                            placeholder="e.g. +340 m"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Geographic Corridor</label>
                          <input
                            type="text"
                            value={ride.location}
                            onChange={(e) =>
                              updateRide(ride.id, (r) => ({ ...r, location: e.target.value }))
                            }
                            placeholder="e.g. Njoro -> Mau Forest Edge"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Standard Dispatch Schedule</label>
                          <input
                            type="text"
                            value={ride.schedule}
                            onChange={(e) =>
                              updateRide(ride.id, (r) => ({ ...r, schedule: e.target.value }))
                            }
                            placeholder="Saturdays - 07:15 AM"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>
                      </div>

                      {/* Row 3: Route Description */}
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#17201D]">
                          Route Overview &amp; Terrain Narrative
                        </label>
                        <textarea
                          rows={3}
                          value={ride.description}
                          onChange={(e) =>
                            updateRide(ride.id, (r) => ({ ...r, description: e.target.value }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>

                      {/* Row 4: Surface Split Telemetry */}
                      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-semibold text-[#17201D] flex items-center gap-1.5">
                            <Sliders className="w-3.5 h-3.5 text-[#087F5B]" />
                            Surface Composition Breakdown
                          </label>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              surfaceSum === 100
                                ? 'bg-[#EAF7F2] text-[#087F5B]'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            Total: {surfaceSum}% {surfaceSum !== 100 ? '(Recommended: 100%)' : ''}
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#68736F]">
                              Surface Summary Label
                            </label>
                            <input
                              type="text"
                              value={ride.surfaceSummary || ''}
                              onChange={(e) =>
                                updateRide(ride.id, (r) => ({
                                  ...r,
                                  surfaceSummary: e.target.value,
                                }))
                              }
                              placeholder="40% Tarmac / 60% Gravel"
                              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {surfaceList.map((seg, sIdx) => (
                              <div
                                key={`${ride.id}-surf-${sIdx}`}
                                className="p-2.5 rounded-lg bg-stone-50 border border-[#E2E5E2] space-y-1.5"
                              >
                                <input
                                  type="text"
                                  value={seg.label || ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateRide(ride.id, (r) => {
                                      const next = [...(r.surfacePcts || [])];
                                      next[sIdx] = { ...next[sIdx], label: val };
                                      return { ...r, surfacePcts: next };
                                    });
                                  }}
                                  placeholder="Terrain Label (e.g. Gravel)"
                                  className="w-full px-2.5 py-1 rounded bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
                                />
                                <div className="flex items-center gap-2">
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={seg.pct ?? 0}
                                    onChange={(e) => {
                                      const pct = Math.max(
                                        0,
                                        Math.min(100, Number(e.target.value) || 0)
                                      );
                                      updateRide(ride.id, (r) => {
                                        const next = [...(r.surfacePcts || [])];
                                        next[sIdx] = { ...next[sIdx], pct };
                                        return { ...r, surfacePcts: next };
                                      });
                                    }}
                                    className="w-full px-2.5 py-1 rounded bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                                  />
                                  <span className="text-xs font-semibold text-[#68736F]">%</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Row 5: Recommended Kit & Logistics Checkpoints */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Recommended Kit Editor */}
                        <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
                          <label className="text-xs font-semibold text-[#17201D] block">
                            Recommended Bike &amp; Rider Kit ({(ride.kit || []).length})
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {(ride.kit || []).map((kitItem, kIdx) => (
                              <span
                                key={`${ride.id}-kit-${kIdx}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 text-xs font-medium text-[#17201D] border border-[#E2E5E2]"
                              >
                                <span>{kitItem}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRide(ride.id, (r) => ({
                                      ...r,
                                      kit: (r.kit || []).filter((_, idx) => idx !== kIdx),
                                    }))
                                  }
                                  className="text-stone-400 hover:text-rose-600 cursor-pointer"
                                  title="Remove kit item"
                                >
                                  &times;
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={newKitInput[ride.id] || ''}
                              onChange={(e) =>
                                setNewKitInput((prev) => ({ ...prev, [ride.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const val = (newKitInput[ride.id] || '').trim();
                                  if (!val) return;
                                  updateRide(ride.id, (r) => ({
                                    ...r,
                                    kit: [...(r.kit || []), val],
                                  }));
                                  setNewKitInput((prev) => ({ ...prev, [ride.id]: '' }));
                                }
                              }}
                              placeholder="Add gear item (e.g. Hydration Pack)..."
                              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D] outline-none focus:bg-white focus:border-[#087F5B]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = (newKitInput[ride.id] || '').trim();
                                if (!val) return;
                                updateRide(ride.id, (r) => ({
                                  ...r,
                                  kit: [...(r.kit || []), val],
                                }));
                                setNewKitInput((prev) => ({ ...prev, [ride.id]: '' }));
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#075E4A] cursor-pointer shrink-0"
                            >
                              Add
                            </button>
                          </div>
                        </div>

                        {/* Route Checkpoints / Logistics Editor */}
                        <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
                          <label className="text-xs font-semibold text-[#17201D] block">
                            Route Checkpoints &amp; Field Logistics ({(ride.logistics || []).length})
                          </label>
                          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                            {(ride.logistics || []).map((logPoint, lIdx) => (
                              <div
                                key={`${ride.id}-log-${lIdx}`}
                                className="flex items-center gap-2 bg-stone-50 border border-[#E2E5E2] rounded-lg px-2.5 py-1.5"
                              >
                                <input
                                  type="text"
                                  value={logPoint}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateRide(ride.id, (r) => {
                                      const next = [...(r.logistics || [])];
                                      next[lIdx] = val;
                                      return { ...r, logistics: next };
                                    });
                                  }}
                                  className="flex-1 min-w-0 bg-transparent text-xs text-[#17201D] outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRide(ride.id, (r) => ({
                                      ...r,
                                      logistics: (r.logistics || []).filter((_, idx) => idx !== lIdx),
                                    }))
                                  }
                                  className="text-stone-400 hover:text-rose-600 text-xs font-bold px-1 cursor-pointer"
                                  title="Remove checkpoint"
                                >
                                  &times;
                                </button>
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={newLogisticInput[ride.id] || ''}
                              onChange={(e) =>
                                setNewLogisticInput((prev) => ({
                                  ...prev,
                                  [ride.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const val = (newLogisticInput[ride.id] || '').trim();
                                  if (!val) return;
                                  updateRide(ride.id, (r) => ({
                                    ...r,
                                    logistics: [...(r.logistics || []), val],
                                  }));
                                  setNewLogisticInput((prev) => ({ ...prev, [ride.id]: '' }));
                                }
                              }}
                              placeholder="Add checkpoint or safety briefing note..."
                              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D] outline-none focus:bg-white focus:border-[#087F5B]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = (newLogisticInput[ride.id] || '').trim();
                                if (!val) return;
                                updateRide(ride.id, (r) => ({
                                  ...r,
                                  logistics: [...(r.logistics || []), val],
                                }));
                                setNewLogisticInput((prev) => ({ ...prev, [ride.id]: '' }));
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#075E4A] cursor-pointer shrink-0"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Row 6: Route Photograph & Alt Text */}
                      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 space-y-3">
                        <label className="text-xs font-semibold text-[#17201D] block">
                          Route Cover Photograph &amp; Accessibility Alt Text
                        </label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#68736F]">
                              Image URL or Upload
                            </label>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={ride.image}
                                onChange={(e) =>
                                  updateRide(ride.id, (r) => ({ ...r, image: e.target.value }))
                                }
                                placeholder="https://firebasestorage.googleapis.com/..."
                                className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                              />
                              <button
                                type="button"
                                onClick={() => setPickerTarget({ kind: 'ride', id: ride.id })}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                                <span>Gallery</span>
                              </button>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                                {uploadingKey === `ride-img-${ride.id}` ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5" />
                                )}
                                <span>Upload</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (file) {
                                      handleImageFileUpload(file, `ride-img-${ride.id}`, (url) =>
                                        updateRide(ride.id, (r) => ({ ...r, image: url }))
                                      );
                                    }
                                  }}
                                />
                              </label>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#68736F]">
                              Image Alt Text
                            </label>
                            <input
                              type="text"
                              value={ride.alt || ''}
                              onChange={(e) =>
                                updateRide(ride.id, (r) => ({ ...r, alt: e.target.value }))
                              }
                              placeholder="Describe the trail photo for screen readers"
                              className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 5. BOTTOM DISPATCH / CUSTOM GROUP EXPEDITION CTA */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h2 className="text-base font-semibold text-[#17201D]">
            Custom Group Expedition &amp; Dispatch Banner
          </h2>
          <p className="text-xs text-[#68736F]">
            Configures the bottom call-to-action banner on the Rides &amp; Trails page for custom department or student group rides.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-[#17201D]">Dispatch Banner Heading</label>
            <input
              type="text"
              value={ridesData.dispatchHeading || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, dispatchHeading: e.target.value }))
              }
              placeholder="Ready to Join the Next Peloton or Request a Custom Group Expedition?"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-[#17201D]">
              Dispatch Supporting Description
            </label>
            <textarea
              rows={2}
              value={ridesData.dispatchDescription || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, dispatchDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Primary Action Button Text</label>
            <input
              type="text"
              value={ridesData.dispatchCtaText || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, dispatchCtaText: e.target.value }))
              }
              placeholder="Book a Cruiser Bike"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Primary Action Button URL</label>
            <input
              type="text"
              value={ridesData.dispatchCtaLink || ''}
              onChange={(e) =>
                setRidesData((prev) => ({ ...prev, dispatchCtaLink: e.target.value }))
              }
              placeholder="/portal/egerton"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>
      </div>

      <GalleryPickerModal
        isOpen={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        galleryItems={galleryItems}
        orgId={orgId}
        requireHeroEligible={pickerTarget?.kind === 'heroBg'}
        selectedUrl={
          pickerTarget?.kind === 'heroBg'
            ? ridesData.heroBackgroundImage
            : pickerTarget?.kind === 'ride'
              ? rides.find((r) => r.id === pickerTarget.id)?.image
              : ''
        }
        onSelect={(picked) => {
          if (!pickerTarget) return;
          if (pickerTarget.kind === 'heroBg') {
            setRidesData((prev) => ({
              ...prev,
              heroBackgroundImage: picked.imageUrl,
              heroFocalPoint: prev.heroFocalPoint || picked.focalPoint || 'center center',
            }));
          } else if (pickerTarget.kind === 'ride') {
            updateRide(pickerTarget.id, (r) => ({
              ...r,
              image: picked.imageUrl,
              alt: r.alt || picked.altText || picked.title || r.title,
            }));
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
}
