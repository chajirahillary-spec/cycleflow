'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Lock,
  QrCode,
  ShieldCheck,
  Unlock,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { Booking, GroupCheckout } from '@/lib/types';
import { calculateFare } from '@/lib/pricing';
import { getFastIdToken } from '@/lib/swrCache';
import { MPESA_RECEIPT_REGEX, normalizeMpesaReceipt } from '@/lib/mpesa/receipt';
import { formatKenyaDateTime, getKenyaDateString, getKenyaTimeString, toKenyaISOString } from '@/lib/kenyaTime';
import TimeSelector, { getSameDayMinTime, validateTimeValue } from '@/components/common/TimeSelector';
import { LEADER_PRESENT_WINDOW_MINUTES } from '@/lib/groupCheckout';

const QRScannerModal = dynamic(() => import('@/components/common/QRScannerModal'), { ssr: false });

const CONDITIONS = ['Good condition', 'Minor issue', 'Requires maintenance', 'Damaged'];

interface RowState {
  checked: boolean;
  condition: string;
  notes: string;
  damageFee: string;
  scanned: boolean;
}

const emptyRow = (): RowState => ({ checked: false, condition: CONDITIONS[0], notes: '', damageFee: '', scanned: false });

const inputCls =
  'block w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A] transition-all';

function tsToMs(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  return new Date(ts).getTime() || 0;
}

interface GroupReturnModalProps {
  group: GroupCheckout;
  onClose: () => void;
}

/**
 * Group return & collateral release.
 *  1. Confirm the leader is physically present (ID/collateral shown for matching, headcount recorded).
 *  2. Tick each bike that came back (optional QR scan), record its condition, settle the combined payment.
 *  3. Hand back the collateral only after every bike is back and paid.
 */
