'use client';

import React, { useState, useEffect } from 'react';
import { CollectionKind, useEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';
import { reorderListItem } from '@/lib/cms/cmsUtils';
import {
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  FileText,
  Upload,
  Image as GalleryPhotoIcon,
  ListPlus,
  ChevronRight,
} from 'lucide-react';

function createDefaultItem(kind: CollectionKind): any {
  const id = `${kind}_${Date.now()}`;
  switch (kind) {
    case 'heroSlides':
      return {
        id,
        image: '',
        alt: 'Egerton Campus Cruisers highlight',
        title: 'New Hero Slide',
        subtitle: 'Add a short subtitle',
        focalPoint: 'center center',
        contrastMode: 'auto',
      };
    case 'routesItems':
      return {
        id,
        title: 'New Trail Route',
        gradeBadge: 'Grade B • Intermediate',
        distance: '24 KM',
        elevation: '+320m Climb',
        surface: '70% Gravel / 30% Tarmac',
        image: '',
        description: 'Scenic cycling route across Rift Valley roads.',
      };
    case 'ethosPillars':
    case 'pillars':
      return {
        id,
        icon: 'pedal_bike',
        title: 'New Club Pillar',
        description: 'Describe how this pillar strengthens the riding community.',
      };
    case 'galleryItems':
      return {
        id,
        title: 'New Trail Photo',
        caption: 'Add photo caption...',
        category: 'Expeditions',
        imageUrl: '',
        altText: 'CycleFlow trail photo',
        photographer: '',
        location: 'Njoro Highlands',
        aspectRatio: 'landscape',
        featured: false,
        isPublished: true,
        createdAt: new Date().toISOString(),
      };
    case 'teamMembers':
      return {
        id,
        name: 'Student Leader',
        role: 'Trail Marshal',
        course: 'B.Sc. Engineering',
        desc: 'Supporting weekend group logistics and bike checks.',
        focus: 'Safety & Pacing',
        image: '',
        badgeColor: 'bg-[#174D3A]',
        visible: true,
      };
    case 'safetyPoints':
      return 'Mandatory helmet use and pre-ride M-Check before rollout.';
    case 'marqueeActivities':
      return 'Guided Trail Ride';
    case 'categories':
      return 'New Category';
    case 'rides':
      return {
        id,
        gradeKey: 'grade-b',
        gradeBadge: 'Grade B • Intermediate',
        gradeBadgeBg: 'bg-[#F47A20]',
        gradeBadgeText: 'text-white',
        distance: '30 KM',
        elevation: '+350m Climb',
        location: 'Njoro Escarpment',
        title: 'New Ride Dossier',
        description: 'Describe the terrain, pace, and highlights of this trail.',
        surfaceSummary: '60% Gravel / 40% Tarmac',
        surfacePcts: [
          { label: 'Gravel', pct: 60, colorClass: 'bg-[#F47A20]' },
          { label: 'Tarmac', pct: 40, colorClass: 'bg-[#174D3A]' },
        ],
        kit: ['Helmet', 'Water Bottle', 'Spare Tube'],
        schedule: 'Saturdays 06:30 AM',
        image: '',
        alt: 'New Ride Route',
        logistics: ['Lead marshal & sweep support', 'Hydration stop included'],
        visible: true,
      };
    case 'events':
      return {
        id,
        title: 'New Club Event',
        category: 'Group Rides',
        date: 'Saturday, Dec 5, 2026',
        time: '06:30 - 10:30 EAT',
        distance: '25 KM',
        elevation: '+280m',
        difficulty: 'Intermediate',
        pace: '18-22 km/h',
        description: 'Join fellow student cyclists for an organized group ride.',
        image: '',
        logistics: 'Meet at Gate A Archways • Helmets mandatory',
        spotsLeft: 30,
        visible: true,
      };
    case 'weeklyCadence':
      return {
        id,
        day: 'Wednesday',
        title: 'Midweek Social Spin',
        time: '16:30 - 18:00 PM',
        location: 'Kilimo Hall Veranda',
        pace: '16-18 km/h Conversational',
        description: 'Relaxed sunset loop around campus pathways.',
        icon: 'directions_bike',
      };
    case 'navLinks':
      return {
        id,
        label: 'New Link',
        href: '/egerton',
        badge: '',
        isVisible: true,
        target: '_self',
        children: [],
      };
    case 'footerColumns':
      return {
        title: 'New Column',
        links: [{ label: 'Home', href: '/egerton' }],
      };
    case 'bottomLinks':
      return {
        label: 'Policy Link',
        href: '/egerton/about',
        target: '_self',
      };
    case 'socialLinks':
      return {
        id,
        platform: 'instagram',
        label: 'Instagram',
        href: 'https://instagram.com',
        isVisible: true,
      };
    case 'platformCards':
      return {
        id,
        category: 'Feature',
        title: 'New Feature Card',
        description: 'Explain this capability for fleet operators.',
        bullets: [],
      };
    case 'platformTiers':
      return {
        id,
        name: 'Custom Plan',
        price: '$49',
        period: '/month',
        description: 'Flexible fleet management package.',
        badge: '',
        features: ['Online bookings', 'Counter POS'],
        ctaText: 'Start Free Trial',
        ctaHref: '/signup',
        highlighted: false,
      };
    case 'platformFaqs':
      return {
        id,
        question: 'New frequently asked question?',
        answer: 'Provide a clear, accurate answer here.',
      };
    default:
      return {};
  }
}

export function CmsCollectionModal() {
  const {
    organisationId,
    activeModal,
    closeModal,
    patchFieldsDirectly,
    patchFieldsAsDraft,
    uploadImageFile,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const [items, setItems] = useState<any[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [galleryOpen, setGalleryOpen] = useState<boolean>(false);
  const [galleryImageKey, setGalleryImageKey] = useState<string>('image');
  const [uploading, setUploading] = useState<boolean>(false);

  useEffect(() => {
    if (activeModal && activeModal.type === 'collection') {
      const cloned = JSON.parse(JSON.stringify(activeModal.items || []));
      setItems(cloned);
      setSelectedIdx(
        typeof activeModal.initialIndex === 'number' &&
          activeModal.initialIndex >= 0 &&
          activeModal.initialIndex < cloned.length
          ? activeModal.initialIndex
          : 0
      );
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'collection') return null;

  const { kind, path, pageKey, label } = activeModal;
  const isStringList =
    kind === 'safetyPoints' || kind === 'marqueeActivities' || kind === 'categories';
  const currentItem = items[selectedIdx];

  const updateCurrent = (updater: (prev: any) => any) => {
    setItems((prev) => prev.map((it, i) => (i === selectedIdx ? updater(it) : it)));
  };

  const handleAdd = () => {
    const newItem = createDefaultItem(kind);
    const next = [...items, newItem];
    setItems(next);
    setSelectedIdx(next.length - 1);
  };

  const handleDelete = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    setItems(next);
    if (selectedIdx >= next.length) {
      setSelectedIdx(Math.max(0, next.length - 1));
    }
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    setItems(reorderListItem(items, idx, target));
    if (selectedIdx === idx) setSelectedIdx(target);
    else if (selectedIdx === target) setSelectedIdx(idx);
  };

  const handleUploadImage = async (field: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const url = await uploadImageFile(file, kind);
      updateCurrent((prev) => ({ ...prev, [field]: url }));
    } finally {
      setUploading(false);
    }
  };

  const itemSummary = (item: any, idx: number): string => {
    if (typeof item === 'string') return item || `Item ${idx + 1}`;
    return (
      item?.title ||
      item?.name ||
      item?.label ||
      item?.day ||
      item?.question ||
      item?.platform ||
      `Item #${idx + 1}`
    );
  };

  const handleSaveLive = async () => {
    await patchFieldsDirectly(pageKey, { [path]: items });
  };

  const handleSaveDraft = async () => {
    await patchFieldsAsDraft(pageKey, { [path]: items });
  };

  const renderImageControl = (field: 'image' | 'imageUrl' | 'coverImage' = 'image') => {
    const currentUrl = currentItem?.[field] || '';
    return (
      <div className="p-3 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#68736F] uppercase">Card / Slide Image</span>
          {currentUrl && (
            <button
              type="button"
              onClick={() => updateCurrent((p) => ({ ...p, [field]: '' }))}
              className="text-[11px] text-rose-600 hover:underline cursor-pointer"
            >
              Remove Image
            </button>
          )}
        </div>
        {currentUrl && (
          <img
            src={currentUrl}
            alt="Preview"
            className="w-full h-32 object-cover rounded-lg border border-stone-200"
          />
        )}
        <div className="flex flex-wrap gap-2">
          <label className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Uploading...' : 'Upload'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => handleUploadImage(field, e)}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setGalleryImageKey(field);
              setGalleryOpen(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 text-[#087F5B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <GalleryPhotoIcon className="w-3.5 h-3.5" />
            <span>Gallery</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
      <div className="relative w-full max-w-4xl bg-white border border-[#E2E5E2] rounded-2xl shadow-2xl p-6 text-[#17201D] flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <ListPlus className="w-4 h-4 text-[#087F5B]" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              Manage Collection: {label} ({items.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Split */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 py-4 flex-1 overflow-y-auto">
          {/* Left Item List */}
          <div className="md:col-span-5 flex flex-col gap-2 border-r-0 md:border-r md:pr-4 border-[#E2E5E2]">
            <button
              type="button"
              onClick={handleAdd}
              className="w-full py-2 px-3 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE5] text-[#087F5B] border border-[#087F5B]/30 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Item</span>
            </button>

            <div className="space-y-1.5 overflow-y-auto max-h-[50vh] pr-1">
              {items.length === 0 ? (
                <div className="p-4 text-center text-xs text-stone-400 border border-dashed border-stone-200 rounded-xl">
                  Empty list. Click &ldquo;Add New Item&rdquo; or save to clear.
                </div>
              ) : (
                items.map((item, idx) => (
                  <div
                    key={item?.id || idx}
                    onClick={() => setSelectedIdx(idx)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                      selectedIdx === idx
                        ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                        : 'bg-stone-50 hover:bg-stone-100 text-[#17201D] border-stone-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] opacity-70">{idx + 1}.</span>
                      <span className="truncate font-semibold">{itemSummary(item, idx)}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        className="p-1 rounded hover:bg-black/10 disabled:opacity-30 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        className="p-1 rounded hover:bg-black/10 disabled:opacity-30 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(idx)}
                        className="p-1 rounded hover:bg-rose-500/20 text-current cursor-pointer"
                        title="Delete item"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                      <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right Active Item Editor */}
          <div className="md:col-span-7 space-y-3 text-xs">
            {currentItem === undefined ? (
              <div className="p-8 text-center text-stone-400">
                Select or add an item on the left to edit its properties.
              </div>
            ) : isStringList ? (
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block">
                  Item Text (#{selectedIdx + 1})
                </label>
                <textarea
                  rows={3}
                  value={String(currentItem || '')}
                  onChange={(e) => updateCurrent(() => e.target.value)}
                  className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-sm"
                />
              </div>
            ) : kind === 'heroSlides' ? (
              <div className="space-y-3">
                {renderImageControl('image')}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Slide Title</label>
                    <input
                      type="text"
                      value={currentItem.title || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, title: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Subtitle / Caption</label>
                    <input
                      type="text"
                      value={currentItem.subtitle || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, subtitle: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Alt Text</label>
                    <input
                      type="text"
                      value={currentItem.alt || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, alt: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Scrim Contrast</label>
                    <select
                      value={currentItem.contrastMode || 'auto'}
                      onChange={(e) => updateCurrent((p) => ({ ...p, contrastMode: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 bg-white"
                    >
                      <option value="auto">Auto (Luminance)</option>
                      <option value="medium">Medium Scrim</option>
                      <option value="high">High Contrast</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : kind === 'galleryItems' ? (
              <div className="space-y-3">
                {renderImageControl('imageUrl')}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Title</label>
                    <input
                      type="text"
                      value={currentItem.title || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, title: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Category</label>
                    <input
                      type="text"
                      value={currentItem.category || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, category: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Location</label>
                    <input
                      type="text"
                      value={currentItem.location || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, location: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Photographer</label>
                    <input
                      type="text"
                      value={currentItem.photographer || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, photographer: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Aspect Ratio</label>
                    <select
                      value={currentItem.aspectRatio || 'landscape'}
                      onChange={(e) => updateCurrent((p) => ({ ...p, aspectRatio: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 bg-white"
                    >
                      <option value="landscape">Landscape (4:3)</option>
                      <option value="wide">Wide (16:10)</option>
                      <option value="square">Square (1:1)</option>
                      <option value="portrait">Portrait (4:5)</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-4 pt-5">
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={currentItem.isPublished !== false}
                        onChange={(e) => updateCurrent((p) => ({ ...p, isPublished: e.target.checked }))}
                      />
                      <span>Published</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(currentItem.featured)}
                        onChange={(e) => updateCurrent((p) => ({ ...p, featured: e.target.checked }))}
                      />
                      <span>Featured</span>
                    </label>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#68736F] block mb-1">Caption</label>
                  <textarea
                    rows={2}
                    value={currentItem.caption || ''}
                    onChange={(e) => updateCurrent((p) => ({ ...p, caption: e.target.value }))}
                    className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                  />
                </div>
              </div>
            ) : kind === 'navLinks' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Label</label>
                    <input
                      type="text"
                      value={currentItem.label || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, label: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">URL / Destination</label>
                    <input
                      type="text"
                      value={currentItem.href || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, href: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Optional Badge</label>
                    <input
                      type="text"
                      value={currentItem.badge || ''}
                      onChange={(e) => updateCurrent((p) => ({ ...p, badge: e.target.value }))}
                      placeholder="e.g., New"
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#68736F] block mb-1">Open In</label>
                    <select
                      value={currentItem.target || '_self'}
                      onChange={(e) => updateCurrent((p) => ({ ...p, target: e.target.value }))}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 bg-white"
                    >
                      <option value="_self">Same Tab</option>
                      <option value="_blank">New Tab</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={currentItem.isVisible !== false}
                    onChange={(e) => updateCurrent((p) => ({ ...p, isVisible: e.target.checked }))}
                  />
                  <span>Visible in Navigation Bar</span>
                </label>

                {/* Dropdown sub-items */}
                <div className="p-3 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#17201D]">Dropdown Sub-Items (Optional)</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrent((p) => ({
                          ...p,
                          children: [
                            ...(p.children || []),
                            { id: `sub_${Date.now()}`, label: 'Sub Link', href: '/egerton', isVisible: true },
                          ],
                        }))
                      }
                      className="px-2 py-1 rounded bg-[#087F5B] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      + Add Sub-Item
                    </button>
                  </div>
                  {(currentItem.children || []).map((sub: any, sIdx: number) => (
                    <div key={sub.id || sIdx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={sub.label || ''}
                        onChange={(e) =>
                          updateCurrent((p) => ({
                            ...p,
                            children: p.children.map((c: any, ci: number) =>
                              ci === sIdx ? { ...c, label: e.target.value } : c
                            ),
                          }))
                        }
                        placeholder="Label"
                        className="col-span-5 border border-stone-200 rounded-lg px-2 py-1 bg-white"
                      />
                      <input
                        type="text"
                        value={sub.href || ''}
                        onChange={(e) =>
                          updateCurrent((p) => ({
                            ...p,
                            children: p.children.map((c: any, ci: number) =>
                              ci === sIdx ? { ...c, href: e.target.value } : c
                            ),
                          }))
                        }
                        placeholder="/path"
                        className="col-span-6 border border-stone-200 rounded-lg px-2 py-1 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateCurrent((p) => ({
                            ...p,
                            children: p.children.filter((_: any, ci: number) => ci !== sIdx),
                          }))
                        }
                        className="col-span-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : kind === 'footerColumns' ? (
              <div className="space-y-3">
                <div>
                  <label className="font-semibold text-[#68736F] block mb-1">Column Title</label>
                  <input
                    type="text"
                    value={currentItem.title || ''}
                    onChange={(e) => updateCurrent((p) => ({ ...p, title: e.target.value }))}
                    className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2"
                  />
                </div>
                <div className="p-3 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Column Links</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrent((p) => ({
                          ...p,
                          links: [...(p.links || []), { label: 'New Link', href: '/egerton' }],
                        }))
                      }
                      className="px-2 py-1 rounded bg-[#087F5B] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      + Add Link
                    </button>
                  </div>
                  {(currentItem.links || []).map((lnk: any, lIdx: number) => (
                    <div key={lIdx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={lnk.label || ''}
                        onChange={(e) =>
                          updateCurrent((p) => ({
                            ...p,
                            links: p.links.map((l: any, li: number) =>
                              li === lIdx ? { ...l, label: e.target.value } : l
                            ),
                          }))
                        }
                        className="col-span-5 border border-stone-200 rounded-lg px-2 py-1 bg-white"
                      />
                      <input
                        type="text"
                        value={lnk.href || ''}
                        onChange={(e) =>
                          updateCurrent((p) => ({
                            ...p,
                            links: p.links.map((l: any, li: number) =>
                              li === lIdx ? { ...l, href: e.target.value } : l
                            ),
                          }))
                        }
                        className="col-span-6 border border-stone-200 rounded-lg px-2 py-1 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateCurrent((p) => ({
                            ...p,
                            links: p.links.filter((_: any, li: number) => li !== lIdx),
                          }))
                        }
                        className="col-span-1 text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* Generic Object Editor handling routesItems, rides, events, teamMembers, pillars, weeklyCadence, bottomLinks, socialLinks, platform cards */
              <div className="space-y-3">
                {'image' in currentItem && renderImageControl('image')}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Object.keys(currentItem)
                    .filter(
                      (k) =>
                        ![
                          'id',
                          'image',
                          'imageUrl',
                          'description',
                          'desc',
                          'surfacePcts',
                          'kit',
                          'logistics',
                          'features',
                          'bullets',
                          'badgeBg',
                          'badgeText',
                          'gradeBadgeBg',
                          'gradeBadgeText',
                        ].includes(k) &&
                        typeof currentItem[k] !== 'object'
                    )
                    .map((key) => {
                      const val = currentItem[key];
                      if (typeof val === 'boolean') {
                        return (
                          <label key={key} className="flex items-center gap-2 font-semibold pt-4 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={val}
                              onChange={(e) =>
                                updateCurrent((p) => ({ ...p, [key]: e.target.checked }))
                              }
                            />
                            <span className="capitalize">{key}</span>
                          </label>
                        );
                      }
                      return (
                        <div key={key}>
                          <label className="font-semibold text-[#68736F] uppercase text-[10px] block mb-1">
                            {key}
                          </label>
                          <input
                            type={typeof val === 'number' ? 'number' : 'text'}
                            value={val ?? ''}
                            onChange={(e) =>
                              updateCurrent((p) => ({
                                ...p,
                                [key]: typeof val === 'number' ? Number(e.target.value) : e.target.value,
                              }))
                            }
                            className="w-full border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs"
                          />
                        </div>
                      );
                    })}
                </div>

                {('description' in currentItem || 'desc' in currentItem || 'answer' in currentItem) && (
                  <div>
                    <label className="font-semibold text-[#68736F] uppercase text-[10px] block mb-1">
                      Description / Content
                    </label>
                    <textarea
                      rows={3}
                      value={currentItem.description ?? currentItem.desc ?? currentItem.answer ?? ''}
                      onChange={(e) => {
                        const fieldKey =
                          'description' in currentItem
                            ? 'description'
                            : 'desc' in currentItem
                            ? 'desc'
                            : 'answer';
                        updateCurrent((p) => ({ ...p, [fieldKey]: e.target.value }));
                      }}
                      className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                )}

                {(['kit', 'logistics', 'features', 'bullets'] as const).map((arrKey) =>
                  Array.isArray(currentItem[arrKey]) ? (
                    <div key={arrKey}>
                      <label className="font-semibold text-[#68736F] uppercase text-[10px] block mb-1">
                        {arrKey} (comma or newline separated)
                      </label>
                      <textarea
                        rows={2}
                        value={currentItem[arrKey].join('\n')}
                        onChange={(e) =>
                          updateCurrent((p) => ({
                            ...p,
                            [arrKey]: e.target.value
                              .split(/\r?\n|,/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }))
                        }
                        className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  ) : null
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E2E5E2] shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={closeModal}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
            <span>Save as Draft</span>
          </button>
          {canPublish && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveLive}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
            </button>
          )}
        </div>
      </div>

      <GalleryPickerModal
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        orgId={organisationId === 'platform' ? 'egerton' : organisationId}
        selectedUrl={currentItem?.[galleryImageKey] || ''}
        onSelect={(picked) => {
          updateCurrent((p) => ({ ...p, [galleryImageKey]: picked.imageUrl }));
        }}
      />
    </div>
  );
}
