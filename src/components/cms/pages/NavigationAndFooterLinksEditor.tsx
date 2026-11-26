'use client';

import React from 'react';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Link2,
  Eye,
  EyeOff,
  Upload,
  RefreshCw,
  Columns,
} from 'lucide-react';
import {
  EgertonNavContent,
  EgertonFooterContent,
  NavLinkItem,
  FooterColumn,
  FooterLinkItem,
} from '@/lib/cms/types';

interface NavigationLinksCmsSectionProps {
  navData: EgertonNavContent;
  setNavData: React.Dispatch<React.SetStateAction<EgertonNavContent>>;
  handleImageFileUpload: (
    file: File,
    targetKey: string,
    onSuccess: (url: string) => void
  ) => Promise<void>;
  uploadingKey: string | null;
}

export function NavigationLinksCmsSection({
  navData,
  setNavData,
  handleImageFileUpload,
  uploadingKey,
}: NavigationLinksCmsSectionProps) {
  const links = navData.links || [];

  const updateLink = (idx: number, updater: (l: NavLinkItem) => NavLinkItem) => {
    setNavData((prev) => ({
      ...prev,
      links: (prev.links || []).map((l, i) => (i === idx ? updater(l) : l)),
    }));
  };

  const addLink = () => {
    const next: NavLinkItem = {
      label: 'New Menu Link',
      href: '/egerton',
      badge: '',
      isVisible: true,
      target: '_self',
    };
    setNavData((prev) => ({
      ...prev,
      links: [...(prev.links || []), next],
    }));
  };

  const removeLink = (idx: number) => {
    setNavData((prev) => ({
      ...prev,
      links: (prev.links || []).filter((_, i) => i !== idx),
    }));
  };

  const moveLink = (idx: number, dir: 'up' | 'down') => {
    setNavData((prev) => {
      const list = [...(prev.links || [])];
      const target = dir === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= list.length) return prev;
      const tmp = list[idx];
      list[idx] = list[target];
      list[target] = tmp;
      return { ...prev, links: list };
    });
  };

  return (
    <div className="space-y-6 pt-4 border-t border-[#E2E5E2] min-w-0">
      {/* Mobile Drawer & Secondary CTA Settings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className="text-xs font-semibold text-[#68736F]">
            Mobile Drawer Secondary CTA Text
          </label>
          <input
            type="text"
            value={navData.secondaryCtaText || ''}
            onChange={(e) => setNavData((prev) => ({ ...prev, secondaryCtaText: e.target.value }))}
            placeholder="Rider Portal & Bookings"
            className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-[#68736F]">
            Mobile Drawer Secondary CTA Link
          </label>
          <input
            type="text"
            value={navData.secondaryCtaLink || ''}
            onChange={(e) => setNavData((prev) => ({ ...prev, secondaryCtaLink: e.target.value }))}
            placeholder="/portal/egerton"
            className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-[#68736F]">
            Mobile Drawer Status Announcement
          </label>
          <input
            type="text"
            value={navData.announcementText || ''}
            onChange={(e) => setNavData((prev) => ({ ...prev, announcementText: e.target.value }))}
            placeholder="Rides Active This Weekend"
            className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-[#68736F]">
            Mobile Drawer Station Hours Text
          </label>
          <input
            type="text"
            value={navData.stationHoursText || ''}
            onChange={(e) => setNavData((prev) => ({ ...prev, stationHoursText: e.target.value }))}
            placeholder="Kilimo Hall & Gate A Archways - 07:00 - 19:30"
            className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
          />
        </div>

        <div className="md:col-span-2 space-y-1">
          <label className="text-xs font-semibold text-[#68736F]">Navbar Crest Logo URL</label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="text"
              value={navData.logoUrl || ''}
              onChange={(e) => setNavData((prev) => ({ ...prev, logoUrl: e.target.value }))}
              placeholder="https://..."
              className="flex-1 min-w-0 bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs font-mono text-[#17201D]"
            />
            <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
              {uploadingKey === 'nav-logo-upload' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{uploadingKey === 'nav-logo-upload' ? 'Uploading...' : 'Upload Navbar Crest'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.svg,.png,.jpg,.jpeg,.webp"
                className="hidden"
                disabled={uploadingKey === 'nav-logo-upload'}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (f) {
                    handleImageFileUpload(f, 'nav-logo-upload', (url) =>
                      setNavData((prev) => ({ ...prev, logoUrl: url }))
                    );
                  }
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Primary Menu Links Manager */}
      <div className="space-y-3 pt-4 border-t border-[#E2E5E2]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#087F5B] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" />
              Primary Navigation Menu Items ({links.length})
            </h4>
            <p className="text-xs text-[#68736F]">
              Configure labels, destinations, optional highlight badges, and visibility for desktop and mobile navigation.
            </p>
          </div>
          <button
            type="button"
            onClick={addLink}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer self-start sm:self-center shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Navigation Link</span>
          </button>
        </div>

        <div className="space-y-2.5">
          {links.map((link, idx) => (
            <div
              key={`nav-item-${idx}`}
              className={`p-3.5 rounded-xl border transition-all flex flex-col lg:flex-row lg:items-center gap-3 ${
                link.isVisible === false
                  ? 'bg-stone-100/70 border-stone-200 opacity-75'
                  : 'bg-stone-50/70 border-[#E2E5E2]'
              }`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1 min-w-0">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-[#68736F]">
                    Link Label
                  </label>
                  <input
                    type="text"
                    value={link.label}
                    onChange={(e) => updateLink(idx, (l) => ({ ...l, label: e.target.value }))}
                    placeholder="e.g. Rides & Trails"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-[#68736F]">
                    Destination URL / Path
                  </label>
                  <input
                    type="text"
                    value={link.href}
                    onChange={(e) => updateLink(idx, (l) => ({ ...l, href: e.target.value }))}
                    placeholder="/egerton/rides"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase text-[#68736F]">
                    Optional Pill Badge
                  </label>
                  <input
                    type="text"
                    value={link.badge || ''}
                    onChange={(e) => updateLink(idx, (l) => ({ ...l, badge: e.target.value }))}
                    placeholder="e.g. Live / New"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-1.5 shrink-0 pt-2 lg:pt-4 border-t lg:border-t-0 border-[#E2E5E2]">
                <button
                  type="button"
                  onClick={() =>
                    updateLink(idx, (l) => ({
                      ...l,
                      isVisible: l.isVisible === false ? true : false,
                    }))
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    link.isVisible === false
                      ? 'bg-stone-200 border-stone-300 text-stone-600'
                      : 'bg-[#EAF7F2] border-[#087F5B]/30 text-[#087F5B]'
                  }`}
                >
                  {link.isVisible === false ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Hidden</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Visible</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveLink(idx, 'up')}
                  className="p-1.5 rounded-lg bg-white border border-[#E2E5E2] text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx >= links.length - 1}
                  onClick={() => moveLink(idx, 'down')}
                  className="p-1.5 rounded-lg bg-white border border-[#E2E5E2] text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeLink(idx)}
                  className="p-1.5 rounded-lg bg-white border border-[#E2E5E2] text-stone-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface FooterColumnsCmsSectionProps {
  footerData: EgertonFooterContent;
  setFooterData: React.Dispatch<React.SetStateAction<EgertonFooterContent>>;
}

export function FooterColumnsCmsSection({
  footerData,
  setFooterData,
}: FooterColumnsCmsSectionProps) {
  const columns = footerData.columns || [];
  const bottomLinks = footerData.bottomLinks || [];

  const updateColumn = (cIdx: number, updater: (col: FooterColumn) => FooterColumn) => {
    setFooterData((prev) => ({
      ...prev,
      columns: (prev.columns || []).map((c, i) => (i === cIdx ? updater(c) : c)),
    }));
  };

  const addColumn = () => {
    const next: FooterColumn = {
      title: 'New Directory Column',
      links: [{ label: 'Explore Campus Cruisers', href: '/egerton' }],
    };
    setFooterData((prev) => ({
      ...prev,
      columns: [...(prev.columns || []), next],
    }));
  };

  const removeColumn = (cIdx: number) => {
    setFooterData((prev) => ({
      ...prev,
      columns: (prev.columns || []).filter((_, i) => i !== cIdx),
    }));
  };

  const addLinkToColumn = (cIdx: number) => {
    updateColumn(cIdx, (col) => ({
      ...col,
      links: [...(col.links || []), { label: 'New Link', href: '/egerton' }],
    }));
  };

  const updateColumnLink = (
    cIdx: number,
    lIdx: number,
    updater: (l: FooterLinkItem) => FooterLinkItem
  ) => {
    updateColumn(cIdx, (col) => ({
      ...col,
      links: (col.links || []).map((l, i) => (i === lIdx ? updater(l) : l)),
    }));
  };

  const removeColumnLink = (cIdx: number, lIdx: number) => {
    updateColumn(cIdx, (col) => ({
      ...col,
      links: (col.links || []).filter((_, i) => i !== lIdx),
    }));
  };

  const addBottomLink = () => {
    setFooterData((prev) => ({
      ...prev,
      bottomLinks: [
        ...(prev.bottomLinks || []),
        { label: 'Rider Safety Charter', href: '/egerton/about' },
      ],
    }));
  };

  const updateBottomLink = (idx: number, updater: (l: FooterLinkItem) => FooterLinkItem) => {
    setFooterData((prev) => ({
      ...prev,
      bottomLinks: (prev.bottomLinks || []).map((l, i) => (i === idx ? updater(l) : l)),
    }));
  };

  const removeBottomLink = (idx: number) => {
    setFooterData((prev) => ({
      ...prev,
      bottomLinks: (prev.bottomLinks || []).filter((_, i) => i !== idx),
    }));
  };

  return (
    <div className="space-y-6 pt-4 border-t border-[#E2E5E2] min-w-0">
      {/* Footer Navigation Columns */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#087F5B] flex items-center gap-1.5">
              <Columns className="w-3.5 h-3.5" />
              Footer Directory Columns &amp; Links ({columns.length})
            </h4>
            <p className="text-xs text-[#68736F]">
              Manage the structured link groups displayed in the main public website footer.
            </p>
          </div>
          <button
            type="button"
            onClick={addColumn}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer self-start sm:self-center shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Footer Column</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {columns.map((col, cIdx) => (
            <div
              key={`footer-col-${cIdx}`}
              className="border border-[#E2E5E2] rounded-xl p-4 bg-stone-50/60 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={col.title}
                  onChange={(e) => updateColumn(cIdx, (c) => ({ ...c, title: e.target.value }))}
                  placeholder="Column Heading"
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-bold text-[#17201D]"
                />
                <button
                  type="button"
                  onClick={() => addLinkToColumn(cIdx)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#087F5B] text-white text-[11px] font-semibold hover:bg-[#075E4A] cursor-pointer shrink-0"
                >
                  + Link
                </button>
                <button
                  type="button"
                  onClick={() => removeColumn(cIdx)}
                  className="p-1.5 rounded-lg bg-white border border-[#E2E5E2] text-stone-400 hover:text-rose-600 cursor-pointer shrink-0"
                  title="Delete column"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-2">
                {(col.links || []).map((lnk, lIdx) => (
                  <div
                    key={`footer-col-${cIdx}-lnk-${lIdx}`}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-[#E2E5E2] rounded-lg p-2"
                  >
                    <input
                      type="text"
                      value={lnk.label}
                      onChange={(e) =>
                        updateColumnLink(cIdx, lIdx, (l) => ({ ...l, label: e.target.value }))
                      }
                      placeholder="Label"
                      className="sm:col-span-5 px-2.5 py-1 rounded bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                    />
                    <input
                      type="text"
                      value={lnk.href}
                      onChange={(e) =>
                        updateColumnLink(cIdx, lIdx, (l) => ({ ...l, href: e.target.value }))
                      }
                      placeholder="/egerton/..."
                      className="sm:col-span-6 px-2.5 py-1 rounded bg-stone-50 border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                    />
                    <button
                      type="button"
                      onClick={() => removeColumnLink(cIdx, lIdx)}
                      className="sm:col-span-1 flex items-center justify-center text-stone-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Legal / Utility Links */}
      <div className="space-y-3 pt-4 border-t border-[#E2E5E2]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#087F5B]">
              Bottom Bar Utility &amp; Policy Links ({bottomLinks.length})
            </h4>
            <p className="text-xs text-[#68736F]">
              Links displayed beside the copyright notice at the very bottom of the footer.
            </p>
          </div>
          <button
            type="button"
            onClick={addBottomLink}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Utility Link</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {bottomLinks.map((lnk, idx) => (
            <div
              key={`bottom-link-${idx}`}
              className="flex items-center gap-2 bg-stone-50 border border-[#E2E5E2] rounded-xl p-2.5"
            >
              <input
                type="text"
                value={lnk.label}
                onChange={(e) =>
                  updateBottomLink(idx, (l) => ({ ...l, label: e.target.value }))
                }
                placeholder="Link Label"
                className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
              />
              <input
                type="text"
                value={lnk.href}
                onChange={(e) => updateBottomLink(idx, (l) => ({ ...l, href: e.target.value }))}
                placeholder="/egerton/..."
                className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
              />
              <button
                type="button"
                onClick={() => removeBottomLink(idx)}
                className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
