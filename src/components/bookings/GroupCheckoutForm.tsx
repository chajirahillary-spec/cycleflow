'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Briefcase,
  CheckCircle2,
  CheckSquare,
  FileText,
  GraduationCap,
  Key,
  Laptop,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Square,
  Trash2,
  Users,
  Watch,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { Bike, GroupPaymentMode } from '@/lib/types';
import TimeSelector, { validateTimeValue } from '@/components/common/TimeSelector';
import CustomerAllocationCard from '@/components/bookings/CustomerAllocationCard';
import { getKenyaDateString, getKenyaTimeString, toKenyaISOString } from '@/lib/kenyaTime';
import { getFastIdToken } from '@/lib/swrCache';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import {
  GROUP_ID_TYPES,
  GROUP_RISK_STATEMENT,
  GroupCheckoutConfig,
  suggestedCollateralItems,
} from '@/lib/groupCheckout';

export const COMMON_COLLATERAL_PRESETS = [
  { id: 'student_id', label: 'University / Student ID Card', icon: GraduationCap },
  { id: 'backpack', label: 'Backpack / School Bag', icon: Briefcase },
  { id: 'laptop_bag', label: 'Laptop / Tablet Bag', icon: Laptop },
  { id: 'smartphone', label: 'Smartphone / Mobile Device', icon: Smartphone },
  { id: 'keys', label: 'Car / House / Room Keys', icon: Key },
  { id: 'second_id', label: 'National ID / Driving License', icon: FileText },
  { id: 'cash_deposit', label: 'Cash Security Deposit', icon: Banknote },
  { id: 'watch_valuable', label: 'Wristwatch / Jacket / Valuables', icon: Watch },
] as const;

interface GroupCheckoutFormProps {
  businessId: string;
  /** Bikes that are currently AVAILABLE. */
  bikes: Bike[];
  config: GroupCheckoutConfig;
  onSuccess: (info: { groupCode: string; bikeCount: number }) => void;
  onCancel?: () => void;
}

const inputCls =
  'block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all';

/**
 * Group Check-Out form: dispatch many bikes under ONE registered leader who is liable for the whole group.
 * Rendered inside the New Booking drawer when the organization has Group Check-Out enabled.
 */
