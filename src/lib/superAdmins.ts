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
    ...(process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAILS?.split(',') || []),
    ...(process.env.SUPER_ADMIN_EMAILS?.split(',') || []),
  ]
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return Array.from(new Set([...DEFAULT_SUPER_ADMIN_EMAILS, ...envEmails]));
}

export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const superAdminList = getSuperAdminEmails();
  return superAdminList.includes(normalized);
}
