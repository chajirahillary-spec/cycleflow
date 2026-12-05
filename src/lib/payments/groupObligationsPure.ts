import type {
  GroupCheckoutParticipant,
  GroupPaymentMode,
  GroupPaymentSummary,
} from '../types';

/**
 * Splits `totalAmount` across `count` shares evenly, distributing any rounding
 * pennies across the earliest entries so sum === totalAmount.
 */
export function computeEqualAllocations(totalAmount: number, count: number): number[] {
  if (count <= 0) return [];
  const totalCents = Math.round(Math.max(0, Number(totalAmount) || 0) * 100);
  const baseCents = Math.floor(totalCents / count);
  let remainder = totalCents - baseCents * count;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    out.push(Number(((baseCents + extra) / 100).toFixed(2)));
  }
  return out;
}

/**
 * Validates that custom split allocations are non-negative numbers and match `totalAmount`
 * within 1 KES tolerance.
 */
export function validateCustomSplitAllocations(
  totalAmount: number,
  entries: Array<{ payerName: string; allocatedAmount: number }>
): { valid: boolean; sum: number; error?: string } {
  if (!entries || entries.length === 0) {
    return { valid: false, sum: 0, error: 'Add at least one payer allocation for custom split.' };
  }
  let sum = 0;
  for (const e of entries) {
    const amt = Number(e.allocatedAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      return { valid: false, sum: 0, error: `Invalid amount for ${e.payerName || 'payer'}.` };
    }
    sum += amt;
  }
  sum = Number(sum.toFixed(2));
  const target = Number((Number(totalAmount) || 0).toFixed(2));
  if (target > 0 && Math.abs(sum - target) > 1) {
    return {
      valid: false,
      sum,
      error: `Custom split allocations (KES ${sum}) must equal group total (KES ${target}).`,
    };
  }
  return { valid: true, sum };
}

export interface InitialObligationDraft {
  id: string;
  businessId: string;
  groupCheckoutId: string;
  groupCode: string;
  bookingId: string | null;
  participantId: string | null;
  payerType: 'LEADER' | 'PARTICIPANT' | 'CUSTOM_PAYER';
  payerName: string;
  payerPhone: string | null;
  payerCustomerId: string | null;
  allocatedAmount: number;
  paidAmount: number;
  balanceRemaining: number;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'WAIVED';
}

export function buildInitialObligationDrafts(params: {
  businessId: string;
  groupCheckoutId: string;
  groupCode: string;
  paymentMode: GroupPaymentMode;
  leader: { customerId: string; name: string; phone: string };
  participants: GroupCheckoutParticipant[];
  estimatedPerBikeFare: number;
  customSplits?: Array<{
    payerType?: 'LEADER' | 'PARTICIPANT' | 'CUSTOM_PAYER';
    payerName: string;
    payerPhone?: string | null;
    participantId?: string | null;
    bookingId?: string | null;
    allocatedAmount: number;
  }>;
}): InitialObligationDraft[] {
  const {
    businessId,
    groupCheckoutId,
    groupCode,
    paymentMode,
    leader,
    participants,
    estimatedPerBikeFare,
    customSplits,
  } = params;

  const estimatedTotal = Number((estimatedPerBikeFare * participants.length).toFixed(2));

  if (paymentMode === 'INDIVIDUAL_PAYS_OWN') {
    return participants.map((p, idx) => {
      const amount = Number((p.assignedAmount ?? estimatedPerBikeFare).toFixed(2));
      return {
        id: `${groupCheckoutId}_ob_${idx + 1}`,
        businessId,
        groupCheckoutId,
        groupCode,
        bookingId: p.bookingId,
        participantId: p.participantId,
        payerType: p.isLeader ? 'LEADER' : 'PARTICIPANT',
        payerName: p.name || leader.name,
        payerPhone: p.phone || leader.phone || null,
        payerCustomerId: p.isLeader ? leader.customerId : null,
        allocatedAmount: amount,
        paidAmount: 0,
        balanceRemaining: amount,
        status: 'PENDING',
      };
    });
  }

  if (paymentMode === 'CUSTOM_SPLIT' && Array.isArray(customSplits) && customSplits.length > 0) {
    return customSplits.map((s, idx) => {
      const amt = Number(Number(s.allocatedAmount || 0).toFixed(2));
      return {
        id: `${groupCheckoutId}_ob_${idx + 1}`,
        businessId,
        groupCheckoutId,
        groupCode,
        bookingId: s.bookingId || null,
        participantId: s.participantId || null,
        payerType: s.payerType || 'CUSTOM_PAYER',
        payerName: String(s.payerName || '').trim() || `Payer ${idx + 1}`,
        payerPhone: s.payerPhone ? String(s.payerPhone).trim() : null,
        payerCustomerId: s.payerType === 'LEADER' ? leader.customerId : null,
        allocatedAmount: amt,
        paidAmount: 0,
        balanceRemaining: amt,
        status: amt <= 0 ? 'PAID' : 'PENDING',
      };
    });
  }

  return [
    {
      id: `${groupCheckoutId}_ob_leader`,
      businessId,
      groupCheckoutId,
      groupCode,
      bookingId: null,
      participantId: null,
      payerType: 'LEADER',
      payerName: leader.name,
      payerPhone: leader.phone || null,
      payerCustomerId: leader.customerId,
      allocatedAmount: estimatedTotal,
      paidAmount: 0,
      balanceRemaining: estimatedTotal,
      status: 'PENDING',
    },
  ];
}

export function computeGroupPaymentSummary(
  mode: GroupPaymentMode,
  obligations: Array<{ allocatedAmount?: number; paidAmount?: number; status?: string }>,
  actualBookingsTotal?: number
): GroupPaymentSummary {
  const obAllocated = obligations.reduce((s, o) => s + (Number(o.allocatedAmount) || 0), 0);
  const totalPaid = Number(
    obligations.reduce((s, o) => s + (Number(o.paidAmount) || 0), 0).toFixed(2)
  );
  const totalFare = Number(
    (typeof actualBookingsTotal === 'number' && actualBookingsTotal > 0
      ? actualBookingsTotal
      : obAllocated
    ).toFixed(2)
  );
  const totalBalance = Number(Math.max(0, totalFare - totalPaid).toFixed(2));
  const paidObligationCount = obligations.filter(
    (o) => o.status === 'PAID' || o.status === 'WAIVED'
  ).length;
  const status: 'UNPAID' | 'PARTIAL' | 'PAID' =
    totalBalance <= 0 && (totalFare > 0 || paidObligationCount > 0)
      ? 'PAID'
      : totalPaid > 0
      ? 'PARTIAL'
      : 'UNPAID';

  return {
    mode,
    totalFare,
    totalPaid,
    totalBalance,
    obligationCount: obligations.length,
    paidObligationCount,
    status,
  };
}
