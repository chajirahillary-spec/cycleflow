import { BusinessRole, SubscriptionPlanId } from './types';

export type Permission =
  | 'MANAGE_BUSINESS_SETTINGS'
  | 'MANAGE_PRICING'
  | 'MANAGE_STAFF'
  | 'MANAGE_SUBSCRIPTION'
  | 'MANAGE_FLEET'
  | 'VIEW_FLEET'
  | 'DELETE_BIKE'
  | 'CREATE_BOOKING'
  | 'UPDATE_BOOKING'
  | 'RETURN_BOOKING'
  | 'OVERRIDE_FARE'
  | 'CANCEL_BOOKING'
  | 'DELETE_BOOKING'
  | 'MANAGE_BOOKINGS'
  | 'VIEW_BOOKINGS'
  | 'REGISTER_CUSTOMER'
  | 'DELETE_CUSTOMER'
  | 'MANAGE_CUSTOMERS'
  | 'VIEW_CUSTOMERS'
  | 'RECORD_PAYMENT'
  | 'VIEW_PAYMENTS'
  | 'MANAGE_MAINTENANCE'
  | 'VIEW_MAINTENANCE'
  | 'VIEW_ANALYTICS'
  | 'VIEW_REPORTS'
  | 'EXPORT_DATA'
  | 'MANAGE_PLATFORM'
  | 'MANAGE_POS'
  | 'VIEW_POS'
  | 'MANAGE_INVENTORY'
  | 'VIEW_INVENTORY'
  | 'MANAGE_EXPENSES'
  | 'VIEW_EXPENSES'
  | 'VIEW_LOYALTY'
  | 'MANAGE_LOYALTY_POINTS'
  | 'MANAGE_LOYALTY_RULES'
  | 'VIEW_GROUP_RIDES'
  | 'MANAGE_GROUP_RIDES'
  | 'VIEW_FINANCIAL_METRICS'
  | 'SHIFT_RECONCILIATION'
  | 'MANAGE_CMS';

export interface RoleDefinition {
  id: BusinessRole;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  isSystemOwner?: boolean;
}

