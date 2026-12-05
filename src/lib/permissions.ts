import type { BusinessRole, SubscriptionPlanId } from './types';

export type Permission =
  | 'VIEW_DASHBOARD'
  | 'MANAGE_BUSINESS_SETTINGS'
  | 'MANAGE_PAYMENT_GATEWAY'
  | 'MANAGE_PRICING'
  | 'MANAGE_STAFF'
  | 'MANAGE_ACCESS_CONTROL'
  | 'REVOKE_STAFF_INVITE'
  | 'MANAGE_SUBSCRIPTION'
  | 'VIEW_AUDIT_LOGS'
  | 'MANAGE_FLEET'
  | 'VIEW_FLEET'
  | 'MANAGE_BIKE_CLASSIFICATIONS'
  | 'DELETE_BIKE'
  | 'CREATE_BOOKING'
  | 'UPDATE_BOOKING'
  | 'RETURN_BOOKING'
  | 'OVERRIDE_ALLOCATION_RESTRICTION'
  | 'OVERRIDE_RELIABILITY_TIER'
  | 'RELEASE_COLLATERAL'
  | 'GROUP_CHECKOUT_VIEW'
  | 'GROUP_CHECKOUT_DISPATCH'
  | 'GROUP_CHECKOUT_RETURN'
  | 'GROUP_CHECKOUT_REPORT_LOST'
  | 'OVERRIDE_FARE'
  | 'CANCEL_BOOKING'
  | 'DELETE_BOOKING'
  | 'MANAGE_BOOKINGS'
  | 'VIEW_BOOKINGS'
  | 'REGISTER_CUSTOMER'
  | 'DELETE_CUSTOMER'
  | 'SUSPEND_CUSTOMER'
  | 'MANAGE_CUSTOMERS'
  | 'VIEW_CUSTOMERS'
  | 'VIEW_CUSTOMER_RELIABILITY'
  | 'RECORD_PAYMENT'
  | 'VIEW_PAYMENTS'
  | 'VIEW_MAINTENANCE'
  | 'CREATE_MAINTENANCE'
  | 'MANAGE_MAINTENANCE'
  | 'APPROVE_MAINTENANCE_EXPENSE'
  | 'CLOSE_MAINTENANCE'
  | 'MANAGE_DAMAGE_INCIDENTS'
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
  | 'VIEW_SHIFTS'
  | 'VIEW_NOTIFICATIONS'
  | 'MANAGE_NOTIFICATIONS'
  | 'MANAGE_CMS'
  | 'PUBLISH_CMS'
  | 'VIEW_WALLET_OVERVIEW'
  | 'VIEW_WALLET_TRANSACTIONS'
  | 'PROCESS_WALLET_PAYMENT'
  | 'MANAGE_WALLET_STATUS'
  | 'MANAGE_WALLET_SETTINGS'
  | 'REQUEST_WALLET_ADJUSTMENT'
  | 'APPROVE_WALLET_ADJUSTMENT'
  | 'VIEW_WALLET_RECONCILIATION'
  | 'RUN_WALLET_RECONCILIATION'
  | 'RESOLVE_WALLET_EXCEPTIONS';

