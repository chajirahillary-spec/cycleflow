'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_ORG_TIMEZONE,
  formatOrgTime,
  getOrgDateString,
  getOrgLiveClockString,
  getOrgTimeString,
  getOrgTimeZoneLabel,
  toDateSafe,
} from '@/lib/orgTime';
import { Clock, RotateCcw, CheckCircle2, AlertTriangle, Calendar, Lock } from 'lucide-react';

export interface TimeSelectorProps {
  /** 24-hour "HH:mm" in organization timezone. */
  value: string;
  onChange: (value: string) => void;
  /** Wording & validation preset. */
  kind?: 'start' | 'return';
  /** Optional earliest allowed "HH:mm" (e.g. booking start time when choosing return time on same date). */
  min?: string | null;
  /** Optional organization timezone (IANA string, defaults to 'Africa/Nairobi'). */
  timezone?: string | null;
  /** Optional "YYYY-MM-DD" when the caller supports multi-day selection. */
  dateValue?: string;
  onDateChange?: (date: string) => void;
  /** Optional earliest allowed "YYYY-MM-DD". */
  minDate?: string | null;
  /** Allow times ahead of current wall-clock time (e.g. planned return / extensions / scheduled bookings). */
  allowFuture?: boolean;
  /** Optional actual rental start timestamp to clearly contrast with selected & system times. */
  actualStartAt?: Date | string | number | null;
  /** Whether staff/admin is allowed to adjust the time manually. Defaults to true. */
  canAdjust?: boolean;
  /** Optional custom field label. */
  label?: string;
  /** Optional callback fired when manual adjustment is confirmed/reset. */
  onAdjustmentConfirmedChange?: (confirmed: boolean) => void;
  /** Minutes in the future still tolerated as live clock drift. Default 2. */
  futureGraceMinutes?: number;
  /** Whether to show quick offset preset buttons (-30m, -15m, -5m, Use Now). Defaults to true. */
  showPresets?: boolean;
  disabled?: boolean;
  className?: string;
}

function toMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function fromMinutes(total: number): string {
  const clamped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function format12Hour(hhmm: string): string {
  const mins = toMinutes(hhmm);
  if (mins === null) return hhmm || '—';
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function split12Hour(hhmm: string): { hour12: number; minute: number; period: 'AM' | 'PM' } {
  const mins = toMinutes(hhmm);
  if (mins === null) return { hour12: 12, minute: 0, period: 'AM' };
  const h24 = Math.floor(mins / 60);
  const minute = mins % 60;
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute, period };
}

function combine12Hour(hour12: number, minute: number, period: 'AM' | 'PM'): string {
  const hClamped = Math.max(1, Math.min(12, hour12));
  const mClamped = Math.max(0, Math.min(59, minute));
  let h24 = hClamped % 12;
  if (period === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(mClamped).padStart(2, '0')}`;
}

/**
 * Returns `HH:mm` minimum time only if `start` falls on the same org-local date
 * as `selectedDate` (defaulting to today in `timezone`).
 */
export function getSameDayMinTime(
  start: Date | null | undefined,
  timezone?: string | null,
  selectedDate?: string | null
): string | null {
  if (!start || Number.isNaN(start.getTime())) return null;
  const tz = timezone || DEFAULT_ORG_TIMEZONE;
  const targetDate = selectedDate || getOrgDateString(new Date(), tz);
  return getOrgDateString(start, tz) === targetDate ? getOrgTimeString(start, tz) : null;
}

export interface TimeValidationOptions {
  kind?: 'start' | 'return';
  min?: string | null;
  futureGraceMinutes?: number;
  timezone?: string | null;
  dateValue?: string | null;
  minDate?: string | null;
  allowFuture?: boolean;
}

/**
 * Validates an `HH:mm` string (and optional `dateValue`). Returns `null` if valid,
 * or a clear user-facing error message.
 */
export function validateTimeValue(
  value: string,
  opts: TimeValidationOptions = {}
): string | null {
  const mins = toMinutes(value);
  if (mins === null) return 'Please choose a valid time.';

  const tz = opts.timezone || DEFAULT_ORG_TIMEZONE;
  const todayStr = getOrgDateString(new Date(), tz);
  const selectedDate = opts.dateValue || todayStr;

  if (opts.minDate && selectedDate < opts.minDate) {
    return `Selected date cannot be before ${opts.minDate}.`;
  }

  const grace = opts.futureGraceMinutes ?? 2;
  const nowMin = toMinutes(getOrgTimeString(new Date(), tz)) ?? 0;

  if (!opts.allowFuture) {
    if (selectedDate > todayStr) {
      return `Date cannot be in the future (${todayStr} is today).`;
    }
    if (selectedDate === todayStr && mins > nowMin + grace) {
      return opts.kind === 'return'
        ? `Return time cannot be in the future (current time is ${format12Hour(getOrgTimeString(new Date(), tz))}).`
        : `Start time cannot be in the future (current time is ${format12Hour(getOrgTimeString(new Date(), tz))}).`;
    }
  }

  if (opts.min) {
    const minM = toMinutes(opts.min);
    const sameAsMinDate = !opts.minDate || selectedDate === opts.minDate;
    if (minM !== null && sameAsMinDate && mins < minM) {
      return opts.kind === 'return'
        ? `Return time (${format12Hour(value)}) cannot be earlier than start time (${format12Hour(opts.min)}).`
        : `Time cannot be earlier than ${format12Hour(opts.min)}.`;
    }
  }

  return null;
}

export default function TimeSelector({
  value,
  onChange,
  kind = 'start',
  min = null,
  timezone = DEFAULT_ORG_TIMEZONE,
  dateValue,
  onDateChange,
  minDate = null,
  allowFuture = false,
  actualStartAt = null,
  canAdjust = true,
  label,
  onAdjustmentConfirmedChange,
  futureGraceMinutes = 2,
  showPresets = true,
  disabled = false,
  className = '',
}: TimeSelectorProps) {
  const tz = timezone || DEFAULT_ORG_TIMEZONE;
  const [nowStr, setNowStr] = useState(() => getOrgTimeString(new Date(), tz));
  const [todayStr, setTodayStr] = useState(() => getOrgDateString(new Date(), tz));
  const [nowLiveStr, setNowLiveStr] = useState(() => getOrgLiveClockString(new Date(), tz, false));
  const [nowMode, setNowMode] = useState(() => value === getOrgTimeString(new Date(), tz));
  const [manualConfirmed, setManualConfirmed] = useState(false);

  const tzLabel = useMemo(() => getOrgTimeZoneLabel(tz), [tz]);

  useEffect(() => {
    const refreshNow = () => {
      const n = new Date();
      setNowStr(getOrgTimeString(n, tz));
      setTodayStr(getOrgDateString(n, tz));
      setNowLiveStr(getOrgLiveClockString(n, tz, false));
    };
    refreshNow();
    const t = setInterval(refreshNow, 10_000);
    return () => clearInterval(t);
  }, [tz]);

  // Keep synced when `nowMode` is enabled and no custom date is in the past/future
  useEffect(() => {
    const activeDate = dateValue || todayStr;
    if (nowMode && !disabled && activeDate === todayStr && value !== nowStr) {
      onChange(nowStr);
    }
  }, [nowMode, nowStr, todayStr, dateValue, value, disabled, onChange]);

  const effectiveDate = dateValue || todayStr;
  const isToday = effectiveDate === todayStr;
  const selectedMin = toMinutes(value);
  const nowMin = toMinutes(nowStr) ?? 0;
  const deltaMins = selectedMin !== null && isToday ? selectedMin - nowMin : null;

  const isManuallyAdjusted =
    !isToday || (selectedMin !== null && Math.abs(selectedMin - nowMin) > 1);

  const error = validateTimeValue(value, {
    kind,
    min,
    futureGraceMinutes,
    timezone: tz,
    dateValue: effectiveDate,
    minDate,
    allowFuture,
  });

  const { hour12, minute, period } = useMemo(() => split12Hour(value), [value]);
  const actualStartDate = useMemo(() => toDateSafe(actualStartAt), [actualStartAt]);

  const emitManualChange = (nextHHMM: string, autoConfirm = false) => {
    setNowMode(false);
    setManualConfirmed(autoConfirm);
    onAdjustmentConfirmedChange?.(autoConfirm);
    onChange(nextHHMM);
  };

  const applyPreset = (offsetMinutes: number) => {
    if (disabled || !canAdjust) return;
    if (offsetMinutes === 0) {
      setNowMode(true);
      setManualConfirmed(true);
      onAdjustmentConfirmedChange?.(true);
      onDateChange?.(todayStr);
      onChange(nowStr);
      return;
    }
    const base = nowMin;
    const rawTarget = base + offsetMinutes;
    if (onDateChange) {
      // Handle crossing midnight cleanly when date switcher is available
      if (rawTarget < 0) {
        // clamp to 00:00 on current day unless needed
        emitManualChange(fromMinutes(Math.max(0, rawTarget)), true);
        return;
      }
      emitManualChange(fromMinutes(Math.min(1439, rawTarget)), true);
    } else {
      const clamped = Math.max(0, Math.min(1439, rawTarget));
      emitManualChange(fromMinutes(clamped), true);
    }
  };

  const handleConfirmManual = () => {
    setManualConfirmed(true);
    onAdjustmentConfirmedChange?.(true);
  };

  const deltaLabel = useMemo(() => {
    if (!isToday) return `Date set to ${effectiveDate}`;
    if (deltaMins === null || Math.abs(deltaMins) <= 1) return 'Matches live system time';
    const abs = Math.abs(deltaMins);
    const hrs = Math.floor(abs / 60);
    const rem = abs % 60;
    const mag = hrs > 0 ? `${hrs}h ${rem}m` : `${abs}m`;
    return deltaMins < 0 ? `${mag} earlier than now` : `${mag} later than now`;
  }, [isToday, effectiveDate, deltaMins]);

  const presets = allowFuture
    ? [
        { label: '-15m', offset: -15 },
        { label: 'Now', offset: 0 },
        { label: '+15m', offset: 15 },
        { label: '+30m', offset: 30 },
        { label: '+1h', offset: 60 },
      ]
    : [
        { label: '-30m', offset: -30 },
        { label: '-15m', offset: -15 },
        { label: '-5m', offset: -5 },
        { label: 'Use Now', offset: 0 },
      ];

  const resolvedTitle =
    label || (kind === 'return' ? 'Selected Return Time' : 'Booking Start Time');

  return (
    <div
      className={`rounded-xl border p-3.5 transition-colors ${
        error
          ? 'border-red-300 bg-red-50/40'
          : isManuallyAdjusted
          ? 'border-amber-300 bg-amber-50/30'
          : 'border-stone-200 bg-stone-50/70'
      } ${className}`}
    >
      {/* Top Status Strip: Current System Time vs Selected Time vs Actual Checkout */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-stone-200/80">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-white border border-stone-200 flex items-center justify-center text-emerald-700 shrink-0">
            <Clock className="w-3.5 h-3.5" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
              Current Time ({tzLabel})
            </p>
            <p className="text-xs font-mono font-bold text-stone-800">{nowLiveStr}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {actualStartDate && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-200/80 text-stone-700">
              Actual start: {formatOrgTime(actualStartDate, tz)}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
              isManuallyAdjusted
                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
            }`}
          >
            {isManuallyAdjusted ? (
              <>Manual adjustment</>
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3" /> Synced to now
              </>
            )}
          </span>
        </div>
      </div>

      {/* Selected Time Summary & Quick Current-Time Shortcut */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold text-stone-500">{resolvedTitle}</p>
          <p className="text-base font-bold text-stone-900 font-mono tracking-tight">
            {format12Hour(value)}
            {!isToday && (
              <span className="ml-2 text-xs font-sans font-semibold text-amber-700">
                ({effectiveDate})
              </span>
            )}
          </p>
          <p
            className={`text-[11px] font-medium ${
              isManuallyAdjusted ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {deltaLabel}
          </p>
        </div>

        {canAdjust && !disabled && isManuallyAdjusted && (
          <button
            type="button"
            onClick={() => applyPreset(0)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors shadow-xs"
          >
            <RotateCcw className="w-3 h-3" />
            Reset to Now ({nowLiveStr})
          </button>
        )}
      </div>

      {/* Interactive Picker (Hour / Minute / AM-PM + Optional Date + Quick Presets) */}
      {!canAdjust ? (
        <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-stone-100 border border-stone-200 px-3 py-2 text-xs text-stone-600">
          <Lock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
          <span>Automatic system timestamp applied. Time override is restricted to authorized staff.</span>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          {/* Explicit Hour / Minute / AM-PM / Optional Date Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {onDateChange && (
              <label className="flex items-center gap-1.5 bg-white border border-stone-300 rounded-lg px-2 py-1.5 text-xs font-medium text-stone-800">
                <Calendar className="w-3.5 h-3.5 text-stone-400" />
                <input
                  type="date"
                  value={effectiveDate}
                  min={minDate || undefined}
                  max={!allowFuture ? todayStr : undefined}
                  disabled={disabled}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setNowMode(false);
                    setManualConfirmed(false);
                    onAdjustmentConfirmedChange?.(false);
                    onDateChange(e.target.value);
                  }}
                  className="bg-transparent outline-none text-xs font-mono font-semibold text-stone-900"
                />
              </label>
            )}

            <div className="flex items-center gap-1 bg-white border border-stone-300 rounded-lg px-2 py-1 shadow-2xs">
              <select
                aria-label="Hour"
                value={hour12}
                disabled={disabled}
                onChange={(e) =>
                  emitManualChange(combine12Hour(Number(e.target.value), minute, period), false)
                }
                className="bg-transparent text-sm font-mono font-bold text-stone-900 outline-none py-0.5 cursor-pointer"
              >
                {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}
                  </option>
                ))}
              </select>
              <span className="text-sm font-bold text-stone-400">:</span>
              <select
                aria-label="Minute"
                value={minute}
                disabled={disabled}
                onChange={(e) =>
                  emitManualChange(combine12Hour(hour12, Number(e.target.value), period), false)
                }
                className="bg-transparent text-sm font-mono font-bold text-stone-900 outline-none py-0.5 cursor-pointer"
              >
                {Array.from({ length: 60 }, (_, idx) => (
                  <option key={idx} value={idx}>
                    {String(idx).padStart(2, '0')}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex rounded-lg border border-stone-300 bg-white p-0.5">
              {(['AM', 'PM'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={disabled}
                  onClick={() => emitManualChange(combine12Hour(hour12, minute, p), false)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                    period === p
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Offset Presets */}
          {showPresets && (
            <div className="flex flex-wrap items-center gap-1.5">
              {presets.map((p) => {
                const isNowBtn = p.offset === 0;
                const active = isNowBtn && !isManuallyAdjusted;
                return (
                  <button
                    key={p.label}
                    type="button"
                    disabled={disabled}
                    onClick={() => applyPreset(p.offset)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : isNowBtn
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                    } disabled:opacity-50`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Confirmation of manual adjustment when altered away from current live time */}
          {isManuallyAdjusted && !error && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-amber-900">
                {manualConfirmed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                )}
                <span>
                  {manualConfirmed
                    ? `Manual time confirmed (${format12Hour(value)}).`
                    : `Adjusted from live time (${nowLiveStr} → ${format12Hour(value)}).`}
                </span>
              </div>
              {!manualConfirmed && (
                <button
                  type="button"
                  onClick={handleConfirmManual}
                  className="px-2 py-0.5 rounded bg-amber-700 text-white text-[11px] font-bold hover:bg-amber-800 transition-colors"
                >
                  Confirm Adjustment
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="mt-2 text-xs font-semibold text-red-700 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
