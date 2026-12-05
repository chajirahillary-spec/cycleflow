'use client';

import React from 'react';
import { Search, X } from 'lucide-react';

export interface FilterToolbarProps {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  children?: React.ReactNode;
  className?: string;
}

export default function FilterToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search...',
  children,
  className = '',
}: FilterToolbarProps) {
  return (
    <div
      className={`bg-white border border-[#E2E5E2] rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] ${className}`}
    >
      {onSearchChange !== undefined && (
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#68736F] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-9 pr-8 py-2 bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg text-xs sm:text-sm text-[#17201D] placeholder:text-[#68736F]/70 outline-none focus:border-[#087F5B] focus:bg-white transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#68736F] hover:text-[#17201D]"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
