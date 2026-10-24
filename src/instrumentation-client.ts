/**
 * Client instrumentation (Next.js 15.3+/16). Runs before hydration.
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation-client.md
 */

import { addBreadcrumb, initClientDiagnostics } from '@/lib/diagnostics/clientReporter';

try {
  initClientDiagnostics();
} catch {
  /* diagnostics must never break the app */
}

export function onRouterTransitionStart(url: string, navigationType: 'push' | 'replace' | 'traverse') {
  try {
    addBreadcrumb('nav', `${navigationType} ${url.split('?')[0]}`);
  } catch {
    /* ignore */
  }
}
