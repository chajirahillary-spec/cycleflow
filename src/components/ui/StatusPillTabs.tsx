'use client';

import React from 'react';

export interface PillTabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export default function StatusPillTabs<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: PillTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1 p-1 bg-stone-100 rounded-xl border border-[#E2E5E2] ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              active
                ? 'bg-white text-[#17201D] shadow-xs font-bold'
                : 'text-[#68736F] hover:text-[#17201D]'
            }`}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className={`ml-1.5 font-mono text-[11px] ${active ? 'text-[#087F5B]' : 'text-[#68736F]'}`}>
                ({opt.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
