import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { getLoyaltyConfig, applyVerifiedPenalty } from '@/lib/loyaltyEngine';
import { generatePhoneLookupKeys, normalizeKenyanPhone } from '@/lib/phoneUtils';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

type RouteContext = { params: Promise<{ slug: string }> };

async function getBizAndCustomer(slug: string, phone: string, mode: 'PORTAL_PUBLIC' | 'PORTAL_OPERATION' = 'PORTAL_PUBLIC') {
  if (!adminDb) return null;
  const portalCheck = await requireApprovedPortalBusiness(slug, mode);
  if (portalCheck.errorResponse || !portalCheck.business) return null;
  const businessId = portalCheck.business.id;

  const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 30);
  const custSnap = await adminDb
    .collection('customers')
    .where('businessId', '==', businessId)
    .where('phone', 'in', phoneKeys)
    .limit(1)
    .get();

  const customer = custSnap.empty ? null : { id: custSnap.docs[0].id, ...custSnap.docs[0].data() };
  return { businessId, customer };
}

// GET: Balance, Tier, How You Earn rules, Available Rewards, and Paginated Ledger History
export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    const { searchParams } = new URL(req.url);
    const phone = searchParams.get('phone');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limitParam = parseInt(searchParams.get('limit') || '10', 10);
    const pageSize = Math.min(Math.max(1, limitParam), 50);
    const cursor = searchParams.get('cursor');

    if (!phone) {
      return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });
    }

    const result = await getBizAndCustomer(slug, phone);
    if (!result) {
      return NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
    }

    const { businessId, customer } = result;

    // Load Firestore-driven loyalty configuration (Section 58, 59, 60, 66)
    const { rules, rewards, penalties } = await getLoyaltyConfig(businessId);

    if (!customer) {
      return NextResponse.json({
        loyaltyPoints: 0,
        lifetimePoints: 0,
        membershipTier: 'Bronze',
        walletBalance: 0,
        totalRentals: 0,
        howYouEarn: rules,
        availableRewards: rewards,
        penalties,
        transactions: [],
        hasMore: false,
        nextCursor: null,
      });
    }

    const c = customer as any;
    const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 30);

    // Fetch transaction ledger (Section 61 & 62: Cursor-based pagination)
    const txLimit = page * pageSize + 50;
    const baseLedgerQuery = adminDb!
      .collection('loyaltyTransactions')
      .where('businessId', '==', businessId)
      .where('customerPhone', 'in', phoneKeys);

    const ledgerSnap = await baseLedgerQuery
      .orderBy('createdAt', 'desc')
      .limit(txLimit)
      .get()
      .catch(() =>
        baseLedgerQuery
          .limit(txLimit)
          .get()
          .catch(() => ({ docs: [] } as any))
      );

    let allTxs = ledgerSnap.docs.map((doc: any) => {
      const d = doc.data();
      const createdAtIso = d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : (typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString());
      return {
        id: doc.id,
        type: d.type || 'EARN',
        penaltyType: d.penaltyType || null,
        points: d.points || 0,
        description: d.description || 'Loyalty activity',
        reference: d.bookingCode || (d.rideId ? `Ride #${d.rideId.slice(0, 6)}` : 'System'),
        balanceBefore: d.balanceBefore ?? 0,
        balanceAfter: d.balanceAfter ?? 0,
        createdAt: createdAtIso,
      };
    });

    // Sort descending by createdAt
    allTxs.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Filter by cursor if present
    if (cursor) {
      const cursorTime = new Date(cursor).getTime();
      allTxs = allTxs.filter((tx: any) => new Date(tx.createdAt).getTime() < cursorTime);
    }

    const hasMore = allTxs.length > pageSize;
    const paginatedTxs = allTxs.slice(0, pageSize);
    const nextCursor = hasMore && paginatedTxs.length > 0 ? paginatedTxs[paginatedTxs.length - 1].createdAt : null;

    // Fetch active vouchers
    const vouchersSnap = await adminDb!
      .collection('loyaltyVouchers')
      .where('businessId', '==', businessId)
      .where('customerPhone', 'in', phoneKeys)
      .where('status', '==', 'ACTIVE')
      .get()
      .catch(() => ({ docs: [] } as any));

    const activeVouchers = vouchersSnap.docs.map((doc: any) => {
      const d = doc.data();
      return {
        id: doc.id,
        code: d.code,
        rewardType: d.rewardType,
        pointsCost: d.pointsCost,
        beneficiaryPhone: d.beneficiaryPhone || null,
        createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : new Date().toISOString(),
      };
    });

    return NextResponse.json({
      loyaltyPoints: c.loyaltyPoints || 0,
      lifetimePoints: c.lifetimePoints || 0,
      membershipTier: c.membershipTier || 'Bronze',
      walletBalance: c.walletBalance || 0,
      totalRentals: c.totalRentals || 0,
      howYouEarn: rules,
      availableRewards: rewards,
      penalties,
      transactions: paginatedTxs,
      activeVouchers,
      hasMore,
      nextCursor,
      totalCount: ledgerSnap.docs.length,
    });
  } catch (err: any) {
    console.error('Fetch rewards error:', err);
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}

