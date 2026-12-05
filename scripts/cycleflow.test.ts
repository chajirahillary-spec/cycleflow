import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateFare, calculateFareFromMinutes } from '../src/lib/pricing.ts';
import {
  addDaysToDateStr,
  getOrgDateString,
  getOrgDayBounds,
  getOrgTimeString,
  parseOrgDateTime,
  resolveTimeZone,
  toOrgISOString,
} from '../src/lib/orgTime.ts';
import {
  buildInitialObligationDrafts,
  computeEqualAllocations,
  computeGroupPaymentSummary,
  validateCustomSplitAllocations,
} from '../src/lib/payments/groupObligationsPure.ts';
import {
  computeReliabilityAssessment,
  DEFAULT_SCORING_RULES,
} from '../src/lib/intelligence/reliabilityPure.ts';
import { evaluateRuleForCustomer } from '../src/lib/intelligence/allocationPure.ts';
import {
  getMaintenanceTicketCost,
  getMaintenanceTicketDate,
  isBookingCleanReturn,
} from '../src/lib/metrics/definitions.ts';
import type { IntelligencePolicyConfig } from '../src/lib/types.ts';

describe('Pricing Engine (Full-Minute Rounding)', () => {
  it('charges KES 50 for exactly 1 hour (60m)', () => {
    const start = new Date('2026-11-28T10:00:00+03:00');
    const end = new Date('2026-11-28T11:00:00+03:00');
    assert.equal(calculateFare(start, end, false).totalFare, 50);
  });

  it('floors partial seconds rather than rounding up to next minute', () => {
    const start = new Date('2026-11-28T10:00:00+03:00');
    const end = new Date('2026-11-28T11:00:54+03:00');
    assert.equal(calculateFare(start, end, false).totalFare, 50);
    assert.equal(calculateFareFromMinutes(60.9, false).totalFare, 50);
  });

  it('charges KES 65 for 1h 5m and KES 105 for 1h 45m', () => {
    const start = new Date('2026-11-28T10:00:00+03:00');
    assert.equal(
      calculateFare(start, new Date('2026-11-28T11:05:00+03:00'), false).totalFare,
      65
    );
    assert.equal(
      calculateFare(start, new Date('2026-11-28T11:45:00+03:00'), false).totalFare,
      105
    );
  });

  it('charges KES 100 for exactly 2 hours and caps at KES 300', () => {
    const start = new Date('2026-11-28T10:00:00+03:00');
    assert.equal(
      calculateFare(start, new Date('2026-11-28T12:00:00+03:00'), false).totalFare,
      100
    );
    assert.equal(
      calculateFare(start, new Date('2026-11-28T20:00:00+03:00'), false).totalFare,
      300
    );
    assert.equal(calculateFareFromMinutes(12, true).totalFare, 300);
  });
});

describe('Organization Timezone Utilities', () => {
  it('formats midnight as 00:xx (never 24:xx)', () => {
    const midnightEat = new Date('2026-11-28T00:05:00+03:00');
    assert.equal(getOrgTimeString(midnightEat, 'Africa/Nairobi'), '00:05');
    assert.equal(getOrgDateString(midnightEat, 'Africa/Nairobi'), '2026-11-28');
  });

  it('falls back safely on invalid timezones', () => {
    assert.equal(resolveTimeZone('Invalid/Zone'), 'Africa/Nairobi');
    assert.equal(resolveTimeZone('America/New_York'), 'America/New_York');
  });

  it('converts org date+time cleanly to ISO and back without drift', () => {
    const iso = toOrgISOString('2026-11-28', '14:30', 'Africa/Nairobi');
    assert.equal(iso, '2026-11-28T14:30:00+03:00');
    const parsed = parseOrgDateTime('2026-11-28', '14:30', 'Africa/Nairobi');
    assert.ok(parsed);
    assert.equal(parsed!.toISOString(), new Date(iso).toISOString());
    assert.equal(addDaysToDateStr('2026-11-28', 3), '2026-12-01');
    const bounds = getOrgDayBounds('2026-11-28', 'Africa/Nairobi');
    assert.equal(bounds.start.toISOString(), '2026-11-27T21:00:00.000Z');
  });
});

