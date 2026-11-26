'use client';

import React, { useEffect, useState } from 'react';
import { ListTree, ChevronDown, ChevronUp } from 'lucide-react';

export interface ArticleHeadingItem {
  id: string;
  text: string;
  level: 2 | 3;
}

interface BlogReadingProgressAndTocProps {
  headings: ArticleHeadingItem[];
  readTimeLabel: string;
}

export default function BlogReadingProgressAndToc({
  headings,
  readTimeLabel,
}: BlogReadingProgressAndTocProps) {
  const [progress, setProgress] = useState(0);
  const [activeId, setActiveId] = useState<string>(headings[0]?.id || '');
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    const updateScroll = () => {
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100));
      setProgress(pct);

      if (headings.length > 0) {
        let current = headings[0].id;
        for (const h of headings) {
          const el = document.getElementById(h.id);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.top <= 160) {
              current = h.id;
            }
          }
        }
        setActiveId(current);
      }
    };

    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  }, [headings]);

  const scrollToHeading = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveId(id);
  };

  return (
    <>
      {/* Fixed Viewport Reading Progress Bar */}
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 z-[60] h-1 bg-[#E5D6C1]/40 pointer-events-none"
      >
        <div
          className="h-full bg-gradient-to-r from-[#174D3A] via-[#F47A20] to-[#F47A20] transition-[width] duration-75"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Table of Contents */}
      {headings.length >= 2 && (
        <aside
          aria-label="Article table of contents"
          className="mb-8 rounded-2xl bg-white border border-[#E5D6C1] shadow-sm overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 bg-[#FAF6EF] border-b border-[#E5D6C1]/70 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0F3628]">
              <ListTree className="w-4 h-4 text-[#F47A20]" />
              <span>In This Story</span>
              <span className="text-[11px] font-medium text-[#77796F] normal-case">
                ({headings.length} sections &bull; {readTimeLabel})
              </span>
            </div>
            {expanded ? (
              <ChevronUp className="w-4 h-4 text-[#174D3A]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#174D3A]" />
            )}
          </button>

          {expanded && (
            <nav className="p-4 sm:px-5 sm:py-4">
              <ol className="space-y-1.5">
                {headings.map((h) => {
                  const isActive = activeId === h.id;
                  return (
                    <li key={h.id} className={h.level === 3 ? 'pl-4' : ''}>
                      <button
                        type="button"
                        onClick={() => scrollToHeading(h.id)}
                        className={`w-full text-left text-xs sm:text-sm py-1 px-2.5 rounded-lg transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#174D3A]/10 text-[#0F3628] font-bold border-l-2 border-[#F47A20]'
                            : 'text-[#555A50] hover:text-[#0F3628] hover:bg-[#FAF6EF]'
                        }`}
                      >
                        {h.text}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
          )}
        </aside>
      )}
    </>
  );
}
