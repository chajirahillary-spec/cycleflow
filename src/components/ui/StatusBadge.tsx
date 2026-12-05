'use client';

import React from 'react';

export type BadgeTone = 'emerald' | 'amber' | 'red' | 'blue' | 'slate';

const TONE_MAP: Record<BadgeTone, string> = {
  emerald: 'bg-[#EAF7F2] text-[#087F5B] border-[#087F5B]/20',
  amber: 'bg-[#FFF6E3] text-[#B7791F] border-[#B7791F]/25',
  red: 'bg-[#FDECEC] text-[#C24141] border-[#C24141]/25',
  blue: 'bg-[#EEF4FA] text-[#2563A6] border-[#2563A6]/20',
  slate: 'bg-stone-100 text-stone-700 border-stone-200',
};

export function inferStatusTone(status?: string | null): BadgeTone {
  const s = String(status || '').toUpperCase();
  if (['AVAILABLE', 'COMPLETED', 'PAID', 'ACTIVE', 'CONFIRMED', 'RETURNED'].includes(s)) {
    return 'emerald';
  }
  if (['PENDING', 'PAYMENT_PENDING', 'HOLD', 'INSPECTION', 'PARTIAL', 'SCHEDULED'].includes(s)) {
    return 'amber';
  }
  if (['DAMAGED', 'LOST', 'MISSING', 'CANCELLED', 'FAILED', 'OVERDUE', 'MAINTENANCE'].includes(s)) {
    return 'red';
  }
  if (['RENTED', 'IN_PROGRESS', 'RESERVED', 'GROUP_RIDE_RESERVED'].includes(s)) {
    return 'blue';
  }
  return 'slate';
}

export default function StatusBadge({
  label,
  tone,
  className = '',
}: {
  label: string;
  tone?: BadgeTone;
  className?: string;
}) {
  const resolved = tone || inferStatusTone(label);
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border whitespace-nowrap ${TONE_MAP[resolved]} ${className}`}
    >
      {label}
    </span>
  );
}
