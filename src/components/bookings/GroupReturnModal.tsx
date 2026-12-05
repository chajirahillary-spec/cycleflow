'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  Phone,
  QrCode,
  ShieldCheck,
  Smartphone,
  Unlock,
  UserCheck,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { Booking, Bike, GroupCheckout, PaymentObligation } from '@/lib/types';
import { calculateFare } from '@/lib/pricing';
import { getFastIdToken } from '@/lib/swrCache';
import {
  formatKenyaDateTime,
  formatKenyaTime,
  getKenyaDateString,
  getKenyaTimeString,
  toKenyaISOString,
} from '@/lib/kenyaTime';
import { addDaysToDateStr, toDateSafe } from '@/lib/orgTime';
import TimeSelector, { getSameDayMinTime, validateTimeValue } from '@/components/common/TimeSelector';
import { LEADER_PRESENT_WINDOW_MINUTES } from '@/lib/groupCheckout';

const QRScannerModal = dynamic(() => import('@/components/common/QRScannerModal'), { ssr: false });

const ACCESSORY_OPTIONS = ['Helmet', 'Lock', 'Lights', 'Reflective Vest', 'Key'];
const CONDITIONS_BY_STATUS: Record<'RETURNED' | 'DAMAGED' | 'INSPECTION', string[]> = {
  RETURNED: ['Good condition', 'Minor wear'],
  INSPECTION: ['Under inspection', 'Requires maintenance', 'Brake / gear check needed'],
  DAMAGED: ['Damaged - Needs Repair', 'Flat tire', 'Chain / Gear issue', 'Frame / wheel damage'],
};

interface RowState {
  checked: boolean;
  outcome: 'RETURNED' | 'DAMAGED' | 'INSPECTION';
  condition: string;
  missingAccessories: string[];
  notes: string;
  damageFee: string;
  damageCategory: string;
  damageSeverity: 'NON_CUSTOMER' | 'MINOR_ACCIDENTAL' | 'SIGNIFICANT' | 'SEVERE';
  preExistingSuspected: boolean;
  customerRelatedSuspected: boolean;
  customReturnTime: string;
  useCustomTime: boolean;
  scanned: boolean;
}

const emptyRow = (): RowState => ({
  checked: false,
  outcome: 'RETURNED',
  condition: CONDITIONS_BY_STATUS.RETURNED[0],
  missingAccessories: [],
  notes: '',
  damageFee: '',
  damageCategory: 'Brake / Gear / Chain Issue',
  damageSeverity: 'NON_CUSTOMER',
  preExistingSuspected: false,
  customerRelatedSuspected: false,
  customReturnTime: '',
  useCustomTime: false,
  scanned: false,
});

interface GroupReturnModalProps {
  group: GroupCheckout;
  onClose: () => void;
}