// POST: Redeem Points for Vouchers OR Apply Verified Incident Penalty
export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const rateCheck = rateLimit(req, { limit: 20, windowMs: 60000, keyPrefix: 'portal-rewards-post' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

    const body = await req.json();
    const { action, customerPhone, rewardId, rewardType, beneficiaryPhone, penaltyType, reason, rideId, bikeId } = body;

    // Organization & customer resolution
    const result = await getBizAndCustomer(slug, customerPhone);
    if (!result) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    const { businessId, customer } = result;

    if (!customer) {
      return NextResponse.json(
        { error: 'Customer account not found.' },
        { status: 404 }
      );
    }

    const cleanPhone = customerPhone.replace(/\s+/g, '');

    // Action 1: Apply Verified Penalty (Staff only)
    if (action === 'apply_penalty' || penaltyType) {
      const { hasAuthPermission } = await import('@/lib/groupCheckoutAuth');
      const staffAuth = await verifyApiAuth(req, {
        requiredPermission: 'MANAGE_CUSTOMERS',
      });
      if (staffAuth.errorResponse) return staffAuth.errorResponse;
      if (
        !staffAuth.authContext!.isPlatformAdmin &&
        staffAuth.authContext!.businessId !== businessId
      ) {
        return NextResponse.json({ error: 'Forbidden: Cross-organization penalty denied.' }, { status: 403 });
      }
      if (!hasAuthPermission(staffAuth.authContext!, 'MANAGE_LOYALTY_POINTS') && !hasAuthPermission(staffAuth.authContext!, 'MANAGE_CUSTOMERS')) {
        return NextResponse.json({ error: 'Forbidden: Insufficient permissions.' }, { status: 403 });
      }

      const penaltyResult = await applyVerifiedPenalty({
        businessId,
        customerId: customer.id,
        customerPhone: cleanPhone,
        penaltyType: penaltyType || 'FLAT_TIRE',
        reason: reason || 'Verified bike damage',
        rideId,
        bikeId,
        createdBy: staffAuth.authContext?.email || 'attendant',
      });
      return NextResponse.json({
        ...penaltyResult,
        message: `Penalty applied: ${penaltyResult.pointsDeducted} points deducted.`,
      });
    }

    // Action 2: Redeem Reward (Firestore-driven from loyaltyRewards)
    // Security Gate: Ensure caller is authenticated customer owning this phone or staff
    const { hasAuthPermission } = await import('@/lib/groupCheckoutAuth');
    const callerCheck = req.headers.get('Authorization')?.startsWith('Bearer ')
      ? await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null)
      : null;
    const isStaff = Boolean(
      callerCheck &&
        !callerCheck.errorResponse &&
        callerCheck.authContext &&
        (callerCheck.authContext.isPlatformAdmin ||
          (callerCheck.authContext.businessId === businessId &&
            (hasAuthPermission(callerCheck.authContext, 'MANAGE_LOYALTY_POINTS') ||
              hasAuthPermission(callerCheck.authContext, 'RECORD_PAYMENT'))))
    );

    if (!isStaff) {
      const userAuth = await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null);
      const callerUid = userAuth && !userAuth.errorResponse ? userAuth.authContext?.uid : null;

      let isVerified = false;
      if (callerUid) {
        const userDoc = await adminDb!.collection('users').doc(callerUid).get();
        const userPhone = userDoc.data()?.phone;
        if (userPhone && normalizeKenyanPhone(userPhone).local === normalizeKenyanPhone(cleanPhone).local) {
          isVerified = true;
        }
      }

      if (!isVerified) {
        return NextResponse.json(
          { error: 'Authentication required: You must be signed in to your verified account to redeem reward points.' },
          { status: 401 }
        );
      }
    }

    const { rewards } = await getLoyaltyConfig(businessId);
    const targetReward = rewards.find((r) => r.id === rewardId || r.rewardType === rewardType);

    if (!targetReward) {
      return NextResponse.json({ error: 'Selected reward is not active or available' }, { status: 400 });
    }

    const cleanBeneficiary = beneficiaryPhone ? beneficiaryPhone.replace(/\s+/g, '') : null;
    let voucherCode = '';
    let finalBalance = 0;

    await adminDb.runTransaction(async (transaction) => {
      const custRef = adminDb!.collection('customers').doc(customer.id);
      const custSnap = await transaction.get(custRef);

      if (!custSnap.exists) {
        throw new Error('Customer record not found');
      }

      const cData = custSnap.data()!;
      const currentPoints = cData.loyaltyPoints || 0;

      if (currentPoints < targetReward.pointsRequired) {
        throw new Error(
          `Insufficient PedalPoints. You need ${targetReward.pointsRequired} points (Current balance: ${currentPoints}).`
        );
      }

      // 10-ride gate: FREE_HOUR reward requires at least 10 completed rides.
      // Exception: if rider already has past redemptions, gate is cleared.
      if (targetReward.rewardType === 'FREE_HOUR') {
        const totalRides = Number(cData.totalRentals) || 0;
        const hasRedeemedBefore = (Number(cData.loyaltyRedemptionCostKES) || 0) > 0;
        if (!hasRedeemedBefore && totalRides < 10) {
          throw new Error(
            `Qualification gate not met: The 1-Hour Free Ride requires at least 10 completed rides. You have completed ${totalRides} ride${totalRides === 1 ? '' : 's'} — complete ${10 - totalRides} more to qualify!`
          );
        }
      }

      const newBalance = currentPoints - targetReward.pointsRequired;
      finalBalance = newBalance;
      const redemptionCostKES = Number((targetReward.pointsRequired * 0.5).toFixed(2));
      const currentRedemptionCost = Number(cData.loyaltyRedemptionCostKES) || 0;
      const currentTotalSpent = Number(cData.totalSpent) || 0;
      const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
      const newNetProfitKES = Number((currentTotalSpent - newRedemptionCost).toFixed(2));

      // 1. Deduct customer points and update platform P&L accounting
      transaction.update(custRef, {
        loyaltyPoints: newBalance,
        loyaltyRedemptionCostKES: newRedemptionCost,
        loyaltyNetProfitKES: newNetProfitKES,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 2. Generate Redeemable Voucher
      const randomCodeSuffix = Math.floor(1000 + Math.random() * 9000).toString();
      voucherCode = `REW-${randomCodeSuffix}`;
      const voucherRef = adminDb!.collection('loyaltyVouchers').doc();

      transaction.set(voucherRef, {
        id: voucherRef.id,
        code: voucherCode,
        businessId,
        customerId: customer.id,
        customerPhone: cleanBeneficiary || cleanPhone,
        rewardType: targetReward.rewardType,
        rewardName: targetReward.name,
        pointsCost: targetReward.pointsRequired,
        status: 'ACTIVE',
        beneficiaryPhone: cleanBeneficiary,
        createdAt: FieldValue.serverTimestamp(),
      });

      // 3. Record in Immutable Loyalty Ledger (Section 61)
      const ledgerRef = adminDb!.collection('loyaltyTransactions').doc();
      const desc = cleanBeneficiary
        ? `Redeemed ${targetReward.pointsRequired} pts for ${targetReward.name} (Gifted to ${cleanBeneficiary})`
        : `Redeemed ${targetReward.pointsRequired} pts for ${targetReward.name} (Voucher ${voucherCode})`;

      transaction.set(ledgerRef, {
        id: ledgerRef.id,
        businessId,
        customerId: customer.id,
        customerPhone: cleanPhone,
        type: 'REDEEM',
        points: -targetReward.pointsRequired,
        source: targetReward.rewardType,
        description: desc,
        balanceBefore: currentPoints,
        balanceAfter: newBalance,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      message: `Reward unlocked! Voucher ${voucherCode} is active in your account.`,
      voucherCode,
      newBalance: finalBalance,
    });
  } catch (err: any) {
    console.error('Rewards redemption error:', err);
    return NextResponse.json({ error: err.message || 'Redemption failed' }, { status: 400 });
  }
}