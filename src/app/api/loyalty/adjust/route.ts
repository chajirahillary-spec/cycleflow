import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { calculateTier, getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 20, windowMs: 60000, keyPrefix: 'loyalty-adjust' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_LOYALTY_POINTS',
    });
    if (errorResponse) return errorResponse;

    const { businessId, email: adminEmail, uid: adminUid } = authContext!;
    const body = await req.json();
    const { customerId, action, points, reason, rewardId } = body;

    if (!customerId || !action) {
      return NextResponse.json({ error: 'Missing required parameters: customerId and action are required' }, { status: 400 });
    }

    if (!['award', 'deduct', 'redeem'].includes(action)) {
      return NextResponse.json({ error: 'Invalid action. Must be award, deduct, or redeem' }, { status: 400 });
    }

    if (!reason?.trim()) {
      return NextResponse.json({ error: 'A mandatory audit reason is required for any manual points adjustment' }, { status: 400 });
    }

    const pointsNum = Math.abs(Number(points) || 0);
    if (action !== 'redeem' && pointsNum <= 0) {
      return NextResponse.json({ error: 'Points amount must be greater than zero' }, { status: 400 });
    }

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const customerRef = adminDb.collection('customers').doc(customerId);
    const ledgerRef = adminDb.collection('loyaltyTransactions').doc();

    const { rewards } = action === 'redeem'
      ? await getLoyaltyConfig(businessId)
      : { rewards: [] };

    const result = await adminDb.runTransaction(async (t) => {
      const custSnap = await t.get(customerRef);
      if (!custSnap.exists) {
        throw new Error('Customer profile not found');
      }

      const custData = custSnap.data()!;
      if (custData.businessId !== businessId) {
        throw new Error('Security violation: Customer does not belong to this organization');
      }

      const currentPoints = Number(custData.loyaltyPoints) || 0;
      const currentLifetime = Number(custData.lifetimePoints) || currentPoints;
      let netDelta = 0;
      let newBalance = currentPoints;
      let newLifetime = currentLifetime;
      let newTier = custData.membershipTier || 'Bronze';
      let txType = 'MANUAL_ADJUSTMENT';
      let description = reason.trim();

      if (action === 'award') {
        netDelta = pointsNum;
        newBalance = currentPoints + pointsNum;
        newLifetime = currentLifetime + pointsNum;
        newTier = calculateTier(newLifetime);
        txType = 'BONUS';
        description = `Manual Award: ${reason.trim()} (+${pointsNum} pts by ${adminEmail})`;
      } else if (action === 'deduct') {
        // Enforce non-negative points policy
        netDelta = -pointsNum;
        newBalance = Math.max(0, currentPoints - pointsNum);
        txType = 'PENALTY';
        description = `Manual Deduction: ${reason.trim()} (-${pointsNum} pts by ${adminEmail})`;
      } else if (action === 'redeem') {
        const reward = rewards.find((r) => r.id === rewardId);
        if (!reward) {
          throw new Error('Selected reward was not found in active catalog');
        }

        const required = Number(reward.pointsRequired);
        if (currentPoints < required) {
          throw new Error(`Insufficient points: Customer has ${currentPoints} pts, but "${reward.name}" requires ${required} pts`);
        }

        // 10-ride gate: FREE_HOUR reward requires at least 10 completed rides.
        // Exception: if they've previously redeemed, they already passed the gate.
        if (reward.rewardType === 'FREE_HOUR') {
          const totalRides = Number(custData.totalRentals) || 0;
          const hasRedeemedbefore = (Number(custData.loyaltyRedemptionCostKES) || 0) > 0;
          if (!hasRedeemedbefore && totalRides < 10) {
            throw new Error(
              `Ride gate not met: "${reward.name}" requires at least 10 completed rides. ` +
              `This rider has ${totalRides} ride${totalRides === 1 ? '' : 's'} — needs ${10 - totalRides} more.`
            );
          }
        }

        netDelta = -required;
        newBalance = currentPoints - required;
        txType = 'REDEEM';
        description = `Admin Redemption: ${reward.name} (-${required} pts for ${custData.name}) - Reason: ${reason.trim()}`;
      }


      // 1. Write Customer Record Update (with P&L tracking)
      const redemptionCostKES = action === 'redeem'
        ? Number((Math.abs(netDelta) * 0.5).toFixed(2))
        : 0;
      const currentRedemptionCost = Number(custData.loyaltyRedemptionCostKES) || 0;
      const currentTotalSpent = Number(custData.totalSpent) || 0;
      const newRedemptionCostKES = action === 'redeem'
        ? Number((currentRedemptionCost + redemptionCostKES).toFixed(2))
        : currentRedemptionCost;
      const newNetProfitKES = Number((currentTotalSpent - newRedemptionCostKES).toFixed(2));

      t.update(customerRef, {
        loyaltyPoints: newBalance,
        lifetimePoints: newLifetime,
        membershipTier: newTier,
        ...(action === 'redeem' ? {
          loyaltyRedemptionCostKES: newRedemptionCostKES,
          loyaltyNetProfitKES: newNetProfitKES,
        } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 2. Write Immutable Transaction Ledger Record
      const idempotencyKey = `manual_${adminUid}_${Date.now()}_${action}`;
      t.set(ledgerRef, {
        id: ledgerRef.id,
        businessId,
        customerId,
        customerName: custData.name || 'Customer',
        customerPhone: custData.phone || '',
        type: txType,
        points: netDelta,
        description,
        reason: reason.trim(),
        adminEmail,
        adminUid,
        balanceBefore: currentPoints,
        balanceAfter: newBalance,
        idempotencyKey,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        customerId,
        action,
        pointsChanged: netDelta,
        balanceBefore: currentPoints,
        balanceAfter: newBalance,
        membershipTier: newTier,
        totalRides: Number(custData.totalRentals) || 0,
      };

    });

    return NextResponse.json({ message: 'Points adjustment processed successfully', ...result });
  } catch (error: any) {
    console.error('Loyalty adjustment error:', error);
    return NextResponse.json({ error: error.message || 'Failed to process points adjustment' }, { status: 400 });
  }
}
