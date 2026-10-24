import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isScannerRequest, createScannerBlockedResponse } from '@/lib/scannerProtection';

function applySecurityHeaders(response: NextResponse): NextResponse {
  const cspHeader = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://firebasestorage.googleapis.com https://images.unsplash.com https://lh3.googleusercontent.com",
    "connect-src 'self' https://*.firebaseio.com https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebasestorage.googleapis.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  response.headers.set('Content-Security-Policy', cspHeader);
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  response.headers.set('X-XSS-Protection', '1; mode=block');

  return response;
}

// Canonical route map for /admin/* aliases to prevent broken navigation
const ADMIN_ALIAS_MAP: Record<string, string> = {
  '/admin': '/dashboard',
  '/admin/': '/dashboard',
  '/admin/dashboard': '/dashboard',
  '/admin/inventory': '/inventory',
  '/admin/expenses': '/expenses',
  '/admin/reports': '/reports',
  '/admin/analytics': '/analytics',
  '/admin/fleet': '/fleet',
  '/admin/bookings': '/bookings',
  '/admin/customers': '/customers',
  '/admin/pos': '/pos',
  '/admin/staff': '/staff',
  '/admin/maintenance': '/maintenance',
  '/admin/settings': '/settings',
  '/admin/notifications': '/notifications',
  '/admin/loyalty': '/loyalty',
  '/admin/group-rides': '/group-rides',
};

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const userAgent = request.headers.get('user-agent');

  // 1. FAST-PATH: Reject automated vulnerability scanners & WordPress probing immediately
  if (isScannerRequest(pathname, userAgent)) {
    return createScannerBlockedResponse();
  }

  // 2. Normalize /admin/* aliases to canonical Cycleflow paths (except CMS routes)
  const normalizedPath = pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  if (ADMIN_ALIAS_MAP[normalizedPath]) {
    const targetUrl = request.nextUrl.clone();
    targetUrl.pathname = ADMIN_ALIAS_MAP[normalizedPath];
    return applySecurityHeaders(NextResponse.redirect(targetUrl));
  }

  // 3. API Routes: Pass through to route handlers with security headers
  if (pathname.startsWith('/api')) {
    return applySecurityHeaders(NextResponse.next());
  }

  // 4. Customer Portal Routes: Always accessible publicly
  if (pathname.startsWith('/portal')) {
    return applySecurityHeaders(NextResponse.next());
  }

  // 5. Platform Super-Admin: Enforce platform admin cookie
  if (pathname.startsWith('/platform')) {
    const isPlatformAdmin = request.cookies.get('cf_platform_admin')?.value === 'true';
    if (!isPlatformAdmin) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.searchParams.set('reason', 'unauthorized');
      url.searchParams.set('redirect', pathname);
      return applySecurityHeaders(NextResponse.redirect(url));
    }
    return applySecurityHeaders(NextResponse.next());
  }

  // 6. Operator / Admin routes: Protected by admin session
  const adminPaths = [
    '/dashboard',
    '/fleet',
    '/bookings',
    '/customers',
    '/pos',
    '/analytics',
    '/reports',
    '/staff',
    '/expenses',
    '/inventory',
    '/maintenance',
    '/settings',
    '/notifications',
    '/group-rides',
    '/loyalty',
    '/admin/website',
  ];

  const isAdminRoute = adminPaths.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (isAdminRoute) {
    const hasAdminSession = request.cookies.has('cf_admin_session');
    if (!hasAdminSession) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.searchParams.set('reason', 'unauthorized');
      url.searchParams.set('redirect', pathname);
      return applySecurityHeaders(NextResponse.redirect(url));
    }
  }

  // 7. All other legitimate routes (Marketing, SEO, Auth, Static assets, Sitemap, Robots)
  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
