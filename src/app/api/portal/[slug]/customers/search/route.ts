import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeKenyanPhone, generatePhoneLookupKeys } from '@/lib/phoneUtils';

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'portal-customer-search' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const query = (searchParams.get('q') || '').trim();

    // Minimum 3 characters
    if (query.length < 3) {
      return NextResponse.json({ customers: [] });
    }

    // Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        bizDoc = snap.docs[0];
      }
    }

    if (!bizDoc.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const bizData = bizDoc.data()!;
    const isPortalAllowed = Boolean(bizData.portalEnabled || bizData.settings?.portal?.enabled);
    if (!isPortalAllowed || bizData.status === 'suspended') {
      return NextResponse.json({ error: 'Public portal not enabled' }, { status: 403 });
    }

    const businessId = bizDoc.id;
    const cleanPhoneQ = query.replace(/\s+/g, '');
    const isPhoneSearch = /\d{4,}/.test(cleanPhoneQ);

    const resultsMap = new Map<string, any>();

    const addCust = (doc: FirebaseFirestore.DocumentSnapshot) => {
      const d = doc.data()!;
      if (!resultsMap.has(doc.id)) {
        const phone = d.phone || '';
        const name = d.name || '';
        const regNum = d.registrationNumber || d.customerRegNumber || '';

        // Safe masked phone for display
        const maskedPhone =
          phone.length >= 8
            ? `${phone.slice(0, 3)}••••${phone.slice(-3)}`
            : '••••••';

        resultsMap.set(doc.id, {
          id: doc.id,
          name,
          phone, // Provide full phone so reservation autofill does not submit masked phone
          registrationNumber: regNum,
          maskedPhone,
        });
      }
    };

    if (isPhoneSearch) {
      const phoneKeys = generatePhoneLookupKeys(cleanPhoneQ).slice(0, 10);
      if (phoneKeys.length > 0) {
        const phoneSnap = await adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .where('phone', 'in', phoneKeys)
          .limit(3)
          .get();
        phoneSnap.docs.forEach(addCust);
      }
    } else {
      // Registration number search (minimum 4 chars)
      if (query.length >= 4) {
        const regSnap = await adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .where('registrationNumber', '==', query.toUpperCase())
          .limit(2)
          .get();
        regSnap.docs.forEach(addCust);
      }
    }

    return NextResponse.json({
      success: true,
      customers: Array.from(resultsMap.values()).slice(0, 3),
    });
  } catch (error: any) {
    console.error('Customer autofill search error:', error);
    return NextResponse.json({ error: error.message || 'Search failed' }, { status: 500 });
  }
}
