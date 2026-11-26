'use client';

import { useEffect, useMemo, useState } from 'react';
import { Clock, Minus, Plus, RefreshCw } from 'lucide-react';
import { getKenyaTimeString, getKenyaDateString } from '@/lib/kenyaTime';

export interface TimeSelectorProps {
  /** 24-hour "HH:mm" in Kenya time (today). */
  value: string;
  onChange: (value: string) => void;
  /** Wording used in the summary line. */
  kind?: 'start' | 'return';
  /** Optional earliest allowed "HH:mm" (e.g. the booking start time when choosing a return time). */
  min?: string | null;
  /** Minutes in the future that are still tolerated (clock drift between devices). Default 2. */
  futureGraceMinutes?: number;
  disabled?: boolean;
  className?: string;
}

function toMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "13:05" -> "1:05 PM" */
export function formatTime12h(hhmm: string): string {
  const total = toMinutes(hhmm);
  if (total === null) return hhmm;
  const h24 = Math.floor(total / 60);
  const m = total % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Earliest allowed "HH:mm" for a return time: the ride's start time when it started today (Kenya time),
 * otherwise null (no lower bound within today).
 */
export function getSameDayMinTime(start: Date | null | undefined): string | null {
  if (!start || isNaN(start.getTime())) return null;
  return getKenyaDateString(start) === getKenyaDateString() ? getKenyaTimeString(start) : null;
}

export interface TimeValidationOptions {
  min?: string | null;
  futureGraceMinutes?: number;
}

/**
 * Returns an error message when the time cannot be used, otherwise null.
 */
export function validateTimeValue(value: string, opts: TimeValidationOptions = {}): string | null {
  const v = toMinutes(value);
  if (v === null) return 'Choose a valid time.';
  const nowMin = toMinutes(getKenyaTimeString()) ?? 0;
  const grace = opts.futureGraceMinutes ?? 2;
  if (v > nowMin + grace) return 'That time is in the future. Choose a time that has already passed, or tap "Now".';
  const minMin = toMinutes(opts.min ?? null);
  if (minMin !== null && v < minMin) return `Time can't be earlier than ${formatTime12h(opts.min as string)}.`;
  return null;
}

const PRESET_OFFSETS = [
  { label: 'Now (Current time)', offset: 0 },
  { label: '10 min ago (-10m)', offset: -10 },
  { label: '20 min ago (-20m)', offset: -20 },
  { label: '30 min ago (-30m)', offset: -30 },
  { label: '40 min ago (-40m)', offset: -40 },
  { label: '50 min ago (-50m)', offset: -50 },
  { label: '1 hour ago (-60m)', offset: -60 },
  { label: '1h 30m ago (-90m)', offset: -90 },
  { label: '2 hours ago (-120m)', offset: -120 },
  { label: '+10 min from now (+10m)', offset: 10 },
  { label: '+20 min from now (+20m)', offset: 20 },
  { label: '+30 min from now (+30m)', offset: 30 },
];

/**
 * Simple, station-friendly time input widget:
 *  - Clear time display with live/Now badge.
 *  - Stepper buttons for -10 min, Now, and +10 min.
 *  - Clean dropdown for preset 10-minute +/- offsets.
 *  - Minimal custom input fallback if exact minute is needed.
 */
export default function TimeSelector({
  value,
  onChange,
  kind = 'start',
  min = null,
  futureGraceMinutes = 2,
  disabled = false,
  className = '',
}: TimeSelectorProps) {
  const [nowStr, setNowStr] = useState(() => getKenyaTimeString());
  const [nowMode, setNowMode] = useState(() => value === getKenyaTimeString());
  const [showCustom, setShowCustom] = useState(false);

  // Keep current time updated every 15s
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowStr(getKenyaTimeString());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  // In Now mode, keep value pinned to current time
  useEffect(() => {
    if (nowMode && value !== nowStr) {
      onChange(nowStr);
    }
  }, [nowMode, nowStr, value, onChange]);

  const nowMin = toMinutes(nowStr) ?? 0;
  const minMin = toMinutes(min);
  const valueMin = toMinutes(value) ?? nowMin;
  const earliest = minMin ?? 0;
  const latest = Math.min(23 * 60 + 59, nowMin + futureGraceMinutes);

  const error = useMemo(
    () => validateTimeValue(value, { min, futureGraceMinutes }),
    [value, min, futureGraceMinutes, nowStr]
  );

  const handleStep = (deltaMinutes: number) => {
    if (disabled) return;
    setNowMode(false);
    const target = Math.max(earliest, Math.min(latest, valueMin + deltaMinutes));
    onChange(fromMinutes(target));
  };

  const handleSetNow = () => {
    if (disabled) return;
    setNowMode(true);
    setShowCustom(false);
    onChange(nowStr);
  };

  const handleSelectPreset = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === 'custom') {
      setNowMode(false);
      setShowCustom(true);
      return;
    }
    const offset = Number(val);
    if (offset === 0) {
      handleSetNow();
    } else {
      setNowMode(false);
      setShowCustom(false);
      const target = Math.max(earliest, Math.min(latest, nowMin + offset));
      onChange(fromMinutes(target));
    }
  };

  const diffFromNow = nowMin - valueMin;
  const isCurrentTime = nowMode || Math.abs(diffFromNow) < 1;

  // Determine current matching preset value for the dropdown
  const currentPresetValue = useMemo(() => {
    if (showCustom) return 'custom';
    if (isCurrentTime) return '0';
    const match = PRESET_OFFSETS.find((p) => p.offset !== 0 && nowMin + p.offset === valueMin);
    return match ? String(match.offset) : 'custom';
  }, [showCustom, isCurrentTime, nowMin, valueMin]);

  return (
    <div className={`space-y-2 ${className}`}>
      {/* Primary Control Bar */}
      <div className="flex items-center gap-2">
        {/* Step -10 min */}
        <button
          type="button"
          disabled={disabled || valueMin - 10 < earliest}
          onClick={() => handleStep(-10)}
          className="h-10 px-3 flex items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer shrink-0"
          title="Subtract 10 minutes (-10m)"
        >
          <Minus className="w-3.5 h-3.5" />
          <span>10m</span>
        </button>

        {/* Selected Time Display & Reset to Now */}
        <button
          type="button"
          disabled={disabled}
          onClick={handleSetNow}
          className={`flex-1 h-10 px-3 rounded-xl border flex items-center justify-between text-xs font-bold transition-all cursor-pointer shadow-xs ${
            isCurrentTime
              ? 'bg-[#174A3A] border-[#174A3A] text-white'
              : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-50'
          }`}
          title="Click to set to current time (Now)"
        >
          <span className="flex items-center gap-1.5 truncate">
            <Clock className={`w-3.5 h-3.5 ${isCurrentTime ? 'text-emerald-300' : 'text-stone-400'}`} />
            <span className="font-mono text-sm tracking-tight">{formatTime12h(value)}</span>
          </span>
          {isCurrentTime ? (
            <span className="px-1.5 py-0.5 rounded bg-emerald-700/80 text-[10px] uppercase tracking-wider text-emerald-100 font-bold">
              Now
            </span>
          ) : (
            <span className="text-[10px] text-stone-500 font-normal flex items-center gap-1">
              <RefreshCw className="w-2.5 h-2.5 text-stone-400" /> Reset Now
            </span>
          )}
        </button>

        {/* Step +10 min */}
        <button
          type="button"
          disabled={disabled || valueMin + 10 > latest}
          onClick={() => handleStep(10)}
          className="h-10 px-3 flex items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer shrink-0"
          title="Add 10 minutes (+10m)"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>10m</span>
        </button>
      </div>

      {/* Preset 10-Minute Dropdown */}
      <div className="flex items-center gap-2">
        <select
          value={currentPresetValue}
          onChange={handleSelectPreset}
          disabled={disabled}
          className="w-full h-9 px-3 bg-stone-50 border border-stone-300 rounded-lg text-xs font-medium text-stone-700 focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] cursor-pointer"
        >
          <option value="0">Now — {formatTime12h(nowStr)}</option>
          <optgroup label="Past 10-Minute Offsets">
            <option value="-10">10 min ago ({formatTime12h(fromMinutes(nowMin - 10))})</option>
            <option value="-20">20 min ago ({formatTime12h(fromMinutes(nowMin - 20))})</option>
            <option value="-30">30 min ago ({formatTime12h(fromMinutes(nowMin - 30))})</option>
            <option value="-40">40 min ago ({formatTime12h(fromMinutes(nowMin - 40))})</option>
            <option value="-50">50 min ago ({formatTime12h(fromMinutes(nowMin - 50))})</option>
            <option value="-60">1 hour ago ({formatTime12h(fromMinutes(nowMin - 60))})</option>
            <option value="-90">1 hr 30m ago ({formatTime12h(fromMinutes(nowMin - 90))})</option>
            <option value="-120">2 hours ago ({formatTime12h(fromMinutes(nowMin - 120))})</option>
          </optgroup>
          <optgroup label="Forward Offsets">
            <option value="10">+10 min ({formatTime12h(fromMinutes(nowMin + 10))})</option>
            <option value="20">+20 min ({formatTime12h(fromMinutes(nowMin + 20))})</option>
            <option value="30">+30 min ({formatTime12h(fromMinutes(nowMin + 30))})</option>
          </optgroup>
          <option value="custom">Custom time entry...</option>
        </select>
      </div>

      {/* Minimal Custom Input (Only shown if custom selected) */}
      {showCustom && (
        <div className="p-2.5 rounded-xl bg-stone-100/80 border border-stone-200 flex items-center justify-between gap-3">
          <label className="text-[11px] font-semibold text-stone-600">Exact Time (HH:mm):</label>
          <input
            type="time"
            value={value}
            disabled={disabled}
            onChange={(e) => {
              if (e.target.value) {
                setNowMode(false);
                onChange(e.target.value);
              }
            }}
            className="px-2 py-1 bg-white border border-stone-300 rounded-lg text-xs font-mono font-bold text-stone-900 focus:outline-none focus:ring-1 focus:ring-[#174A3A]"
          />
        </div>
      )}

      {/* Status Summary */}
      {error ? (
        <p className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1" role="alert">
          {error}
        </p>
      ) : (
        <p className="text-[11px] text-stone-500 flex items-center justify-between px-1">
          <span>
            {kind === 'start' ? 'Starts at' : 'Returned at'}:{' '}
            <strong className="text-stone-800 font-mono">{formatTime12h(value)}</strong>
          </span>
          <span className="text-[10px] text-stone-400">
            {isCurrentTime
              ? 'Real-time (Now)'
              : diffFromNow > 0
              ? `${diffFromNow}m ago`
              : `${Math.abs(diffFromNow)}m ahead`}
          </span>
        </p>
      )}
    </div>
  );
}