export const ROLE_DEFINITIONS: Record<BusinessRole, RoleDefinition> = {
  owner: {
    id: 'owner',
    label: 'Owner',
    shortLabel: 'Owner',
    description: 'Full administrative control over settings, billing, staff permissions, financials, and all operational modules.',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    isSystemOwner: true,
  },
  staff: {
    id: 'staff',
    label: 'Staff',
    shortLabel: 'Staff',
    description: 'Operational team member whose visible sidebar pages and allowed actions are approved by the Owner via checkboxes.',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export const ALL_BUSINESS_ROLES: BusinessRole[] = ['owner', 'staff'];

export function normalizeBusinessRole(role: string | null | undefined): BusinessRole {
  if (role === 'owner') return 'owner';
  return 'staff';
}

export function isValidStaffRole(role: string | null | undefined): role is BusinessRole {
  if (!role) return false;
  // Accept 'owner' and 'staff' (plus any legacy role string in DB so existing members aren't locked out)
  return ['owner', 'staff', 'manager', 'supervisor', 'cashier', 'mechanic'].includes(role);
}

export interface PermissionItemMeta {
  key: Permission;
  label: string;
  description: string;
  isSidebarView?: boolean;
}

export interface PermissionGroupMeta {
  id: string;
  title: string;
  description: string;
  permissions: PermissionItemMeta[];
}

export const PERMISSION_GROUPS: PermissionGroupMeta[] = [
  {
    id: 'bookings_dispatch',
    title: 'Bookings, Dispatch & Payments',
    description: 'Controls what staff can see and do on the Bookings & Rentals screen.',
    permissions: [
      { key: 'VIEW_BOOKINGS', label: 'View Bookings Page', description: 'See Bookings in sidebar and view active/past rides', isSidebarView: true },
      { key: 'CREATE_BOOKING', label: 'Create & Dispatch Rentals', description: 'Check out bikes to walk-in or reserved customers' },
      { key: 'UPDATE_BOOKING', label: 'Modify Bookings & Swap Bikes', description: 'Swap bikes mid-ride or attach post-ride drinks' },
      { key: 'RETURN_BOOKING', label: 'Complete Rides & Returns', description: 'Check in returned bikes and finalize rental duration' },
      { key: 'RECORD_PAYMENT', label: 'Collect & Confirm Payments', description: 'Record Cash, M-Pesa, or Loyalty Points payments' },
      { key: 'VIEW_PAYMENTS', label: 'View Payment Receipts', description: 'View payment history and generate customer receipts' },
      { key: 'OVERRIDE_FARE', label: 'Override Calculated Fare', description: 'Manually adjust or discount the final ride fare on return' },
      { key: 'CANCEL_BOOKING', label: 'Cancel Bookings', description: 'Cancel active or reserved bookings' },
      { key: 'MANAGE_BOOKINGS', label: 'Full Booking Management', description: 'Manage all booking states and administrative overrides' },
      { key: 'DELETE_BOOKING', label: 'Delete Booking Records', description: 'Permanently delete booking entries from history' },
    ],
  },
  {
    id: 'fleet_maintenance',
    title: 'Bike Fleet & Maintenance',
    description: 'Controls access to the bike inventory, QR codes, and repair workshop logs.',
    permissions: [
      { key: 'VIEW_FLEET', label: 'View Fleet Page', description: 'See Fleet in sidebar and inspect bike availability statuses', isSidebarView: true },
      { key: 'MANAGE_FLEET', label: 'Add & Edit Bikes', description: 'Add new bikes, update bike details, rates, and status' },
      { key: 'DELETE_BIKE', label: 'Delete / Retire Bikes', description: 'Remove bikes permanently from the fleet catalog' },
      { key: 'VIEW_MAINTENANCE', label: 'View Maintenance Page', description: 'See Maintenance in sidebar and view repair logs', isSidebarView: true },
      { key: 'MANAGE_MAINTENANCE', label: 'Log & Complete Repairs', description: 'Create maintenance tickets, log parts used, and mark bikes repaired' },
    ],
  },
  {
    id: 'customers_loyalty_groups',
    title: 'Customers, Loyalty & Group Rides',
    description: 'Controls customer directory management, loyalty point rewards, and group ride events.',
    permissions: [
      { key: 'VIEW_CUSTOMERS', label: 'View Customers Directory', description: 'See Customers in sidebar and search customer profiles', isSidebarView: true },
      { key: 'REGISTER_CUSTOMER', label: 'Register New Customers', description: 'Add new riders and update phone/registration details' },
      { key: 'MANAGE_CUSTOMERS', label: 'Manage & Edit Customer Profiles', description: 'Edit customer profiles, notes, and account status' },
      { key: 'DELETE_CUSTOMER', label: 'Delete Customers', description: 'Remove customer profiles from the database' },
      { key: 'VIEW_LOYALTY', label: 'View Loyalty & Rewards Page', description: 'See Loyalty & Rewards in sidebar and view points ledger', isSidebarView: true },
      { key: 'MANAGE_LOYALTY_POINTS', label: 'Award & Adjust Loyalty Points', description: 'Manually credit/debit points or trigger points recalculation' },
      { key: 'MANAGE_LOYALTY_RULES', label: 'Configure Loyalty Rules & Rewards', description: 'Edit points earning rates, reward tiers, and redemption rules' },
      { key: 'VIEW_GROUP_RIDES', label: 'View Group Rides Page', description: 'See Group Rides in sidebar and view scheduled rides & participants', isSidebarView: true },
      { key: 'MANAGE_GROUP_RIDES', label: 'Create & Manage Group Rides', description: 'Schedule group rides, assign bikes, and complete group events' },
    ],
  },
  {
    id: 'pos_inventory_expenses',
    title: 'POS Sales, Inventory & Expenses',
    description: 'Controls retail/drinks checkout, stock management, and operational expense tracking.',
    permissions: [
      { key: 'VIEW_POS', label: 'View POS & Sales Page', description: 'See POS & Sales in sidebar and view daily counter sales', isSidebarView: true },
      { key: 'MANAGE_POS', label: 'Operate POS Checkout', description: 'Ring up drinks, snacks, repairs, and PlayStation sessions' },
      { key: 'VIEW_INVENTORY', label: 'View Inventory Page', description: 'See Inventory in sidebar and check stock levels', isSidebarView: true },
      { key: 'MANAGE_INVENTORY', label: 'Manage Stock & Restocking', description: 'Add inventory items, adjust stock counts, and log deliveries' },
      { key: 'VIEW_EXPENSES', label: 'View Expenses Page', description: 'See Expenses in sidebar and view recorded operational costs', isSidebarView: true },
      { key: 'MANAGE_EXPENSES', label: 'Record & Manage Expenses', description: 'Log new business expenses and manage expense records' },
    ],
  },
  {
    id: 'financials_reports',
    title: 'Financial Visibility, Shifts & Reports',
    description: 'Controls who can see revenue totals, close out shifts, and view analytics/reports.',
    permissions: [
      { key: 'VIEW_FINANCIAL_METRICS', label: 'View Revenue & Financial Totals', description: 'See total revenue cards, profit metrics, and Show Figures toggle' },
      { key: 'SHIFT_RECONCILIATION', label: 'Shift Handover & Reconciliation', description: 'Run end-of-shift cash and M-Pesa reconciliation reports' },
      { key: 'VIEW_ANALYTICS', label: 'View Analytics Page', description: 'See Analytics in sidebar and view peak hours, trends, and asset yield', isSidebarView: true },
      { key: 'VIEW_REPORTS', label: 'View Reports Page', description: 'See Reports in sidebar and generate operational/financial statements', isSidebarView: true },
      { key: 'EXPORT_DATA', label: 'Export CSV & Printable Reports', description: 'Download CSV spreadsheets and print financial/customer reports' },
    ],
  },
  {
    id: 'admin_settings',
    title: 'Administration, Staff & Website CMS',
    description: 'High-level business configuration, pricing, staff permissions, and website content.',
    permissions: [
      { key: 'MANAGE_STAFF', label: 'Manage Staff & Permissions', description: 'See Staff in sidebar, invite members, and approve staff permissions', isSidebarView: true },
      { key: 'MANAGE_PRICING', label: 'Configure Rental Pricing', description: 'Update hourly/daily rental rates and billing intervals' },
      { key: 'MANAGE_BUSINESS_SETTINGS', label: 'Manage Business Settings', description: 'See Settings in sidebar and configure portal, branding, and modules', isSidebarView: true },
      { key: 'MANAGE_CMS', label: 'Manage Website CMS', description: 'Manage public Blog, Gallery, and Events pages (when enabled)', isSidebarView: true },
      { key: 'MANAGE_SUBSCRIPTION', label: 'Manage Subscription & Billing', description: 'Upgrade or manage the organization subscription plan' },
    ],
  },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<BusinessRole, Permission[]> = {
  owner: [
    'MANAGE_BUSINESS_SETTINGS',
    'MANAGE_PRICING',
    'MANAGE_STAFF',
    'MANAGE_SUBSCRIPTION',
    'MANAGE_FLEET',
    'VIEW_FLEET',
    'DELETE_BIKE',
    'CREATE_BOOKING',
    'UPDATE_BOOKING',
    'RETURN_BOOKING',
    'OVERRIDE_FARE',
    'CANCEL_BOOKING',
    'DELETE_BOOKING',
    'MANAGE_BOOKINGS',
    'VIEW_BOOKINGS',
    'REGISTER_CUSTOMER',
    'DELETE_CUSTOMER',
    'MANAGE_CUSTOMERS',
    'VIEW_CUSTOMERS',
    'RECORD_PAYMENT',
    'VIEW_PAYMENTS',
    'MANAGE_MAINTENANCE',
    'VIEW_MAINTENANCE',
    'VIEW_ANALYTICS',
    'VIEW_REPORTS',
    'EXPORT_DATA',
    'MANAGE_POS',
    'VIEW_POS',
    'MANAGE_INVENTORY',
    'VIEW_INVENTORY',
    'MANAGE_EXPENSES',
    'VIEW_EXPENSES',
    'VIEW_LOYALTY',
    'MANAGE_LOYALTY_POINTS',
    'MANAGE_LOYALTY_RULES',
    'VIEW_GROUP_RIDES',
    'MANAGE_GROUP_RIDES',
    'VIEW_FINANCIAL_METRICS',
    'SHIFT_RECONCILIATION',
    'MANAGE_CMS',
  ],
  staff: [
    'VIEW_FLEET',
    'CREATE_BOOKING',
    'UPDATE_BOOKING',
    'RETURN_BOOKING',
    'VIEW_BOOKINGS',
    'REGISTER_CUSTOMER',
    'VIEW_CUSTOMERS',
    'RECORD_PAYMENT',
    'VIEW_PAYMENTS',
    'VIEW_MAINTENANCE',
    'MANAGE_POS',
    'VIEW_POS',
    'VIEW_INVENTORY',
    'VIEW_LOYALTY',
    'VIEW_GROUP_RIDES',
    'SHIFT_RECONCILIATION',
  ],
};

export function getRolePermissions(
  role: BusinessRole | string | null | undefined,
  orgRoleOverrides?: Partial<Record<string, string[]>> | null
): Permission[] {
  if (!role) return [];
  const normalized = normalizeBusinessRole(role);
  if (normalized === 'owner') {
    return DEFAULT_ROLE_PERMISSIONS.owner;
  }
  if (orgRoleOverrides && Array.isArray(orgRoleOverrides.staff)) {
    return orgRoleOverrides.staff as Permission[];
  }
  return DEFAULT_ROLE_PERMISSIONS.staff;
}

export function hasPermission(
  role: BusinessRole | string | null | undefined,
  permission: Permission,
  orgRoleOverrides?: Partial<Record<string, string[]>> | null
): boolean {
  if (!role) return false;
  if (normalizeBusinessRole(role) === 'owner') return true;
  const perms = getRolePermissions('staff', orgRoleOverrides);
  return perms.includes(permission);
}

export interface MemberPermissionSubject {
  role?: BusinessRole | string | null;
  roles?: (BusinessRole | string)[] | null;
  customPermissions?: string[] | null;
  useCustomPermissions?: boolean | null;
}

/**
 * Resolves the complete list of effective permissions for an organization member.
 * Only two roles exist in an organization: 'owner' and 'staff'.
 * - 'owner' always has all permissions.
 * - 'staff' uses either their explicitly checked `customPermissions` (when `useCustomPermissions` is true)
 *   or the organization's default Staff permissions (`orgRoleOverrides.staff` ?? `DEFAULT_ROLE_PERMISSIONS.staff`).
 */
export function resolveEffectivePermissions(
  member: MemberPermissionSubject | null | undefined,
  orgRoleOverrides?: Partial<Record<string, string[]>> | null
): Permission[] {
  if (!member) return [];

  const isOwner =
    member.role === 'owner' ||
    (Array.isArray(member.roles) && member.roles.includes('owner'));

  if (isOwner) {
    return DEFAULT_ROLE_PERMISSIONS.owner;
  }

  // If the Owner customized this staff member's permission checkboxes, use that exact set
  if (member.useCustomPermissions && Array.isArray(member.customPermissions)) {
    return member.customPermissions as Permission[];
  }

  const baseStaffPerms = new Set<Permission>(getRolePermissions('staff', orgRoleOverrides));

  if (!member.useCustomPermissions && Array.isArray(member.customPermissions)) {
    for (const p of member.customPermissions) {
      baseStaffPerms.add(p as Permission);
    }
  }

  return Array.from(baseStaffPerms);
}

export function checkMemberPermission(
  member: MemberPermissionSubject | null | undefined,
  permission: Permission,
  orgRoleOverrides?: Partial<Record<string, string[]>> | null
): boolean {
  if (!member) return false;
  const effective = resolveEffectivePermissions(member, orgRoleOverrides);
  return effective.includes(permission);
}

export function canManagePlan(currentPlan: SubscriptionPlanId, targetPlan: SubscriptionPlanId): boolean {
  const ranks: Record<SubscriptionPlanId, number> = { starter: 1, business: 2, pro: 3, enterprise: 4 };
  return (ranks[targetPlan] || 0) >= (ranks[currentPlan] || 0);
}
