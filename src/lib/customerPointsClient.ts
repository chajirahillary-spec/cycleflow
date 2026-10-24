'use client';

import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/client';
import { generatePhoneLookupKeys, phoneMatchesQuery } from '@/lib/phoneUtils';
import { fetchWithSWR, getFastIdToken, clearFastIdToken } from '@/lib/swrCache';
import type { LoyaltyRewardRule } from '@/lib/loyaltyMeter';

/**
 * Fetches the admin-configured loyalty rewards & rules for a business with 60s SWR caching.
 * Automatically retries once with a force-refreshed token if a 401 occurs.
 */
export async function fetchBusinessLoyaltyConfig(
  businessId: string,
  forceRefresh = false
): Promise<{
  rules: any[];
  rewards: LoyaltyRewardRule[];
  penalties: any[];
}> {
  if (!businessId) {
    return { rules: [], rewards: [], penalties: [] };
  }

  const swrKey = `loyalty:config:${businessId}`;
  return fetchWithSWR(
    swrKey,
    async () => {
      let token = await getFastIdToken(auth.currentUser);
      let res = await fetch('/api/loyalty/rules', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });

      if (res.status === 401) {
        clearFastIdToken();
        token = await getFastIdToken(auth.currentUser, true);
        res = await fetch('/api/loyalty/rules', {
          headers: {
            Authorization: `Bearer ${token}`,
            'x-business-id': businessId,
          },
        });
      }

      if (!res.ok) {
        throw new Error(`Failed to load loyalty rules (${res.status})`);
      }
      return res.json();
    },
    {
      freshTtlMs: 60_000,
      forceRefresh,
    }
  );
}

/**
 * Resolves a customer's true available PedalPoints balance for a booking.
 *
 * Checks ALL matching customer records across:
 * 1. `customers/{booking.customerId}`
 * 2. `customers` matching any Kenyan phone format variation (`generatePhoneLookupKeys`)
 * 3. `customers` matching `registrationNumber` / `customerRegNumber`
 * 4. Server-side `/api/customers/lookup` fallback (which merges duplicate records via Admin SDK)
 *
 * Returns `Math.max` of `loyaltyPoints` across all matched customer documents for this rider,
 * preventing duplicate 0-point customer records from hiding the rider's actual points.
 */
export async function fetchBookingCustomerPoints(
  booking: {
    customerId?: string | null;
    customerPhone?: string | null;
    customerName?: string | null;
    registrationNumber?: string | null;
    customerRegNumber?: string | null;
  } | null,
  businessId: string | null | undefined
): Promise<number> {
  if (!booking || !businessId) return 0;

  let maxPoints = 0;
  const phone = (booking.customerPhone || '').trim();
  const regNo = (booking.registrationNumber || booking.customerRegNumber || '').trim().toUpperCase();
  const customerId = (booking.customerId || '').trim();

  const tasks: Promise<void>[] = [];

  // 1. Direct document lookup by customerId
  if (customerId) {
    tasks.push(
      getDoc(doc(db, 'customers', customerId))
        .then((snap) => {
          if (snap.exists()) {
            const pts = Number(snap.data()?.loyaltyPoints) || 0;
            if (pts > maxPoints) maxPoints = pts;
          }
        })
        .catch(() => {})
    );
  }

  // 2. Multi-format phone lookup across up to 10 matching customer docs (never skipped even if customerId exists!)
  if (phone) {
    const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 25);
    if (phoneKeys.length > 0) {
      tasks.push(
        getDocs(
          query(
            collection(db, 'customers'),
            where('businessId', '==', businessId),
            where('phone', 'in', phoneKeys),
            limit(10)
          )
        )
          .then((snap) => {
            snap.forEach((d) => {
              const pts = Number(d.data()?.loyaltyPoints) || 0;
              if (pts > maxPoints) maxPoints = pts;
            });
          })
          .catch(() => {})
      );
    }
  }

  // 3. Registration number lookup if available
  if (regNo && regNo.length >= 3) {
    tasks.push(
      getDocs(
        query(
          collection(db, 'customers'),
          where('businessId', '==', businessId),
          where('registrationNumber', '==', regNo),
          limit(5)
        )
      )
        .then((snap) => {
          snap.forEach((d) => {
            const pts = Number(d.data()?.loyaltyPoints) || 0;
            if (pts > maxPoints) maxPoints = pts;
          });
        })
        .catch(() => {})
    );
  }

  await Promise.all(tasks);

  // 4. Server-authoritative fallback via /api/customers/lookup if client queries returned 0
  if (maxPoints === 0 && (phone || regNo || booking.customerName)) {
    try {
      const token = await getFastIdToken(auth.currentUser).catch(() => '');
      const params = new URLSearchParams({ businessId });
      if (phone) params.set('phone', phone);
      if (regNo) params.set('regNo', regNo);
      if (!phone && !regNo && booking.customerName) params.set('name', booking.customerName.trim());

      const res = await fetch(`/api/customers/lookup?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}`, 'x-business-id': businessId } : {},
      });
      if (res.ok) {
        const data = await res.json();
        const candidates: any[] = Array.isArray(data?.candidates)
          ? data.candidates
          : data?.customer
          ? [data.customer]
          : [];
        for (const c of candidates) {
          const phoneMatch = phone && c.phone && phoneMatchesQuery(c.phone, phone);
          const regMatch = regNo && c.registrationNumber && String(c.registrationNumber).toUpperCase() === regNo;
          const idMatch = customerId && (c.id === customerId || (Array.isArray(c.customerIds) && c.customerIds.includes(customerId)));
          if (phoneMatch || regMatch || idMatch || candidates.length === 1) {
            const pts = Number(c.loyaltyPoints) || 0;
            if (pts > maxPoints) maxPoints = pts;
          }
        }
      }
    } catch {
      // Ignore fallback network error
    }
  }

  return maxPoints;
}
