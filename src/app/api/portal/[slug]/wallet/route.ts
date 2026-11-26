import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeKenyanPhone, generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { resolveOrCreateCustomer } from '@/lib/customerResolver';

async function getBizAndCustomer(slug: string, phone: string) {
  if (!adminDb) return null;
  let bizDoc = await adminDb.collection('businesses').doc(slug).get();
  if (!bizDoc.exists) {
    const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
    if (snap.empty) return null;
    bizDoc = snap.docs[0];
  }
  const bizData = bizDoc.data()!;
  if (!bizData.portalEnabled && !bizData.settings?.portal?.enabled) return null;
  const businessId = bizDoc.id;

  const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 30);
  const custSnap = await adminDb.collection('customers')
    .where('businessId', '==', businessId)
    .where('phone', 'in', phoneKeys)
    .limit(1)
    .get();

  const customer = custSnap.empty ? null : { id: custSnap.docs[0].id, ...custSnap.docs[0].data() };
  return { businessId, customer };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'portal-wallet-get' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    const { searchParams } = new URL(req.url);
    const phone = searchParams.get('phone');
    if (!phone) return NextResponse.json({ error: 'Phone required' }, { status: 400 });

    const result = await getBizAndCustomer(slug, phone);
    if (!result) return NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });
    const { businessId, customer } = result;

    // Security Gate: Customer financial data requires verified session (matching user or authorized staff)
    const authResult = await verifyApiAuth(req, { requiredBusinessId: businessId }).catch(() => null);
    const isStaff = Boolean(authResult && !authResult.errorResponse);

    if (!isStaff) {
      // If not staff, check if authenticated caller is the customer owning this phone
      const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null);
      if (!callerAuth || callerAuth.errorResponse) {
        return NextResponse.json({ error: 'Authentication required to access wallet data' }, { status: 401 });
      }

      const callerUid = callerAuth.authContext?.uid;
      const userDoc = await adminDb!.collection('users').doc(callerUid!).get();
      const userPhone = userDoc.data()?.phone;

      const normUserPhone = userPhone ? normalizeKenyanPhone(userPhone).local : '';
      const normReqPhone = normalizeKenyanPhone(phone).local;

      if (!normUserPhone || normUserPhone !== normReqPhone) {
        return NextResponse.json({ error: 'Forbidden: You do not own this wallet account' }, { status: 403 });
      }
    }

    if (!customer) {
      return NextResponse.json({ walletBalance: 0, loyaltyPoints: 0, transactions: [] });
    }

    const c = customer as Record<string, unknown>;
    const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 30);

    // Fetch wallet transactions
    const txSnap = await adminDb!.collection('walletTransactions')
      .where('businessId', '==', businessId)
      .where('customerPhone', 'in', phoneKeys)
      .limit(50)
      .get();

    const transactions = txSnap.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        type: d.type,
        amount: d.amount,
        balanceBefore: d.balanceBefore || 0,
        balanceAfter: d.balanceAfter || 0,
        description: d.description || d.type,
        relatedBookingCode: d.relatedBookingCode || null,
        createdAt: d.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 20);

    return NextResponse.json({
      walletBalance: (c.walletBalance as number) || 0,
      loyaltyPoints: (c.loyaltyPoints as number) || 0,
      transactions,
    });
  } catch (err: unknown) {
    console.error('Wallet GET error:', err);
    return NextResponse.json({ error: 'Failed to retrieve wallet information' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'portal-wallet-post' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

    const body = await req.json();
    const { customerPhone, amount, type } = body;
    if (!customerPhone || !amount || amount < 50 || isNaN(Number(amount))) {
      return NextResponse.json({ error: 'Valid phone and minimum KES 50 required' }, { status: 400 });
    }

    const result = await getBizAndCustomer(slug, customerPhone);
    if (!result) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    const { businessId, customer } = result;

    // Security Gate: Direct wallet credit is ONLY permitted for authorized staff
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredBusinessId: businessId,
      requiredPermission: 'RECORD_PAYMENT',
    });

    if (errorResponse) {
      return NextResponse.json({
        error: 'Forbidden: Direct wallet credit must be processed by station attendants with payment proof or via verified payment gateways.'
      }, { status: 403 });
    }

    const { uid: staffUid, email: staffEmail } = authContext!;
    const topUpAmount = Number(amount);
    let customerId: string;
    let currentBalance = 0;

    if (!customer) {
      const resolved = await resolveOrCreateCustomer({
        businessId,
        phone: customerPhone,
        name: 'Portal Customer',
        notes: `Wallet opened with KES ${topUpAmount} desk deposit by ${staffEmail || staffUid}`,
      });
      customerId = resolved.customerId;
      currentBalance = Number(resolved.existingData?.walletBalance) || 0;
      await adminDb.collection('customers').doc(customerId).update({
        walletBalance: FieldValue.increment(topUpAmount),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      const c = customer as Record<string, unknown>;
      customerId = customer.id as string;
      currentBalance = (c.walletBalance as number) || 0;
      await adminDb.collection('customers').doc(customerId).update({
        walletBalance: FieldValue.increment(topUpAmount),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Log transaction
    await adminDb.collection('walletTransactions').add({
      businessId,
      customerId,
      customerPhone,
      type: type || 'TOP_UP',
      amount: topUpAmount,
      balanceBefore: currentBalance,
      balanceAfter: currentBalance + topUpAmount,
      description: `Desk wallet top-up of KES ${topUpAmount} by ${staffEmail || staffUid}`,
      authorizedBy: staffUid,
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      message: `KES ${topUpAmount} successfully credited to customer wallet!`,
      newBalance: currentBalance + topUpAmount,
    });
  } catch (err: unknown) {
    console.error('Wallet POST error:', err);
    return NextResponse.json({ error: 'Failed to process top-up' }, { status: 500 });
  }
}