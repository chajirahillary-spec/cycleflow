import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { generatePhoneLookupKeys, normalizeKenyanPhone, toCanonicalPhone } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { buildCustomerSearchFields } from '@/lib/customers/searchPure';

export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'link-profile' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      skipBusinessCheck: true,
    });
    if (errorResponse) return errorResponse;

    const { uid, email } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json();
    const { phone, registrationNumber, name, businessId } = body;

    if (!phone || !phone.trim()) {
      return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });
    }

    const normalized = normalizeKenyanPhone(phone);
    const cleanPhone = normalized.isValid ? normalized.local : phone.trim();
    const canonicalPhone = toCanonicalPhone(phone);
    const cleanRegNo = (registrationNumber || '').trim();
    const cleanName = (name || '').trim();
    const cleanBusinessId = (businessId || '').trim();

    // 1. Check user profile document in 'users/{uid}' and existing phone claim in parallel
    const userRef = adminDb.collection('users').doc(uid);
    const searchKeys = generatePhoneLookupKeys(phone).slice(0, 30);

    const [userDoc, existingUsersSnap] = await Promise.all([
      userRef.get(),
      adminDb
        .collection('users')
        .where('phone', 'in', searchKeys.length > 0 ? searchKeys : [cleanPhone])
        .limit(5)
        .get(),
    ]);
    
    if (userDoc.exists) {
      const data = userDoc.data();
      if (data?.phone && toCanonicalPhone(data.phone) !== canonicalPhone && data.phone !== cleanPhone) {
        return NextResponse.json({ 
          error: 'Phone number is already set and cannot be changed. Contact support to update your profile.' 
        }, { status: 409 });
      }
    }

    // Security Gate: Check if this phone number is already claimed by a DIFFERENT user
    for (const uDoc of existingUsersSnap.docs) {
      if (uDoc.id !== uid) {
        return NextResponse.json({
          error: 'This phone number is already registered to another account. Please sign in with that account or contact support.'
        }, { status: 409 });
      }
    }

    const updatePayload: Record<string, any> = {
      phone: cleanPhone,
      canonicalPhone: canonicalPhone || null,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (cleanRegNo) updatePayload.registrationNumber = cleanRegNo;
    if (cleanName) updatePayload.displayName = cleanName;
    if (cleanBusinessId) updatePayload.lastActiveBusinessId = cleanBusinessId;

    if (cleanBusinessId) {
      const bizSnap = await adminDb.collection('businesses').doc(cleanBusinessId).get();
      if (!bizSnap.exists) {
        return NextResponse.json({ error: 'Target organization not found' }, { status: 404 });
      }
      const { normalizeBusinessStatus } = await import('@/lib/governancePure');
      const bizStatus = normalizeBusinessStatus(bizSnap.data()?.status);
      if (bizStatus !== 'APPROVED') {
        return NextResponse.json({ error: 'Target organization is not currently approved for portal linking' }, { status: 403 });
      }
    }

    // 2. Find customer records and historical bookings in parallel (strictly tenant-scoped)
    const custQuery = cleanBusinessId
      ? adminDb
          .collection('customers')
          .where('businessId', '==', cleanBusinessId)
          .where('phone', 'in', searchKeys)
          .limit(1)
      : adminDb
          .collection('customers')
          .where('phone', 'in', searchKeys);

    const bookingsQuery = cleanBusinessId
      ? adminDb
          .collection('bookings')
          .where('businessId', '==', cleanBusinessId)
          .where('customerPhone', 'in', searchKeys)
          .limit(50)
      : adminDb
          .collection('bookings')
          .where('customerPhone', 'in', searchKeys)
          .limit(50);

    const [custSnap, bookingsSnap] = await Promise.all([
      custQuery.get(),
      bookingsQuery.get(),
    ]);

    const linkedCustomerIds: string[] = [];
    const linkedBusinessIds = new Set<string>();
    if (cleanBusinessId) {
      linkedBusinessIds.add(cleanBusinessId);
    }
    const batch = adminDb.batch();

    if (!custSnap.empty) {
      for (const d of custSnap.docs) {
        const cData = d.data();
        // Prevent hijacking if already owned by another userId
        if (cData.userId && cData.userId !== uid) {
          continue;
        }

        linkedCustomerIds.push(d.id);
        if (cData.businessId) {
          linkedBusinessIds.add(cData.businessId);
        }
        const updateData: Record<string, any> = {
          userId: uid,
          email: email || null,
          ...(canonicalPhone ? { canonicalPhone } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (cleanName) updateData.name = cleanName;
        if (cleanRegNo) updateData.registrationNumber = cleanRegNo;
        const sf = buildCustomerSearchFields({
          ...cData,
          ...updateData,
          phone: cData.phone || cleanPhone,
          canonicalPhone: canonicalPhone || cData.canonicalPhone,
        });
        updateData.nameLower = sf.nameLower;
        updateData.searchTokens = sf.searchTokens;
        updateData.searchSchemaVersion = sf.searchSchemaVersion;
        batch.update(d.ref, updateData);

        if (cData.businessId && canonicalPhone) {
          const idxRef = adminDb
            .collection('businesses')
            .doc(cData.businessId)
            .collection('phoneIndex')
            .doc(canonicalPhone);
          batch.set(
            idxRef,
            {
              customerId: d.id,
              businessId: cData.businessId,
              canonicalPhone,
              phone: cData.phone || cleanPhone,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }
      }
    } else if (cleanBusinessId) {
      // If no customer doc exists yet for this business, create one with canonical phoneIndex
      const newCustRef = adminDb.collection('customers').doc();
      linkedCustomerIds.push(newCustRef.id);
      batch.set(newCustRef, {
        id: newCustRef.id,
        businessId: cleanBusinessId,
        userId: uid,
        name: cleanName || email?.split('@')[0] || 'Rider',
        phone: cleanPhone,
        canonicalPhone: canonicalPhone || null,
        email: email || null,
        registrationNumber: cleanRegNo || null,
        ...buildCustomerSearchFields({
          name: cleanName || email?.split('@')[0] || 'Rider',
          phone: cleanPhone,
          canonicalPhone,
          registrationNumber: cleanRegNo,
        }),
        status: 'ACTIVE',
        totalRentals: 0,
        totalSpent: 0,
        loyaltyPoints: 0,
        lifetimePoints: 0,
        membershipTier: 'Bronze',
        walletBalance: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (canonicalPhone) {
        const idxRef = adminDb
          .collection('businesses')
          .doc(cleanBusinessId)
          .collection('phoneIndex')
          .doc(canonicalPhone);
        batch.set(
          idxRef,
          {
            customerId: newCustRef.id,
            businessId: cleanBusinessId,
            canonicalPhone,
            phone: cleanPhone,
            duplicateCustomerIds: [],
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    // 3. Link historical bookings (only those without a conflicting userId AND belonging to linked orgs)
    let linkedBookingsCount = 0;
    if (!bookingsSnap.empty) {
      bookingsSnap.docs.forEach((bDoc) => {
        const bData = bDoc.data();
        if (bData.userId && bData.userId !== uid) {
          return; // Skip bookings claimed by another user
        }
        if (bData.businessId && !linkedBusinessIds.has(bData.businessId)) {
          return; // Skip cross-tenant bookings where this user is not linked to that organization
        }

        linkedBookingsCount++;
        const bUpdate: Record<string, any> = {
          userId: uid,
        };
        if (email) bUpdate.customerEmail = email;
        if (cleanRegNo) {
          bUpdate.customerRegNumber = cleanRegNo;
          bUpdate.registrationNumber = cleanRegNo;
        }
        if (cleanName) bUpdate.customerName = cleanName;
        batch.update(bDoc.ref, bUpdate);
      });
    }

    if (linkedCustomerIds.length > 0) {
      updatePayload.linkedCustomerIds = linkedCustomerIds;
    }
    batch.set(userRef, updatePayload, { merge: true });

    // Commit user profile, customer, and booking updates in a single atomic batch
    await batch.commit();

    return NextResponse.json({
      success: true,
      profile: {
        uid,
        phone: cleanPhone,
        registrationNumber: cleanRegNo,
        displayName: cleanName,
        email,
        linkedCustomerIds,
        linkedBookingsCount,
      },
    });
  } catch (error: any) {
    console.error('Link profile error:', error);
    return NextResponse.json({ error: error.message || 'Failed to link profile' }, { status: 500 });
  }
}
