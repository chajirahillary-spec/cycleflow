import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { generatePhoneLookupKeys, normalizeKenyanPhone, matchCustomerQuery } from '@/lib/phoneUtils';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { parseCustomerQuery, nameMatchesAllWords, maskNationalId } from '@/lib/customers/searchPure';
import { canAccessNationalId, hasEffectivePermission } from '@/lib/customers/directory';

// Cache resolved businessId for 10 minutes to avoid 1-2 extra Firestore reads on every autocomplete keystroke
const resolvedBusinessIdCache = new Map<string, { id: string; expiresAt: number }>();

export async function GET(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'customer-lookup' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { searchParams } = new URL(req.url);
    const phoneInput = searchParams.get('phone');
    const generalQ = searchParams.get('q') || searchParams.get('query');
    const regNoInput = searchParams.get('regNo') || searchParams.get('registrationNumber');
    const nameInput = searchParams.get('name');
    const rawBusinessId = searchParams.get('businessId');

    const searchInput = (phoneInput || generalQ || regNoInput || nameInput || '').trim();

    if (!searchInput || searchInput.length < 2) {
      return NextResponse.json({ found: false, candidates: [], error: 'Search query too short' }, { status: 400 });
    }

    if (!rawBusinessId) {
      return NextResponse.json({ error: 'Bad Request: businessId parameter is required' }, { status: 400 });
    }

    // Resolve businessId (handles both direct ID and URL slug like "egerton") with 10-min cache
    let businessId = rawBusinessId.trim();
    const cachedBiz = resolvedBusinessIdCache.get(businessId);
    if (cachedBiz && cachedBiz.expiresAt > Date.now()) {
      businessId = cachedBiz.id;
    } else {
      const bizDoc = await adminDb.collection('businesses').doc(businessId).get();
      if (!bizDoc.exists) {
        const snap = await adminDb.collection('businesses').where('slug', '==', businessId).limit(1).get();
        if (!snap.empty) {
          businessId = snap.docs[0].id;
        } else {
          return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
        }
      }
      resolvedBusinessIdCache.set(rawBusinessId.trim(), { id: businessId, expiresAt: Date.now() + 10 * 60 * 1000 });
    }

    // Determine authorization level (Staff gets full details; public gets minimal safe lookup)
    const staffAuth = await verifyApiAuth(req, { requiredBusinessId: businessId }).catch(() => null);
    const isStaff = Boolean(staffAuth && !staffAuth.errorResponse && staffAuth.authContext);
    const staffCtx = isStaff ? staffAuth!.authContext! : null;
    const allowIdSearch = Boolean(
      staffCtx && (canAccessNationalId(staffCtx) || hasEffectivePermission(staffCtx, 'VIEW_CUSTOMER_RELIABILITY'))
    );
    const parsedLookup = isStaff ? parseCustomerQuery(searchInput, { allowIdSearch }) : null;

    const candidatesMap = new Map<string, any>();

    const addOrMergeCandidate = (data: any, id: string = '') => {
      const phone = data.phone || data.customerPhone || '';
      const name = data.name || data.customerName || '';
      const regNo = data.registrationNumber || data.customerRegNumber || data.studentId || data.regNum || '';
      const key = phone ? phone.replace(/[\s\-()]/g, '') : (regNo ? regNo.toUpperCase() : (id || name));

      if (!key) return;

      const existing = candidatesMap.get(key);
      if (existing) {
        if (!existing.name && name) existing.name = name;
        if (!existing.registrationNumber && regNo) existing.registrationNumber = regNo;
        if (isStaff) {
          if (!existing.email && (data.email || data.customerEmail)) existing.email = data.email || data.customerEmail;
          existing.totalRentals = Math.max(existing.totalRentals, data.totalRentals || 0);
          existing.totalSpent = Math.max(existing.totalSpent, data.totalSpent || 0);
          existing.loyaltyPoints = Math.max(existing.loyaltyPoints, data.loyaltyPoints || 0);
          existing.lifetimePoints = Math.max(existing.lifetimePoints, data.lifetimePoints || data.loyaltyPoints || 0);
          existing.walletBalance = Math.max(existing.walletBalance, data.walletBalance || 0);
          if (id && !existing.customerIds.includes(id)) existing.customerIds.push(id);
        }
      } else {
        candidatesMap.set(key, {
          id: id || key,
          name: name || 'Rider',
          phone: isStaff ? phone : (phone.length >= 8 ? `${phone.slice(0, 3)}••••${phone.slice(-3)}` : phone),
          registrationNumber: regNo,
          nationalId: allowIdSearch ? (data.nationalId || data.idNumber || undefined) : (isStaff && (data.nationalId || data.idNumber) ? maskNationalId(data.nationalId || data.idNumber) : undefined),
          email: isStaff ? (data.email || data.customerEmail || '') : undefined,
          totalRentals: data.totalRentals || 0,
          totalSpent: isStaff ? (data.totalSpent || 0) : undefined,
          loyaltyPoints: data.loyaltyPoints || 0,
          lifetimePoints: isStaff ? (data.lifetimePoints || data.loyaltyPoints || 0) : undefined,
          membershipTier: data.membershipTier || 'Bronze',
          walletBalance: isStaff ? (data.walletBalance || 0) : undefined,
          businessId,
          customerIds: isStaff && id ? [id] : [],
        });
      }
    };

    // Execute phone, registration number, and name queries concurrently via Promise.all
    const queryTasks: Promise<void>[] = [];

    // 1. Phone-based search (if query has digits or phone parameter)
    const hasDigits = /\d/.test(searchInput);
    if (phoneInput || hasDigits) {
      const phoneLookupKeys = generatePhoneLookupKeys(phoneInput || searchInput).slice(0, 30);
      if (phoneLookupKeys.length > 0) {
        queryTasks.push(
          adminDb
            .collection('customers')
            .where('businessId', '==', businessId)
            .where('phone', 'in', phoneLookupKeys)
            .limit(10)
            .get()
            .then((snap) => {
              snap.docs.forEach((doc) => addOrMergeCandidate(doc.data(), doc.id));
            })
        );

        if (isStaff) {
          queryTasks.push(
            adminDb
              .collection('bookings')
              .where('businessId', '==', businessId)
              .where('customerPhone', 'in', phoneLookupKeys)
              .limit(15)
              .get()
              .then((snap) => {
                snap.docs.forEach((doc) => addOrMergeCandidate(doc.data()));
              })
          );
        }
      }
    }

    // 2. Registration Number-based search
    const regQueryStr = (regNoInput || searchInput).trim().toUpperCase();
    if (regQueryStr.length >= 3) {
      queryTasks.push(
        adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .where('registrationNumber', '==', regQueryStr)
          .limit(5)
          .get()
          .then((snap) => {
            snap.docs.forEach((doc) => addOrMergeCandidate(doc.data(), doc.id));
          })
      );
      queryTasks.push(
        adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .where('customerRegNumber', '==', regQueryStr)
          .limit(5)
          .get()
          .then((snap) => {
            snap.docs.forEach((doc) => addOrMergeCandidate(doc.data(), doc.id));
          })
      );
    }

    // 3. Indexed token & name-prefix search (only if authorized staff to prevent public PII enumeration)
    const serverMatchedIds = new Set<string>();
    if (isStaff && parsedLookup) {
      for (const token of parsedLookup.tokens.slice(0, 6)) {
        queryTasks.push(
          adminDb
            .collection('customers')
            .where('businessId', '==', businessId)
            .where('searchTokens', 'array-contains', token)
            .limit(20)
            .get()
            .then((snap) => {
              snap.docs.forEach((doc) => {
                const data = doc.data();
                if (data.status === 'ARCHIVED') return;
                if (parsedLookup.kind === 'name' && parsedLookup.nameWords.length > 1 && !nameMatchesAllWords(data.name, parsedLookup.nameWords)) {
                  return;
                }
                serverMatchedIds.add(doc.id);
                addOrMergeCandidate(data, doc.id);
              });
            })
            .catch(() => undefined)
        );
      }

      const nameQueryStr = (nameInput || searchInput).trim();
      if (nameQueryStr.length >= 2) {
        const titleCase = nameQueryStr.replace(/\b\w/g, (c) => c.toUpperCase());
        const prefixVariants = Array.from(new Set([nameQueryStr, titleCase]));
        for (const variant of prefixVariants) {
          queryTasks.push(
            adminDb
              .collection('customers')
              .where('businessId', '==', businessId)
              .where('name', '>=', variant)
              .where('name', '<=', variant + '\uf8ff')
              .limit(10)
              .get()
              .then((snap) => {
                snap.docs.forEach((doc) => {
                  if (doc.data()?.status !== 'ARCHIVED') addOrMergeCandidate(doc.data(), doc.id);
                });
              })
              .catch(() => undefined)
          );
        }
      }

      if (allowIdSearch && regQueryStr.length >= 4) {
        queryTasks.push(
          adminDb
            .collection('customers')
            .where('businessId', '==', businessId)
            .where('nationalId', '==', (nameInput || searchInput).trim())
            .limit(5)
            .get()
            .then((snap) => {
              snap.docs.forEach((doc) => {
                if (doc.data()?.status !== 'ARCHIVED') addOrMergeCandidate(doc.data(), doc.id);
              });
            })
            .catch(() => undefined)
        );
      }
    }

    await Promise.all(queryTasks);

    // 4. Safe bounded fallback in-memory matching for staff ONLY when unindexed legacy records need matching
    if (isStaff && candidatesMap.size === 0 && !phoneInput) {
      const recentCustSnap = await adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .limit(100)
        .get();

      for (const doc of recentCustSnap.docs) {
        if (candidatesMap.size >= 15) break;
        const d = doc.data();
        if (d.status !== 'ARCHIVED' && matchCustomerQuery(d, searchInput)) {
          addOrMergeCandidate(d, doc.id);
        }
      }
    }

    const allCandidates = Array.from(candidatesMap.values());
    allCandidates.sort((a, b) => (b.totalRentals || 0) - (a.totalRentals || 0));

    const topCandidate = allCandidates[0] || null;

    if (!topCandidate) {
      const normalized = normalizeKenyanPhone(searchInput);
      return NextResponse.json({
        found: false,
        candidates: [],
        normalizedPhone: normalized.isValid ? normalized.local : '',
      });
    }

    return NextResponse.json({
      found: true,
      customer: topCandidate,
      candidates: allCandidates.slice(0, isStaff ? 10 : 1),
      bookingsCount: topCandidate.totalRentals || 0,
    });
  } catch (error: any) {
    console.error('Customer lookup error:', error);
    return NextResponse.json({ error: error.message || 'Lookup failed' }, { status: 500 });
  }
}