export default function GroupCheckoutForm({ businessId, bikes, config, onSuccess, onCancel }: GroupCheckoutFormProps) {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showError } = useToast();
  const tz = currentBusiness?.timezone;
  const bizHourly = currentBusiness?.settings?.pricing?.hourlyRate || 50;

  // Leader
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [regNo, setRegNo] = useState('');
  const [email, setEmail] = useState('');
  const [headcount, setHeadcount] = useState('');
  const [searchingLeader, setSearchingLeader] = useState(false);
  const [leaderFound, setLeaderFound] = useState<{ loyaltyPoints?: number; totalRentals?: number } | null>(null);
  const lastLookedUpRef = useRef('');

  // Bikes
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bikeSearch, setBikeSearch] = useState('');
  const [autoPickCount, setAutoPickCount] = useState(3);

  // Rental & Time
  const [rentalType, setRentalType] = useState<'hourly' | 'daily'>('hourly');
  const [startTime, setStartTime] = useState(() => getKenyaTimeString(new Date(), tz));
  const [hasExpectedReturn, setHasExpectedReturn] = useState(false);
  const [expectedReturnTime, setExpectedReturnTime] = useState('');
  const [notes, setNotes] = useState('');

  // Flexible Group Payment Arrangement
  const [paymentMode, setPaymentMode] = useState<GroupPaymentMode>('LEADER_PAYS_ALL');
  const [participantMap, setParticipantMap] = useState<
    Record<string, { name: string; phone: string; isLeader: boolean }>
  >({});
  const [customSplits, setCustomSplits] = useState<
    Array<{ payerType: 'LEADER' | 'PARTICIPANT' | 'CUSTOM_PAYER'; payerName: string; payerPhone: string; allocatedAmount: string }>
  >([
    { payerType: 'LEADER', payerName: 'Group Leader', payerPhone: '', allocatedAmount: '' },
    { payerType: 'CUSTOM_PAYER', payerName: 'Co-Payer 2', payerPhone: '', allocatedAmount: '' },
  ]);

  // Collateral
  const [idType, setIdType] = useState<string>(GROUP_ID_TYPES[0]);
  const [idNumber, setIdNumber] = useState('');
  const [presetItems, setPresetItems] = useState<Record<string, { checked: boolean; tag: string }>>({
    student_id: { checked: true, tag: '' },
    backpack: { checked: true, tag: '' },
  });
  const [customItems, setCustomItems] = useState<{ description: string; tag: string }[]>([]);

  const [ack, setAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allocationOverrideReason, setAllocationOverrideReason] = useState('');

  // Drop selections for bikes that stopped being available (e.g. rented by another station terminal)
  useEffect(() => {
    const available = new Set(bikes.map((b) => b.id));
    setSelectedIds((prev) => (prev.every((id) => available.has(id)) ? prev : prev.filter((id) => available.has(id))));
  }, [bikes]);

  // Auto-fill leader details once a complete valid phone number is typed
  useEffect(() => {
    const norm = normalizeKenyanPhone(phone);
    if (!norm.isValid) {
      setLeaderFound(null);
      lastLookedUpRef.current = '';
      return;
    }
    if (lastLookedUpRef.current === norm.local) return;
    const controller = new AbortController();
    setSearchingLeader(true);
    (async () => {
      try {
        const token = await getFastIdToken(user).catch(() => null);
        const headers: Record<string, string> = { 'x-business-id': businessId };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(
          `/api/customers/lookup?${new URLSearchParams({ businessId, phone: norm.local }).toString()}`,
          { headers, signal: controller.signal }
        );
        if (!res.ok) throw new Error('Lookup failed');
        const data = await res.json();
        if (controller.signal.aborted) return;
        lastLookedUpRef.current = norm.local;
        const matched = data?.customer || data?.candidates?.[0] || null;
        if (data?.found && matched) {
          setLeaderFound({ loyaltyPoints: matched.loyaltyPoints, totalRentals: matched.totalRentals });
          if (matched.name && matched.name !== 'Rider') setName(matched.name);
          if (matched.registrationNumber) setRegNo(matched.registrationNumber);
          if (matched.email) setEmail(matched.email);
        } else {
          setLeaderFound(null);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') console.error('Group leader auto-fill error:', err);
      } finally {
        if (!controller.signal.aborted) setSearchingLeader(false);
      }
    })();
    return () => controller.abort();
  }, [phone, businessId, user]);

  const filteredBikes = useMemo(() => {
    const q = bikeSearch.trim().toLowerCase();
    const sorted = [...bikes].sort((a, b) => String(a.bikeCode).localeCompare(String(b.bikeCode), undefined, { numeric: true }));
    if (!q) return sorted;
    return sorted.filter(
      (b) =>
        String(b.bikeCode).toLowerCase().includes(q) ||
        String(b.name || '').toLowerCase().includes(q) ||
        String(b.category || '').toLowerCase().includes(q)
    );
  }, [bikes, bikeSearch]);

  const atCap = selectedIds.length >= config.maxBikes;

  const toggleBike = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= config.maxBikes) return prev;
      return [...prev, id];
    });
  };

  const autoPick = () => {
    const room = Math.max(0, Math.min(autoPickCount, config.maxBikes - selectedIds.length));
    const picks = [...bikes]
      .filter((b) => !selectedIds.includes(b.id))
      .sort((a, b) => (a.totalRentals || 0) - (b.totalRentals || 0))
      .slice(0, room)
      .map((b) => b.id);
    if (picks.length === 0) return;
    setSelectedIds((prev) => [...prev, ...picks]);
  };

  const togglePreset = (id: string) => {
    setPresetItems((prev) => {
      const current = prev[id] || { checked: false, tag: '' };
      return {
        ...prev,
        [id]: { ...current, checked: !current.checked },
      };
    });
  };

  const updatePresetTag = (id: string, tag: string) => {
    setPresetItems((prev) => {
      const current = prev[id] || { checked: false, tag: '' };
      return {
        ...prev,
        [id]: { ...current, tag },
      };
    });
  };

  const tickedPresets = useMemo(() => {
    return Object.entries(presetItems)
      .filter(([_, val]) => val.checked)
      .map(([presetId, val]) => {
        const p = COMMON_COLLATERAL_PRESETS.find((x) => x.id === presetId);
        return {
          description: p ? p.label : presetId,
          tag: val.tag.trim() || null,
        };
      });
  }, [presetItems]);

  const filledCustom = useMemo(() => {
    return customItems
      .filter((i) => i.description.trim())
      .map((i) => ({ description: i.description.trim(), tag: i.tag.trim() || null }));
  }, [customItems]);

  const allCollateralItems = useMemo(() => [...tickedPresets, ...filledCustom], [tickedPresets, filledCustom]);
  const suggested = suggestedCollateralItems(selectedIds.length, config.minCollateralItems);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const phoneNorm = normalizeKenyanPhone(phone);
    if (!name.trim() || !phone.trim()) return setError('Enter the group leader’s name and phone number.');
    if (selectedIds.length < 2) return setError('Select at least 2 bikes for a group.');
    if (selectedIds.length > config.maxBikes) return setError(`A group can have at most ${config.maxBikes} bikes.`);
    const people = Math.floor(Number(headcount));
    if (!Number.isFinite(people) || people < 1) return setError('Enter how many people are in the group.');
    const timeErr = validateTimeValue(startTime, { timezone: tz });
    if (timeErr) return setError(timeErr);
    if (hasExpectedReturn && expectedReturnTime) {
      const expErr = validateTimeValue(expectedReturnTime, {
        kind: 'return',
        min: startTime,
        timezone: tz,
        allowFuture: true,
      });
      if (expErr) return setError(expErr);
    }

    const estimatedPerBike = rentalType === 'daily' ? 300 : bizHourly;
    const estimatedTotal = Number((estimatedPerBike * selectedIds.length).toFixed(2));
    if (paymentMode === 'CUSTOM_SPLIT') {
      const splitSum = customSplits.reduce((s, r) => s + (Number(r.allocatedAmount) || 0), 0);
      if (customSplits.length === 0 || Math.abs(splitSum - estimatedTotal) > 1) {
        return setError(
          `Custom split allocations (KES ${splitSum.toFixed(0)}) must equal estimated initial total (KES ${estimatedTotal.toFixed(0)}).`
        );
      }
    }

    if (!idNumber.trim()) return setError('Record the leader’s ID document number — it is held as collateral.');
    if (allCollateralItems.length < config.minCollateralItems) {
      return setError(
        `Hold at least ${config.minCollateralItems} additional item${config.minCollateralItems > 1 ? 's' : ''} (e.g. phone, bag, student ID) besides the ID.`
      );
    }
    if (!ack) return setError('Confirm the group risk acknowledgement before dispatching.');
    if (!user) return setError('You are signed out. Please sign in again.');

    setSubmitting(true);
    try {
      const token = await getFastIdToken(user);
      const today = getKenyaDateString(new Date(), tz);
      const scheduledStartAt = toKenyaISOString(today, startTime, tz);
      const expectedReturnAt =
        hasExpectedReturn && expectedReturnTime
          ? toKenyaISOString(today, expectedReturnTime, tz)
          : undefined;

      const participantsPayload = selectedIds.map((id, idx) => {
        const entry = participantMap[id];
        return {
          bikeId: id,
          isLeader: entry ? entry.isLeader : idx === 0,
          name: (entry?.name || (idx === 0 ? name.trim() : `Participant ${idx + 1}`)).trim(),
          phone: (entry?.phone || (idx === 0 ? phoneNorm.local || phone.trim() : '')).trim() || null,
        };
      });

      const customSplitsPayload =
        paymentMode === 'CUSTOM_SPLIT'
          ? customSplits.map((s) => ({
              payerType: s.payerType,
              payerName: s.payerName.trim() || 'Payer',
              payerPhone: s.payerPhone.trim() || null,
              allocatedAmount: Number(s.allocatedAmount) || 0,
            }))
          : undefined;

      const res = await fetch('/api/group-checkouts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          leader: {
            name: name.trim(),
            phone: phoneNorm.isValid ? phoneNorm.local : phone.trim(),
            email: email.trim() || null,
            registrationNumber: regNo.trim() || null,
          },
          bikeIds: selectedIds,
          declaredHeadcount: people,
          rentalType,
          scheduledStartAt,
          expectedReturnAt,
          paymentMode,
          participants: participantsPayload,
          customSplits: customSplitsPayload,
          allocationOverrideReason: allocationOverrideReason.trim() || undefined,
          collateral: {
            idType,
            idNumber: idNumber.trim(),
            items: allCollateralItems,
          },
          riskAcknowledged: true,
          notes: notes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to dispatch the group.');
      onSuccess({ groupCode: data.groupCode, bikeCount: selectedIds.length });
    } catch (err: any) {
      console.error('Group check-out error:', err);
      setError(err.message || 'Failed to dispatch the group.');
      showError(err.message || 'Failed to dispatch the group.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 overflow-y-auto p-6 sidebar-scrollbar space-y-6">
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <p className="text-xs text-red-800">{error}</p>
          </div>
        )}

        {/* Risk banner */}
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex gap-2.5">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 space-y-1">
            <p className="font-bold">Group ride: you only register the leader</p>
            <p>{GROUP_RISK_STATEMENT}</p>
          </div>
        </div>

        {/* Leader */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h3 className="text-xs font-bold text-stone-400 uppercase tracking-wider">Group Leader (liable for all bikes)</h3>
            {searchingLeader && (
              <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 animate-pulse">
                <RefreshCw className="w-3 h-3 animate-spin" /> Auto-filling…
              </span>
            )}
          </div>
          {leaderFound && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              Returning customer · {leaderFound.totalRentals || 0} past rides
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">Leader Phone Number *</label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
              onBlur={() => {
                const n = normalizeKenyanPhone(phone);
                if (n.isValid) setPhone(n.local);
              }}
              className={`${inputCls} font-mono`}
              placeholder="e.g. 0712345678 or +254..."
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">Leader Full Name *</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Brian Kamau" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">Reg. Number (optional)</label>
              <input
                type="text"
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                className={`${inputCls} font-mono uppercase`}
                placeholder="SC211-0042/2022"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">People in group *</label>
              <input
                type="number"
                min={1}
                max={200}
                required
                value={headcount}
                onChange={(e) => setHeadcount(e.target.value)}
                className={`${inputCls} font-mono`}
                placeholder={selectedIds.length ? String(selectedIds.length) : 'e.g. 8'}
              />
            </div>
          </div>
        </div>

        {/* Bike selection */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h3 className="text-xs font-bold text-stone-400 uppercase tracking-wider">Select Bikes Going Out</h3>
            <span
              className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                atCap ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              {selectedIds.length} / {config.maxBikes} selected
            </span>
          </div>

          <CustomerAllocationCard
            businessId={businessId}
            customerPhone={phone}
            bikeIds={selectedIds}
            overrideReason={allocationOverrideReason}
            onOverrideReasonChange={setAllocationOverrideReason}
          />

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-3" />
              <input
                type="text"
                value={bikeSearch}
                onChange={(e) => setBikeSearch(e.target.value)}
                placeholder="Search bike code or name…"
                className={`${inputCls} pl-9`}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={autoPick}
              disabled={atCap || bikes.length === 0}
              className="min-h-[36px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed inline-flex items-center gap-1"
              title="Adds the available bikes with the fewest rentals to balance fleet wear"
            >
              <Zap className="w-3 h-3" /> Auto-pick
            </button>
            <input
              type="number"
              min={1}
              max={config.maxBikes}
              value={autoPickCount}
              onChange={(e) => setAutoPickCount(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
              className="w-16 px-2 py-1.5 bg-white border border-stone-200 rounded-lg text-xs font-mono text-center"
              aria-label="Number of bikes to auto-pick"
            />
            <span className="text-[11px] text-stone-500">least-rented bikes</span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="ml-auto text-[11px] font-semibold text-stone-500 hover:text-red-600 cursor-pointer"
              >
                Clear selection
              </button>
            )}
          </div>

          {bikes.length === 0 ? (
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-500 text-center">
              No bikes are available right now.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1 sidebar-scrollbar">
              {filteredBikes.map((b) => {
                const checked = selectedIds.includes(b.id);
                const disabled = !checked && atCap;
                return (
                  <button
                    key={b.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleBike(b.id)}
                    aria-pressed={checked}
                    className={`text-left p-2.5 min-h-[56px] rounded-xl border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      checked
                        ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-bold text-stone-900">{b.bikeCode}</span>
                      {checked && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />}
                    </div>
                    <div className="text-[11px] text-stone-600 truncate">{b.name}</div>
                    <div className="text-[10px] text-stone-400">{b.totalRentals || 0} rides</div>
                  </button>
                );
              })}
              {filteredBikes.length === 0 && (
                <div className="col-span-2 text-center text-xs text-stone-400 py-4">No bikes match “{bikeSearch}”.</div>
              )}
            </div>
          )}
        </div>

        {/* Rental details */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold text-stone-400 uppercase tracking-wider border-b border-stone-100 pb-2">Rental Details</h3>
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Rental Pricing Plan (applies to every bike) *</label>
            <div className="grid grid-cols-2 gap-2">
              {(['hourly', 'daily'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRentalType(t)}
                  className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all ${
                    rentalType === t
                      ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                      : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-600'
                  }`}
                >
                  <div className="text-xs font-bold text-stone-900">{t === 'hourly' ? 'Per Minute / Hourly' : 'Daily Flat Rental'}</div>
                  <div className="text-[10px] text-stone-500 mt-0.5">{t === 'hourly' ? 'KES 1/min • KES 50 1hr flat' : 'KES 300 flat per bike'}</div>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Start Time *</label>
            <TimeSelector
              kind="start"
              value={startTime}
              onChange={setStartTime}
              timezone={tz}
              canAdjust={hasPerm('UPDATE_BOOKING')}
              showPresets={false}
            />
          </div>
        </div>

        {/* Flexible Payment Arrangement */}
        <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2">
            <div>
              <h3 className="text-xs font-bold text-stone-800 uppercase tracking-wider flex items-center gap-1.5">
                <Banknote className="w-3.5 h-3.5 text-emerald-700" />
                Group Payment Arrangement
              </h3>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Choose who pays for this group rental. Collateral stays held until all obligations settle.
              </p>
            </div>
            {selectedIds.length > 0 && (
              <span className="text-xs font-mono font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                Est. Total: {formatCurrency((rentalType === 'daily' ? 300 : bizHourly) * selectedIds.length)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {([
              { id: 'LEADER_PAYS_ALL', title: 'Leader Pays All', desc: 'Single bill for group leader' },
              { id: 'INDIVIDUAL_PAYS_OWN', title: 'Individual Pays Own', desc: 'Each rider pays own bike' },
              { id: 'CUSTOM_SPLIT', title: 'Custom Split', desc: 'Configure exact KES shares' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPaymentMode(m.id)}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  paymentMode === m.id
                    ? 'border-[#174A3A] bg-emerald-50 ring-1 ring-[#174A3A]/30'
                    : 'border-stone-200 bg-white hover:border-stone-300'
                }`}
              >
                <p className="text-xs font-bold text-stone-900">{m.title}</p>
                <p className="text-[11px] text-stone-500 mt-0.5">{m.desc}</p>
              </button>
            ))}
          </div>

          {paymentMode === 'INDIVIDUAL_PAYS_OWN' && selectedIds.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-semibold text-stone-600">
                Assign participant names / M-Pesa phones per bike (optional — defaults to Participant 1..N):
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {selectedIds.map((id, idx) => {
                  const bike = bikes.find((b) => b.id === id);
                  const entry = participantMap[id] || {
                    name: idx === 0 && name ? name : `Participant ${idx + 1}`,
                    phone: idx === 0 && phone ? phone : '',
                    isLeader: idx === 0,
                  };
                  return (
                    <div key={id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-stone-200 text-xs">
                      <span className="sm:col-span-3 font-mono font-bold text-stone-800">
                        {bike?.bikeCode || id} {idx === 0 ? '(Leader)' : ''}
                      </span>
                      <input
                        type="text"
                        value={entry.name}
                        onChange={(e) =>
                          setParticipantMap((prev) => ({
                            ...prev,
                            [id]: { ...entry, name: e.target.value },
                          }))
                        }
                        placeholder={`Participant ${idx + 1}`}
                        className="sm:col-span-5 px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg"
                      />
                      <input
                        type="tel"
                        value={entry.phone}
                        onChange={(e) =>
                          setParticipantMap((prev) => ({
                            ...prev,
                            [id]: { ...entry, phone: e.target.value },
                          }))
                        }
                        placeholder="07XX XXX XXX (optional)"
                        className="sm:col-span-4 px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg font-mono"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {paymentMode === 'CUSTOM_SPLIT' && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-stone-600">
                  Allocate estimated initial KES {(rentalType === 'daily' ? 300 : bizHourly) * Math.max(1, selectedIds.length)} across payers:
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const total = (rentalType === 'daily' ? 300 : bizHourly) * Math.max(1, selectedIds.length);
                      const count = Math.max(1, customSplits.length);
                      const base = Math.floor(total / count);
                      let rem = Math.round(total - base * count);
                      setCustomSplits((prev) =>
                        prev.map((row) => {
                          const add = rem > 0 ? 1 : 0;
                          if (rem > 0) rem -= 1;
                          return { ...row, allocatedAmount: String(base + add) };
                        })
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-stone-300 text-[11px] font-bold text-stone-700 hover:bg-stone-100"
                  >
                    Split Evenly
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCustomSplits((prev) => [
                        ...prev,
                        {
                          payerType: 'CUSTOM_PAYER',
                          payerName: `Payer ${prev.length + 1}`,
                          payerPhone: '',
                          allocatedAmount: '0',
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-bold hover:bg-emerald-800"
                  >
                    + Add Payer
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {customSplits.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-stone-200 text-xs">
                    <input
                      type="text"
                      value={row.payerName}
                      onChange={(e) =>
                        setCustomSplits((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, payerName: e.target.value } : p))
                        )
                      }
                      placeholder="Payer name"
                      className="col-span-4 px-2 py-1.5 bg-stone-50 border border-stone-200 rounded-lg"
                    />
                    <input
                      type="tel"
                      value={row.payerPhone}
                      onChange={(e) =>
                        setCustomSplits((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, payerPhone: e.target.value } : p))
                        )
                      }
                      placeholder="07XX..."
                      className="col-span-4 px-2 py-1.5 bg-stone-50 border border-stone-200 rounded-lg font-mono"
                    />
                    <input
                      type="number"
                      min="0"
                      value={row.allocatedAmount}
                      onChange={(e) =>
                        setCustomSplits((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, allocatedAmount: e.target.value } : p))
                        )
                      }
                      placeholder="KES"
                      className="col-span-3 px-2 py-1.5 bg-stone-50 border border-stone-200 rounded-lg font-mono"
                    />
                    {customSplits.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCustomSplits((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 hover:bg-red-50 rounded p-1 flex justify-center"
                        aria-label="Remove payer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Collateral */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <div>
              <h3 className="text-xs font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                Collateral Held at Station (Guarantee Vault)
              </h3>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Surrendered items remain in station custody until all bikes return and payment is settled.
              </p>
            </div>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                allCollateralItems.length >= config.minCollateralItems
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-amber-50 text-amber-800 border-amber-300 animate-pulse'
              }`}
            >
              {allCollateralItems.length} / {config.minCollateralItems} min items secured
            </span>
          </div>

          {/* Leader's Primary ID surrender */}
          <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80 space-y-3">
            <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
              <span>1. Leader’s Physical ID Document (Held in Lockbox) *</span>
            </div>

            <div className="grid grid-cols-5 gap-3">
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">ID Type *</label>
                <select value={idType} onChange={(e) => setIdType(e.target.value)} className={inputCls}>
                  {GROUP_ID_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-3">
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">ID / Document Number *</label>
                <input
                  type="text"
                  required
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder="e.g. 35892104 or PA829104"
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
          </div>

          {/* Preset Additional Guarantee Items with Clear Checkboxes */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-stone-800">
                2. Additional Guarantee Items (Tick all items received) *
              </label>
              <span className="text-[10px] text-stone-400 font-mono">
                Suggested for {selectedIds.length || 'this'} bike{selectedIds.length === 1 ? '' : 's'}: {suggested}
              </span>
            </div>
            <p className="text-[11px] text-stone-500">
              Tick the checkbox for every physical item left by the leader or group members:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {COMMON_COLLATERAL_PRESETS.map((preset) => {
                const isChecked = Boolean(presetItems[preset.id]?.checked);
                const tagVal = presetItems[preset.id]?.tag || '';
                const IconComponent = preset.icon;

                return (
                  <div
                    key={preset.id}
                    onClick={() => togglePreset(preset.id)}
                    className={`p-3 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between select-none ${
                      isChecked
                        ? 'border-emerald-600 bg-emerald-50/70 shadow-xs ring-1 ring-emerald-500/20'
                        : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => togglePreset(preset.id)}
                          className="text-emerald-700 cursor-pointer focus:outline-none"
                          aria-label={`Select ${preset.label}`}
                        >
                          {isChecked ? (
                            <CheckSquare className="w-5 h-5 text-emerald-600" />
                          ) : (
                            <Square className="w-5 h-5 text-stone-400 hover:text-stone-600" />
                          )}
                        </button>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <IconComponent className={`w-3.5 h-3.5 shrink-0 ${isChecked ? 'text-emerald-700' : 'text-stone-400'}`} />
                          <span className={`text-xs font-bold truncate ${isChecked ? 'text-emerald-950' : 'text-stone-700'}`}>
                            {preset.label}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isChecked && (
                      <div className="mt-2.5 pt-2 border-t border-emerald-200/60 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[10px] font-mono font-semibold text-emerald-800 shrink-0">Locker / Tag #:</span>
                        <input
                          type="text"
                          value={tagVal}
                          onChange={(e) => updatePresetTag(preset.id, e.target.value)}
                          placeholder="e.g. #04"
                          className="w-full text-xs font-mono px-2 py-1 bg-white border border-emerald-300 rounded focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom Collateral Items */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-700">Other / Custom Collateral Item</span>
              <button
                type="button"
                onClick={() => setCustomItems((prev) => [...prev, { description: '', tag: '' }])}
                className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Custom Item
              </button>
            </div>

            {customItems.map((it, idx) => (
              <div key={idx} className="flex gap-2">
                <input
                  type="text"
                  value={it.description}
                  onChange={(e) =>
                    setCustomItems((prev) => prev.map((p, i) => (i === idx ? { ...p, description: e.target.value } : p)))
                  }
                  className={`${inputCls} flex-1`}
                  placeholder="e.g. Guitar case, skateboard, sports gear…"
                />
                <input
                  type="text"
                  value={it.tag}
                  onChange={(e) =>
                    setCustomItems((prev) => prev.map((p, i) => (i === idx ? { ...p, tag: e.target.value } : p)))
                  }
                  className={`${inputCls} w-24 font-mono`}
                  placeholder="Tag #"
                  aria-label="Shelf or tag number"
                />
                <button
                  type="button"
                  onClick={() => setCustomItems((prev) => prev.filter((_, i) => i !== idx))}
                  className="min-w-[40px] rounded-lg border border-stone-200 text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer inline-flex items-center justify-center"
                  aria-label="Remove custom item"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-stone-600 mb-1">Notes (Optional)</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className={inputCls}
            placeholder="Destination, expected return time, special requests…"
          />
        </div>

        {/* Acknowledgement */}
        <label className="flex items-start gap-3 p-3 rounded-xl border-2 border-amber-300 bg-amber-50/60 cursor-pointer">
          <input
            type="checkbox"
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
            className="mt-0.5 w-5 h-5 rounded border-amber-400 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer shrink-0"
          />
          <span className="text-xs text-amber-950">
            <strong>I have explained</strong> to the leader that they are solely liable for all{' '}
            <strong>{selectedIds.length || 'selected'}</strong> bikes, that group members are not verified, and that the ID and
            items stay here until every bike is returned with the leader present and payment is settled.
          </span>
        </label>
      </div>

      <div className="p-6 border-t border-stone-100 bg-stone-50/50 flex items-center gap-3">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="flex-1 py-3 px-4 border border-stone-300 rounded-lg text-sm font-semibold text-stone-700 bg-white hover:bg-stone-50 transition-all cursor-pointer"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className={`${onCancel ? 'flex-[2]' : 'w-full'} inline-flex items-center justify-center gap-2 px-4 py-3 border border-transparent rounded-lg shadow-sm text-sm font-bold text-white bg-[#174A3A] hover:bg-[#123B30] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#174A3A] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer`}
        >
          <Users className="w-4 h-4" />
          {submitting ? 'Dispatching Group…' : `Dispatch Group (${selectedIds.length} bike${selectedIds.length === 1 ? '' : 's'})`}
        </button>
      </div>
    </form>
  );
}