export const GROUP_CHECKOUT_PERMISSIONS: Permission[] = [
  'GROUP_CHECKOUT_VIEW',
  'GROUP_CHECKOUT_DISPATCH',
  'GROUP_CHECKOUT_RETURN',
  'RELEASE_COLLATERAL',
  'GROUP_CHECKOUT_REPORT_LOST',
];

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
  code?: string;
  action?: 'VIEW' | 'CREATE' | 'UPDATE' | 'DELETE' | 'APPROVE' | 'REJECT' | 'PROCESS' | 'EXPORT' | 'RELEASE' | 'SUSPEND' | 'MANAGE';
  sensitive?: boolean;
  label: string;
  description: string;
  isSidebarView?: boolean;
  dependsOn?: Permission[];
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
    description: 'Controls what staff can see and do for single-rider rentals on the Bookings screen.',
    permissions: [
      { key: 'VIEW_BOOKINGS', label: 'View Bookings Page', description: 'See Bookings in sidebar and view active/past rides', isSidebarView: true },
      { key: 'CREATE_BOOKING', label: 'Create & Dispatch Rentals', description: 'Check out bikes to walk-in or reserved single riders' },
      { key: 'UPDATE_BOOKING', label: 'Modify Bookings & Swap Bikes', description: 'Swap bikes mid-ride or attach post-ride drinks' },
      { key: 'RETURN_BOOKING', label: 'Complete Single Rides & Returns', description: 'Check in returned single-rider bikes and finalize rental duration' },
      { key: 'RECORD_PAYMENT', label: 'Collect & Confirm Payments', description: 'Record Cash, M-Pesa, or Loyalty Points payments' },
      { key: 'VIEW_PAYMENTS', label: 'View Payment Receipts', description: 'View payment history and generate customer receipts' },
      { key: 'OVERRIDE_FARE', label: 'Override Calculated Fare', description: 'Manually adjust or discount the final ride fare on return' },
      { key: 'CANCEL_BOOKING', label: 'Cancel Bookings', description: 'Cancel active or reserved bookings' },
      { key: 'MANAGE_BOOKINGS', label: 'Full Booking Management', description: 'Manage all booking states, delete records, and override lost-bike collateral locks' },
      { key: 'DELETE_BOOKING', label: 'Delete Booking Records', description: 'Permanently delete booking entries from history' },
    ],
  },
  {
    id: 'group_checkouts',
    title: 'Group Check-Out & Collateral Control',
    description: 'Controls multi-bike group check-out visibility, dispatch, returns, lost-bike escalation, and physical collateral release.',
    permissions: [
      {
        key: 'GROUP_CHECKOUT_VIEW',
        label: 'View Group Check-Outs',
        description: 'View the Group Rides overview panel, Group Rides filter tab, and leader/collateral vault details',
        dependsOn: ['VIEW_BOOKINGS'],
      },
      {
        key: 'GROUP_CHECKOUT_DISPATCH',
        label: 'Dispatch Group Check-Outs',
        description: 'Use the Group Ride mode in New Booking to dispatch multiple bikes under one leader and ID collateral',
        dependsOn: ['GROUP_CHECKOUT_VIEW', 'CREATE_BOOKING'],
      },
      {
        key: 'GROUP_CHECKOUT_RETURN',
        label: 'Check In Group Bikes & Confirm Leader',
        description: 'Confirm the group leader is physically present and check group bikes back in',
        dependsOn: ['GROUP_CHECKOUT_VIEW'],
      },
      {
        key: 'RELEASE_COLLATERAL',
        label: 'Release Group Collateral',
        description: 'Hand back the held ID and personal belongings once all group bikes are returned and paid',
        dependsOn: ['GROUP_CHECKOUT_VIEW', 'GROUP_CHECKOUT_RETURN'],
      },
      {
        key: 'GROUP_CHECKOUT_REPORT_LOST',
        label: 'Report Lost Group Bikes',
        description: 'Mark missing bikes from a group check-out as LOST and keep collateral locked until owner resolution',
        dependsOn: ['GROUP_CHECKOUT_VIEW'],
      },
    ],
  },
  {
    id: 'fleet_maintenance',
    title: 'Bike Fleet & Maintenance',
    description: 'Controls access to the bike inventory, QR codes, and repair workshop logs.',
    permissions: [
      { key: 'VIEW_FLEET', label: 'View Fleet Page', description: 'See Fleet in sidebar and inspect bike availability statuses', isSidebarView: true },
      { key: 'MANAGE_FLEET', label: 'Add & Edit Bikes', description: 'Add new bikes, update bike details, rates, and status' },
      { key: 'MANAGE_BIKE_CLASSIFICATIONS', label: 'Classify Bikes & Allocation Policy', description: 'Assign Standard/High Performing/Premium bike categories and eligibility rules' },
      { key: 'DELETE_BIKE', label: 'Delete / Retire Bikes', description: 'Remove bikes permanently from the fleet catalog' },
      { key: 'VIEW_MAINTENANCE', label: 'View Maintenance Page', description: 'See Maintenance in sidebar and view repair logs', isSidebarView: true },
      { key: 'CREATE_MAINTENANCE', label: 'Report Maintenance Issues', description: 'Report damaged bikes and open initial maintenance tickets', dependsOn: ['VIEW_MAINTENANCE'] },
      { key: 'MANAGE_MAINTENANCE', label: 'Perform & Update Repairs', description: 'Start work, log parts used, and update repair status', dependsOn: ['VIEW_MAINTENANCE'] },
      { key: 'APPROVE_MAINTENANCE_EXPENSE', label: 'Approve Maintenance Expenditure', description: 'Approve repair parts/labor expense posting', sensitive: true, dependsOn: ['VIEW_MAINTENANCE'] },
      { key: 'CLOSE_MAINTENANCE', label: 'Close Repairs & Restore Bikes', description: 'Mark repairs completed and restore bicycles to available fleet', dependsOn: ['VIEW_MAINTENANCE', 'MANAGE_MAINTENANCE'] },
      { key: 'MANAGE_DAMAGE_INCIDENTS', label: 'Investigate & Confirm Damage Incidents', description: 'Review damage reports, confirm/dismiss customer attribution, and resolve disputes', sensitive: true },
    ],
  },
  {
    id: 'customers_loyalty_groups',
    title: 'Customers, Loyalty & Group Rides',
    description: 'Controls customer directory management, loyalty point rewards, and group ride events.',
    permissions: [
      { key: 'VIEW_CUSTOMERS', label: 'View Customers Directory', description: 'See Customers in sidebar and search customer profiles', isSidebarView: true },
      { key: 'VIEW_CUSTOMER_RELIABILITY', label: 'View Customer Bike-Care & Reliability', description: 'See customer reliability tiers and bike-care history during allocation' },
      { key: 'OVERRIDE_ALLOCATION_RESTRICTION', label: 'Override Restricted Bike Allocations', description: 'Approve premium/special bike assignment for Under Review or Restricted customers with audit reason', sensitive: true },
      { key: 'OVERRIDE_RELIABILITY_TIER', label: 'Manual Customer Reliability Tier Override', description: 'Manually adjust a customer reliability tier with mandatory reason', sensitive: true, dependsOn: ['VIEW_CUSTOMER_RELIABILITY'] },
      { key: 'REGISTER_CUSTOMER', label: 'Register New Customers', description: 'Add new riders and update phone/registration details' },
      { key: 'MANAGE_CUSTOMERS', label: 'Manage & Edit Customer Profiles', description: 'Edit customer profiles, notes, and account metadata' },
      { key: 'SUSPEND_CUSTOMER', label: 'Suspend or Restrict Customer Account', description: 'Restrict or suspend customer profiles from rentals', sensitive: true, dependsOn: ['VIEW_CUSTOMERS'] },
      { key: 'DELETE_CUSTOMER', label: 'Delete Customers', description: 'Remove customer profiles from the database', sensitive: true },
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
      { key: 'VIEW_SHIFTS', label: 'View Shift Summaries', description: 'Inspect open/closed shift figures without finalizing handover' },
      { key: 'SHIFT_RECONCILIATION', label: 'Shift Handover & Reconciliation', description: 'Run end-of-shift cash and M-Pesa reconciliation reports', sensitive: true },
      { key: 'VIEW_ANALYTICS', label: 'View Analytics Page', description: 'See Analytics in sidebar and view peak hours, trends, and asset yield', isSidebarView: true },
      { key: 'VIEW_REPORTS', label: 'View Reports Page', description: 'See Reports in sidebar and generate operational/financial statements', isSidebarView: true },
      { key: 'EXPORT_DATA', label: 'Export CSV & Printable Reports', description: 'Download CSV spreadsheets and print financial/customer reports', sensitive: true },
      { key: 'VIEW_AUDIT_LOGS', label: 'View Organization Audit Trail', description: 'View security, permission, and financial override audit logs', sensitive: true },
    ],
  },
  {
    id: 'admin_settings',
    title: 'Administration, Staff, Alerts & Website CMS',
    description: 'High-level business configuration, pricing, staff permissions, alerts, and website content.',
    permissions: [
      { key: 'VIEW_DASHBOARD', label: 'View Dashboard Overview', description: 'Access main operations dashboard summary', isSidebarView: true },
      { key: 'VIEW_NOTIFICATIONS', label: 'View Alerts & Notifications', description: 'See Notifications in sidebar and inspect system alerts', isSidebarView: true },
      { key: 'MANAGE_NOTIFICATIONS', label: 'Scan, Acknowledge & Delete Alerts', description: 'Run alert scans, mark notifications read, and dismiss alerts', dependsOn: ['VIEW_NOTIFICATIONS'] },
      { key: 'MANAGE_STAFF', label: 'Manage Staff Team & Invites', description: 'See Staff in sidebar, view members, and invite new staff', isSidebarView: true },
      { key: 'REVOKE_STAFF_INVITE', label: 'Revoke Pending Staff Invites', description: 'Cancel unused invitation links', dependsOn: ['MANAGE_STAFF'] },
      { key: 'MANAGE_ACCESS_CONTROL', label: 'Manage Access Control & Role Templates', description: 'Modify staff permission matrices and default role templates', sensitive: true, dependsOn: ['MANAGE_STAFF'] },
      { key: 'MANAGE_PRICING', label: 'Configure Rental Pricing', description: 'Update hourly/daily rental rates and billing intervals', sensitive: true },
      { key: 'MANAGE_BUSINESS_SETTINGS', label: 'Manage Business Settings', description: 'See Settings in sidebar and configure portal, branding, and modules', isSidebarView: true, sensitive: true },
      { key: 'MANAGE_PAYMENT_GATEWAY', label: 'Configure M-Pesa Payment Gateway', description: 'Add, replace, test, or toggle M-Pesa Daraja credentials and webhook keys', sensitive: true, dependsOn: ['MANAGE_BUSINESS_SETTINGS'] },
      { key: 'MANAGE_CMS', label: 'Edit Website CMS Drafts & Media', description: 'See Public Website in sidebar and edit drafts, blog, and gallery (when approved)', isSidebarView: true },
      { key: 'PUBLISH_CMS', label: 'Publish Website CMS Changes', description: 'Publish live CMS pages, activate public website, and roll back revisions', sensitive: true, dependsOn: ['MANAGE_CMS'] },
      { key: 'MANAGE_SUBSCRIPTION', label: 'Manage Subscription & Billing', description: 'Upgrade or manage the organization subscription plan', sensitive: true },
    ],
  },
  {
    id: 'digital_wallet',
    title: 'Digital Wallet & Financial Ledger',
    description: 'Controls access to customer prepaid credit wallets, deposits, adjustments, and reconciliation.',
    permissions: [
      { key: 'VIEW_WALLET_OVERVIEW', label: 'View Digital Wallet Dashboard', description: 'See Digital Wallet in sidebar and view prepaid liability vs revenue metrics', isSidebarView: true },
      { key: 'VIEW_WALLET_TRANSACTIONS', label: 'View Customer Wallet History', description: 'Inspect customer wallet balances, deposits, and ledger entries', dependsOn: ['VIEW_WALLET_OVERVIEW'] },
      { key: 'PROCESS_WALLET_PAYMENT', label: 'Process Customer-Authorized Wallet Checkout', description: 'Apply customer-confirmed wallet credit to settle individual rentals' },
      { key: 'MANAGE_WALLET_STATUS', label: 'Suspend & Reactivate Wallets', description: 'Suspend deposits, spending, or full customer wallets', sensitive: true, dependsOn: ['VIEW_WALLET_OVERVIEW'] },
      { key: 'MANAGE_WALLET_SETTINGS', label: 'Configure Wallet Limits & Toggles', description: 'Manage organization deposit/spending toggles and limits within platform caps', sensitive: true, dependsOn: ['VIEW_WALLET_OVERVIEW'] },
      { key: 'REQUEST_WALLET_ADJUSTMENT', label: 'Request Wallet Adjustments', description: 'Submit auditable compensating credit/debit adjustment requests', sensitive: true, dependsOn: ['VIEW_WALLET_TRANSACTIONS'] },
      { key: 'APPROVE_WALLET_ADJUSTMENT', label: 'Approve Wallet Adjustments', description: 'Independently approve or reject adjustment requests submitted by another staff member', sensitive: true, dependsOn: ['VIEW_WALLET_TRANSACTIONS'] },
      { key: 'VIEW_WALLET_RECONCILIATION', label: 'View Wallet Reconciliation & Reports', description: 'View wallet financial reports, balanced journals, and reconciliation exceptions', dependsOn: ['VIEW_WALLET_OVERVIEW'] },
      { key: 'RUN_WALLET_RECONCILIATION', label: 'Run Wallet Reconciliation Sweep', description: 'Execute org-wide ledger verification and auto-retry pending verified deposits', sensitive: true, dependsOn: ['VIEW_WALLET_RECONCILIATION'] },
      { key: 'RESOLVE_WALLET_EXCEPTIONS', label: 'Resolve Wallet Exceptions', description: 'Investigate and resolve wallet reconciliation exceptions and trigger deposit status checks', sensitive: true, dependsOn: ['VIEW_WALLET_RECONCILIATION'] },
    ],
  },
];

