import { NextRequest, NextResponse } from 'next/server';

interface RateLimitRecord {
  timestamps: number[];
}

const memoryStore = new Map<string, RateLimitRecord>();

// Cleanup stale keys every 5 minutes
const CLEANUP_INTERVAL = 5 * 60 * 1000;
let lastCleanup = Date.now();

function cleanupStaleEntries(windowMs: number) {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;

  for (const [key, record] of memoryStore.entries()) {
    record.timestamps = record.timestamps.filter((ts) => now - ts < windowMs);
    if (record.timestamps.length === 0) {
      memoryStore.delete(key);
    }
  }
}

export interface RateLimitOptions {
  limit?: number; // max requests within window
  windowMs?: number; // window size in milliseconds (default 60000 = 1 minute)
  keyPrefix?: string; // identifier prefix for bucket
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

/**
 * Resolves the client IP address from standard reverse-proxy headers
 */
export function getClientIp(req: NextRequest | Request): string {
  if ('headers' in req) {
    const forwarded = req.headers.get('x-forwarded-for');
    if (forwarded) {
      return forwarded.split(',')[0].trim();
    }
    const realIp = req.headers.get('x-real-ip');
    if (realIp) return realIp.trim();
    const cfIp = req.headers.get('cf-connecting-ip');
    if (cfIp) return cfIp.trim();
  }
  return '127.0.0.1';
}

/**
 * Server-side sliding-window rate limiter
 */
export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): RateLimitResult {
  const limit = options.limit ?? 60;
  const windowMs = options.windowMs ?? 60 * 1000;
  const prefix = options.keyPrefix ?? 'global';
  const bucketKey = `${prefix}:${identifier}`;

  cleanupStaleEntries(windowMs);

  const now = Date.now();
  const record = memoryStore.get(bucketKey) || { timestamps: [] };

  // Remove timestamps outside current window
  const validTimestamps = record.timestamps.filter((ts) => now - ts < windowMs);

  if (validTimestamps.length >= limit) {
    const oldestTimestamp = validTimestamps[0];
    const resetTime = Math.ceil((oldestTimestamp + windowMs - now) / 1000);

    return {
      success: false,
      limit,
      remaining: 0,
      reset: Math.max(1, resetTime),
    };
  }

  validTimestamps.push(now);
  memoryStore.set(bucketKey, { timestamps: validTimestamps });

  return {
    success: true,
    limit,
    remaining: limit - validTimestamps.length,
    reset: Math.ceil(windowMs / 1000),
  };
}

/**
 * Helper to rate-limit a NextRequest by IP
 */
export function rateLimit(
  req: NextRequest | Request,
  options: RateLimitOptions = {}
): RateLimitResult {
  const ip = getClientIp(req);
  return checkRateLimit(ip, options);
}

/**
 * Pre-configured 429 Too Many Requests response
 */
export function createRateLimitResponse(resetSeconds: number): NextResponse {
  return NextResponse.json(
    {
      error: 'Too Many Requests',
      message: 'Rate limit exceeded. Please wait before attempting further requests.',
      retryAfterSeconds: resetSeconds,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(resetSeconds),
        'X-RateLimit-Reset': String(resetSeconds),
      },
    }
  );
}
