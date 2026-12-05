/**
 * Pure CMS manipulation utilities with zero runtime Firebase/Next dependencies.
 * Safe for both browser/server bundles and Node native unit testing.
 */

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Normalizes tenant org identifiers for the Egerton / CycleFlow website namespace.
 */
export function normalizeCmsOrgId(orgId?: string | null): string {
  const clean = (orgId || '').trim();
  if (!clean || clean === 'campus-cruisers') return 'egerton';
  return clean;
}

/**
 * Validates href / button destination URLs to prevent XSS (`javascript:`, `data:`) while
 * allowing internal relative paths, hash anchors, mailto, tel, and http(s) URLs.
 */
export function sanitizeCmsHref(href?: string | null, fallback = '#'): string {
  if (!href || typeof href !== 'string') return fallback;
  const trimmed = href.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  ) {
    return trimmed;
  }
  return fallback;
}

/**
 * Immutably sets a nested dot-path value (`a.b.0.c`) on an object.
 */
export function setByPath<T extends Record<string, any>>(obj: T, path: string, value: unknown): T {
  const cloned = JSON.parse(JSON.stringify(obj || {}));
  const keys = path.split('.').filter(Boolean);
  if (keys.length === 0) return cloned;

  let current: any = cloned;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    const nextIsIndex = !Number.isNaN(Number(keys[i + 1]));
    if (current[key] === undefined || current[key] === null || typeof current[key] !== 'object') {
      current[key] = nextIsIndex ? [] : {};
    }
    current = current[key];
  }

  const finalKey = keys[keys.length - 1];
  current[finalKey] = value;
  return cloned;
}

/**
 * Atomically applies multiple dot-path updates onto a cloned CMS document.
 */
export function applyFieldPatches<T extends Record<string, any>>(
  obj: T,
  patches: Record<string, unknown>
): T {
  let next = JSON.parse(JSON.stringify(obj || {}));
  for (const [path, value] of Object.entries(patches)) {
    if (!path) continue;
    next = setByPath(next, path, value);
  }
  return next;
}

/**
 * Deeply merges two plain objects while keeping arrays explicit (never replacing an intentional
 * empty array `[]` with defaults).
 */
export function deepMergeCmsRecords<T extends Record<string, any>>(
  base: T,
  overrides: Partial<T> | undefined | null
): T {
  if (!overrides || typeof overrides !== 'object') {
    return { ...base };
  }
  const merged: Record<string, any> = { ...base };

  for (const key of Object.keys(overrides)) {
    const overrideVal = (overrides as Record<string, any>)[key];
    const baseVal = (base as Record<string, any>)[key];

    if (overrideVal === undefined) continue;

    if (overrideVal === null) {
      merged[key] = null;
      continue;
    }

    if (Array.isArray(overrideVal)) {
      // Preserve explicit empty arrays so deleted collections/cards stay deleted after refresh.
      merged[key] = overrideVal;
    } else if (isPlainRecord(overrideVal) && isPlainRecord(baseVal)) {
      merged[key] = deepMergeCmsRecords(baseVal, overrideVal);
    } else {
      merged[key] = overrideVal;
    }
  }

  return merged as T;
}

/**
 * Deeply merges an incoming draft patch object into an existing draft patch object so sequential
 * saves of different fields accumulate instead of clobbering earlier draft edits.
 */
export function mergeDraftPatches(
  existingDraft: Record<string, any> | undefined | null,
  incomingPatch: Record<string, any> | undefined | null
): Record<string, any> {
  return deepMergeCmsRecords(existingDraft || {}, incomingPatch || {});
}

/**
 * Reorders an array immutably from `fromIndex` to `toIndex`.
 */
export function reorderListItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (!Array.isArray(list)) return [];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Resolves section ordering cleanly, preserving default sections that may be newly introduced
 * even when an older `sectionOrder` array exists in Firestore.
 */
export function resolveSectionOrder(
  defaultOrder: string[],
  savedOrder?: string[] | null
): string[] {
  if (!Array.isArray(savedOrder) || savedOrder.length === 0) {
    return [...defaultOrder];
  }
  const validSet = new Set(defaultOrder);
  const customPrefixIds = new Set<string>();
  const ordered: string[] = [];

  for (const id of savedOrder) {
    if (typeof id === 'string' && (validSet.has(id) || id.startsWith('custom_')) && !customPrefixIds.has(id)) {
      customPrefixIds.add(id);
      ordered.push(id);
    }
  }
  for (const id of defaultOrder) {
    if (!customPrefixIds.has(id)) {
      ordered.push(id);
    }
  }
  return ordered;
}