describe('Flexible Group Payment Obligations', () => {
  it('distributes odd KES totals evenly with zero loss', () => {
    const shares = computeEqualAllocations(100, 3);
    assert.deepEqual(shares, [33.34, 33.33, 33.33]);
    assert.equal(
      Number(shares.reduce((s, n) => s + n, 0).toFixed(2)),
      100
    );
  });

  it('validates custom split totals against group total', () => {
    const bad = validateCustomSplitAllocations(1000, [
      { payerName: 'Leader', allocatedAmount: 400 },
      { payerName: 'A', allocatedAmount: 200 },
    ]);
    assert.equal(bad.valid, false);

    const good = validateCustomSplitAllocations(1000, [
      { payerName: 'Leader', allocatedAmount: 400 },
      { payerName: 'A', allocatedAmount: 200 },
      { payerName: 'B', allocatedAmount: 400 },
    ]);
    assert.equal(good.valid, true);
  });

  it('builds individual obligations and computes partial/paid summary', () => {
    const drafts = buildInitialObligationDrafts({
      businessId: 'swift-pedals',
      groupCheckoutId: 'gc1',
      groupCode: 'GC-SP-0001',
      paymentMode: 'INDIVIDUAL_PAYS_OWN',
      leader: { customerId: 'c1', name: 'Alice', phone: '0712345678' },
      participants: [
        { participantId: 'p1', name: 'Alice', phone: '0712345678', bikeId: 'b1', bikeCode: 'SP-01', bookingId: 'bk1', isLeader: true },
        { participantId: 'p2', name: 'Bob', phone: '0722000111', bikeId: 'b2', bikeCode: 'SP-02', bookingId: 'bk2', isLeader: false },
      ],
      estimatedPerBikeFare: 50,
    });
    assert.equal(drafts.length, 2);
    assert.equal(drafts[1].payerName, 'Bob');
    assert.equal(drafts[1].bookingId, 'bk2');

    const partial = computeGroupPaymentSummary('INDIVIDUAL_PAYS_OWN', [
      { allocatedAmount: 50, paidAmount: 50, status: 'PAID' },
      { allocatedAmount: 50, paidAmount: 0, status: 'PENDING' },
    ]);
    assert.equal(partial.status, 'PARTIAL');
    assert.equal(partial.totalPaid, 50);
    assert.equal(partial.totalBalance, 50);
    assert.equal(partial.paidObligationCount, 1);
  });
});

describe('Customer Bike-Care Reliability Engine', () => {
  const NOW = new Date('2026-11-28T12:00:00+03:00').getTime();

  it('gives zero penalty for normal wear, mechanical failure, or unverified reports', () => {
    const res = computeReliabilityAssessment({
      completedRentals: 5,
      cleanReturnsCount: 4,
      nowMs: NOW,
      incidents: [
        {
          id: 'inc1',
          category: 'Normal Wear & Tear',
          severity: 'NON_CUSTOMER',
          attribution: 'NORMAL_WEAR',
          status: 'RESOLVED',
          assessedRepairCost: 0,
          settledAmount: 0,
          occurredAtMs: NOW - 5 * 86_400_000,
        },
        {
          id: 'inc2',
          category: 'Mechanical Failure',
          severity: 'SIGNIFICANT',
          attribution: 'MECHANICAL_FAILURE',
          status: 'RESOLVED',
          assessedRepairCost: 500,
          settledAmount: 500,
          occurredAtMs: NOW - 10 * 86_400_000,
        },
        {
          id: 'inc3',
          category: 'Wheel / Rim Damage',
          severity: 'SEVERE',
          attribution: 'CUSTOMER_ATTRIBUTABLE',
          status: 'REPORTED',
          assessedRepairCost: 1500,
          settledAmount: 0,
          occurredAtMs: NOW - 2 * 86_400_000,
        },
      ],
    });
    assert.equal(res.score, 87); // baseline 85 + 4 * 0.5 = 87
    assert.equal(res.tier, 'Good'); // 0 penalty; score < 90 threshold so remains Good until >=90
  });

  it('evaluates 30 clean returns + 1 minor resolved damage carefully without false restriction', () => {
    const recentMinor = computeReliabilityAssessment({
      completedRentals: 31,
      cleanReturnsCount: 30,
      nowMs: NOW,
      incidents: [
        {
          id: 'minor1',
          category: 'Saddle / Handlebar / Pedal Damage',
          severity: 'MINOR_ACCIDENTAL',
          attribution: 'CUSTOMER_ATTRIBUTABLE',
          status: 'RESOLVED',
          assessedRepairCost: 300,
          settledAmount: 300,
          occurredAtMs: NOW - 30 * 86_400_000,
        },
      ],
    });
    assert.equal(recentMinor.score, 97);
    assert.equal(recentMinor.confirmedIncidentCount, 1);
    assert.equal(recentMinor.tier, 'Good'); // recent (<180d) minor damage holds Good, not Restricted!

    const agedMinor = computeReliabilityAssessment({
      completedRentals: 31,
      cleanReturnsCount: 30,
      nowMs: NOW,
      incidents: [
        {
          id: 'minor2',
          category: 'Saddle / Handlebar / Pedal Damage',
          severity: 'MINOR_ACCIDENTAL',
          attribution: 'CUSTOMER_ATTRIBUTABLE',
          status: 'RESOLVED',
          assessedRepairCost: 300,
          settledAmount: 300,
          occurredAtMs: NOW - 200 * 86_400_000,
        },
      ],
    });
    assert.equal(agedMinor.tier, 'Excellent'); // >180d clean recovery restores Excellent
  });

  it('places customer with open investigation or dispute under Under Review', () => {
    const res = computeReliabilityAssessment({
      completedRentals: 6,
      cleanReturnsCount: 5,
      nowMs: NOW,
      incidents: [
        {
          id: 'u1',
          category: 'Wheel / Rim Damage',
          severity: 'SIGNIFICANT',
          attribution: 'CUSTOMER_ATTRIBUTABLE',
          status: 'DISPUTED',
          assessedRepairCost: 800,
          settledAmount: 0,
          occurredAtMs: NOW - 3 * 86_400_000,
        },
      ],
    });
    assert.equal(res.tier, 'Under Review');
  });

  it('marks customer with unpaid severe damage or repeat recent incidents as Restricted', () => {
    const res = computeReliabilityAssessment({
      completedRentals: 4,
      cleanReturnsCount: 2,
      nowMs: NOW,
      incidents: [
        {
          id: 's1',
          category: 'Frame / Fork Damage',
          severity: 'SEVERE',
          attribution: 'CUSTOMER_ATTRIBUTABLE',
          status: 'CONFIRMED',
          assessedRepairCost: 2500,
          settledAmount: 0,
          occurredAtMs: NOW - 2 * 86_400_000,
        },
      ],
    });
    assert.equal(res.tier, 'Restricted');
    assert.equal(res.outstandingDamageBalance, 2500);
  });
});

