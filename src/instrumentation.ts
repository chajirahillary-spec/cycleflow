/**
 * Server instrumentation (Next.js 16). Captures UNCAUGHT errors from Server Components, route
 * handlers, server actions and proxy. Handled errors are reported via withApiHandler/reportIssue.
 *
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md
 */

import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  try {
    const e = err as { name?: string; message?: string; stack?: string; digest?: unknown } | null;
    const digest = e && typeof e === 'object' && 'digest' in e && e.digest != null ? String(e.digest) : undefined;
    const userAgentHeader = request.headers?.['user-agent'];
    const userAgent = Array.isArray(userAgentHeader) ? userAgentHeader[0] : userAgentHeader;
    const businessHeader = request.headers?.['x-business-id'];
    const businessId = Array.isArray(businessHeader) ? businessHeader[0] : businessHeader;

    const hostHeader = request.headers?.['x-forwarded-host'] || request.headers?.['host'] || 'localhost:3000';
    const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
    const protoHeader = request.headers?.['x-forwarded-proto'] || 'http';
    const proto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || `${proto}://${host}`;

    await fetch(`${baseUrl}/api/telemetry/error`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-telemetry': 'server-uncaught',
        ...(businessId ? { 'x-business-id': businessId } : {}),
      },
      body: JSON.stringify({
        source: 'server',
        kind: 'server_uncaught',
        name: e?.name,
        message: e?.message || String(err),
        stack: e?.stack,
        digest,
        page: request.path,
        method: request.method,
        ua: userAgent,
        businessId,
        metadata: {
          routerKind: context.routerKind,
          routeType: context.routeType,
          routePath: context.routePath,
          renderSource: context.renderSource,
          revalidateReason: context.revalidateReason ?? null,
        },
      }),
    });
  } catch {
    // Instrumentation must never throw or disrupt request handling.
  }
};