export interface StaffRoleTemplate {
  id: string;
  label: string;
  description: string;
  permissions: Permission[];
}

export const STAFF_ROLE_TEMPLATES: StaffRoleTemplate[] = [
  {
    id: 'read_only_basic',
    label: 'Basic Staff (Least Privilege)',
    description: 'Default minimal view-only permissions for newly onboarded staff.',
    permissions: ['VIEW_DASHBOARD', 'VIEW_FLEET', 'VIEW_BOOKINGS', 'VIEW_CUSTOMERS', 'VIEW_NOTIFICATIONS'],
  },
  {
    id: 'booking_officer',
    label: 'Booking Officer',
    description: 'Create, update, cancel, and manage single & group bookings without collateral override or fare discounts.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_FLEET',
      'VIEW_BOOKINGS',
      'CREATE_BOOKING',
      'UPDATE_BOOKING',
      'RETURN_BOOKING',
      'CANCEL_BOOKING',
      'GROUP_CHECKOUT_VIEW',
      'GROUP_CHECKOUT_DISPATCH',
      'GROUP_CHECKOUT_RETURN',
      'VIEW_CUSTOMERS',
      'REGISTER_CUSTOMER',
      'VIEW_CUSTOMER_RELIABILITY',
      'VIEW_PAYMENTS',
      'PROCESS_WALLET_PAYMENT',
      'VIEW_NOTIFICATIONS',
    ],
  },
  {
    id: 'rental_ops',
    label: 'Rental Operations Staff',
    description: 'Station attendant permissions: dispatch/return rentals, record payments, release standard collateral, and run POS.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_FLEET',
      'VIEW_BOOKINGS',
      'CREATE_BOOKING',
      'UPDATE_BOOKING',
      'RETURN_BOOKING',
      'RECORD_PAYMENT',
      'PROCESS_WALLET_PAYMENT',
      'VIEW_PAYMENTS',
      'GROUP_CHECKOUT_VIEW',
      'GROUP_CHECKOUT_DISPATCH',
      'GROUP_CHECKOUT_RETURN',
      'RELEASE_COLLATERAL',
      'VIEW_CUSTOMERS',
      'REGISTER_CUSTOMER',
      'VIEW_CUSTOMER_RELIABILITY',
      'VIEW_POS',
      'MANAGE_POS',
      'VIEW_INVENTORY',
      'VIEW_LOYALTY',
      'VIEW_NOTIFICATIONS',
    ],
  },
  {
    id: 'fleet_manager',
    label: 'Fleet Manager',
    description: 'Manage bicycles, classifications, inspections, repairs, and damage incident reviews.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_FLEET',
      'MANAGE_FLEET',
      'MANAGE_BIKE_CLASSIFICATIONS',
      'DELETE_BIKE',
      'VIEW_MAINTENANCE',
      'CREATE_MAINTENANCE',
      'MANAGE_MAINTENANCE',
      'CLOSE_MAINTENANCE',
      'MANAGE_DAMAGE_INCIDENTS',
      'VIEW_INVENTORY',
      'MANAGE_INVENTORY',
      'VIEW_BOOKINGS',
      'VIEW_ANALYTICS',
      'VIEW_NOTIFICATIONS',
    ],
  },
  {
    id: 'maintenance_officer',
    label: 'Maintenance Officer',
    description: 'Report issues, repair bikes, manage spare parts stock, and restore repaired bicycles.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_FLEET',
      'VIEW_MAINTENANCE',
      'CREATE_MAINTENANCE',
      'MANAGE_MAINTENANCE',
      'CLOSE_MAINTENANCE',
      'MANAGE_DAMAGE_INCIDENTS',
      'VIEW_INVENTORY',
      'MANAGE_INVENTORY',
      'VIEW_NOTIFICATIONS',
    ],
  },
  {
    id: 'finance_officer',
    label: 'Finance Officer',
    description: 'Revenue visibility, expenses, shift closeouts, financial reports, exports, and Digital Wallet oversight.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_BOOKINGS',
      'VIEW_PAYMENTS',
      'RECORD_PAYMENT',
      'VIEW_POS',
      'VIEW_EXPENSES',
      'MANAGE_EXPENSES',
      'VIEW_FINANCIAL_METRICS',
      'VIEW_SHIFTS',
      'SHIFT_RECONCILIATION',
      'VIEW_ANALYTICS',
      'VIEW_REPORTS',
      'EXPORT_DATA',
      'VIEW_AUDIT_LOGS',
      'VIEW_WALLET_OVERVIEW',
      'VIEW_WALLET_TRANSACTIONS',
      'PROCESS_WALLET_PAYMENT',
      'REQUEST_WALLET_ADJUSTMENT',
      'APPROVE_WALLET_ADJUSTMENT',
      'VIEW_WALLET_RECONCILIATION',
      'RUN_WALLET_RECONCILIATION',
      'RESOLVE_WALLET_EXCEPTIONS',
      'APPROVE_MAINTENANCE_EXPENSE',
    ],
  },
  {
    id: 'customer_support',
    label: 'Customer Support',
    description: 'Customer search, registration, loyalty visibility, reliability checks, and read-only wallet inquiries.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_BOOKINGS',
      'VIEW_CUSTOMERS',
      'REGISTER_CUSTOMER',
      'MANAGE_CUSTOMERS',
      'VIEW_CUSTOMER_RELIABILITY',
      'VIEW_LOYALTY',
      'VIEW_PAYMENTS',
      'VIEW_WALLET_OVERVIEW',
      'VIEW_WALLET_TRANSACTIONS',
      'VIEW_NOTIFICATIONS',
    ],
  },
  {
    id: 'community_manager',
    label: 'Community Manager',
    description: 'Manage organized group rides, alerts/announcements, and Website CMS content.',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_GROUP_RIDES',
      'MANAGE_GROUP_RIDES',
      'VIEW_LOYALTY',
      'VIEW_NOTIFICATIONS',
      'MANAGE_NOTIFICATIONS',
      'MANAGE_CMS',
      'PUBLISH_CMS',
    ],
  },
  {
    id: 'org_admin',
    label: 'Organization Administrator',
    description: 'Delegated station administrator across operations, fleet, finance, settings, and CMS (excludes Owner account transfer).',
    permissions: [
      'VIEW_DASHBOARD',
      'VIEW_FLEET',
      'MANAGE_FLEET',
      'MANAGE_BIKE_CLASSIFICATIONS',
      'VIEW_BOOKINGS',
      'CREATE_BOOKING',
      'UPDATE_BOOKING',
      'RETURN_BOOKING',
      'CANCEL_BOOKING',
      'OVERRIDE_FARE',
      'RECORD_PAYMENT',
      'PROCESS_WALLET_PAYMENT',
      'VIEW_PAYMENTS',
      'GROUP_CHECKOUT_VIEW',
      'GROUP_CHECKOUT_DISPATCH',
      'GROUP_CHECKOUT_RETURN',
      'RELEASE_COLLATERAL',
      'GROUP_CHECKOUT_REPORT_LOST',
      'VIEW_CUSTOMERS',
      'REGISTER_CUSTOMER',
      'MANAGE_CUSTOMERS',
      'SUSPEND_CUSTOMER',
      'VIEW_CUSTOMER_RELIABILITY',
      'OVERRIDE_ALLOCATION_RESTRICTION',
      'VIEW_MAINTENANCE',
      'CREATE_MAINTENANCE',
      'MANAGE_MAINTENANCE',
      'APPROVE_MAINTENANCE_EXPENSE',
      'CLOSE_MAINTENANCE',
      'MANAGE_DAMAGE_INCIDENTS',
      'VIEW_POS',
      'MANAGE_POS',
      'VIEW_INVENTORY',
      'MANAGE_INVENTORY',
      'VIEW_EXPENSES',
      'MANAGE_EXPENSES',
      'VIEW_LOYALTY',
      'MANAGE_LOYALTY_POINTS',
      'MANAGE_LOYALTY_RULES',
      'VIEW_GROUP_RIDES',
      'MANAGE_GROUP_RIDES',
      'VIEW_FINANCIAL_METRICS',
      'VIEW_SHIFTS',
      'SHIFT_RECONCILIATION',
      'VIEW_ANALYTICS',
      'VIEW_REPORTS',
      'EXPORT_DATA',
      'VIEW_AUDIT_LOGS',
      'VIEW_NOTIFICATIONS',
      'MANAGE_NOTIFICATIONS',
      'MANAGE_PRICING',
      'MANAGE_BUSINESS_SETTINGS',
      'MANAGE_PAYMENT_GATEWAY',
      'MANAGE_CMS',
      'PUBLISH_CMS',
      'VIEW_WALLET_OVERVIEW',
      'VIEW_WALLET_TRANSACTIONS',
      'MANAGE_WALLET_STATUS',
      'MANAGE_WALLET_SETTINGS',
      'REQUEST_WALLET_ADJUSTMENT',
      'VIEW_WALLET_RECONCILIATION',
      'RUN_WALLET_RECONCILIATION',
      'RESOLVE_WALLET_EXCEPTIONS',
    ],
  },
];

