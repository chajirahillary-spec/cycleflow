'use client';

import React from 'react';

export type StatAccent = 'emerald' | 'blue' | 'amber' | 'red' | 'slate';

const ACCENT_BAR: Record<StatAccent, string> = {
  emerald: 'bg-[#087F5B]',
  blue: 'bg-[#2563A6]',
  amber: 'bg-[#B7791F]',
  red: 'bg-[#C24141]',
  slate: 'bg-[#174A3A]',
};

const ACCENT_PILL: Record<StatAccent, string> = {
  emerald: 'text-[#087F5B] bg-[#EAF7F2] border-[#087F5B]/15',
  blue: 'text-[#2563A6] bg-[#EEF4FA] border-[#2563A6]/15',
  amber: 'text-[#B7791F] bg-[#FFF6E3] border-[#B7791F]/20',
  red: 'text-[#C24141] bg-[#FDECEC] border-[#C24141]/20',
  slate: 'text-[#174A3A] bg-stone-100 border-stone-200',
};

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  pillText?: string;
  accent?: StatAccent;
  hint?: string;
  className?: string;
}

export default function StatCard({
  label,
  value,
  unit,
  pillText,
  accent = 'emerald',
  hint,
  className = '',
}: StatCardProps) {
  return (
    <div
      className={`bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between ${className}`}
    >
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${ACCENT_BAR[accent]}`} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">
          {label}
        </p>
        {pillText && (
          <span
            className={`text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap border ${ACCENT_PILL[accent]}`}
          >
            {pillText}
          </span>
        )}
      </div>
      <div className="mt-2 sm:mt-3">
        <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
          {value}
          {unit && (
            <span className="text-xs sm:text-sm font-normal text-[#68736F] font-sans ml-1">
              {unit}
            </span>
          )}
        </p>
        {hint && <p className="text-[11px] text-[#68736F] mt-1">{hint}</p>}
      </div>
    </div>
  );
}