export default function GroupReturnModal({ group, onClose }: GroupReturnModalProps) {
  const { user } = useAuth();
  const { currentBusiness, hasPerm, formatCurrency } = useTenant();
  const { showSuccess, showError } = useToast();
  const { bikes: allBikes } = useOperationalData();

  const businessId = currentBusiness?.id || group.businessId;

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Step 1
  const [leaderVerified, setLeaderVerified] = useState(false);
  const [headcount, setHeadcount] = useState('');
  const [confirming, setConfirming] = useState(false);

  // Step 2
  const [returnTime, setReturnTime] = useState(() => getKenyaTimeString());
  const [payNow, setPayNow] = useState(true);
  const [payMethod, setPayMethod] = useState<'cash' | 'mpesa'>('cash');
  const [payRef, setPayRef] = useState('');
  const [returning, setReturning] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Step 3
  const [handed, setHanded] = useState<Record<string, boolean>>({});
  const [handedInPerson, setHandedInPerson] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState('');
  const [releasing, setReleasing] = useState(false);
  const [settleMethod, setSettleMethod] = useState<'cash' | 'mpesa'>('cash');
  const [settleRef, setSettleRef] = useState('');
  const [settling, setSettling] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);

  // Live bookings of this group (two equality filters: no composite index required, satisfies security rules)
  useEffect(() => {
    const q = query(
      collection(db, 'bookings'),
      where('businessId', '==', group.businessId),
      where('groupCheckoutId', '==', group.id)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Booking[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as Booking));
        list.sort((a, b) => String(a.bikeCode).localeCompare(String(b.bikeCode), undefined, { numeric: true }));
        setBookings(list);
      },
      (err) => console.error('Group bookings listener error:', err)
    );
    return () => unsub();
  }, [group.id, group.businessId]);

  const rowOf = (id: string): RowState => rows[id] || emptyRow();
  const patchRow = (id: string, patch: Partial<RowState>) =>
    setRows((prev) => ({ ...prev, [id]: { ...(prev[id] || emptyRow()), ...patch } }));

  const confirmedAtMs = tsToMs(group.leaderPresentConfirmedAt);
  const presenceMinutesLeft = confirmedAtMs
    ? Math.max(0, LEADER_PRESENT_WINDOW_MINUTES - Math.floor((nowMs - confirmedAtMs) / 60000))
    : 0;
  const leaderConfirmed = Boolean(confirmedAtMs) && presenceMinutesLeft > 0;

  const outBookings = bookings.filter((b) => b.bookingStatus === 'ACTIVE');
  const returnedBookings = bookings.filter((b) => b.bookingStatus === 'COMPLETED' || b.bookingStatus === 'PAYMENT_PENDING');
  const lostBookingIds = new Set((group.returns || []).filter((r) => r.outcome === 'LOST').map((r) => r.bookingId));
  const lostBookings = bookings.filter((b) => lostBookingIds.has(b.id));
  const unpaidBookings = returnedBookings.filter((b) => b.paymentStatus !== 'PAID');
  const startedAt = group.startedAt?.toDate ? group.startedAt.toDate() : new Date(tsToMs(group.startedAt));
  const checkedOut = outBookings.filter((b) => rowOf(b.id).checked);

  const returnDate = useMemo(() => new Date(toKenyaISOString(getKenyaDateString(), returnTime)), [returnTime]);

  const estimateFor = (b: Booking): number => {
    const start = b.actualStartAt?.toDate?.() ?? b.scheduledStartAt?.toDate?.() ?? startedAt;
    try {
      return calculateFare(start, returnDate, b.rentalType === 'daily').totalFare;
    } catch {
      return 0;
    }
  };

  const checkedTotal = checkedOut.reduce((sum, b) => sum + estimateFor(b) + (Number(rowOf(b.id).damageFee) || 0), 0);
  const unpaidTotal = unpaidBookings.reduce((sum, b) => sum + (Number(b.totalFare) || Number(b.amountExpected) || 0), 0);

  const callGroup = async (action: string, payload: Record<string, any>) => {
    if (!user) throw new Error('You are signed out. Please sign in again.');
    const token = await getFastIdToken(user);
    const res = await fetch(`/api/group-checkouts/${group.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'x-business-id': businessId,
      },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  };

  // ── Step 1 ────────────────────────────────────────────────────────────────
  const handleConfirmLeader = async () => {
    const people = Math.floor(Number(headcount));
    if (!leaderVerified) return showError('Tick the box to confirm the leader is present and matches the ID.');
    if (!Number.isFinite(people) || people < 0) return showError('Enter how many group members came back with the leader.');
    setConfirming(true);
    try {
      const { ok, data } = await callGroup('confirm-leader-present', { leaderVerified: true, headcount: people });
      if (!ok) throw new Error(data.error || 'Could not confirm leader presence.');
      showSuccess('Leader presence confirmed. You can now check bikes in.');
    } catch (err: any) {
      showError(err.message || 'Could not confirm leader presence.');
    } finally {
      setConfirming(false);
    }
  };

  // ── Step 2 ────────────────────────────────────────────────────────────────
  const handleReturn = async () => {
    if (checkedOut.length === 0) return showError('Tick the bikes that have been returned.');
    const timeErr = validateTimeValue(returnTime, { min: getSameDayMinTime(startedAt) });
    if (timeErr) return showError(timeErr);
    for (const b of checkedOut) {
      const r = rowOf(b.id);
      if (r.condition !== CONDITIONS[0] && !r.notes.trim()) {
        return showError(`Describe the condition issue for ${b.bikeCode}.`);
      }
    }
    let cleanPayRef = '';
    if (payNow && payMethod === 'mpesa') {
      const normalized = normalizeMpesaReceipt(payRef);
      if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
        return showError('Enter the exact 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1).');
      }
      cleanPayRef = normalized;
    }

    setReturning(true);
    try {
      const { ok, data } = await callGroup('return', {
        actualReturnAt: toKenyaISOString(getKenyaDateString(), returnTime),
        paid: payNow,
        paymentMethod: payMethod,
        paymentReference: cleanPayRef,
        items: checkedOut.map((b) => {
          const r = rowOf(b.id);
          return {
            bookingId: b.id,
            returnCondition: r.condition,
            returnNotes: r.notes.trim(),
            damageFee: Number(r.damageFee) || 0,
          };
        }),
      });
      const results: Array<{ bookingId: string; ok: boolean; error?: string }> = data.results || [];
      const failed = results.filter((x) => !x.ok);
      const succeeded = results.filter((x) => x.ok);
      if (succeeded.length > 0) {
        showSuccess(`${succeeded.length} bike${succeeded.length > 1 ? 's' : ''} returned successfully.`);
        setRows((prev) => {
          const next = { ...prev };
          succeeded.forEach((s) => delete next[s.bookingId]);
          return next;
        });
        setPayRef('');
      }
      if (failed.length > 0) {
        const codeOf = (id: string) => bookings.find((b) => b.id === id)?.bikeCode || id;
        showError(failed.map((f) => `${codeOf(f.bookingId)}: ${f.error}`).join(' • '));
      }
      if (!ok && failed.length === 0) throw new Error(data.error || 'Return failed.');
    } catch (err: any) {
      showError(err.message || 'Return failed.');
    } finally {
      setReturning(false);
    }
  };

  const handleReportLost = async (b: Booking) => {
    const notes = window.prompt(`Describe what happened to bike ${b.bikeCode} (it will be marked LOST and the collateral stays held):`);
    if (!notes || !notes.trim()) return;
    if (!window.confirm(`Mark ${b.bikeCode} as LOST under group ${group.groupCode}? This cancels its rental and flags the bike as lost.`)) return;
    try {
      const { ok, data } = await callGroup('report-lost', { bookingId: b.id, notes: notes.trim() });
      if (!ok) throw new Error(data.error || 'Could not report the bike as lost.');
      showSuccess(`${b.bikeCode} marked as lost. Collateral remains held.`);
    } catch (err: any) {
      showError(err.message);
    }
  };

  const handleQrScanned = (bike: { id: string; bikeCode: string }) => {
    const booking = outBookings.find((b) => b.bikeId === bike.id);
    if (!booking) {
      showError(`${bike.bikeCode} is not currently out under this group.`);
      return;
    }
    patchRow(booking.id, { checked: true, scanned: true });
    showSuccess(`${bike.bikeCode} verified by QR and ticked.`);
    setScannerOpen(false);
  };

  // ── Step 3 ────────────────────────────────────────────────────────────────
  const handleSettlePayments = async () => {
    let cleanSettleRef = '';
    if (settleMethod === 'mpesa') {
      const normalized = normalizeMpesaReceipt(settleRef);
      if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
        return showError('Enter the exact 10-character M-Pesa SMS receipt code (e.g. UA28K7XYZ1).');
      }
      cleanSettleRef = normalized;
    }
    if (!user) return;
    setSettling(true);
    try {
      const token = await getFastIdToken(user);
      const results = await Promise.all(
        unpaidBookings.map(async (b) => {
          const res = await fetch(`/api/bookings/${b.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
              'x-business-id': businessId,
            },
            body: JSON.stringify({
              action: 'confirm-payment',
              paymentMethod: settleMethod,
              paymentReference: cleanSettleRef,
            }),
          });
          const d = await res.json().catch(() => ({}));
          return { code: b.bikeCode, ok: res.ok, error: d.error };
        })
      );
      const failed = results.filter((r) => !r.ok);
      if (failed.length === 0) showSuccess('Group payment confirmed.');
      else showError(failed.map((f) => `${f.code}: ${f.error || 'failed'}`).join(' • '));
      setSettleRef('');
    } catch (err: any) {
      showError(err.message || 'Could not confirm payment.');
    } finally {
      setSettling(false);
    }
  };

  const collateralChecklist = [
    { key: 'id', label: `${group.collateral?.idType || 'ID'} — ${group.collateral?.idNumber || ''}` },
    ...(group.collateral?.items || []).map((it, idx) => ({
      key: `item-${idx}`,
      label: `${it.description}${it.tag ? ` (tag ${it.tag})` : ''}`,
    })),
  ];
  const allHanded = collateralChecklist.every((c) => handed[c.key]);
  const bikesAllAccounted = bookings.length > 0 && outBookings.length === 0;
  const canRelease = group.status === 'ACTIVE' && bikesAllAccounted && unpaidBookings.length === 0;
  const hasLost = lostBookings.length > 0;

  const handleRelease = async () => {
    if (!allHanded) return showError('Tick every item as handed back to the leader.');
    if (!handedInPerson) return showError('Confirm the items are handed to the leader in person.');
    if (hasLost && !releaseNotes.trim()) return showError('Add a note explaining why the collateral is released with a bike unaccounted for.');
    setReleasing(true);
    try {
      const { ok, data } = await callGroup('release-collateral', { handedToLeader: true, notes: releaseNotes.trim() });
      if (!ok) throw new Error(data.error || 'Could not release collateral.');
      showSuccess(`Collateral released. Group ${group.groupCode} is closed.`);
      onClose();
    } catch (err: any) {
      showError(err.message || 'Could not release collateral.');
    } finally {
      setReleasing(false);
    }
  };

  const declared = group.declaredHeadcount;
  const confirmedHeadcount = group.leaderPresentHeadcount;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm" onClick={() => { if (!returning && !releasing) onClose(); }} />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[94dvh] flex flex-col relative overflow-hidden border border-stone-200">
        <div className="px-4 sm:px-6 py-3.5 border-b border-stone-100 bg-stone-50 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-stone-900 font-heading">Group Return · {group.groupCode}</h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Leader <strong className="text-stone-700">{group.leader.name}</strong> · {group.leader.phone} · {group.bikeCount} bikes · started{' '}
              {formatKenyaDateTime(startedAt)}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-200 cursor-pointer" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1 custom-scrollbar">
          {/* Step 1 — leader presence */}
          <section className={`rounded-2xl border p-4 space-y-3 ${leaderConfirmed ? 'border-emerald-300 bg-emerald-50/50' : 'border-amber-300 bg-amber-50/50'}`}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#174A3A] text-white text-xs font-bold inline-flex items-center justify-center">1</span>
              <h4 className="text-sm font-bold text-stone-900">Confirm the leader is here</h4>
              {leaderConfirmed && <CheckCircle2 className="w-4 h-4 text-emerald-700" />}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-white border border-stone-200 p-3 space-y-1">
                <div className="text-[10px] font-bold text-stone-400 uppercase tracking-wider">Registered leader</div>
                <div className="font-bold text-stone-900 text-sm">{group.leader.name}</div>
                <div className="font-mono text-stone-600">{group.leader.phone}</div>
                {group.leader.registrationNumber && <div className="font-mono text-stone-500">{group.leader.registrationNumber}</div>}
              </div>
              <div className="rounded-xl bg-white border border-stone-200 p-3 space-y-1">
                <div className="text-[10px] font-bold text-stone-400 uppercase tracking-wider flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Collateral held
                </div>
                <div className="text-stone-900">
                  <strong>{group.collateral.idType}</strong> <span className="font-mono">{group.collateral.idNumber}</span>
                </div>
                <ul className="list-disc list-inside text-stone-600">
                  {(group.collateral.items || []).map((it, i) => (
                    <li key={i}>
                      {it.description}
                      {it.tag ? <span className="font-mono text-stone-400"> · tag {it.tag}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {leaderConfirmed ? (
              <div className="text-xs text-emerald-900 space-y-1">
                <p className="font-semibold">
                  Leader confirmed present at {formatKenyaDateTime(group.leaderPresentConfirmedAt?.toDate?.())} · valid for another {presenceMinutesLeft} min.
                </p>
                <p>
                  Members back with leader: <strong>{confirmedHeadcount ?? '—'}</strong> of <strong>{declared}</strong> who left.
                  {typeof confirmedHeadcount === 'number' && confirmedHeadcount < declared && (
                    <span className="text-amber-800 font-semibold"> Headcount is short — check every bike carefully.</span>
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-amber-900">
                  Bikes can only be checked in while the group leader is physically at the station. Compare the person in front of you with the ID held.
                </p>
                <label className="flex items-start gap-2.5 text-xs text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={leaderVerified}
                    onChange={(e) => setLeaderVerified(e.target.checked)}
                    className="mt-0.5 w-5 h-5 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer shrink-0"
                  />
                  <span>
                    <UserCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-700" />
                    The group leader is physically present and matches the ID held as collateral.
                  </span>
                </label>
                <div className="flex items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      Group members who came back with the leader (declared at departure: {declared})
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={headcount}
                      onChange={(e) => setHeadcount(e.target.value)}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={confirming || !hasPerm('GROUP_CHECKOUT_RETURN')}
                    onClick={handleConfirmLeader}
                    className="min-h-[42px] px-4 rounded-lg bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    title={!hasPerm('GROUP_CHECKOUT_RETURN') ? 'Requires Check In Group Bikes permission' : undefined}
                  >
                    {confirming ? 'Confirming…' : 'Confirm leader present'}
                  </button>
                </div>
                {!hasPerm('GROUP_CHECKOUT_RETURN') && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Read-only view: your account doesn’t have permission to check in Group Check-Out bikes.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Step 2 — bikes */}
          <section className={`rounded-2xl border border-stone-200 p-4 space-y-4 ${leaderConfirmed ? '' : 'opacity-60'}`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#174A3A] text-white text-xs font-bold inline-flex items-center justify-center">2</span>
                <h4 className="text-sm font-bold text-stone-900">
                  Check bikes in <span className="text-stone-400 font-normal">({outBookings.length} still out)</span>
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!leaderConfirmed || outBookings.length === 0}
                  onClick={() => outBookings.forEach((b) => patchRow(b.id, { checked: true }))}
                  className="min-h-[36px] px-3 rounded-lg border border-stone-200 bg-white text-[11px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
                >
                  Tick all
                </button>
                <button
                  type="button"
                  disabled={!leaderConfirmed || outBookings.length === 0}
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[36px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <QrCode className="w-3.5 h-3.5" /> Scan bike QR
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {bookings.length === 0 && <div className="text-xs text-stone-400 text-center py-4">Loading group bikes…</div>}
              {bookings.map((b) => {
                const isOut = b.bookingStatus === 'ACTIVE';
                const isLost = lostBookingIds.has(b.id);
                const r = rowOf(b.id);
                if (!isOut) {
                  return (
                    <div key={b.id} className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                      <div>
                        <span className="font-mono font-bold text-stone-800">{b.bikeCode}</span>{' '}
                        <span className="text-stone-500">{b.bikeName}</span>
                      </div>
                      {isLost ? (
                        <span className="inline-flex items-center gap-1 font-bold text-red-700">
                          <XCircle className="w-3.5 h-3.5" /> Reported lost
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className="font-mono text-stone-600">{formatCurrency(Number(b.totalFare) || 0)}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold border ${
                              b.paymentStatus === 'PAID'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-pink-50 text-pink-800 border-pink-200'
                            }`}
                          >
                            {b.paymentStatus === 'PAID' ? 'Returned · Paid' : 'Returned · Unpaid'}
                          </span>
                        </span>
                      )}
                    </div>
                  );
                }
                return (
                  <div
                    key={b.id}
                    className={`rounded-xl border p-3 space-y-2 transition-colors ${r.checked ? 'border-emerald-500 bg-emerald-50/40' : 'border-stone-200 bg-white'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-3 cursor-pointer min-h-[44px] flex-1">
                        <input
                          type="checkbox"
                          disabled={!leaderConfirmed}
                          checked={r.checked}
                          onChange={(e) => patchRow(b.id, { checked: e.target.checked })}
                          className="w-5 h-5 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer shrink-0"
                        />
                        <span className="text-xs">
                          <span className="font-mono font-bold text-stone-900 text-sm">{b.bikeCode}</span>{' '}
                          <span className="text-stone-500">{b.bikeName}</span>
                          {r.scanned && (
                            <span className="ml-2 inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                              <ShieldCheck className="w-3 h-3" /> QR verified
                            </span>
                          )}
                        </span>
                      </label>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-xs font-bold text-emerald-800">~{formatCurrency(estimateFor(b))}</span>
                        {(hasPerm('GROUP_CHECKOUT_REPORT_LOST') || hasPerm('MANAGE_BOOKINGS')) && (
                          <button
                            type="button"
                            onClick={() => handleReportLost(b)}
                            className="text-[10px] font-bold text-red-600 hover:text-red-800 underline cursor-pointer"
                          >
                            Missing?
                          </button>
                        )}
                      </div>
                    </div>

                    {r.checked && (
                      <div className="grid grid-cols-5 gap-2">
                        <select
                          value={r.condition}
                          onChange={(e) => patchRow(b.id, { condition: e.target.value })}
                          className={`${inputCls} col-span-3 text-xs`}
                        >
                          {CONDITIONS.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={0}
                          value={r.damageFee}
                          onChange={(e) => patchRow(b.id, { damageFee: e.target.value })}
                          placeholder="Damage fee"
                          className={`${inputCls} col-span-2 text-xs font-mono`}
                        />
                        {r.condition !== CONDITIONS[0] && (
                          <input
                            type="text"
                            value={r.notes}
                            onChange={(e) => patchRow(b.id, { notes: e.target.value })}
                            placeholder="Describe the issue…"
                            className={`${inputCls} col-span-5 text-xs`}
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {outBookings.length > 0 && (
              <div className="space-y-4 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1.5">Return Time *</label>
                  <TimeSelector kind="return" value={returnTime} onChange={setReturnTime} min={getSameDayMinTime(startedAt)} />
                </div>

                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-500">
                      {checkedOut.length} bike{checkedOut.length === 1 ? '' : 's'} ticked · estimated total
                    </span>
                    <span className="font-mono font-bold text-stone-900 text-sm">{formatCurrency(checkedTotal)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[true, false].map((v) => (
                      <button
                        key={String(v)}
                        type="button"
                        onClick={() => setPayNow(v)}
                        className={`min-h-[44px] rounded-lg border text-xs font-bold cursor-pointer ${
                          payNow === v ? 'bg-[#174A3A] border-[#174A3A] text-white' : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {v ? 'Leader pays now' : 'Pay later'}
                      </button>
                    ))}
                  </div>
                  {payNow && (
                    <div className="grid grid-cols-2 gap-2">
                      {(['cash', 'mpesa'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPayMethod(m)}
                          className={`min-h-[40px] rounded-lg border text-xs font-bold cursor-pointer ${
                            payMethod === m ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600' : 'border-stone-200 bg-white text-stone-600'
                          }`}
                        >
                          {m === 'cash' ? 'Cash' : 'M-Pesa'}
                        </button>
                      ))}
                      {payMethod === 'mpesa' && (
                        <input
                          type="text"
                          value={payRef}
                          maxLength={10}
                          onChange={(e) => setPayRef(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                          placeholder="10-char SMS code e.g. UA28K7XYZ1"
                          className={`${inputCls} col-span-2 font-mono uppercase`}
                        />
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!hasPerm('GROUP_CHECKOUT_RETURN') || !leaderConfirmed || returning || checkedOut.length === 0}
                  onClick={handleReturn}
                  className="w-full min-h-[48px] rounded-lg bg-[#174A3A] hover:bg-[#123B30] text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  title={!hasPerm('GROUP_CHECKOUT_RETURN') ? 'Requires Check In Group Bikes permission' : undefined}
                >
                  {returning ? 'Returning…' : `Return ${checkedOut.length} bike${checkedOut.length === 1 ? '' : 's'}`}
                </button>
              </div>
            )}
          </section>

          {/* Step 3 — payment settlement + collateral release */}
          <section className={`rounded-2xl border p-4 space-y-4 ${canRelease ? 'border-emerald-300' : 'border-stone-200 opacity-80'}`}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#174A3A] text-white text-xs font-bold inline-flex items-center justify-center">3</span>
              <h4 className="text-sm font-bold text-stone-900">Release collateral</h4>
              {group.status === 'CLOSED' && (
                <span className="ml-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 border border-stone-200">CLOSED</span>
              )}
            </div>

            {group.status === 'CLOSED' ? (
              <p className="text-xs text-stone-600">
                Collateral was released {group.collateral.releasedAt?.toDate ? `on ${formatKenyaDateTime(group.collateral.releasedAt.toDate())}` : ''}
                {group.collateral.releasedByEmail ? ` by ${group.collateral.releasedByEmail}` : ''}.
              </p>
            ) : (
              <>
                {outBookings.length > 0 && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <AlertTriangle className="w-3.5 h-3.5 inline mr-1" />
                    {outBookings.length} bike{outBookings.length > 1 ? 's are' : ' is'} still out ({outBookings.map((b) => b.bikeCode).join(', ')}). The collateral stays here until they are returned.
                  </p>
                )}

                {unpaidBookings.length > 0 && (
                  <div className="rounded-xl border border-pink-200 bg-pink-50/60 p-3 space-y-2">
                    <p className="text-xs text-pink-900 font-semibold">
                      <Banknote className="w-3.5 h-3.5 inline mr-1" />
                      Payment pending for {unpaidBookings.length} bike{unpaidBookings.length > 1 ? 's' : ''}: {formatCurrency(unpaidTotal)}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(['cash', 'mpesa'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSettleMethod(m)}
                          className={`min-h-[40px] rounded-lg border text-xs font-bold cursor-pointer ${
                            settleMethod === m ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600' : 'border-stone-200 bg-white text-stone-600'
                          }`}
                        >
                          {m === 'cash' ? 'Cash' : 'M-Pesa'}
                        </button>
                      ))}
                      {settleMethod === 'mpesa' && (
                        <input
                          type="text"
                          value={settleRef}
                          maxLength={10}
                          onChange={(e) => setSettleRef(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                          placeholder="10-char SMS code e.g. UA28K7XYZ1"
                          className={`${inputCls} col-span-2 font-mono uppercase`}
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={settling || !hasPerm('RECORD_PAYMENT')}
                      onClick={handleSettlePayments}
                      className="w-full min-h-[44px] rounded-lg bg-pink-700 hover:bg-pink-800 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      title={!hasPerm('RECORD_PAYMENT') ? 'Requires Collect & Confirm Payments permission' : undefined}
                    >
                      {settling ? 'Confirming…' : `Confirm group payment (${formatCurrency(unpaidTotal)})`}
                    </button>
                  </div>
                )}

                <div className={`space-y-2 ${canRelease ? '' : 'pointer-events-none opacity-50'}`}>
                  <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">Hand back to the leader</p>
                  {collateralChecklist.map((c) => (
                    <label key={c.key} className="flex items-center gap-3 min-h-[40px] cursor-pointer text-xs text-stone-800">
                      <input
                        type="checkbox"
                        checked={Boolean(handed[c.key])}
                        onChange={(e) => setHanded((prev) => ({ ...prev, [c.key]: e.target.checked }))}
                        className="w-5 h-5 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer shrink-0"
                      />
                      {c.label}
                    </label>
                  ))}
                  <label className="flex items-center gap-3 min-h-[40px] cursor-pointer text-xs font-semibold text-stone-900">
                    <input
                      type="checkbox"
                      checked={handedInPerson}
                      onChange={(e) => setHandedInPerson(e.target.checked)}
                      className="w-5 h-5 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer shrink-0"
                    />
                    I am handing these to the group leader in person.
                  </label>
                  {hasLost && (
                    <textarea
                      value={releaseNotes}
                      onChange={(e) => setReleaseNotes(e.target.value)}
                      rows={2}
                      placeholder="A bike in this group was reported lost — explain why the collateral is being released (owner only)…"
                      className={inputCls}
                    />
                  )}
                  <button
                    type="button"
                    disabled={!canRelease || releasing || !hasPerm('RELEASE_COLLATERAL')}
                    onClick={handleRelease}
                    className="w-full min-h-[48px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center gap-2"
                  >
                    <Unlock className="w-4 h-4" />
                    {releasing ? 'Releasing…' : 'Release collateral & close group'}
                  </button>
                  {!hasPerm('RELEASE_COLLATERAL') && (
                    <p className="text-[11px] text-stone-500">Your account doesn’t have permission to release collateral. Ask an owner.</p>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      {scannerOpen && (
        <QRScannerModal
          isOpen={scannerOpen}
          onClose={() => setScannerOpen(false)}
          bikes={allBikes}
          onSelectBikeForRental={(bike) => handleQrScanned(bike)}
          onSelectBikeForReturn={(bike) => handleQrScanned(bike)}
        />
      )}
    </div>
  );
}
