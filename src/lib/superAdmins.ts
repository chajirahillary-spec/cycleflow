/**
 * CycleFlow Platform Super-Admin Configuration
 * 
 * Users with Super-Admin privileges have universal oversight across all tenant organizations
 * (including Swift Pedals, Bike Haven, etc.) and access to the Platform Operations Console (/platform).
 */

export const DEFAULT_SUPER_ADMIN_EMAILS: string[] = [
  'hillary@cycleflow.com',
  'admin@cycleflow.com',
  'superadmin@cycleflow.com',
];

export function getSuperAdminEmails(): string[] {
  const envEmails = [
    ...(process.env.SUPER_ADMIN_EMAILS?.split(',') || []),
  ]
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  // If explicit server-only SUPER_ADMIN_EMAILS is configured, prefer it; otherwise fall back safely.
  const base = envEmails.length > 0 ? envEmails : DEFAULT_SUPER_ADMIN_EMAILS;
  return Array.from(new Set(base));
}

export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const superAdminList = getSuperAdminEmails();
  return superAdminList.includes(normalized);
}
