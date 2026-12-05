'use client';

import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { toDateSafe } from '@/lib/orgTime';

export default function LiveTimerBadge({
  startAt,
  prefix = 'Elapsed',
  className = '',
}: {
  startAt: unknown;
  prefix?: string;
  className?: string;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const startDate = toDateSafe(startAt);
  if (!startDate) return null;

  const diffMins = Math.max(0, Math.floor((nowMs - startDate.getTime()) / 60_000));
  const hrs = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  const formatted = hrs > 0 ? `${hrs}h ${String(mins).padStart(2, '0')}m` : `${mins}m`;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 ${className}`}
    >
      <Clock className="w-3 h-3" />
      <span>{prefix}: {formatted}</span>
    </span>
  );
}
