/**
 * Fingerprinting: groups equivalent errors into one issue. SERVER ONLY (uses node:crypto).
 */

import { createHash } from 'crypto';
import type { RawErrorEvent } from './types';

/** Replaces volatile fragments (ids, numbers, phones, tokens) so equivalent errors group together. */
export function normalizeMessage(message: string): string {
  return (message || '')
    .toLowerCase()
    .replace(/ws_co_[a-z0-9_]+/g, '<checkout>')
    .replace(/[a-z0-9]{20,}/g, '<id>') // firestore doc ids, long hashes
    .replace(/\b\d{9,}\b/g, '<num>') // phones / long numbers
    .replace(/\b\d+(\.\d+)?\b/g, '<n>')
    .replace(/\[redacted[^\]]*\]/g, '<r>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/** First stack frame that belongs to the app (not node internals / node_modules). */
export function topAppFrame(stack?: string): string {
  if (!stack) return '';
  const lines = stack.split('\n').map((l) => l.trim());
  for (const line of lines) {
    if (!line.startsWith('at ')) continue;
    if (line.includes('node_modules') || line.includes('node:internal')) continue;
    // Strip line/column and absolute prefixes so deploys do not change the fingerprint.
    return line
      .replace(/\(?(?:file:\/\/)?[A-Za-z]:?[^()\s]*[\\/](src|\.next|app)[\\/]/, '(')
      .replace(/:\d+:\d+\)?$/, '')
      .slice(0, 160);
  }
  return '';
}

export function computeFingerprint(e: RawErrorEvent): string {
  const parts = [
    e.source,
    e.detectorKey ? `detector:${e.detectorKey}` : '',
    e.code || '',
    e.routeKey || e.routePath || '',
    e.errorName || '',
    e.external?.provider ? `${e.external.provider}:${e.external.code ?? ''}` : '',
    e.detectorKey ? '' : normalizeMessage(e.message),
    e.detectorKey ? '' : topAppFrame(e.stack),
  ];
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 20);
}

/** One-way hash for user identifiers (never store raw uids/emails in diagnostics). */
export function hashIdentifier(value?: string): string | undefined {
  if (!value) return undefined;
  return createHash('sha256').update(`cf-diag:${value}`).digest('hex').slice(0, 16);
}