export function getStaffRoleTemplate(templateId: string | null | undefined): StaffRoleTemplate | undefined {
  if (!templateId) return undefined;
  return STAFF_ROLE_TEMPLATES.find((t) => t.id === templateId);
}

/**
 * Prevents privilege self-escalation and unauthorized role/permission delegation:
 * - Only owners (or Platform Admins) may assign `owner`, grant `MANAGE_ACCESS_CONTROL`, or mutate `rolePermissions`.
 * - Non-owner admins cannot grant any permission they do not hold themselves.
 */
export function validateDelegatedPermissions(params: {
  actorIsOwner: boolean;
  actorIsPlatformAdmin: boolean;
  actorEffectivePermissions: Permission[];
  requestedRole: BusinessRole;
  requestedPermissions?: string[];
  targetIsSelf?: boolean;
}): { ok: true; sanitizedPermissions: Permission[] } | { ok: false; error: string } {
  const {
    actorIsOwner,
    actorIsPlatformAdmin,
    actorEffectivePermissions,
    requestedRole,
    requestedPermissions = [],
    targetIsSelf = false,
  } = params;

  const isPrivilegedOwner = actorIsOwner || actorIsPlatformAdmin;

  if (requestedRole === 'owner' && !isPrivilegedOwner) {
    return {
      ok: false,
      error: 'Forbidden: Only an organization owner or platform administrator may assign the Owner role.',
    };
  }

  if (targetIsSelf && !isPrivilegedOwner) {
    return {
      ok: false,
      error: 'Forbidden: Staff members cannot elevate or modify their own permissions or role.',
    };
  }

  const validKeys = new Set<Permission>(DEFAULT_ROLE_PERMISSIONS.owner);
  const sanitized = requestedPermissions.filter((p): p is Permission =>
    validKeys.has(p as Permission)
  );

  if (!isPrivilegedOwner) {
    const callerSet = new Set<Permission>(actorEffectivePermissions);
    const forbidden = sanitized.filter(
      (p) => !callerSet.has(p) || p === 'MANAGE_ACCESS_CONTROL' || p === 'MANAGE_PLATFORM'
    );
    if (forbidden.length > 0) {
      return {
        ok: false,
        error: `Forbidden: Cannot delegate permissions you do not possess (${forbidden.slice(0, 3).join(', ')}).`,
      };
    }
  }

  return { ok: true, sanitizedPermissions: Array.from(new Set(sanitized)) };
}

