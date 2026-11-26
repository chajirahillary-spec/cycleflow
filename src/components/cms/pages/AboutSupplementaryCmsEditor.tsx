'use client';

import React, { useState } from 'react';
import {
  Users,
  Shield,
  Award,
  Plus,
  Trash2,
  Upload,
  RefreshCw,
  Image as ImageIcon,
  BarChart3,
} from 'lucide-react';
import {
  EgertonAboutPageContent,
  GalleryMediaItem,
  HeroContrastMode,
  ValuePillarItem,
  LeadershipTeamMember,
} from '@/lib/cms/types';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';

interface AboutSupplementaryCmsEditorProps {
  aboutData: EgertonAboutPageContent;
  setAboutData: React.Dispatch<React.SetStateAction<EgertonAboutPageContent>>;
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

type AboutPickerTarget =
  | { kind: 'heroBg' }
  | { kind: 'originImg' }
  | { kind: 'team'; idx: number }
  | null;

export default function AboutSupplementaryCmsEditor({
  aboutData,
  setAboutData,
  handleImageFileUpload,
  uploadingKey,
  galleryItems,
  orgId,
}: AboutSupplementaryCmsEditorProps) {
  const [newSafetyPoint, setNewSafetyPoint] = useState('');
  const [pickerTarget, setPickerTarget] = useState<AboutPickerTarget>(null);

  const pillars = aboutData.pillars || [];
  const teamMembers = aboutData.teamMembers || [];
  const safetyPoints = aboutData.safetyPoints || [];

  // Value Pillars Helpers
  const updatePillar = (idx: number, updater: (p: ValuePillarItem) => ValuePillarItem) => {
    setAboutData((prev) => ({
      ...prev,
      pillars: (prev.pillars || []).map((p, i) => (i === idx ? updater(p) : p)),
    }));
  };

  const addPillar = () => {
    const next: ValuePillarItem = {
      id: `about-pillar-${Date.now().toString().slice(-4)}`,
      title: 'New Value Pillar',
      description: 'Describe how this pillar guides student riders and club operations.',
      icon: 'leaf',
    };
    setAboutData((prev) => ({
      ...prev,
      pillars: [...(prev.pillars || []), next],
    }));
  };

  const removePillar = (idx: number) => {
    setAboutData((prev) => ({
      ...prev,
      pillars: (prev.pillars || []).filter((_, i) => i !== idx),
    }));
  };

  // Leadership Team Helpers
  const updateMember = (
    idx: number,
    updater: (m: LeadershipTeamMember) => LeadershipTeamMember
  ) => {
    setAboutData((prev) => ({
      ...prev,
      teamMembers: (prev.teamMembers || []).map((m, i) => (i === idx ? updater(m) : m)),
    }));
  };

  const addTeamMember = () => {
    const next: LeadershipTeamMember = {
      id: `team-${Date.now().toString().slice(-4)}`,
      name: 'New Student Leader',
      role: 'Trail & Fleet Coordinator',
      course: 'B.Sc. Egerton University',
      focus: 'Highland Route Logistics',
      desc: 'Short biography highlighting leadership responsibilities and passion for campus cycling.',
      image: '',
    };
    setAboutData((prev) => ({
      ...prev,
      teamMembers: [...(prev.teamMembers || []), next],
    }));
  };

  const removeTeamMember = (idx: number) => {
    setAboutData((prev) => ({
      ...prev,
      teamMembers: (prev.teamMembers || []).filter((_, i) => i !== idx),
    }));
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* 1. HERO MEDIA, ORIGIN PHOTO & TELEMETRY STATS */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#087F5B]" />
            About Hero Media, Heritage Photos &amp; Telemetry Stats
          </h3>
          <p className="text-xs text-[#68736F] mt-0.5">
            Manage the About Us hero background, Origin Story field photograph, and 3 key club telemetry counters.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Hero Background Image */}
          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <label className="text-xs font-semibold text-[#17201D] block">
              About Hero Background Image
            </label>
            <div className="flex items-center gap-3">
              {aboutData.heroBackgroundImage && (
                <img
                  src={aboutData.heroBackgroundImage}
                  alt="About Hero Background"
                  className="w-16 h-12 rounded-lg object-cover border border-[#E2E5E2] shrink-0"
                />
              )}
              <div className="flex-1 min-w-0 flex items-center gap-2">
                <input
                  type="text"
                  value={aboutData.heroBackgroundImage || ''}
                  onChange={(e) =>
                    setAboutData((prev) => ({ ...prev, heroBackgroundImage: e.target.value }))
                  }
                  placeholder="https://..."
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget({ kind: 'heroBg' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Gallery</span>
                </button>
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                  {uploadingKey === 'about-hero-bg' ? (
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
                        handleImageFileUpload(file, 'about-hero-bg', (url) =>
                          setAboutData((prev) => ({ ...prev, heroBackgroundImage: url }))
                        );
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase tracking-wider text-[#68736F]">
                  Hero Focal Point
                </label>
                <select
                  value={aboutData.heroFocalPoint || 'center center'}
                  onChange={(e) =>
                    setAboutData((prev) => ({ ...prev, heroFocalPoint: e.target.value }))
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
                  value={aboutData.heroContrastMode || 'auto'}
                  onChange={(e) =>
                    setAboutData((prev) => ({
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

          {/* Origin Heritage Image */}
          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <label className="text-xs font-semibold text-[#17201D] block">
              Origin Story Heritage Photograph
            </label>
            <div className="flex items-center gap-3">
              {aboutData.originImage && (
                <img
                  src={aboutData.originImage}
                  alt={aboutData.originHeading || 'Origin Story'}
                  className="w-16 h-12 rounded-lg object-cover border border-[#E2E5E2] shrink-0"
                />
              )}
              <div className="flex-1 min-w-0 flex items-center gap-2">
                <input
                  type="text"
                  value={aboutData.originImage || ''}
                  onChange={(e) =>
                    setAboutData((prev) => ({ ...prev, originImage: e.target.value }))
                  }
                  placeholder="https://firebasestorage.googleapis.com/..."
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget({ kind: 'originImg' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Gallery</span>
                </button>
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                  {uploadingKey === 'about-origin-img' ? (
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
                        handleImageFileUpload(file, 'about-origin-img', (url) =>
                          setAboutData((prev) => ({ ...prev, originImage: url }))
                        );
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* 3 Hero Stats Counters */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <span className="text-[11px] font-bold uppercase text-[#087F5B]">About Stat #1</span>
            <input
              type="text"
              value={aboutData.heroStats?.stat1 || ''}
              onChange={(e) =>
                setAboutData((prev) => ({
                  ...prev,
                  heroStats: { ...prev.heroStats, stat1: e.target.value },
                }))
              }
              placeholder="2018 Founded at Njoro Campus"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <span className="text-[11px] font-bold uppercase text-[#087F5B]">About Stat #2</span>
            <input
              type="text"
              value={aboutData.heroStats?.stat2 || ''}
              onChange={(e) =>
                setAboutData((prev) => ({
                  ...prev,
                  heroStats: { ...prev.heroStats, stat2: e.target.value },
                }))
              }
              placeholder="1,200+ Student Riders Empowered"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <span className="text-[11px] font-bold uppercase text-[#087F5B]">About Stat #3</span>
            <input
              type="text"
              value={aboutData.heroStats?.stat3 || ''}
              onChange={(e) =>
                setAboutData((prev) => ({
                  ...prev,
                  heroStats: { ...prev.heroStats, stat3: e.target.value },
                }))
              }
              placeholder="34,000+ km Zero-Carbon Distance Logged"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
            />
          </div>
        </div>
      </div>

      {/* 2. VALUE PILLARS CARDS */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
              <Award className="w-4 h-4 text-[#087F5B]" />
              Core Value Pillars Cards ({pillars.length})
            </h3>
            <p className="text-xs text-[#68736F] mt-0.5">
              Configure the four core value pillars displayed on the About Us page.
            </p>
          </div>
          <button
            type="button"
            onClick={addPillar}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Value Pillar</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">Pillars Section Heading</label>
            <input
              type="text"
              value={aboutData.pillarsHeading || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, pillarsHeading: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Pillars Section Description
            </label>
            <input
              type="text"
              value={aboutData.pillarsDescription || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, pillarsDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {pillars.map((pillar, idx) => (
            <div
              key={pillar.id || `about-pillar-${idx}`}
              className="border border-[#E2E5E2] rounded-xl p-4 bg-stone-50/50 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <select
                  value={pillar.icon}
                  onChange={(e) =>
                    updatePillar(idx, (p) => ({
                      ...p,
                      icon: e.target.value as ValuePillarItem['icon'],
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#087F5B]"
                >
                  <option value="leaf">Leaf (Sustainability)</option>
                  <option value="shield">Shield (Safety)</option>
                  <option value="users">Users (Fellowship)</option>
                  <option value="award">Award (Excellence)</option>
                </select>
                <button
                  type="button"
                  onClick={() => removePillar(idx)}
                  className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <input
                type="text"
                value={pillar.title}
                onChange={(e) => updatePillar(idx, (p) => ({ ...p, title: e.target.value }))}
                placeholder="Pillar Title"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
              />

              <textarea
                rows={2}
                value={pillar.description}
                onChange={(e) =>
                  updatePillar(idx, (p) => ({ ...p, description: e.target.value }))
                }
                placeholder="Description"
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
              />
            </div>
          ))}
        </div>
      </div>

      {/* 3. STUDENT LEADERSHIP & MECHANICS TEAM */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#087F5B]" />
              Student Leadership &amp; Crew Profiles ({teamMembers.length})
            </h3>
            <p className="text-xs text-[#68736F] mt-0.5">
              Add, edit, or update student captains, trail marshals, and lead mechanics on the About Us page.
            </p>
          </div>
          <button
            type="button"
            onClick={addTeamMember}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Team Member</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">Team Section Heading</label>
            <input
              type="text"
              value={aboutData.teamHeading || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, teamHeading: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Team Section Description
            </label>
            <input
              type="text"
              value={aboutData.teamDescription || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, teamDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {teamMembers.map((member, idx) => (
            <div
              key={`team-member-${idx}`}
              className="border border-[#E2E5E2] rounded-xl p-4 bg-stone-50/50 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-12 h-12 rounded-full overflow-hidden bg-stone-200 border border-[#E2E5E2] shrink-0">
                    {member.image ? (
                      <img
                        src={member.image}
                        alt={member.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#68736F]">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="text"
                      value={member.name}
                      onChange={(e) =>
                        updateMember(idx, (m) => ({ ...m, name: e.target.value }))
                      }
                      placeholder="Full Name"
                      className="w-full px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
                    />
                    <input
                      type="text"
                      value={member.role}
                      onChange={(e) =>
                        updateMember(idx, (m) => ({ ...m, role: e.target.value }))
                      }
                      placeholder="Club Role / Title"
                      className="w-full px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#087F5B]"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeTeamMember(idx)}
                  className="p-1.5 text-stone-400 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={member.course}
                  onChange={(e) =>
                    updateMember(idx, (m) => ({ ...m, course: e.target.value }))
                  }
                  placeholder="Academic Course & Year"
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                />
                <input
                  type="text"
                  value={member.focus}
                  onChange={(e) =>
                    updateMember(idx, (m) => ({ ...m, focus: e.target.value }))
                  }
                  placeholder="Specialty Focus"
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                />
              </div>

              <textarea
                rows={2}
                value={member.desc}
                onChange={(e) => updateMember(idx, (m) => ({ ...m, desc: e.target.value }))}
                placeholder="Short profile description..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#68736F]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={member.image}
                  onChange={(e) => updateMember(idx, (m) => ({ ...m, image: e.target.value }))}
                  placeholder="Portrait URL..."
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget({ kind: 'team', idx })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Gallery</span>
                </button>
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                  {uploadingKey === `team-img-${idx}` ? (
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
                        handleImageFileUpload(file, `team-img-${idx}`, (url) =>
                          updateMember(idx, (m) => ({ ...m, image: url }))
                        );
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. SAFETY CHARTER & BOTTOM INVITATION CTA */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#087F5B]" />
            Safety Charter Points &amp; Closing Invitation Banner
          </h3>
          <p className="text-xs text-[#68736F] mt-0.5">
            Configure the field safety checklist items and closing call-to-action on the About Us page.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">Safety Section Heading</label>
            <input
              type="text"
              value={aboutData.safetyHeading || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, safetyHeading: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Safety Section Description
            </label>
            <input
              type="text"
              value={aboutData.safetyDescription || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, safetyDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        {/* Safety Points List */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-[#17201D] block">
            Safety Protocol Checklist Items ({safetyPoints.length})
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {safetyPoints.map((pt, idx) => (
              <div
                key={`safety-pt-${idx}`}
                className="flex items-center gap-2 bg-stone-50 border border-[#E2E5E2] rounded-lg px-3 py-1.5"
              >
                <input
                  type="text"
                  value={pt}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAboutData((prev) => {
                      const next = [...(prev.safetyPoints || [])];
                      next[idx] = val;
                      return { ...prev, safetyPoints: next };
                    });
                  }}
                  className="flex-1 min-w-0 bg-transparent text-xs text-[#17201D] outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setAboutData((prev) => ({
                      ...prev,
                      safetyPoints: (prev.safetyPoints || []).filter((_, i) => i !== idx),
                    }))
                  }
                  className="text-stone-400 hover:text-rose-600 text-xs font-bold px-1 cursor-pointer"
                >
                  &times;
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newSafetyPoint}
              onChange={(e) => setNewSafetyPoint(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const val = newSafetyPoint.trim();
                  if (!val) return;
                  setAboutData((prev) => ({
                    ...prev,
                    safetyPoints: [...(prev.safetyPoints || []), val],
                  }));
                  setNewSafetyPoint('');
                }
              }}
              placeholder="Add a safety charter rule..."
              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
            />
            <button
              type="button"
              onClick={() => {
                const val = newSafetyPoint.trim();
                if (!val) return;
                setAboutData((prev) => ({
                  ...prev,
                  safetyPoints: [...(prev.safetyPoints || []), val],
                }));
                setNewSafetyPoint('');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#075E4A] cursor-pointer shrink-0"
            >
              Add Rule
            </button>
          </div>
        </div>

        {/* Closing CTA Heading & Description */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#E2E5E2]">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Closing Invitation Heading
            </label>
            <input
              type="text"
              value={aboutData.ctaHeading || ''}
              onChange={(e) => setAboutData((prev) => ({ ...prev, ctaHeading: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Closing Invitation Description
            </label>
            <input
              type="text"
              value={aboutData.ctaDescription || ''}
              onChange={(e) =>
                setAboutData((prev) => ({ ...prev, ctaDescription: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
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
            ? aboutData.heroBackgroundImage
            : pickerTarget?.kind === 'originImg'
              ? aboutData.originImage
              : pickerTarget?.kind === 'team'
                ? aboutData.teamMembers?.[pickerTarget.idx]?.image
                : ''
        }
        onSelect={(picked) => {
          if (!pickerTarget) return;
          if (pickerTarget.kind === 'heroBg') {
            setAboutData((prev) => ({
              ...prev,
              heroBackgroundImage: picked.imageUrl,
              heroFocalPoint: prev.heroFocalPoint || picked.focalPoint || 'center center',
            }));
          } else if (pickerTarget.kind === 'originImg') {
            setAboutData((prev) => ({ ...prev, originImage: picked.imageUrl }));
          } else if (pickerTarget.kind === 'team') {
            updateMember(pickerTarget.idx, (m) => ({ ...m, image: picked.imageUrl }));
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
}