export default function GroupReturnModal({ group, onClose }: GroupReturnModalProps) {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const { bikes, applyOptimisticBookingPatch } = useOperationalData();
  const tz = currentBusiness?.timezone;

  // Live Firestore document states so updates reflect immediately without page reload!
  const [liveGroup, setLiveGroup] = useState<GroupCheckout>(group);
  const [childBookings, setChildBookings] = useState<Booking[]>([]);
  const [obligations, setObligations] = useState<PaymentObligation[]>([]);

  // Step 1: Leader Presence & Arrival Time
  const [leaderVerified, setLeaderVerified] = useState(false);
  const [headcount, setHeadcount] = useState(String(group.declaredHeadcount || group.bikeCount));
  const [leaderArrivalTime, setLeaderArrivalTime] = useState(() => getKenyaTimeString(new Date(), tz));
  const [confirmingLeader, setConfirmingLeader] = useState(false);

  // Return Extension Panel
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendDate, setExtendDate] = useState(() => getKenyaDateString(new Date(), tz));
  const [extendTime, setExtendTime] = useState(() => getKenyaTimeString(new Date(), tz));
  const [extendReason, setExtendReason] = useState('');
  const [extending, setExtending] = useState(false);

  // Step 2: Interactive Check-In States
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [returnTime, setReturnTime] = useState(() => getKenyaTimeString(new Date(), tz));
  const [scannerOpen, setScannerOpen] = useState(false);
  const [returning, setReturning] = useState(false);

  // Lost Bike Workflow
  const [lostBookingId, setLostBookingId] = useState<string | null>(null);
  const [lostNotes, setLostNotes] = useState('');
  const [reportingLost, setReportingLost] = useState(false);

  // Step 3: Flexible Payment Dashboard (STK Push + Cash per Obligation)
  const [phoneInputs, setPhoneInputs] = useState<Record<string, string>>({});
  const [cashAmounts, setCashAmounts] = useState<Record<string, string>>({});
  const [payingObId, setPayingObId] = useState<string | null>(null);
  const [stkStates, setStkStates] = useState<
    Record<string, { checkoutRequestId: string; status: 'PENDING' | 'SUCCESS' | 'FAILED'; message?: string }>
  >({});
  const pollTimersRef = useRef<Record<string, ReturnType<typeof setInterval>>>({});

  // Step 4: Collateral Release Gate
  const [handedToLeader, setHandedToLeader] = useState(false);
  const [ownerOverrideUnpaid, setOwnerOverrideUnpaid] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState('');
  const [releasing, setReleasing] = useState(false);

  const canReturn = hasPerm('GROUP_CHECKOUT_RETURN');
  const canRelease = hasPerm('RELEASE_COLLATERAL');
  const canReportLost = hasPerm('GROUP_CHECKOUT_REPORT_LOST');
  const canExtend = hasPerm('UPDATE_BOOKING');
  const isOwnerOrManager = hasPerm('MANAGE_BOOKINGS');

  // 1) Live listener on parent groupCheckouts doc (critical fix for Step 1 -> Step 2 transition!)
  useEffect(() => {
    setLiveGroup(group);
    if (!db || !group?.id) return;
    const unsub = onSnapshot(doc(db, 'groupCheckouts', group.id), (snap) => {
      if (snap.exists()) {
        setLiveGroup({ id: snap.id, ...snap.data() } as GroupCheckout);
      }
    });
    return () => unsub();
  }, [group]);

  // 2) Live listener on child bookings
  useEffect(() => {
    if (!db || !group?.id) return;
    const q = query(
      collection(db, 'bookings'),
      where('businessId', '==', group.businessId),
      where('groupCheckoutId', '==', group.id)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking));
      setChildBookings(list);
      setRows((prev) => {
        const next: Record<string, RowState> = { ...prev };
        for (const b of list) {
          if (!next[b.id]) next[b.id] = emptyRow();
        }
        return next;
      });
    });
    return () => unsub();
  }, [group.id, group.businessId]);

  // 3) Live listener on paymentObligations
  useEffect(() => {
    if (!db || !group?.id) return;
    const q = query(
      collection(db, 'paymentObligations'),
      where('businessId', '==', group.businessId),
      where('groupCheckoutId', '==', group.id)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as PaymentObligation));
      list.sort((a, b) => a.id.localeCompare(b.id));
      setObligations(list);
      setPhoneInputs((prev) => {
        const next = { ...prev };
        for (const ob of list) {
          if (next[ob.id] === undefined) next[ob.id] = ob.payerPhone || '';
        }
        return next;
      });
      setCashAmounts((prev) => {
        const next = { ...prev };
        for (const ob of list) {
          if (next[ob.id] === undefined && ob.balanceRemaining > 0) {
            next[ob.id] = String(ob.balanceRemaining);
          }
        }
        return next;
      });
    });
    return () => unsub();
  }, [group.id, group.businessId]);

  // Cleanup STK polling timers on unmount
  useEffect(() => {
    const timers = pollTimersRef.current;
    return () => {
      Object.values(timers).forEach(clearInterval);
    };
  }, []);

  const startedAt = useMemo(() => toDateSafe(liveGroup.startedAt), [liveGroup.startedAt]);
  const originalExpectedAt = useMemo(
    () => toDateSafe(liveGroup.originalScheduledEndAt),
    [liveGroup.originalScheduledEndAt]
  );
  const currentExpectedAt = useMemo(
    () => toDateSafe(liveGroup.scheduledEndAt),
    [liveGroup.scheduledEndAt]
  );
  const leaderArrivedDate = useMemo(
    () => toDateSafe(liveGroup.leaderArrivedAt),
    [liveGroup.leaderArrivedAt]
  );

  // Presence expiry ticker
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const leaderConfirmedMs = toDateSafe(liveGroup.leaderPresentConfirmedAt)?.getTime() ?? 0;
  const presenceRemainingMs =
    leaderConfirmedMs > 0
      ? Math.max(0, leaderConfirmedMs + LEADER_PRESENT_WINDOW_MINUTES * 60_000 - nowTick)
      : 0;
  const leaderConfirmed = presenceRemainingMs > 0;

  const activeBookings = useMemo(
    () => childBookings.filter((b) => b.bookingStatus === 'ACTIVE'),
    [childBookings]
  );
  const returnedOrClosedBookings = useMemo(
    () => childBookings.filter((b) => b.bookingStatus !== 'ACTIVE'),
    [childBookings]
  );
  const lostBookingIds = useMemo(
    () =>
      new Set(
        (liveGroup.returns || []).filter((r) => r.outcome === 'LOST').map((r) => r.bookingId)
      ),
    [liveGroup.returns]
  );

  const selectedBookings = activeBookings.filter((b) => rows[b.id]?.checked);

  const batchReturnDate = useMemo(() => {
    try {
      const today = getKenyaDateString(new Date(), tz);
      return new Date(toKenyaISOString(today, returnTime, tz));
    } catch {
      return new Date();
    }
  }, [returnTime, tz]);

  const computeRowReturnDate = (row: RowState): Date => {
    if (row.useCustomTime && row.customReturnTime) {
      try {
        const today = getKenyaDateString(new Date(), tz);
        return new Date(toKenyaISOString(today, row.customReturnTime, tz));
      } catch {
        return batchReturnDate;
      }
    }
    return batchReturnDate;
  };

  const selectedFares = useMemo(() => {
    return selectedBookings.map((b) => {
      const r = rows[b.id] || emptyRow();
      const s = toDateSafe(b.actualStartAt || b.scheduledStartAt) || startedAt || new Date();
      const endD = computeRowReturnDate(r);
      const calc = calculateFare(s, endD, b.rentalType === 'daily');
      const extra = Math.max(0, Number(r.damageFee) || 0);
      return {
        booking: b,
        durationMinutes: calc.durationMinutes,
        base: calc.totalFare,
        extra,
        total: Number((calc.totalFare + extra).toFixed(2)),
      };
    });
  }, [selectedBookings, rows, batchReturnDate, startedAt, tz]);

  const selectedCheckInTotal = useMemo(
    () => selectedFares.reduce((s, f) => s + f.total, 0),
    [selectedFares]
  );

  const unpaidObligations = useMemo(
    () => obligations.filter((o) => o.status !== 'PAID' && o.status !== 'WAIVED'),
    [obligations]
  );
  const unpaidBookings = useMemo(
    () => childBookings.filter((b) => !lostBookingIds.has(b.id) && b.paymentStatus !== 'PAID'),
    [childBookings, lostBookingIds]
  );

  const totalGroupFare = useMemo(() => {
    if (liveGroup.paymentSummary?.totalFare) return liveGroup.paymentSummary.totalFare;
    const sumB = childBookings
      .filter((b) => !lostBookingIds.has(b.id))
      .reduce((s, b) => s + (Number(b.totalFare) || 0), 0);
    return sumB || obligations.reduce((s, o) => s + (Number(o.allocatedAmount) || 0), 0);
  }, [liveGroup.paymentSummary, childBookings, lostBookingIds, obligations]);

  const totalPaidAmount = useMemo(() => {
    if (obligations.length > 0) {
      return obligations.reduce((s, o) => s + (Number(o.paidAmount) || 0), 0);
    }
    return childBookings.reduce((s, b) => s + (Number(b.paidCashAmount) || 0), 0);
  }, [obligations, childBookings]);

  const totalOutstanding = Math.max(0, Number((totalGroupFare - totalPaidAmount).toFixed(2)));
  const allAccountedFor = childBookings.length > 0 && activeBookings.length === 0;
  const allPaymentsSettled =
    obligations.length > 0 ? unpaidObligations.length === 0 : unpaidBookings.length === 0;

  const canReleaseNow =
    canRelease &&
    allAccountedFor &&
    (allPaymentsSettled || (isOwnerOrManager && ownerOverrideUnpaid && releaseNotes.trim().length > 0)) &&
    (lostBookingIds.size === 0 || (isOwnerOrManager && releaseNotes.trim().length > 0)) &&
    handedToLeader;

  const callGroupApi = async (body: Record<string, any>) => {
    if (!user) throw new Error('Please sign in first.');
    const token = await getFastIdToken(user);
    const res = await fetch(`/api/group-checkouts/${liveGroup.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'x-business-id': liveGroup.businessId,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Action failed.');
    return data;
  };

  const handleConfirmLeader = async () => {
    const err = validateTimeValue(leaderArrivalTime, {
      kind: 'return',
      min: getSameDayMinTime(startedAt, tz),
      timezone: tz,
    });
    if (err) {
      showError(err);
      return;
    }
    setConfirmingLeader(true);
    try {
      const today = getKenyaDateString(new Date(), tz);
      await callGroupApi({
        action: 'confirm-leader-present',
        leaderVerified,
        headcount: Number(headcount),
        leaderArrivedAt: toKenyaISOString(today, leaderArrivalTime, tz),
      });
      showSuccess('Leader presence & arrival time confirmed. Bike check-in unlocked.');
    } catch (e: any) {
      showError(e.message || 'Could not confirm leader.');
    } finally {
      setConfirmingLeader(false);
    }
  };

  const handleExtendReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTime || !extendDate) return;
    setExtending(true);
    try {
      const newExpectedReturnAt = toKenyaISOString(extendDate, extendTime, tz);
      await callGroupApi({
        action: 'extend-return',
        newExpectedReturnAt,
        reason: extendReason.trim() || 'Authorized group ride extension',
      });
      showSuccess('Expected return time extended and audit trail recorded.');
      setExtendOpen(false);
      setExtendReason('');
    } catch (e: any) {
      showError(e.message || 'Failed to extend return time.');
    } finally {
      setExtending(false);
    }
  };

  const handleCheckInSelected = async () => {
    if (selectedBookings.length === 0) {
      showError('Select at least one bike to check in.');
      return;
    }
    const batchTimeErr = validateTimeValue(returnTime, {
      kind: 'return',
      min: getSameDayMinTime(startedAt, tz),
      timezone: tz,
    });
    if (batchTimeErr) {
      showError(batchTimeErr);
      return;
    }

    for (const b of selectedBookings) {
      const r = rows[b.id] || emptyRow();
      if (r.useCustomTime && r.customReturnTime) {
        const bStart = toDateSafe(b.actualStartAt || b.scheduledStartAt) || startedAt;
        const rowErr = validateTimeValue(r.customReturnTime, {
          kind: 'return',
          min: getSameDayMinTime(bStart, tz),
          timezone: tz,
        });
        if (rowErr) {
          showError(`${b.bikeCode}: ${rowErr}`);
          return;
        }
      }
    }

    setReturning(true);
    try {
      const today = getKenyaDateString(new Date(), tz);
      const batchIso = toKenyaISOString(today, returnTime, tz);

      // Optimistically mark selected bikes in OperationalDataContext while API settles
      selectedBookings.forEach((b) => {
        applyOptimisticBookingPatch(b.id, {
          bookingStatus: 'PAYMENT_PENDING',
          paymentStatus: 'PENDING',
        });
      });

      const items = selectedBookings.map((b) => {
        const r = rows[b.id] || emptyRow();
        return {
          bookingId: b.id,
          outcome: r.outcome,
          returnCondition: r.condition,
          requiresMaintenance: r.outcome !== 'RETURNED',
          missingAccessories: r.missingAccessories,
          returnNotes: r.notes,
          damageFee: Number(r.damageFee) || 0,
          damageCategory: r.outcome !== 'RETURNED' ? r.damageCategory : undefined,
          damageSeverity: r.outcome !== 'RETURNED' ? r.damageSeverity : undefined,
          preExistingSuspected: r.outcome !== 'RETURNED' ? r.preExistingSuspected : false,
          customerRelatedSuspected: r.outcome !== 'RETURNED' ? r.customerRelatedSuspected : false,
          reportDamageIncident: r.outcome !== 'RETURNED',
          actualReturnAt: r.useCustomTime && r.customReturnTime
            ? toKenyaISOString(today, r.customReturnTime, tz)
            : batchIso,
        };
      });

      const res = await callGroupApi({
        action: 'return',
        actualReturnAt: batchIso,
        paid: false,
        items,
      });

      const okCount = (res.results || []).filter((x: any) => x.ok).length;
      const failList = (res.results || []).filter((x: any) => !x.ok);

      if (failList.length > 0 && okCount === 0) {
        throw new Error(failList[0]?.error || 'Check-in failed.');
      }

      // Sync obligations after check-in totals calculate
      if (user) {
        const token = await getFastIdToken(user);
        await fetch(`/api/group-checkouts/${liveGroup.id}/obligations/sync`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'x-business-id': liveGroup.businessId,
          },
        }).catch(() => {});
      }

      showSuccess(
        failList.length > 0
          ? `Checked in ${okCount} bike(s). ${failList.length} failed: ${failList[0]?.error}`
          : `Checked in ${okCount} bike(s). Proceed to payment settlement below.`
      );
    } catch (e: any) {
      showError(e.message || 'Check-in failed.');
    } finally {
      setReturning(false);
    }
  };

  const handleReportLost = async () => {
    if (!lostBookingId || !lostNotes.trim()) return;
    setReportingLost(true);
    try {
      await callGroupApi({ action: 'report-lost', bookingId: lostBookingId, notes: lostNotes.trim() });
      showSuccess('Bike flagged missing/lost. Collateral stays held.');
      setLostBookingId(null);
      setLostNotes('');
    } catch (e: any) {
      showError(e.message || 'Failed to report missing bike.');
    } finally {
      setReportingLost(false);
    }
  };

  const handleSendStkPrompt = async (ob: PaymentObligation) => {
    if (!user) return;
    const phone = (phoneInputs[ob.id] ?? ob.payerPhone ?? '').trim();
    if (!phone) {
      showError(`Enter M-Pesa phone number for ${ob.payerName}.`);
      return;
    }
    const slug = currentBusiness?.slug || liveGroup.businessId;
    setPayingObId(ob.id);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/portal/${slug}/payments/mpesa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': liveGroup.businessId,
        },
        body: JSON.stringify({
          groupCheckoutId: liveGroup.id,
          obligationId: ob.id,
          phone,
          amount: ob.balanceRemaining,
          payerName: ob.payerName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not initiate M-Pesa prompt.');

      const checkoutRequestId = data.checkoutRequestId;
      setStkStates((prev) => ({
        ...prev,
        [ob.id]: {
          checkoutRequestId,
          status: 'PENDING',
          message: data.message || 'Prompt sent. Waiting for M-Pesa PIN...',
        },
      }));
      showSuccess(`STK Push sent to ${phone} (${formatCurrency(data.amount ?? ob.balanceRemaining)}).`);

      if (pollTimersRef.current[ob.id]) clearInterval(pollTimersRef.current[ob.id]);
      pollTimersRef.current[ob.id] = setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/portal/${slug}/payments/mpesa/${checkoutRequestId}`);
          const pollData = await pollRes.json().catch(() => ({}));
          if (pollData.status === 'SUCCESS') {
            clearInterval(pollTimersRef.current[ob.id]);
            delete pollTimersRef.current[ob.id];
            setStkStates((prev) => ({
              ...prev,
              [ob.id]: {
                checkoutRequestId,
                status: 'SUCCESS',
                message: `Paid! Receipt ${pollData.mpesaReceiptNumber || ''}`,
              },
            }));
            showSuccess(`${ob.payerName}'s M-Pesa payment confirmed!`);
          } else if (pollData.status === 'FAILED' || pollData.status === 'CANCELLED' || pollData.status === 'TIMEOUT') {
            clearInterval(pollTimersRef.current[ob.id]);
            delete pollTimersRef.current[ob.id];
            setStkStates((prev) => ({
              ...prev,
              [ob.id]: {
                checkoutRequestId,
                status: 'FAILED',
                message: pollData.customerMessage || pollData.resultDesc || 'Prompt did not complete.',
              },
            }));
          }
        } catch {
          // keep polling
        }
      }, 3000);
    } catch (e: any) {
      showError(e.message || 'STK Push failed.');
    } finally {
      setPayingObId(null);
    }
  };

  const handleRecordCashObligation = async (ob: PaymentObligation) => {
    if (!user) return;
    const amt = Number(cashAmounts[ob.id] ?? ob.balanceRemaining);
    if (!Number.isFinite(amt) || amt <= 0) {
      showError('Enter a valid cash amount.');
      return;
    }
    const slug = currentBusiness?.slug || liveGroup.businessId;
    setPayingObId(ob.id);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/portal/${slug}/payments/cash`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': liveGroup.businessId,
        },
        body: JSON.stringify({
          groupCheckoutId: liveGroup.id,
          obligationId: ob.id,
          amount: amt,
          payerName: ob.payerName,
          payerPhone: phoneInputs[ob.id] || ob.payerPhone || undefined,
          idempotencyKey: `gc_${ob.id}_${Date.now()}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not record cash payment.');
      showSuccess(`Recorded ${formatCurrency(amt)} cash for ${ob.payerName} (${data.reference || 'Paid'}).`);
    } catch (e: any) {
      showError(e.message || 'Cash recording failed.');
    } finally {
      setPayingObId(null);
    }
  };

  const handleReleaseCollateral = async () => {
    setReleasing(true);
    try {
      await callGroupApi({
        action: 'release-collateral',
        handedToLeader: true,
        ownerOverrideUnpaid,
        notes: releaseNotes.trim(),
      });
      showSuccess(`Collateral released. ${liveGroup.groupCode} closed.`);
      onClose();
    } catch (e: any) {
      showError(e.message || 'Could not release collateral.');
    } finally {
      setReleasing(false);
    }
  };

  const handleScanBike = (bike: Bike) => {
    const match = activeBookings.find((b) => b.bikeId === bike.id || b.bikeCode?.toUpperCase() === bike.bikeCode?.toUpperCase());
    if (!match) {
      showError(`Bike "${bike.bikeCode}" is not awaiting return in this group.`);
      return;
    }
    setRows((prev) => ({
      ...prev,
      [match.id]: { ...(prev[match.id] || emptyRow()), checked: true, scanned: true },
    }));
    setScannerOpen(false);
    showSuccess(`${match.bikeCode} selected for check-in.`);
  };

  const setRowField = (bookingId: string, patch: Partial<RowState>) => {
    setRows((prev) => ({
      ...prev,
      [bookingId]: { ...(prev[bookingId] || emptyRow()), ...patch },
    }));
  };

  const paymentModeLabel =
    liveGroup.paymentMode === 'INDIVIDUAL_PAYS_OWN'
      ? 'Individual Pays Own Bike'
      : liveGroup.paymentMode === 'CUSTOM_SPLIT'
      ? 'Custom Split Payment'
      : 'Leader Pays All';

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-[#FDFBF7] shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-stone-900">
                Group Return & Check-In — {liveGroup.groupCode}
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                {returnedOrClosedBookings.length} / {childBookings.length || liveGroup.bikeCount} Accounted
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                {paymentModeLabel}
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              Leader: <strong className="text-stone-800">{liveGroup.leader?.name}</strong> ({liveGroup.leader?.phone}) · Collateral:{' '}
              {liveGroup.collateral?.idType} {liveGroup.collateral?.idNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Timestamp & Extension Summary Strip */}
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-600">
                <Clock className="w-4 h-4 text-emerald-700" />
                Ride Timeline & Expected Return
              </div>
              {canExtend && liveGroup.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => {
                    const baseDate = currentExpectedAt || new Date();
                    const dStr = getKenyaDateString(baseDate, tz);
                    setExtendDate(dStr || addDaysToDateStr(getKenyaDateString(new Date(), tz), 0));
                    const plusHour = new Date(baseDate.getTime() + 60 * 60_000);
                    setExtendTime(getKenyaTimeString(plusHour, tz));
                    setExtendOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-stone-300 text-xs font-bold text-stone-800 hover:border-[#174A3A] hover:text-[#174A3A] transition-colors"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  {extendOpen ? 'Hide Extension' : 'Extend Return Time'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white rounded-lg border border-stone-200 p-2.5">
                <p className="text-stone-500">Actual Checkout</p>
                <p className="font-mono font-bold text-stone-900 mt-0.5">
                  {startedAt ? formatKenyaDateTime(startedAt, tz) : '—'}
                </p>
              </div>
              <div className="bg-white rounded-lg border border-stone-200 p-2.5">
                <p className="text-stone-500">Original Scheduled Return</p>
                <p className="font-mono font-semibold text-stone-700 mt-0.5">
                  {originalExpectedAt ? formatKenyaDateTime(originalExpectedAt, tz) : 'Not set'}
                </p>
              </div>
              <div className="bg-white rounded-lg border border-stone-200 p-2.5">
                <p className="text-stone-500">Updated Expected Return</p>
                <p className="font-mono font-bold text-emerald-800 mt-0.5">
                  {currentExpectedAt ? formatKenyaDateTime(currentExpectedAt, tz) : 'Open ended'}
                </p>
              </div>
              <div className="bg-white rounded-lg border border-stone-200 p-2.5">
                <p className="text-stone-500">Leader Arrived At</p>
                <p className="font-mono font-bold text-stone-900 mt-0.5">
                  {leaderArrivedDate ? formatKenyaDateTime(leaderArrivedDate, tz) : 'Awaiting arrival'}
                </p>
              </div>
            </div>

            {extendOpen && (
              <form onSubmit={handleExtendReturn} className="bg-white rounded-xl border border-amber-200 p-4 space-y-3">
                <p className="text-xs font-bold text-stone-800">
                  Authorize Group Expected Return Extension (Original timestamp will remain preserved)
                </p>
                <TimeSelector
                  kind="return"
                  label="New Expected Return Time"
                  value={extendTime}
                  onChange={setExtendTime}
                  dateValue={extendDate}
                  onDateChange={setExtendDate}
                  minDate={startedAt ? getKenyaDateString(startedAt, tz) : null}
                  allowFuture
                  timezone={tz}
                  actualStartAt={startedAt}
                />
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={extendReason}
                    onChange={(e) => setExtendReason(e.target.value)}
                    placeholder="Reason for extension (e.g., customer called ahead to ride +1 hr)..."
                    className="flex-1 px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-xs outline-none focus:border-[#174A3A]"
                  />
                  <button
                    type="submit"
                    disabled={extending}
                    className="px-4 py-2 rounded-lg bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-50"
                  >
                    {extending ? 'Saving...' : 'Save Extension'}
                  </button>
                </div>
              </form>
            )}

            {Array.isArray(liveGroup.extensionHistory) && liveGroup.extensionHistory.length > 0 && (
              <div className="text-[11px] text-stone-600 bg-white rounded-lg border border-stone-200 p-2.5 space-y-1">
                <p className="font-bold text-stone-700">Extension Audit History ({liveGroup.extensionHistory.length})</p>
                {liveGroup.extensionHistory.map((ext, i) => (
                  <p key={i} className="font-mono">
                    {formatKenyaDateTime(toDateSafe(ext.extendedAt), tz)} · New expected:{' '}
                    {formatKenyaDateTime(toDateSafe(ext.newExpectedReturnAt), tz)} ({ext.reason || 'Extension'})
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* STEP 1: Leader Presence & Arrival Timestamp */}
          <div
            className={`rounded-xl border p-4 space-y-3 ${
              leaderConfirmed ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-300 bg-amber-50/40'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-800">
                <UserCheck className="w-4 h-4 text-emerald-700" />
                Step 1: Group Leader Arrival Verification
              </div>
              {leaderConfirmed ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Leader verified ({Math.ceil(presenceRemainingMs / 60_000)}m active window)
                </span>
              ) : (
                <span className="text-xs font-semibold text-amber-800">
                  Confirm leader identity before checking in bikes
                </span>
              )}
            </div>

            {!leaderConfirmed && liveGroup.status === 'ACTIVE' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                  <div className="space-y-2.5 bg-white rounded-xl border border-stone-200 p-3">
                    <label className="flex items-start gap-2.5 text-xs text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={leaderVerified}
                        onChange={(e) => setLeaderVerified(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A]"
                      />
                      <span>
                        I confirm <strong>{liveGroup.leader?.name}</strong> is physically at the station matching held ID ({liveGroup.collateral?.idType}{' '}
                        <span className="font-mono">{liveGroup.collateral?.idNumber}</span>).
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-stone-600">Returning riders present:</label>
                      <input
                        type="number"
                        min="0"
                        max="200"
                        value={headcount}
                        onChange={(e) => setHeadcount(e.target.value)}
                        className="w-20 px-2.5 py-1 bg-stone-50 border border-stone-200 rounded-lg text-xs font-mono"
                      />
                    </div>
                  </div>
                  <TimeSelector
                    kind="return"
                    label="Actual Leader Arrival Time"
                    value={leaderArrivalTime}
                    onChange={setLeaderArrivalTime}
                    min={getSameDayMinTime(startedAt, tz)}
                    timezone={tz}
                    actualStartAt={startedAt}
                    canAdjust={canExtend}
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!leaderVerified || confirmingLeader || !canReturn}
                    onClick={handleConfirmLeader}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-50"
                  >
                    <UserCheck className="w-4 h-4" />
                    {confirmingLeader ? 'Confirming Arrival...' : 'Confirm Leader Present & Unlock Check-In'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* STEP 2: Interactive Bike Check-In */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-800">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                Step 2: Individual Bike Check-In ({activeBookings.length} awaiting return · {returnedOrClosedBookings.length} processed)
              </div>
              {activeBookings.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!leaderConfirmed}
                    onClick={() => {
                      const allChecked = activeBookings.every((b) => rows[b.id]?.checked);
                      setRows((prev) => {
                        const next = { ...prev };
                        for (const b of activeBookings) {
                          next[b.id] = { ...(next[b.id] || emptyRow()), checked: !allChecked };
                        }
                        return next;
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                  >
                    {activeBookings.every((b) => rows[b.id]?.checked) ? 'Deselect All' : 'Select All Remaining'}
                  </button>
                  <button
                    type="button"
                    disabled={!leaderConfirmed}
                    onClick={() => setScannerOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                  >
                    <QrCode className="w-3.5 h-3.5" /> Scan QR
                  </button>
                </div>
              )}
            </div>

            {activeBookings.length > 0 && (
              <TimeSelector
                kind="return"
                label="Default Check-In Time (can override per bike below)"
                value={returnTime}
                onChange={setReturnTime}
                min={getSameDayMinTime(startedAt, tz)}
                timezone={tz}
                actualStartAt={startedAt}
                canAdjust={canExtend}
              />
            )}

            {/* Bike Cards Grid */}
            <div className="space-y-2.5">
              {childBookings.map((b) => {
                const isActive = b.bookingStatus === 'ACTIVE';
                const isLost = lostBookingIds.has(b.id);
                const r = rows[b.id] || emptyRow();
                const startD = toDateSafe(b.actualStartAt || b.scheduledStartAt) || startedAt || new Date();
                const retD = isActive
                  ? computeRowReturnDate(r)
                  : toDateSafe(b.actualReturnAt) || new Date();
                const fareCalc = calculateFare(startD, retD, b.rentalType === 'daily');
                const displayFare = isActive
                  ? Number((fareCalc.totalFare + (Number(r.damageFee) || 0)).toFixed(2))
                  : Number(b.totalFare ?? fareCalc.totalFare);

                const statusBadge = isActive
                  ? { label: 'AWAITING RETURN', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
                  : isLost
                  ? { label: 'MISSING / LOST', cls: 'bg-red-100 text-red-800 border-red-200' }
                  : b.returnConditionStatus === 'DAMAGED'
                  ? { label: 'DAMAGED → MAINT.', cls: 'bg-red-100 text-red-800 border-red-200' }
                  : b.returnConditionStatus === 'INSPECTION'
                  ? { label: 'UNDER INSPECTION', cls: 'bg-amber-100 text-amber-900 border-amber-300' }
                  : { label: 'RETURNED', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };

                return (
                  <div
                    key={b.id}
                    className={`rounded-xl border p-3.5 transition-all ${
                      isActive && r.checked
                        ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500/30'
                        : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        {isActive && (
                          <input
                            type="checkbox"
                            disabled={!leaderConfirmed}
                            checked={r.checked}
                            onChange={(e) => setRowField(b.id, { checked: e.target.checked })}
                            className="w-4 h-4 rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A] cursor-pointer disabled:cursor-not-allowed"
                          />
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-stone-900">{b.bikeCode}</span>
                            <span className="text-xs text-stone-500">{b.bikeName}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge.cls}`}>
                              {statusBadge.label}
                            </span>
                            {b.paymentStatus === 'PAID' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-700 text-white">
                                PAID
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-stone-500 mt-0.5">
                            Participant: <strong className="text-stone-700">{b.participantName || b.customerName}</strong> · Out{' '}
                            {formatKenyaTime(startD, tz)}
                            {!isActive && b.actualReturnAt && ` · Checked in ${formatKenyaTime(toDateSafe(b.actualReturnAt), tz)}`}
                            {' · '}
                            <span className="font-mono font-semibold text-stone-800">
                              {Math.floor(b.durationMinutes ?? fareCalc.durationMinutes)} min · {formatCurrency(displayFare)}
                            </span>
                          </p>
                        </div>
                      </div>

                      {isActive && canReportLost && leaderConfirmed && (
                        <button
                          type="button"
                          onClick={() => {
                            setLostBookingId(b.id);
                            setLostNotes('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-700 hover:bg-red-50 border border-red-200"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Report Missing
                        </button>
                      )}
                    </div>

                    {/* Interactive condition & accessory controls when bike is ticked for check-in */}
                    {isActive && r.checked && (
                      <div className="mt-3 pt-3 border-t border-stone-200/80 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-stone-600 mb-1">Return Status</label>
                          <select
                            value={r.outcome}
                            onChange={(e) => {
                              const nextOut = e.target.value as 'RETURNED' | 'DAMAGED' | 'INSPECTION';
                              setRowField(b.id, {
                                outcome: nextOut,
                                condition: CONDITIONS_BY_STATUS[nextOut][0],
                              });
                            }}
                            className="w-full px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg font-semibold"
                          >
                            <option value="RETURNED">Good / Returned (Available)</option>
                            <option value="INSPECTION">Under Inspection (Maintenance)</option>
                            <option value="DAMAGED">Damaged (Maintenance)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold text-stone-600 mb-1">Condition / Notes</label>
                          <input
                            type="text"
                            value={r.notes}
                            onChange={(e) => setRowField(b.id, { notes: e.target.value })}
                            placeholder={r.condition}
                            className="w-full px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-stone-600 mb-1">Damage Fee & Time Override</label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              value={r.damageFee}
                              onChange={(e) => setRowField(b.id, { damageFee: e.target.value })}
                              placeholder="Fee 0"
                              className="w-24 px-2 py-1.5 bg-white border border-stone-300 rounded-lg font-mono"
                            />
                            <input
                              type="time"
                              value={r.useCustomTime ? r.customReturnTime : returnTime}
                              onChange={(e) =>
                                setRowField(b.id, {
                                  useCustomTime: true,
                                  customReturnTime: e.target.value,
                                })
                              }
                              className="flex-1 px-2 py-1.5 bg-white border border-stone-300 rounded-lg font-mono"
                              title="Individual check-in time override"
                            />
                          </div>
                        </div>

                        <div className="md:col-span-3 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-stone-500 mr-1">Missing accessories:</span>
                          {ACCESSORY_OPTIONS.map((acc) => {
                            const has = r.missingAccessories.includes(acc);
                            return (
                              <button
                                key={acc}
                                type="button"
                                onClick={() =>
                                  setRowField(b.id, {
                                    missingAccessories: has
                                      ? r.missingAccessories.filter((x) => x !== acc)
                                      : [...r.missingAccessories, acc],
                                  })
                                }
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                  has
                                    ? 'bg-red-100 text-red-800 border-red-300'
                                    : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                                }`}
                              >
                                {has ? `Missing: ${acc}` : acc}
                              </button>
                            );
                          })}
                        </div>

                        {r.outcome !== 'RETURNED' && (
                          <div className="md:col-span-3 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-amber-900 mb-1">Issue Category</label>
                              <select
                                value={r.damageCategory}
                                onChange={(e) => setRowField(b.id, { damageCategory: e.target.value })}
                                className="w-full px-2 py-1 bg-white border border-amber-300 rounded text-[11px]"
                              >
                                <option value="Brake / Gear / Chain Issue">Brake / Gear / Chain Issue</option>
                                <option value="Flat Tire / Puncture">Flat Tire / Puncture</option>
                                <option value="Wheel / Rim Damage">Wheel / Rim Damage</option>
                                <option value="Frame / Fork Damage">Frame / Fork Damage</option>
                                <option value="Saddle / Handlebar / Pedal Damage">Saddle / Handlebar / Pedal</option>
                                <option value="Missing Accessory">Missing Accessory</option>
                                <option value="Normal Wear & Tear">Normal Wear &amp; Tear</option>
                                <option value="Pre-Existing Condition">Pre-Existing Condition</option>
                                <option value="Mechanical Failure">Mechanical Failure</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-amber-900 mb-1">Suspected Severity</label>
                              <select
                                value={r.damageSeverity}
                                onChange={(e) => setRowField(b.id, { damageSeverity: e.target.value as RowState['damageSeverity'] })}
                                className="w-full px-2 py-1 bg-white border border-amber-300 rounded text-[11px]"
                              >
                                <option value="NON_CUSTOMER">Wear / Mechanical (No Penalty)</option>
                                <option value="MINOR_ACCIDENTAL">Minor Accidental</option>
                                <option value="SIGNIFICANT">Significant Damage</option>
                                <option value="SEVERE">Severe Damage</option>
                              </select>
                            </div>
                            <div className="sm:col-span-2 flex flex-wrap items-center gap-3 pt-3">
                              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={r.preExistingSuspected}
                                  onChange={(e) => setRowField(b.id, { preExistingSuspected: e.target.checked })}
                                  className="rounded border-stone-300"
                                />
                                Pre-existing suspected
                              </label>
                              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={r.customerRelatedSuspected}
                                  onChange={(e) => setRowField(b.id, { customerRelatedSuspected: e.target.checked })}
                                  className="rounded border-stone-300"
                                />
                                Rider impact suspected
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {selectedBookings.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-950 text-white px-4 py-3">
                <div>
                  <p className="text-xs text-emerald-200">
                    Ready to check in {selectedBookings.length} selected bike{selectedBookings.length > 1 ? 's' : ''} (partial returns supported)
                  </p>
                  <p className="text-base font-extrabold font-mono">{formatCurrency(selectedCheckInTotal)} total calculated fare</p>
                </div>
                <button
                  type="button"
                  disabled={!leaderConfirmed || returning}
                  onClick={handleCheckInSelected}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 text-emerald-950 font-bold text-xs hover:bg-emerald-400 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {returning ? 'Checking In...' : `Confirm Check-In (${selectedBookings.length})`}
                </button>
              </div>
            )}

            {lostBookingId && (
              <div className="rounded-xl border border-red-300 bg-red-50 p-4 space-y-2.5">
                <p className="text-xs font-bold text-red-900">Report Bike Missing / Unreturned</p>
                <textarea
                  rows={2}
                  value={lostNotes}
                  onChange={(e) => setLostNotes(e.target.value)}
                  placeholder="Describe incident or why bike was not returned..."
                  className="w-full px-3 py-2 bg-white border border-red-200 rounded-lg text-xs outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setLostBookingId(null)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-600 hover:bg-stone-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={reportingLost || !lostNotes.trim()}
                    onClick={handleReportLost}
                    className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-bold hover:bg-red-800 disabled:opacity-50"
                  >
                    {reportingLost ? 'Recording...' : 'Confirm Missing'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* STEP 3: Flexible Group Payment Dashboard */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-800">
                <Banknote className="w-4 h-4 text-emerald-700" />
                Step 3: Group Payment Dashboard ({paymentModeLabel})
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-bold text-stone-800">Total: {formatCurrency(totalGroupFare)}</span>
                <span className="font-mono font-bold text-emerald-700">Paid: {formatCurrency(totalPaidAmount)}</span>
                <span className="font-mono font-bold text-amber-700">Balance: {formatCurrency(totalOutstanding)}</span>
              </div>
            </div>

            {obligations.length > 0 ? (
              <div className="space-y-2.5">
                {obligations.map((ob) => {
                  const isPaidOb = ob.status === 'PAID' || ob.balanceRemaining <= 0;
                  const stk = stkStates[ob.id];
                  const linkedBike = ob.bookingId
                    ? childBookings.find((b) => b.id === ob.bookingId)
                    : null;

                  return (
                    <div
                      key={ob.id}
                      className={`rounded-xl border p-3.5 bg-white ${
                        isPaidOb ? 'border-emerald-200 bg-emerald-50/30' : 'border-stone-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-stone-900">{ob.payerName}</span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-stone-100 text-stone-600">
                              {ob.payerType}
                            </span>
                            {linkedBike && (
                              <span className="font-mono text-xs font-semibold text-emerald-800">
                                {linkedBike.bikeCode}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isPaidOb
                                  ? 'bg-emerald-700 text-white'
                                  : ob.status === 'PARTIAL'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-stone-200 text-stone-700'
                              }`}
                            >
                              {ob.status}
                            </span>
                          </div>
                          <p className="text-xs text-stone-500 mt-0.5 font-mono">
                            Due: {formatCurrency(ob.allocatedAmount)} · Paid: {formatCurrency(ob.paidAmount)} ·{' '}
                            <strong className={isPaidOb ? 'text-emerald-700' : 'text-amber-700'}>
                              Bal: {formatCurrency(ob.balanceRemaining)}
                            </strong>
                            {ob.receiptNumber && ` · Receipt: ${ob.receiptNumber}`}
                          </p>
                        </div>

                        {!isPaidOb && (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-1 bg-stone-50 border border-stone-300 rounded-lg px-2 py-1">
                              <Phone className="w-3 h-3 text-stone-400" />
                              <input
                                type="tel"
                                value={phoneInputs[ob.id] ?? ''}
                                onChange={(e) =>
                                  setPhoneInputs((prev) => ({ ...prev, [ob.id]: e.target.value }))
                                }
                                placeholder="07XX XXX XXX"
                                className="w-28 bg-transparent text-xs font-mono outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={payingObId === ob.id || stk?.status === 'PENDING'}
                              onClick={() => handleSendStkPrompt(ob)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-50"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              {stk?.status === 'PENDING' ? 'Waiting PIN...' : 'M-Pesa STK'}
                            </button>

                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="1"
                                max={ob.balanceRemaining}
                                value={cashAmounts[ob.id] ?? String(ob.balanceRemaining)}
                                onChange={(e) =>
                                  setCashAmounts((prev) => ({ ...prev, [ob.id]: e.target.value }))
                                }
                                className="w-20 px-2 py-1.5 bg-stone-50 border border-stone-300 rounded-lg text-xs font-mono"
                              />
                              <button
                                type="button"
                                disabled={payingObId === ob.id}
                                onClick={() => handleRecordCashObligation(ob)}
                                className="px-2.5 py-1.5 rounded-lg bg-stone-800 text-white text-xs font-bold hover:bg-stone-900 disabled:opacity-50"
                              >
                                Cash
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {stk && (
                        <p
                          className={`mt-2 text-xs font-semibold ${
                            stk.status === 'SUCCESS'
                              ? 'text-emerald-700'
                              : stk.status === 'FAILED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {stk.message}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-stone-500">
                Legacy group checkout — collect payment per bike or mark returned bikes paid from the booking list. Unpaid bikes: {unpaidBookings.length}.
              </p>
            )}
          </div>

          {/* STEP 4: Collateral Release Gate */}
          {liveGroup.status === 'ACTIVE' && (
            <div
              className={`rounded-xl border p-4 space-y-3 ${
                allAccountedFor && allPaymentsSettled
                  ? 'border-emerald-300 bg-emerald-50/40'
                  : 'border-stone-200 bg-stone-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-800">
                  {allAccountedFor && allPaymentsSettled ? (
                    <Unlock className="w-4 h-4 text-emerald-700" />
                  ) : (
                    <Lock className="w-4 h-4 text-amber-600" />
                  )}
                  Step 4: Collateral Release ({liveGroup.collateral?.idType} {liveGroup.collateral?.idNumber})
                </div>
                {!allAccountedFor && (
                  <span className="text-xs font-semibold text-amber-800">
                    {activeBookings.length} bike(s) still awaiting check-in
                  </span>
                )}
                {allAccountedFor && !allPaymentsSettled && (
                  <span className="text-xs font-semibold text-amber-800">
                    Balance {formatCurrency(totalOutstanding)} must be settled first
                  </span>
                )}
              </div>

              {(lostBookingIds.size > 0 || (allAccountedFor && !allPaymentsSettled && isOwnerOrManager)) && (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                  {allAccountedFor && !allPaymentsSettled && isOwnerOrManager && (
                    <label className="flex items-center gap-2 font-semibold text-amber-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ownerOverrideUnpaid}
                        onChange={(e) => setOwnerOverrideUnpaid(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      Owner Exception: Release collateral before full balance settlement
                    </label>
                  )}
                  <textarea
                    rows={2}
                    value={releaseNotes}
                    onChange={(e) => setReleaseNotes(e.target.value)}
                    placeholder="Mandatory owner exception note..."
                    className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={handedToLeader}
                    onChange={(e) => setHandedToLeader(e.target.checked)}
                    className="rounded border-stone-300 text-[#174A3A] focus:ring-[#174A3A]"
                  />
                  Handed ID and all collateral items back to {liveGroup.leader?.name} in person
                </label>

                <button
                  type="button"
                  disabled={!canReleaseNow || releasing}
                  onClick={handleReleaseCollateral}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#174A3A] text-white text-xs font-bold hover:bg-[#11382B] disabled:opacity-40"
                >
                  <Unlock className="w-4 h-4" />
                  {releasing ? 'Releasing...' : 'Release Collateral & Close Group'}
                </button>
              </div>
            </div>
          )}

          {liveGroup.status === 'CLOSED' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-center gap-3 text-emerald-900 text-xs font-semibold">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <span>This group check-out is CLOSED and collateral has been released.</span>
            </div>
          )}
        </div>
      </div>

      {scannerOpen && (
        <QRScannerModal
          isOpen={scannerOpen}
          onClose={() => setScannerOpen(false)}
          bikes={bikes}
          onSelectBikeForRental={handleScanBike}
          onSelectBikeForReturn={handleScanBike}
        />
      )}
    </div>
  );
}
