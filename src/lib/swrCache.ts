'use client';

import type { User } from 'firebase/auth';
import { auth } from '@/lib/firebase/client';

interface CacheEntry<T = any> {
  data: T;
  timestamp: number;
}

interface TokenCacheEntry {
  uid: string;
  token: string;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<any>>();

const SESSION_CACHE_PREFIX = 'cf_swr_v1:';
const TOKEN_SESSION_KEY = 'cf_fast_token_v2';
// Refresh token if within 5 minutes of expiry
const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;

let cachedTokenEntry: TokenCacheEntry | null = null;
let clientHydrated = false;

export function isClientHydrated(): boolean {
  return clientHydrated;
}

export function markClientHydrated(): void {
  clientHydrated = true;
}

function getJwtExpMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr =
      typeof window !== 'undefined' && typeof window.atob === 'function'
        ? window.atob(base64)
        : Buffer.from(base64, 'base64').toString('utf8');
    const payload = JSON.parse(jsonStr);
    if (typeof payload.exp === 'number') {
      return payload.exp * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves a Firebase Auth ID token in ~0ms from memory/Firebase SDK if still valid,
 * verifying the actual JWT `exp` claim so expired tokens are never served.
 */
export async function getFastIdToken(
  user?: User | null,
  forceRefresh = false
): Promise<string> {
  const now = Date.now();
  const targetUid = user?.uid || auth.currentUser?.uid;

  if (!forceRefresh && targetUid) {
    if (
      cachedTokenEntry &&
      cachedTokenEntry.uid === targetUid &&
      cachedTokenEntry.expiresAt > now
    ) {
      return cachedTokenEntry.token;
    }

    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem(TOKEN_SESSION_KEY);
        if (raw) {
          const parsed: TokenCacheEntry = JSON.parse(raw);
          const jwtExp = parsed?.token ? getJwtExpMs(parsed.token) : null;
          const validUntil = jwtExp ? jwtExp - TOKEN_REFRESH_BUFFER_MS : parsed.expiresAt;
          if (parsed.uid === targetUid && validUntil > now && parsed.token) {
            cachedTokenEntry = { ...parsed, expiresAt: validUntil };
            return parsed.token;
          } else {
            sessionStorage.removeItem(TOKEN_SESSION_KEY);
          }
        }
      } catch {
        // Ignore sessionStorage read errors
      }
    }
  }

  // Wait for Firebase Auth to finish hydrating from IndexedDB if currentUser isn't attached yet
  let activeUser: User | null = auth.currentUser;
  if (!activeUser && typeof (auth as any).authStateReady === 'function') {
    await (auth as any).authStateReady();
    activeUser = auth.currentUser;
  }

  if (!activeUser && user && typeof user.getIdToken === 'function' && user !== (auth.currentUser as any)) {
    activeUser = user;
  }

  if (!activeUser) {
    throw new Error('User is not authenticated');
  }

  const token = await activeUser.getIdToken(forceRefresh);
  const jwtExp = getJwtExpMs(token);
  const expiresAt = jwtExp ? jwtExp - TOKEN_REFRESH_BUFFER_MS : now + 45 * 60 * 1000;
  const entry: TokenCacheEntry = {
    uid: activeUser.uid,
    token,
    expiresAt,
  };
  cachedTokenEntry = entry;

  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(TOKEN_SESSION_KEY, JSON.stringify(entry));
    } catch {
      // Ignore storage quota errors
    }
  }

  return token;
}

export function clearFastIdToken(): void {
  cachedTokenEntry = null;
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem(TOKEN_SESSION_KEY);
      sessionStorage.removeItem('cf_fast_token_v1');
    } catch {
      // Ignore
    }
  }
}

/**
 * Synchronously reads cached data from memory (or sessionStorage fallback).
 * During the initial SSR/hydration render pass (`!clientHydrated`), returns `undefined`
 * unless `allowDuringHydration` is true (e.g. inside `useEffect` or `fetchWithSWR`)
 * to prevent React SSR hydration mismatches while preserving 0ms client-side route transitions.
 */
export function getCachedSWR<T>(key: string, allowDuringHydration = false): T | undefined {
  if (!clientHydrated && !allowDuringHydration) {
    return undefined;
  }

  const mem = memoryCache.get(key);
  if (mem) {
    return mem.data as T;
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(SESSION_CACHE_PREFIX + key);
      if (raw) {
        const parsed: CacheEntry<T> = JSON.parse(raw);
        if (parsed && parsed.data !== undefined) {
          memoryCache.set(key, parsed);
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage parse errors
    }
  }

  return undefined;
}

/**
 * Writes data directly to the SWR memory + sessionStorage cache.
 */
export function setCachedSWR<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = {
    data,
    timestamp: Date.now(),
  };
  memoryCache.set(key, entry);

  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(SESSION_CACHE_PREFIX + key, JSON.stringify(entry));
    } catch {
      // Ignore quota exceeded
    }
  }
}

export interface SWROptions<T> {
  /** Time in ms during which cached data is considered fresh (no background refetch). Default: 15_000ms (15s). */
  freshTtlMs?: number;
  /** Callback invoked if a background revalidation finishes with updated data. */
  onRevalidate?: (freshData: T) => void;
  /** Skip reading cache and force network fetch. */
  forceRefresh?: boolean;
}

/**
 * Stale-While-Revalidate fetcher:
 * 1. If cached data exists, returns it immediately (0ms).
 * 2. If the cached entry is older than `freshTtlMs` (default 15s), triggers `fetcher()` in the background
 *    and invokes `onRevalidate(freshData)` when complete.
 * 3. Deduplicates identical concurrent in-flight network requests.
 */
export async function fetchWithSWR<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: SWROptions<T> = {}
): Promise<T> {
  const { freshTtlMs = 15_000, onRevalidate, forceRefresh = false } = options;
  const now = Date.now();

  if (!forceRefresh) {
    const existingMem = memoryCache.get(key);
    const cachedData = existingMem ? (existingMem.data as T) : getCachedSWR<T>(key, true);
    const cachedAt = memoryCache.get(key)?.timestamp || 0;

    if (cachedData !== undefined) {
      const isFresh = now - cachedAt < freshTtlMs;
      if (!isFresh) {
        // Trigger background revalidation (deduplicated)
        triggerNetworkFetch(key, fetcher)
          .then((freshData) => {
            if (onRevalidate) {
              onRevalidate(freshData);
            }
          })
          .catch(() => {
            // Keep stale data on background error
          });
      }
      return cachedData;
    }
  }

  return triggerNetworkFetch(key, fetcher);
}

function triggerNetworkFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise as Promise<T>;
  }

  const promise = fetcher()
    .then((data) => {
      setCachedSWR(key, data);
      inFlightRequests.delete(key);
      return data;
    })
    .catch((err) => {
      inFlightRequests.delete(key);
      throw err;
    });

  inFlightRequests.set(key, promise);
  return promise;
}

/**
 * Invalidates all SWR cache entries matching the given prefix (or all entries if omitted).
 */
export function invalidateSWR(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    if (typeof window !== 'undefined') {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => sessionStorage.removeItem(k));
      } catch {
        // Ignore
      }
    }
    return;
  }

  for (const k of Array.from(memoryCache.keys())) {
    if (k.startsWith(prefix)) {
      memoryCache.delete(k);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const fullPrefix = SESSION_CACHE_PREFIX + prefix;
      const keysToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(fullPrefix)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => sessionStorage.removeItem(k));
    } catch {
      // Ignore
    }
  }
}
