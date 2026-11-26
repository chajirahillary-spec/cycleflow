'use client';

import React, { useState } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Upload,
  RefreshCw,
  Copy,
  Sparkles,
  Image as ImageIcon,
  Search,
  Award,
  Repeat,
} from 'lucide-react';
import {
  EgertonEventsPageContent,
  EventItem,
  GalleryMediaItem,
  HeroContrastMode,
  WeeklyCadenceItem,
} from '@/lib/cms/types';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';

interface EventsPageCmsEditorProps {
  eventsData: EgertonEventsPageContent;
  setEventsData: React.Dispatch<React.SetStateAction<EgertonEventsPageContent>>;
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

type EventsPickerTarget =
  | { kind: 'heroBg' }
  | { kind: 'marqueeImg' }
  | { kind: 'event'; id: string }
  | null;

export default function EventsPageCmsEditor({
  eventsData,
  setEventsData,
  handleImageFileUpload,
  uploadingKey,
  uploadProgress,
  galleryItems,
  orgId,
}: EventsPageCmsEditorProps) {
  const [expandedEventId, setExpandedEventId] = useState<string | null>(
    eventsData.events?.[0]?.id || null
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [newMarqueeActivity, setNewMarqueeActivity] = useState('');
  const [pickerTarget, setPickerTarget] = useState<EventsPickerTarget>(null);

  const events = eventsData.events || [];
  const weeklyCadence = eventsData.weeklyCadence || [];
  const marqueeActivities = eventsData.marqueeActivities || [];

  const filteredEvents = events.filter((ev) => {
    const matchesCat = categoryFilter === 'All' || ev.category === categoryFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      ev.title.toLowerCase().includes(q) ||
      ev.description.toLowerCase().includes(q) ||
      ev.date.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  const updateEvent = (id: string, updater: (ev: EventItem) => EventItem) => {
    setEventsData((prev) => ({
      ...prev,
      events: (prev.events || []).map((ev) => (ev.id === id ? updater(ev) : ev)),
    }));
  };

  const handleAddEvent = () => {
    const newId = `evt-${Date.now().toString().slice(-5)}`;
    const newEv: EventItem = {
      id: newId,
      title: 'New Campus Cycling Gathering',
      category:
        categoryFilter === 'All'
          ? 'Group Rides'
          : (categoryFilter as EventItem['category']),
      date: 'Upcoming Saturday',
      time: '07:00 AM - 11:30 AM',
      distance: '22 km',
      elevation: '+280 m',
      difficulty: 'Intermediate',
      pace: '18 km/h Social Pace',
      description:
        'Provide a clear overview of the ride or workshop, who should attend, and what riders will experience.',
      image: '',
      logistics: 'Assemble at Kilimo Hall Archway 15 minutes prior to departure.',
      spotsLeft: 20,
    };

    setEventsData((prev) => ({
      ...prev,
      events: [newEv, ...(prev.events || [])],
    }));
    setExpandedEventId(newId);
  };

  const handleDuplicateEvent = (ev: EventItem) => {
    const copyId = `${ev.id}-copy-${Date.now().toString().slice(-4)}`;
    const copy: EventItem = {
      ...ev,
      id: copyId,
      title: `${ev.title} (Copy)`,
    };
    setEventsData((prev) => {
      const idx = (prev.events || []).findIndex((item) => item.id === ev.id);
      const next = [...(prev.events || [])];
      next.splice(idx + 1, 0, copy);
      return { ...prev, events: next };
    });
    setExpandedEventId(copyId);
  };

  const handleDeleteEvent = (id: string, title: string) => {
    if (!window.confirm(`Delete event "${title}"? Save changes to publish this update.`)) {
      return;
    }
    setEventsData((prev) => ({
      ...prev,
      events: (prev.events || []).filter((ev) => ev.id !== id),
    }));
    if (expandedEventId === id) {
      setExpandedEventId(null);
    }
  };

  const handleMoveEvent = (id: string, direction: 'up' | 'down') => {
    setEventsData((prev) => {
      const list = [...(prev.events || [])];
      const idx = list.findIndex((ev) => ev.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= list.length) return prev;
      const temp = list[idx];
      list[idx] = list[targetIdx];
      list[targetIdx] = temp;
      return { ...prev, events: list };
    });
  };

  const handleAddCadence = () => {
    const newItem: WeeklyCadenceItem = {
      id: `cadence-${Date.now().toString().slice(-4)}`,
      day: 'Saturday',
      title: 'Weekend Highland Peloton',
      time: '07:00 AM - 11:00 AM',
      location: 'Kilimo Hall Archway',
      pace: 'Grouped by Tier',
      description: 'Guided group expedition into the scenic hills and forestry trails around Njoro.',
      icon: 'compass',
    };
    setEventsData((prev) => ({
      ...prev,
      weeklyCadence: [...(prev.weeklyCadence || []), newItem],
    }));
  };

  const updateCadence = (index: number, updater: (item: WeeklyCadenceItem) => WeeklyCadenceItem) => {
    setEventsData((prev) => ({
      ...prev,
      weeklyCadence: (prev.weeklyCadence || []).map((item, i) =>
        i === index ? updater(item) : item
      ),
    }));
  };

  const removeCadence = (index: number) => {
    setEventsData((prev) => ({
      ...prev,
      weeklyCadence: (prev.weeklyCadence || []).filter((_, i) => i !== index),
    }));
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* 1. HERO & NEXT DISPATCH QUICK-STATS STAMP */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#087F5B]" />
              Activities &amp; Events Hero &amp; Dispatch Stamp
            </h2>
            <p className="text-xs text-[#68736F]">
              Configure the top introduction banner, background image, and live Next Dispatch status stamp on /egerton/events.
            </p>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] self-start sm:self-center">
            Public Route: /egerton/events
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Hero Eyebrow Badge</label>
            <input
              type="text"
              value={eventsData.heroBadge || ''}
              onChange={(e) => setEventsData((prev) => ({ ...prev, heroBadge: e.target.value }))}
              placeholder="Live Campus Calendar - 2026 Season"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Hero Main Headline</label>
            <input
              type="text"
              value={eventsData.heroHeadline || ''}
              onChange={(e) => setEventsData((prev) => ({ ...prev, heroHeadline: e.target.value }))}
              placeholder="Ride Together. Build Community. Leave A Trail."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-[#17201D]">Hero Supporting Description</label>
            <textarea
              rows={3}
              value={eventsData.heroDescription || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, heroDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          {/* Quick-Stats Stamp Fields */}
          <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-[#E2E5E2]">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201D]">
                Next Dispatch Status / Time
              </label>
              <input
                type="text"
                value={eventsData.nextRideStatus || ''}
                onChange={(e) =>
                  setEventsData((prev) => ({ ...prev, nextRideStatus: e.target.value }))
                }
                placeholder="Saturday 07:15 AM"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201D]">
                Next Dispatch Assembly Location
              </label>
              <input
                type="text"
                value={eventsData.nextRideDate || ''}
                onChange={(e) =>
                  setEventsData((prev) => ({ ...prev, nextRideDate: e.target.value }))
                }
                placeholder="Kilimo Hall Archway"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201D]">
                Confirmed Riders Counter Label
              </label>
              <input
                type="text"
                value={eventsData.registeredCount || ''}
                onChange={(e) =>
                  setEventsData((prev) => ({ ...prev, registeredCount: e.target.value }))
                }
                placeholder="42 Riders Confirmed"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
              />
            </div>
          </div>

          {/* Hero Background Image */}
          <div className="space-y-2 md:col-span-2 pt-2 border-t border-[#E2E5E2]">
            <label className="text-xs font-semibold text-[#17201D]">Hero Background Photograph</label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {eventsData.heroBackgroundImage && (
                <div className="w-full sm:w-28 h-20 rounded-xl overflow-hidden border border-[#E2E5E2] bg-stone-100 shrink-0">
                  <img
                    src={eventsData.heroBackgroundImage}
                    alt="Events Hero Preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-2">
                <input
                  type="text"
                  value={eventsData.heroBackgroundImage || ''}
                  onChange={(e) =>
                    setEventsData((prev) => ({ ...prev, heroBackgroundImage: e.target.value }))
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
                    {uploadingKey === 'events-hero-bg' ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Uploading ({uploadProgress['events-hero-bg'] || 0}%)</span>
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
                          handleImageFileUpload(file, 'events-hero-bg', (url) =>
                            setEventsData((prev) => ({ ...prev, heroBackgroundImage: url }))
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
                      value={eventsData.heroFocalPoint || 'center center'}
                      onChange={(e) =>
                        setEventsData((prev) => ({ ...prev, heroFocalPoint: e.target.value }))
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
                      value={eventsData.heroContrastMode || 'auto'}
                      onChange={(e) =>
                        setEventsData((prev) => ({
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

      {/* 2. FLAGSHIP MARQUEE FESTIVAL SPOTLIGHT */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#F47A20]" />
            Flagship Annual Festival / Marquee Event Spotlight
          </h2>
          <p className="text-xs text-[#68736F]">
            Configures the large featured festival showcase card immediately below the Activities &amp; Events hero.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Marquee Eyebrow Badge</label>
            <input
              type="text"
              value={eventsData.marqueeBadge || ''}
              onChange={(e) => setEventsData((prev) => ({ ...prev, marqueeBadge: e.target.value }))}
              placeholder="Flagship Annual Festival - Free Student Entry"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-xs font-semibold text-[#17201D]">Marquee Festival Title</label>
            <input
              type="text"
              value={eventsData.marqueeTitle || ''}
              onChange={(e) => setEventsData((prev) => ({ ...prev, marqueeTitle: e.target.value }))}
              placeholder="The Great Rift Valley Campus Cyclo-Festival 2026"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Festival Date &amp; Time</label>
            <input
              type="text"
              value={eventsData.marqueeDate || ''}
              onChange={(e) => setEventsData((prev) => ({ ...prev, marqueeDate: e.target.value }))}
              placeholder="Saturday, November 14, 2026 - 06:30 AM"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Festival Assembly Venue</label>
            <input
              type="text"
              value={eventsData.marqueeLocation || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, marqueeLocation: e.target.value }))
              }
              placeholder="Egerton Main Graduation Square -> Mau Summit"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201D]">Distance</label>
              <input
                type="text"
                value={eventsData.marqueeDistance || ''}
                onChange={(e) =>
                  setEventsData((prev) => ({ ...prev, marqueeDistance: e.target.value }))
                }
                placeholder="15km / 45km"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#17201D]">Elevation</label>
              <input
                type="text"
                value={eventsData.marqueeElevation || ''}
                onChange={(e) =>
                  setEventsData((prev) => ({ ...prev, marqueeElevation: e.target.value }))
                }
                placeholder="+620m Max"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
            <label className="text-xs font-semibold text-[#17201D]">
              Festival Description &amp; Overview
            </label>
            <textarea
              rows={3}
              value={eventsData.marqueeDescription || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, marqueeDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          {/* Marquee Activities List */}
          <div className="sm:col-span-2 lg:col-span-3 bg-stone-50/70 border border-[#E2E5E2] rounded-xl p-4 space-y-3">
            <label className="text-xs font-semibold text-[#17201D] block">
              Festival Highlights &amp; Included Activities ({marqueeActivities.length})
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {marqueeActivities.map((act, idx) => (
                <div
                  key={`marquee-act-${idx}`}
                  className="flex items-center gap-2 bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5"
                >
                  <input
                    type="text"
                    value={act}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEventsData((prev) => {
                        const next = [...(prev.marqueeActivities || [])];
                        next[idx] = val;
                        return { ...prev, marqueeActivities: next };
                      });
                    }}
                    className="flex-1 min-w-0 bg-transparent text-xs text-[#17201D] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEventsData((prev) => ({
                        ...prev,
                        marqueeActivities: (prev.marqueeActivities || []).filter(
                          (_, i) => i !== idx
                        ),
                      }))
                    }
                    className="text-stone-400 hover:text-rose-600 text-xs font-bold px-1 cursor-pointer"
                    title="Remove activity highlight"
                  >
                    &times;
                  </button>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newMarqueeActivity}
                onChange={(e) => setNewMarqueeActivity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const val = newMarqueeActivity.trim();
                    if (!val) return;
                    setEventsData((prev) => ({
                      ...prev,
                      marqueeActivities: [...(prev.marqueeActivities || []), val],
                    }));
                    setNewMarqueeActivity('');
                  }
                }}
                placeholder="Add a festival highlight (e.g. 500 Indigenous Tree Seedlings Planted)..."
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              />
              <button
                type="button"
                onClick={() => {
                  const val = newMarqueeActivity.trim();
                  if (!val) return;
                  setEventsData((prev) => ({
                    ...prev,
                    marqueeActivities: [...(prev.marqueeActivities || []), val],
                  }));
                  setNewMarqueeActivity('');
                }}
                className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#075E4A] cursor-pointer shrink-0"
              >
                Add Highlight
              </button>
            </div>
          </div>

          {/* Marquee Image */}
          <div className="sm:col-span-2 lg:col-span-3 space-y-2 pt-1">
            <label className="text-xs font-semibold text-[#17201D]">
              Marquee Festival Banner Photograph
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {eventsData.marqueeImage && (
                <div className="w-full sm:w-28 h-20 rounded-xl overflow-hidden border border-[#E2E5E2] bg-stone-100 shrink-0">
                  <img
                    src={eventsData.marqueeImage}
                    alt="Marquee Festival Preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-2">
                <input
                  type="text"
                  value={eventsData.marqueeImage || ''}
                  onChange={(e) =>
                    setEventsData((prev) => ({ ...prev, marqueeImage: e.target.value }))
                  }
                  placeholder="https://firebasestorage.googleapis.com/..."
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D] focus:border-[#087F5B] outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerTarget({ kind: 'marqueeImg' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Choose from Gallery</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer transition-colors">
                    {uploadingKey === 'events-marquee-img' ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Uploading ({uploadProgress['events-marquee-img'] || 0}%)</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Festival Poster</span>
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
                          handleImageFileUpload(file, 'events-marquee-img', (url) =>
                            setEventsData((prev) => ({ ...prev, marqueeImage: url }))
                          );
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. UPCOMING EVENTS & RIDES CALENDAR CRUD */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#087F5B]" />
              Upcoming Events &amp; Gatherings Calendar ({events.length})
            </h2>
            <p className="text-xs text-[#68736F]">
              Manage individual scheduled expeditions, mechanical clinics, conservation rides, and social bonfire nights.
            </p>
          </div>

          <button
            type="button"
            onClick={handleAddEvent}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold transition-all cursor-pointer shadow-xs shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Scheduled Event</span>
          </button>
        </div>

        {/* Section Heading & Description */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-2 border-b border-[#E2E5E2]">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#17201D]">Calendar Section Heading</label>
            <input
              type="text"
              value={eventsData.eventsListHeading || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, eventsListHeading: e.target.value }))
              }
              placeholder="Upcoming Rides, Clinics & Gatherings"
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#17201D]">
              Calendar Section Subtitle
            </label>
            <input
              type="text"
              value={eventsData.eventsListDescription || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, eventsListDescription: e.target.value }))
              }
              placeholder="Filter by activity type and reserve your slot..."
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 min-w-0">
            {['All', 'Group Rides', 'Workshops', 'Social & Outreach', 'Special Event'].map((cat) => {
              const count =
                cat === 'All'
                  ? events.length
                  : events.filter((e) => e.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-[#087F5B] text-white'
                      : 'bg-stone-100 text-[#68736F] hover:text-[#17201D]'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#68736F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search scheduled events..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D] focus:bg-white focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>

        {/* Event Cards List */}
        {filteredEvents.length === 0 ? (
          <div className="text-center py-10 bg-stone-50 rounded-xl border border-dashed border-[#E2E5E2] space-y-2">
            <Calendar className="w-8 h-8 text-[#68736F] mx-auto stroke-[1.5]" />
            <p className="text-sm font-semibold text-[#17201D]">No scheduled events in this view</p>
            <p className="text-xs text-[#68736F]">
              Click &ldquo;Add Scheduled Event&rdquo; above to publish a new activity to the calendar.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredEvents.map((ev) => {
              const isExpanded = expandedEventId === ev.id;
              const globalIdx = events.findIndex((item) => item.id === ev.id);

              return (
                <div
                  key={ev.id}
                  className={`border rounded-xl transition-all overflow-hidden ${
                    isExpanded
                      ? 'border-[#087F5B] bg-white shadow-sm'
                      : 'border-[#E2E5E2] bg-stone-50/50 hover:bg-white'
                  }`}
                >
                  {/* Summary Header */}
                  <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div
                      onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
                      className="flex items-center gap-3 cursor-pointer min-w-0 flex-1"
                    >
                      <div className="w-14 h-12 rounded-lg overflow-hidden bg-stone-200 border border-[#E2E5E2] shrink-0">
                        {ev.image ? (
                          <img
                            src={ev.image}
                            alt={ev.title}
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
                            {ev.title || 'Untitled Event'}
                          </span>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B]">
                            {ev.category}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            {ev.spotsLeft} Spots Left
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#68736F] mt-0.5">
                          <span>{ev.date}</span>
                          <span>&bull;</span>
                          <span>{ev.time}</span>
                          <span>&bull;</span>
                          <span>{ev.distance}</span>
                        </div>
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center justify-end gap-1.5 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-[#E2E5E2]">
                      <button
                        type="button"
                        disabled={globalIdx <= 0}
                        onClick={() => handleMoveEvent(ev.id, 'up')}
                        title="Move event up"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={globalIdx === -1 || globalIdx >= events.length - 1}
                        onClick={() => handleMoveEvent(ev.id, 'down')}
                        title="Move event down"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateEvent(ev)}
                        title="Duplicate event"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-[#087F5B] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteEvent(ev.id, ev.title)}
                        title="Delete event"
                        className="p-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[#68736F] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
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

                  {/* Expanded Form */}
                  {isExpanded && (
                    <div className="p-4 sm:p-5 border-t border-[#E2E5E2] bg-stone-50/40 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className="space-y-1 sm:col-span-2">
                          <label className="text-xs font-semibold text-[#17201D]">Event Title</label>
                          <input
                            type="text"
                            value={ev.title}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({ ...item, title: e.target.value }))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Category</label>
                          <select
                            value={ev.category}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({
                                ...item,
                                category: e.target.value as EventItem['category'],
                              }))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          >
                            <option value="Group Rides">Group Rides</option>
                            <option value="Workshops">Workshops</option>
                            <option value="Social & Outreach">Social &amp; Outreach</option>
                            <option value="Special Event">Special Event</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Spots Remaining
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={ev.spotsLeft}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({
                                ...item,
                                spotsLeft: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Event Date</label>
                          <input
                            type="text"
                            value={ev.date}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({ ...item, date: e.target.value }))
                            }
                            placeholder="Saturday, Oct 24, 2026"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">Time Window</label>
                          <input
                            type="text"
                            value={ev.time}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({ ...item, time: e.target.value }))
                            }
                            placeholder="07:00 AM - 11:30 AM"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Difficulty Level
                          </label>
                          <input
                            type="text"
                            value={ev.difficulty}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({
                                ...item,
                                difficulty: e.target.value,
                              }))
                            }
                            placeholder="Intermediate / Beginner Friendly"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Distance / Format
                          </label>
                          <input
                            type="text"
                            value={ev.distance}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({ ...item, distance: e.target.value }))
                            }
                            placeholder="28 km Roundtrip or Stationary Workshop"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Elevation / Venue Tag
                          </label>
                          <input
                            type="text"
                            value={ev.elevation}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({ ...item, elevation: e.target.value }))
                            }
                            placeholder="+340 m or Cruiser Hub Bay"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Riding Pace / Format
                          </label>
                          <input
                            type="text"
                            value={ev.pace}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({ ...item, pace: e.target.value }))
                            }
                            placeholder="18 km/h No-Drop Social"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#17201D]">
                          Event Description
                        </label>
                        <textarea
                          rows={3}
                          value={ev.description}
                          onChange={(e) =>
                            updateEvent(ev.id, (item) => ({
                              ...item,
                              description: e.target.value,
                            }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Assembly &amp; Logistics Note
                          </label>
                          <input
                            type="text"
                            value={ev.logistics}
                            onChange={(e) =>
                              updateEvent(ev.id, (item) => ({
                                ...item,
                                logistics: e.target.value,
                              }))
                            }
                            placeholder="Meet at Main Gate A Archway at 06:45 AM..."
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-xs text-[#17201D] focus:border-[#087F5B] outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#17201D]">
                            Event Cover Image URL or Upload
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={ev.image}
                              onChange={(e) =>
                                updateEvent(ev.id, (item) => ({ ...item, image: e.target.value }))
                              }
                              placeholder="https://firebasestorage.googleapis.com/..."
                              className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D] focus:border-[#087F5B] outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setPickerTarget({ kind: 'event', id: ev.id })}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              <span>Gallery</span>
                            </button>
                            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                              {uploadingKey === `event-img-${ev.id}` ? (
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
                                    handleImageFileUpload(file, `event-img-${ev.id}`, (url) =>
                                      updateEvent(ev.id, (item) => ({ ...item, image: url }))
                                    );
                                  }
                                }}
                              />
                            </label>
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

      {/* 4. WEEKLY CLUB CADENCE SCHEDULE */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
              <Repeat className="w-4 h-4 text-[#087F5B]" />
              Weekly Club Cadence &amp; Recurring Sessions ({weeklyCadence.length})
            </h2>
            <p className="text-xs text-[#68736F]">
              Configure the standing weekly club rhythm (e.g. Wednesday Sunrise Spin, Friday Mechanics Clinic, Sunday Long Ride).
            </p>
          </div>

          <button
            type="button"
            onClick={handleAddCadence}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold transition-all cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Weekly Session</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#17201D]">Weekly Cadence Heading</label>
            <input
              type="text"
              value={eventsData.weeklyCadenceHeading || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, weeklyCadenceHeading: e.target.value }))
              }
              placeholder="Every Week On The Njoro Campus."
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#17201D]">
              Weekly Cadence Description
            </label>
            <input
              type="text"
              value={eventsData.weeklyCadenceDescription || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, weeklyCadenceDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {weeklyCadence.map((item, idx) => (
            <div
              key={`cadence-${idx}`}
              className="border border-[#E2E5E2] rounded-xl p-4 bg-stone-50/50 space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#087F5B]">
                    Session #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeCadence(idx)}
                    className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                    title="Remove weekly session"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#68736F]">Day Label</label>
                    <input
                      type="text"
                      value={item.day}
                      onChange={(e) =>
                        updateCadence(idx, (c) => ({ ...c, day: e.target.value }))
                      }
                      placeholder="Every Wednesday"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#68736F]">Icon Style</label>
                    <select
                      value={item.icon}
                      onChange={(e) =>
                        updateCadence(idx, (c) => ({
                          ...c,
                          icon: e.target.value as WeeklyCadenceItem['icon'],
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                    >
                      <option value="sunrise">Sunrise Spin</option>
                      <option value="wrench">Workshop / Wrench</option>
                      <option value="compass">Expedition Compass</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[#68736F]">Session Title</label>
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) =>
                      updateCadence(idx, (c) => ({ ...c, title: e.target.value }))
                    }
                    placeholder="Mid-Week Sunrise Spin"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#68736F]">Time</label>
                    <input
                      type="text"
                      value={item.time}
                      onChange={(e) =>
                        updateCadence(idx, (c) => ({ ...c, time: e.target.value }))
                      }
                      placeholder="06:15 AM - 07:30 AM"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#68736F]">Pace / Format</label>
                    <input
                      type="text"
                      value={item.pace}
                      onChange={(e) =>
                        updateCadence(idx, (c) => ({ ...c, pace: e.target.value }))
                      }
                      placeholder="Social Fitness"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[#68736F]">Meeting Point</label>
                  <input
                    type="text"
                    value={item.location}
                    onChange={(e) =>
                      updateCadence(idx, (c) => ({ ...c, location: e.target.value }))
                    }
                    placeholder="Gate A Archway"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[#68736F]">Description</label>
                  <textarea
                    rows={2}
                    value={item.description}
                    onChange={(e) =>
                      updateCadence(idx, (c) => ({ ...c, description: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 5. IMPACT METRICS & COMMUNITY PITCH CTA */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h2 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#087F5B]" />
            Community Impact Metrics &amp; &ldquo;Pitch A Ride&rdquo; Call-to-Action
          </h2>
          <p className="text-xs text-[#68736F]">
            Controls the conservation/training impact metrics and the student route proposal banner at the bottom of /egerton/events.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">
              Impact Highlights Heading
            </label>
            <input
              type="text"
              value={eventsData.highlightsHeading || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, highlightsHeading: e.target.value }))
              }
              placeholder="Recent Expeditions & Community Impact"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">
              Trees Planted Metric Value
            </label>
            <input
              type="text"
              value={eventsData.treesPlantedMetric || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, treesPlantedMetric: e.target.value }))
              }
              placeholder="1,450+"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">
              New Riders Trained Metric Value
            </label>
            <input
              type="text"
              value={eventsData.ladiesClinicMetric || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, ladiesClinicMetric: e.target.value }))
              }
              placeholder="210+"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#E2E5E2]">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">Pitch A Ride Heading</label>
            <input
              type="text"
              value={eventsData.pitchRideHeading || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, pitchRideHeading: e.target.value }))
              }
              placeholder="Want to Co-Host a Department Ride or Propose a New Trail?"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#17201D]">
              Pitch A Ride Button Label
            </label>
            <input
              type="text"
              value={eventsData.pitchRideButtonText || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, pitchRideButtonText: e.target.value }))
              }
              placeholder="Pitch an Event to Dispatch"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-[#17201D]">
              Pitch A Ride Supporting Description
            </label>
            <textarea
              rows={2}
              value={eventsData.pitchRideDescription || ''}
              onChange={(e) =>
                setEventsData((prev) => ({ ...prev, pitchRideDescription: e.target.value }))
              }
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
            ? eventsData.heroBackgroundImage
            : pickerTarget?.kind === 'marqueeImg'
              ? eventsData.marqueeImage
              : pickerTarget?.kind === 'event'
                ? events.find((ev) => ev.id === pickerTarget.id)?.image
                : ''
        }
        onSelect={(picked) => {
          if (!pickerTarget) return;
          if (pickerTarget.kind === 'heroBg') {
            setEventsData((prev) => ({
              ...prev,
              heroBackgroundImage: picked.imageUrl,
              heroFocalPoint: prev.heroFocalPoint || picked.focalPoint || 'center center',
            }));
          } else if (pickerTarget.kind === 'marqueeImg') {
            setEventsData((prev) => ({ ...prev, marqueeImage: picked.imageUrl }));
          } else if (pickerTarget.kind === 'event') {
            updateEvent(pickerTarget.id, (item) => ({ ...item, image: picked.imageUrl }));
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
}
