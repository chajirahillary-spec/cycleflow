import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { toCanonicalPhone } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

async function resolveCustomerKeyAndId(
  businessId: string,
  customerId?: string | null,
  customerPhone?: string | null
) {
  if (!adminDb) return { key: null, resolvedCustomerId: null };
  if (customerId) {
    const snap = await adminDb.collection('customers').doc(customerId).get();
    if (snap.exists && snap.data()?.businessId === businessId) {
      return { key: snap.id, resolvedCustomerId: snap.id };
    }
  }
  if (customerPhone) {
    const canon = toCanonicalPhone(customerPhone);
    const snap = await adminDb
      .collection('customers')
      .where('businessId', '==', businessId)
      .where('canonicalPhone', '==', canon)
      .limit(1)
      .get();
    if (!snap.empty) {
      return { key: snap.docs[0].id, resolvedCustomerId: snap.docs[0].id };
    }
    return { key: canon || customerPhone.replace(/\D/g, ''), resolvedCustomerId: null };
  }
  return { key: null, resolvedCustomerId: null };
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'portal-favs-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { slug } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const business = await resolvePortalBusiness(slug);
    if (!business) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const customerId = req.nextUrl.searchParams.get('customerId');
    const phone = req.nextUrl.searchParams.get('phone');
    const { key, resolvedCustomerId } = await resolveCustomerKeyAndId(business.id, customerId, phone);
    if (!key) {
      return NextResponse.json({ success: true, favoriteBikeIds: [] });
    }

    const q = resolvedCustomerId
      ? adminDb
          .collection('customerFavorites')
          .where('businessId', '==', business.id)
          .where('customerId', '==', resolvedCustomerId)
          .get()
      : adminDb
          .collection('customerFavorites')
          .where('businessId', '==', business.id)
          .where('customerKey', '==', key)
          .get();

    const snap = await q;
    const favoriteBikeIds = snap.docs.map((d) => String(d.data()?.bikeId)).filter(Boolean);
    return NextResponse.json({ success: true, favoriteBikeIds });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to load favorites' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'portal-favs-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { slug } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const business = await resolvePortalBusiness(slug);
    if (!business) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const body = await req.json().catch(() => null);
    const bikeId = String(body?.bikeId || '').trim();
    const action = body?.favorite === false ? 'remove' : 'add';
    if (!bikeId) return NextResponse.json({ error: 'bikeId is required' }, { status: 400 });

    const { key, resolvedCustomerId } = await resolveCustomerKeyAndId(
      business.id,
      body?.customerId,
      body?.customerPhone
    );
    if (!key) {
      return NextResponse.json({ error: 'Sign in or provide phone number to save favorites.' }, { status: 400 });
    }

    const favId = `${business.id}_${key}_${bikeId}`;
    const favRef = adminDb.collection('customerFavorites').doc(favId);
    const bikeRef = adminDb.collection('bikes').doc(bikeId);

    let isFavorited = false;
    await adminDb.runTransaction(async (tx) => {
      const [favSnap, bikeSnap] = await Promise.all([tx.get(favRef), tx.get(bikeRef)]);
      if (!bikeSnap.exists || bikeSnap.data()?.businessId !== business.id) {
        throw new Error('Bike not found');
      }

      if (action === 'add' && !favSnap.exists) {
        tx.set(favRef, {
          id: favId,
          businessId: business.id,
          customerKey: key,
          customerId: resolvedCustomerId || null,
          customerPhone: body?.customerPhone ? String(body.customerPhone).trim() : null,
          bikeId,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.update(bikeRef, { favoriteCount: FieldValue.increment(1) });
        isFavorited = true;
      } else if (action === 'remove' && favSnap.exists) {
        tx.delete(favRef);
        const currCount = Number(bikeSnap.data()?.favoriteCount) || 0;
        if (currCount > 0) {
          tx.update(bikeRef, { favoriteCount: FieldValue.increment(-1) });
        }
        isFavorited = false;
      } else {
        isFavorited = favSnap.exists;
      }
    });

    if (resolvedCustomerId) {
      const { recomputeCustomerBikePreferences } = await import('@/lib/intelligence/preferences');
      await recomputeCustomerBikePreferences(business.id, resolvedCustomerId).catch(() => {});
    }

    return NextResponse.json({ success: true, isFavorited });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to update favorite' }, { status: 400 });
  }
}