export const DEFAULT_ROLE_PERMISSIONS: Record<BusinessRole, Permission[]> = {
  owner: [
    'VIEW_DASHBOARD',
    'MANAGE_BUSINESS_SETTINGS',
    'MANAGE_PAYMENT_GATEWAY',
    'MANAGE_PRICING',
    'MANAGE_STAFF',
    'MANAGE_ACCESS_CONTROL',
    'REVOKE_STAFF_INVITE',
    'MANAGE_SUBSCRIPTION',
    'VIEW_AUDIT_LOGS',
    'MANAGE_FLEET',
    'VIEW_FLEET',
    'MANAGE_BIKE_CLASSIFICATIONS',
    'DELETE_BIKE',
    'CREATE_BOOKING',
    'UPDATE_BOOKING',
    'RETURN_BOOKING',
    'OVERRIDE_ALLOCATION_RESTRICTION',
    'OVERRIDE_RELIABILITY_TIER',
    'RELEASE_COLLATERAL',
    'GROUP_CHECKOUT_VIEW',
    'GROUP_CHECKOUT_DISPATCH',
    'GROUP_CHECKOUT_RETURN',
    'GROUP_CHECKOUT_REPORT_LOST',
    'OVERRIDE_FARE',
    'CANCEL_BOOKING',
    'DELETE_BOOKING',
    'MANAGE_BOOKINGS',
    'VIEW_BOOKINGS',
    'REGISTER_CUSTOMER',
    'DELETE_CUSTOMER',
    'SUSPEND_CUSTOMER',
    'MANAGE_CUSTOMERS',
    'VIEW_CUSTOMERS',
    'VIEW_CUSTOMER_RELIABILITY',
    'RECORD_PAYMENT',
    'VIEW_PAYMENTS',
    'VIEW_MAINTENANCE',
    'CREATE_MAINTENANCE',
    'MANAGE_MAINTENANCE',
    'APPROVE_MAINTENANCE_EXPENSE',
    'CLOSE_MAINTENANCE',
    'MANAGE_DAMAGE_INCIDENTS',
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
    'VIEW_SHIFTS',
    'SHIFT_RECONCILIATION',
    'VIEW_NOTIFICATIONS',
    'MANAGE_NOTIFICATIONS',
    'MANAGE_CMS',
    'PUBLISH_CMS',
    'VIEW_WALLET_OVERVIEW',
    'VIEW_WALLET_TRANSACTIONS',
    'PROCESS_WALLET_PAYMENT',
    'MANAGE_WALLET_STATUS',
    'MANAGE_WALLET_SETTINGS',
    'REQUEST_WALLET_ADJUSTMENT',
    'APPROVE_WALLET_ADJUSTMENT',
    'VIEW_WALLET_RECONCILIATION',
    'RUN_WALLET_RECONCILIATION',
    'RESOLVE_WALLET_EXCEPTIONS',
  ],
  staff: [
    'VIEW_DASHBOARD',
    'VIEW_FLEET',
    'VIEW_BOOKINGS',
    'VIEW_CUSTOMERS',
    'VIEW_NOTIFICATIONS',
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

  // Inherit the organization's default Staff permissions cleanly (do NOT merge stale customPermissions)
  return getRolePermissions('staff', orgRoleOverrides);
}

/**
 * Resolves the first accessible operator portal route for a signed-in member
 * so staff without VIEW_DASHBOARD land on their permitted workspace cleanly
 * instead of being trapped on /dashboard Access Denied.
 */
export function resolveDefaultOperatorRoute(
  hasPerm: (perm: Permission) => boolean,
  currentBusiness?: { cmsApproved?: boolean | null; settings?: { modules?: { websiteCms?: boolean } } } | null,
  isPlatformAdmin = false
): string {
  const candidates: Array<{ href: string; allowed: boolean }> = [
    { href: '/dashboard', allowed: hasPerm('VIEW_DASHBOARD') },
    { href: '/bookings', allowed: hasPerm('VIEW_BOOKINGS') },
    { href: '/fleet', allowed: hasPerm('VIEW_FLEET') },
    { href: '/pos', allowed: hasPerm('VIEW_POS') },
    { href: '/customers', allowed: hasPerm('VIEW_CUSTOMERS') },
    { href: '/maintenance', allowed: hasPerm('VIEW_MAINTENANCE') },
    { href: '/loyalty', allowed: hasPerm('VIEW_LOYALTY') },
    { href: '/inventory', allowed: hasPerm('VIEW_INVENTORY') },
    { href: '/expenses', allowed: hasPerm('VIEW_EXPENSES') },
    { href: '/reports', allowed: hasPerm('VIEW_REPORTS') },
    { href: '/analytics', allowed: hasPerm('VIEW_ANALYTICS') },
    { href: '/wallet', allowed: hasPerm('VIEW_WALLET_OVERVIEW') },
    { href: '/group-rides', allowed: hasPerm('VIEW_GROUP_RIDES') },
    { href: '/notifications', allowed: hasPerm('VIEW_NOTIFICATIONS') },
    {
      href: '/staff',
      allowed: hasPerm('MANAGE_STAFF') || hasPerm('MANAGE_ACCESS_CONTROL'),
    },
    { href: '/settings', allowed: hasPerm('MANAGE_BUSINESS_SETTINGS') },
    {
      href: '/admin/website',
      allowed:
        isPlatformAdmin ||
        (Boolean(currentBusiness?.cmsApproved || currentBusiness?.settings?.modules?.websiteCms) &&
          (hasPerm('MANAGE_CMS') || hasPerm('PUBLISH_CMS'))),
    },
  ];
  const match = candidates.find((c) => c.allowed);
  return match ? match.href : '/dashboard';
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

export const PERMISSION_META_BY_KEY: Partial<Record<Permission, PermissionItemMeta>> = (() => {
  const map: Partial<Record<Permission, PermissionItemMeta>> = {};
  for (const group of PERMISSION_GROUPS) {
    for (const perm of group.permissions) {
      map[perm.key] = perm;
    }
  }
  return map;
})();

/**
 * Toggles a permission on a staff list while enforcing `dependsOn` invariants:
 * - Enabling a permission automatically enables all transitive prerequisites.
 * - Disabling a permission automatically removes any active permissions that depend on it.
 */
export function applyPermissionToggle(
  currentList: Permission[],
  targetPerm: Permission,
  forceEnable?: boolean
): {
  permissions: Permission[];
  enabled: boolean;
  autoAdded: Permission[];
  autoRemoved: Permission[];
} {
  const nextSet = new Set<Permission>(currentList);
  const shouldEnable =
    typeof forceEnable === 'boolean' ? forceEnable : !nextSet.has(targetPerm);
  const autoAdded: Permission[] = [];
  const autoRemoved: Permission[] = [];

  if (shouldEnable) {
    const queue: Permission[] = [targetPerm];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (!nextSet.has(current)) {
        nextSet.add(current);
        if (current !== targetPerm) {
          autoAdded.push(current);
        }
      }
      const deps = PERMISSION_META_BY_KEY[current]?.dependsOn || [];
      for (const dep of deps) {
        if (!nextSet.has(dep)) {
          queue.push(dep);
        }
      }
    }
  } else {
    const removedSet = new Set<Permission>();
    const queue: Permission[] = [targetPerm];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (removedSet.has(current)) continue;
      removedSet.add(current);
      if (nextSet.has(current)) {
        nextSet.delete(current);
        if (current !== targetPerm) {
          autoRemoved.push(current);
        }
      }
      // Cascade-remove any enabled permission whose dependsOn includes `current`
      for (const activePerm of Array.from(nextSet)) {
        const deps = PERMISSION_META_BY_KEY[activePerm]?.dependsOn || [];
        if (deps.includes(current)) {
          queue.push(activePerm);
        }
      }
    }
  }

  return {
    permissions: Array.from(nextSet),
    enabled: shouldEnable,
    autoAdded,
    autoRemoved,
  };
}

export function applyPermissionGroupToggle(
  currentList: Permission[],
  groupPermissions: Permission[],
  selectAll: boolean
): {
  permissions: Permission[];
  autoAdded: Permission[];
  autoRemoved: Permission[];
} {
  let working = [...currentList];
  const addedSet = new Set<Permission>();
  const removedSet = new Set<Permission>();
  const groupSet = new Set<Permission>(groupPermissions);

  for (const perm of groupPermissions) {
    const res = applyPermissionToggle(working, perm, selectAll);
    working = res.permissions;
    for (const p of res.autoAdded) {
      if (!groupSet.has(p)) addedSet.add(p);
    }
    for (const p of res.autoRemoved) {
      if (!groupSet.has(p)) removedSet.add(p);
    }
  }

  return {
    permissions: working,
    autoAdded: Array.from(addedSet),
    autoRemoved: Array.from(removedSet),
  };
}