describe('Smart Bike Allocation Policy Engine', () => {
  const TEST_POLICY: IntelligencePolicyConfig = {
    classifications: [
      {
        id: 'standard',
        label: 'Standard',
        description: '',
        minReliabilityTier: 'Restricted',
        allowUnderReview: true,
        requireMinCleanRides: 0,
        priorityForExcellent: false,
        allowStaffOverride: true,
      },
      {
        id: 'premium',
        label: 'Premium',
        description: '',
        minReliabilityTier: 'Good',
        allowUnderReview: true,
        requireMinCleanRides: 0,
        priorityForExcellent: true,
        allowStaffOverride: false,
      },
      {
        id: 'special_category',
        label: 'Special Category',
        description: '',
        minReliabilityTier: 'Excellent',
        allowUnderReview: false,
        requireMinCleanRides: 3,
        priorityForExcellent: true,
        allowStaffOverride: false,
      },
    ],
    scoring: DEFAULT_SCORING_RULES,
    alerts: {
      repeatedDamageWindowDays: 30,
      repeatedDamageThreshold: 2,
      highMaintenanceCostRatio: 0.4,
      premiumInspectionIntervalTrips: 25,
      premiumInspectionIntervalDays: 30,
      decliningDemandDropPercent: 30,
      highDemandUnavailableThreshold: 3,
    },
  };

  it('treats first-time Good customer as eligible for Premium bikes & Excellent as priority match', () => {
    const premiumRule = TEST_POLICY.classifications[1];
    const firstTime = evaluateRuleForCustomer({
      rule: premiumRule,
      policy: TEST_POLICY,
      tier: 'Good',
      cleanReturnsCount: 0,
      outstandingDamageBalance: 0,
    });
    assert.equal(firstTime.decision, 'ELIGIBLE');
    assert.equal(firstTime.allowedWithoutOverride, true);

    const excellent = evaluateRuleForCustomer({
      rule: premiumRule,
      policy: TEST_POLICY,
      tier: 'Excellent',
      cleanReturnsCount: 5,
      outstandingDamageBalance: 0,
    });
    assert.equal(excellent.decision, 'PRIORITY_MATCH');
  });

  it('blocks Restricted rider on Premium bikes and requires admin override', () => {
    const premiumRule = TEST_POLICY.classifications[1];
    const restricted = evaluateRuleForCustomer({
      rule: premiumRule,
      policy: TEST_POLICY,
      tier: 'Restricted',
      cleanReturnsCount: 1,
      outstandingDamageBalance: 1000,
    });
    assert.equal(restricted.decision, 'RESTRICTED_BLOCKED');
    assert.equal(restricted.allowedWithoutOverride, false);
    assert.equal(restricted.requiresAdminOverride, true);
  });
});

describe('Canonical Maintenance & Return Normalization', () => {
  it('normalizes legacy manual vs auto-created maintenance fields cleanly', () => {
    assert.equal(getMaintenanceTicketCost({ totalCost: 450 }), 450);
    assert.equal(getMaintenanceTicketCost({ cost: 300 }), 300);
    assert.equal(getMaintenanceTicketCost({ laborCost: 150, partsCost: 200 }), 350);
    const d1 = getMaintenanceTicketDate({ reportedAt: '2026-11-28T10:00:00Z' });
    assert.ok(d1 instanceof Date && !isNaN(d1.getTime()));
    assert.equal(isBookingCleanReturn({ bookingStatus: 'COMPLETED', returnConditionStatus: 'RETURNED' }), true);
    assert.equal(isBookingCleanReturn({ bookingStatus: 'COMPLETED', returnConditionStatus: 'DAMAGED' }), false);
  });
});
