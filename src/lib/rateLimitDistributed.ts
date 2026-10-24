/**
 * Firestore-backed fixed-window rate limiter — SERVER ONLY.
 *
 * The in-memory limiter in `rateLimit.ts` is per server instance, so it resets on restart and does
 * not hold across multiple instances / serverless invocations. For money-moving endpoints (STK
 * prompts, cash contributions) we use this shared limiter instead.
 *
 * Each bucket is one document in `rateLimits/{sha1(key)}` holding `{ count, windowStart, expiresAt }`.
 * `expiresAt` is covered by a Firestore TTL policy (see firestore.indexes.json fieldOverrides) so
 * stale buckets clean themselves up.
 *
 * The limiter FAILS OPEN on infrastructure errors (a Firestore outage must not block payments);
 * the in-memory limiter is applied as a second layer by callers where appropriate.
 */

import { createHash } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';

export const RATE_LIMIT_COLLECTION = 'rateLimits';

export interface DistributedRateLimitOptions {
  /** Max hits allowed inside one window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface DistributedRateLimitResult {
  success: boolean;
  remaining: number;
  /** Seconds until the current window resets. */
  retryAfterSeconds: number;
}

function bucketId(key: string): string {
  return createHash('sha1').update(key).digest('hex');
}

export async function checkDistributedRateLimit(
  key: string,
  options: DistributedRateLimitOptions
): Promise<DistributedRateLimitResult> {
  if (!adminDb) {
    return { success: true, remaining: options.limit, retryAfterSeconds: 0 };
  }
  const db = adminDb;
  const ref = db.collection(RATE_LIMIT_COLLECTION).doc(bucketId(key));

  try {
    return await db.runTransaction(async (t) => {
      const snap = await t.get(ref);
      const nowMs = Date.now();
      const data = snap.exists ? snap.data()! : null;
      const windowStartMs: number = data?.windowStart?.toMillis?.() ?? 0;
      const inWindow = data && nowMs - windowStartMs < options.windowMs;

      if (!inWindow) {
        t.set(ref, {
          key,
          count: 1,
          windowStart: Timestamp.fromMillis(nowMs),
          // Keep the doc a little past the window so TTL never deletes a live bucket.
          expiresAt: Timestamp.fromMillis(nowMs + options.windowMs + 60_000),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return {
          success: true,
          remaining: Math.max(0, options.limit - 1),
          retryAfterSeconds: Math.ceil(options.windowMs / 1000),
        };
      }

      const count = Number(data!.count) || 0;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windowStartMs + options.windowMs - nowMs) / 1000)
      );
      if (count >= options.limit) {
        return { success: false, remaining: 0, retryAfterSeconds };
      }

      t.update(ref, { count: count + 1, updatedAt: FieldValue.serverTimestamp() });
      return { success: true, remaining: options.limit - count - 1, retryAfterSeconds };
    });
  } catch (err) {
    console.warn(
      '[RateLimit] Distributed limiter unavailable, failing open:',
      err instanceof Error ? err.message : err
    );
    return { success: true, remaining: options.limit, retryAfterSeconds: 0 };
  }
}
