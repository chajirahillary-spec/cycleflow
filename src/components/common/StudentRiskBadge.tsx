'use client';

import React from 'react';
import { ShieldCheck, AlertTriangle, ShieldAlert, Sparkles, UserCheck } from 'lucide-react';

interface StudentRiskBadgeProps {
  totalRentals?: number;
  unpaidBalance?: number;
  isOverdue?: boolean;
  className?: string;
}

export default function StudentRiskBadge({
  totalRentals = 0,
  unpaidBalance = 0,
  isOverdue = false,
  className = '',
}: StudentRiskBadgeProps) {
  if (isOverdue) {
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 animate-pulse ${className}`}>
        <ShieldAlert className="w-3 h-3 text-rose-600 shrink-0" />
        Overdue Active
      </span>
    );
  }

  if (unpaidBalance > 0) {
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 ${className}`}>
        <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0" />
        KES {unpaidBalance.toLocaleString()} Due
      </span>
    );
  }

  if (totalRentals >= 15) {
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 ${className}`}>
        <Sparkles className="w-3 h-3 text-emerald-600 shrink-0" />
        Top Rider ({totalRentals})
      </span>
    );
  }

  if (totalRentals >= 5) {
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 ${className}`}>
        <ShieldCheck className="w-3 h-3 text-blue-600 shrink-0" />
        Trusted ({totalRentals})
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-stone-100 text-stone-700 border border-stone-200 ${className}`}>
      <UserCheck className="w-3 h-3 text-stone-500 shrink-0" />
      Rider
    </span>
  );
}
