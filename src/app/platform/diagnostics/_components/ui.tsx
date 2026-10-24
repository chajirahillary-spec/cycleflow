'use client';

import React from 'react';
import type { Severity } from './types';

export const SEVERITY_STYLES: Record<Severity, { label: string; chip: string; dot: string }> = {
  P0: { label: 'P0 · Critical', chip: 'bg-red-50 text-red-700 border-red-200', dot: 'bg-red-600' },
  P1: { label: 'P1 · High', chip: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-600' },
  P2: { label: 'P2 · Medium', chip: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500' },
  P3: { label: 'P3 · Low', chip: 'bg-stone-100 text-stone-600 border-stone-200', dot: 'bg-stone-400' },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.P3;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-bold font-mono ${s.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {severity}
    </span>
  );
}

const STATUS_STYLES: Record<string, string> = {
  NEW: 'bg-blue-50 text-blue-700 border-blue-200',
  TRIAGED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  DIAGNOSED: 'bg-purple-50 text-purple-700 border-purple-200',
  PROPOSED: 'bg-amber-50 text-amber-800 border-amber-200',
  REGRESSED: 'bg-rose-50 text-rose-700 border-rose-200',
  RESOLVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  IGNORED: 'bg-stone-100 text-stone-500 border-stone-200',
  SNOOZED: 'bg-stone-100 text-stone-600 border-stone-200',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? 'bg-stone-100 text-stone-600 border-stone-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wider ${cls}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function Sparkline({ data, color = '#087F5B' }: { data: number[]; color?: string }) {
  const w = 84;
  const h = 22;
  const max = Math.max(1, ...data);
  const step = data.length > 1 ? w / (data.length - 1) : w;
  const pts = data.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 3) - 1.5).toFixed(1)}`).join(' ');
  const total = data.reduce((a, b) => a + b, 0);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${total} occurrences in the last ${data.length} hours`}>
      {total === 0 ? (
        <line x1="0" y1={h - 1.5} x2={w} y2={h - 1.5} stroke="#E2E5E2" strokeWidth="1" />
      ) : (
        <polyline fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" points={pts} />
      )}
    </svg>
  );
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function Card({
  title,
  children,
  className = '',
  right,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  right?: React.ReactNode;
}) {
  return (
    <section className={`bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden ${className}`}>
      {(title || right) && (
        <header className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2E5E2]/80 bg-[#F8F9F8]">
          {title && <h3 className="text-xs font-semibold uppercase tracking-wider text-[#17201D] font-mono">{title}</h3>}
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = 'default',
  accentColor = '#087F5B',
  badge,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'default' | 'bad' | 'warn' | 'good';
  accentColor?: string;
  badge?: string;
}) {
  const barColor =
    tone === 'bad' ? 'bg-[#E03131]' : tone === 'warn' ? 'bg-[#F59F00]' : tone === 'good' ? 'bg-[#087F5B]' : 'bg-[#2563A6]';

  return (
    <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${barColor}`} />
      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
        <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">{label}</p>
        {badge && (
          <span className="text-[9px] sm:text-[10px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-2 py-0.5 rounded-full border border-[#087F5B]/15 whitespace-nowrap font-mono">
            {badge}
          </span>
        )}
      </div>
      <div className="mt-2 sm:mt-3">
        <div className="text-xl sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
          {value}
        </div>
        {hint && <p className="mt-1 text-[11px] text-[#68736F] truncate">{hint}</p>}
      </div>
    </div>
  );
}
