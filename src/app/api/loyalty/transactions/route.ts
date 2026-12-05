import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_LOYALTY',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    const { searchParams } = new URL(req.url);
    const typeFilter = searchParams.get('type');
    const customerPhone = searchParams.get('phone');
    const limit = Math.min(Math.max(1, parseInt(searchParams.get('limit') || '100', 10)), 1000);

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    let query: FirebaseFirestore.Query = adminDb
      .collection('loyaltyTransactions')
      .where('businessId', '==', businessId);

    if (customerPhone) {
      const lookupKeys = generatePhoneLookupKeys(customerPhone).slice(0, 30);
      if (lookupKeys.length > 0) {
        query = query.where('customerPhone', 'in', lookupKeys);
      } else {
        query = query.where('customerPhone', '==', customerPhone.replace(/\s+/g, ''));
      }
    }

    if (typeFilter && typeFilter !== 'ALL') {
      query = query.where('type', '==', typeFilter);
    }

    let snap: FirebaseFirestore.QuerySnapshot;
    try {
      snap = await query.orderBy('createdAt', 'desc').limit(limit).get();
    } catch {
      snap = await query.limit(limit).get();
    }

    const transactions = snap.docs.map((doc) => {
      const d = doc.data();
      const createdAtIso = d.createdAt?.toDate 
        ? d.createdAt.toDate().toISOString() 
        : (typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString());

      return {
        id: doc.id,
        businessId: d.businessId,
        customerId: d.customerId,
        customerName: d.customerName || 'Rider',
        customerPhone: d.customerPhone || '',
        type: d.type || 'EARN',
        points: d.points || 0,
        description: d.description || 'Loyalty activity',
        reason: d.reason || null,
        adminEmail: d.adminEmail || null,
        balanceBefore: d.balanceBefore ?? 0,
        balanceAfter: d.balanceAfter ?? 0,
        bookingCode: d.bookingCode || null,
        createdAt: createdAtIso,
      };
    });

    // Sort descending by createdAt
    transactions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return NextResponse.json({
      success: true,
      transactions: transactions.slice(0, limit),
      totalCount: transactions.length,
    });
  } catch (error: any) {
    console.error('Fetch loyalty transactions error:', error);
    return NextResponse.json({ error: error.message || 'Failed to retrieve loyalty transactions' }, { status: 500 });
  }
}
