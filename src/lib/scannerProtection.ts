import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Cycleflow Scanner & Malicious Path Defense Module
 * 
 * High-performance, zero-latency rejection layer for automated internet
 * vulnerability scanners, WordPress probing, and exploratory bots.
 * 
 * Pure in-memory evaluation (<5 microseconds). No database or external calls.
 */

// Obvious WordPress probing paths (Cycleflow is a pure Next.js/Firebase SaaS)
const WP_EXACT_OR_PREFIX = [
  '/wp-admin',
  '/wp-login.php',
  '/xmlrpc.php',
  '/wp-content',
  '/wp-includes',
  '/wordpress',
  '/wp',
  '/wp-json',
  '/wp-cron.php',
  '/wp-config.php',
  '/wp-links-opml.php',
  '/wp-mail.php',
  '/wp-trackback.php',
  '/wp-signup.php',
  '/wp-activate.php',
  '/wp-comments-post.php',
];

// Common automated vulnerability scanner paths & sensitive source files
const SCANNER_EXACT_PATHS = new Set([
  '/.env',
  '/.env.local',
  '/.env.production',
  '/.env.development',
  '/.env.example',
  '/.env.backup',
  '/.env.save',
  '/.git/config',
  '/.git/head',
  '/.gitignore',
  '/.git',
  '/.svn',
  '/.hg',
  '/.bzr',
  '/package.json',
  '/package-lock.json',
  '/composer.json',
  '/composer.lock',
  '/tsconfig.json',
  '/next.config.ts',
  '/next.config.js',
  '/apphosting.yaml',
  '/firebase.json',
  '/firestore.rules',
  '/storage.rules',
  '/.ds_store',
  '/web.config',
  '/.htaccess',
  '/.htpasswd',
  '/phpinfo.php',
  '/config.php',
  '/admin.php',
  '/setup.php',
  '/install.php',
  '/server-status',
  '/server-info',
  '/eval-stdin.php',
  '/test.php',
  '/info.php',
  '/shell.php',
  '/wso.php',
  '/c99.php',
  '/r57.php',
  '/alfa.php',
  '/autodiscover/autodiscover.xml',
]);

// Prefixes commonly scanned by bots looking for PHP/Spring/Exchange/CGI backdoors
const SCANNER_PREFIXES = [
  '/.git/',
  '/.svn/',
  '/cgi-bin/',
  '/vendor/phpunit/',
  '/actuator/',
  '/solr/',
  '/telescope/',
  '/_profiler/',
  '/autodiscover/',
  '/phpmyadmin/',
  '/pma/',
  '/myadmin/',
  '/mysqladmin/',
  '/.well-known/security.txt', // harmless but check if needed
];

// Dangerous file extensions never used by Cycleflow
const BLOCKED_EXTENSIONS = [
  '.php',
  '.asp',
  '.aspx',
  '.jsp',
  '.jspx',
  '.cgi',
  '.action',
  '.cfm',
  '.bak',
  '.old',
  '.orig',
  '.save',
  '.swp',
  '.sql',
  '.ini',
  '.conf',
];

// Known offensive automated scanning tool signatures
const SCANNER_BOT_USER_AGENTS = [
  'sqlmap',
  'nikto',
  'wpscan',
  'nuclei',
  'masscan',
  'acunetix',
  'havij',
  'nessus',
  'zgrab',
  'nmap',
  'dirbuster',
  'gobuster',
];

// Verified legitimate search engine & preview crawlers that must NEVER be blocked
const VERIFIED_CRAWLER_KEYWORDS = [
  'googlebot',
  'bingbot',
  'slurp',
  'duckduckbot',
  'baiduspider',
  'yandexbot',
  'facebookexternalhit',
  'twitterbot',
  'linkedinbot',
  'whatsapp',
  'telegrambot',
  'applebot',
];

/**
 * Checks whether an incoming request matches scanner / malicious probing patterns.
 */
export function isScannerRequest(pathname: string, userAgent?: string | null): boolean {
  const lowerPath = pathname.toLowerCase();

  // 1. Check path traversal attempts
  if (lowerPath.includes('..') || lowerPath.includes('%2e%2e') || lowerPath.includes('%252e')) {
    return true;
  }

  // 2. Check WordPress probing
  for (const wpPath of WP_EXACT_OR_PREFIX) {
    if (lowerPath === wpPath || lowerPath.startsWith(wpPath + '/') || lowerPath.startsWith(wpPath + '?')) {
      return true;
    }
  }

  // Special case: /blog/wp-admin
  if (lowerPath.startsWith('/blog/wp-admin')) {
    return true;
  }

  // 3. Check exact scanner filenames
  if (SCANNER_EXACT_PATHS.has(lowerPath)) {
    return true;
  }

  // Check any .env* probe
  if (lowerPath.startsWith('/.env')) {
    return true;
  }

  // 4. Check malicious prefix probing
  for (const prefix of SCANNER_PREFIXES) {
    if (lowerPath.startsWith(prefix)) {
      return true;
    }
  }

  // 5. Check blocked extensions (Cycleflow is purely TS/Next.js — has 0 PHP/ASP/JSP)
  for (const ext of BLOCKED_EXTENSIONS) {
    if (lowerPath.endsWith(ext) || lowerPath.includes(ext + '?')) {
      return true;
    }
  }

  // 6. Suspicious User-Agent check (secondary signal)
  if (userAgent) {
    const lowerUa = userAgent.toLowerCase();

    // Check if the User-Agent itself is a scanner URL (e.g., "http://cycleflow.site/wp-admin/install.php?step=1")
    if (lowerUa.startsWith('http://') || lowerUa.startsWith('https://')) {
      return true;
    }

    // Check known offensive scanner tools if not a legitimate crawler
    const isSearchEngine = VERIFIED_CRAWLER_KEYWORDS.some((bot) => lowerUa.includes(bot));
    if (!isSearchEngine) {
      const isScannerTool = SCANNER_BOT_USER_AGENTS.some((tool) => lowerUa.includes(tool));
      if (isScannerTool) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Generates an instantaneous 404 response that terminates request execution
 * immediately, preventing Next.js SSR, React hydration, or DB queries.
 */
export function createScannerBlockedResponse(): NextResponse {
  return new NextResponse('Not Found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}
