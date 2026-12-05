'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { BusinessMember, BusinessRole, OrganizationInvite } from '@/lib/types';
import {
  Permission,
  PERMISSION_GROUPS,
  STAFF_ROLE_TEMPLATES,
  applyPermissionGroupToggle,
  applyPermissionToggle,
  getRolePermissions,
  normalizeBusinessRole,
  resolveEffectivePermissions,
} from '@/lib/permissions';
import StaffDetailDrawer from '@/components/staff/StaffDetailDrawer';
import StaffAuditTab from '@/components/staff/StaffAuditTab';
import {
  UserPlus,
  Trash2,
  ShieldCheck,
  X,
  Check,
  RefreshCw,
  Copy,
  CheckCircle2,
  Share2,
  SlidersHorizontal,
  Users,
  RotateCcw,
  History,
  ChevronDown,
  ChevronRight,
  Search,
  ChevronLeft,
  Clock,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { format } from 'date-fns';

const PAGE_SIZE = 10;

export default function StaffPage() {
  const { user, isPlatformAdmin } = useAuth();
  const { currentBusiness, currentRole, hasPerm, refreshBusiness } = useTenant();
  const { showSuccess, showError } = useToast();

  const [activeTab, setActiveTab] = useState<'members' | 'roles' | 'audit'>('members');
  const [members, setMembers] = useState<BusinessMember[]>([]);
  const [invites, setInvites] = useState<OrganizationInvite[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'owner' | 'staff'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'suspended'>('ALL');
  const [memberPage, setMemberPage] = useState(1);
  const [inviteFilter, setInviteFilter] = useState<'pending' | 'accepted' | 'all'>('pending');

  // Detail Drawer
  const [drawerMember, setDrawerMember] = useState<BusinessMember | null>(null);

  // Add Member Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<BusinessRole>('staff');
  const [addTemplateId, setAddTemplateId] = useState<string>('__org_default__');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
    role: string;
    name: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Invite Modal
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteRole, setInviteRole] = useState<BusinessRole>('staff');
  const [inviteTemplateId, setInviteTemplateId] = useState<string>('__org_default__');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteExpiryDays, setInviteExpiryDays] = useState(7);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Organization Default Staff Matrix Editor
  const [orgStaffPermsDraft, setOrgStaffPermsDraft] = useState<Permission[] | null>(null);
  const [expandedOrgGroups, setExpandedOrgGroups] = useState<Record<string, boolean>>(() => {
    const initOpen: Record<string, boolean> = {};
    for (const grp of PERMISSION_GROUPS) {
      initOpen[grp.id] = grp.id === 'bookings_rentals' || grp.id === 'financials_reports';
    }
    return initOpen;
  });
  const [savingOrgDefaults, setSavingOrgDefaults] = useState(false);

  const businessId = currentBusiness?.id;
  const orgRoleOverrides = currentBusiness?.settings?.rolePermissions;
  const orgStaffPerms = useMemo(
    () => orgStaffPermsDraft ?? getRolePermissions('staff', orgRoleOverrides),
    [orgStaffPermsDraft, orgRoleOverrides]
  );
  const setOrgStaffPerms = (updater: Permission[] | ((prev: Permission[]) => Permission[])) => {
    setOrgStaffPermsDraft((prevDraft) => {
      const base = prevDraft ?? getRolePermissions('staff', orgRoleOverrides);
      return typeof updater === 'function' ? updater(base) : updater;
    });
  };
  const isCurrentUserOwnerOrPlatform = isPlatformAdmin || currentRole === 'owner';
  const canManageStaff = isCurrentUserOwnerOrPlatform || hasPerm('MANAGE_STAFF');
  const canManageAccessControl = isCurrentUserOwnerOrPlatform || hasPerm('MANAGE_ACCESS_CONTROL');
  const canRevokeInvite = isCurrentUserOwnerOrPlatform || hasPerm('REVOKE_STAFF_INVITE');
  const canViewAudit = isCurrentUserOwnerOrPlatform || hasPerm('MANAGE_ACCESS_CONTROL') || hasPerm('VIEW_AUDIT_LOGS');

  const fetchStaffAndInvites = useCallback(async () => {
    if (!user || !businessId) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const headers = {
        Authorization: `Bearer ${token}`,
        'x-business-id': businessId,
      };
      const [staffRes, invRes] = await Promise.all([
        fetch('/api/staff', { headers, cache: 'no-store' }),
        fetch('/api/invites', { headers, cache: 'no-store' }),
      ]);
      if (staffRes.ok) {
        const sData = await staffRes.json();
        setMembers(sData.members || []);
      }
      if (invRes.ok) {
        const iData = await invRes.json();
        setInvites(iData.invites || []);
      }
    } catch {
      showError('Could not load team directory.');
    } finally {
      setLoading(false);
    }
  }, [user, businessId, showError]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchStaffAndInvites();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchStaffAndInvites]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      const normRole = normalizeBusinessRole(m.role);
      const status = (m.status || 'active').toLowerCase();
      if (roleFilter !== 'ALL' && normRole !== roleFilter) return false;
      if (statusFilter !== 'ALL' && status !== statusFilter) return false;
      if (q) {
        const hay = `${m.userName || ''} ${m.userEmail || ''} ${normRole}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, searchQuery, roleFilter, statusFilter]);

  const totalMemberPages = Math.max(1, Math.ceil(filteredMembers.length / PAGE_SIZE));
  const paginatedMembers = useMemo(() => {
    const start = (memberPage - 1) * PAGE_SIZE;
    return filteredMembers.slice(start, start + PAGE_SIZE);
  }, [filteredMembers, memberPage]);

  const filteredInvites = useMemo(() => {
    if (inviteFilter === 'pending') return invites.filter((i) => i.status === 'pending');
    if (inviteFilter === 'accepted') return invites.filter((i) => i.status === 'accepted');
    return invites;
  }, [invites, inviteFilter]);

  const stats = useMemo(() => {
    const activeCount = members.filter((m) => (m.status || 'active') === 'active').length;
    const ownersCount = members.filter((m) => normalizeBusinessRole(m.role) === 'owner').length;
    const customCount = members.filter(
      (m) => normalizeBusinessRole(m.role) === 'staff' && Boolean(m.useCustomPermissions)
    ).length;
    const pendingInvitesCount = invites.filter((i) => i.status === 'pending').length;
    return { activeCount, ownersCount, customCount, pendingInvitesCount };
  }, [members, invites]);

  const handleSaveDrawerMember = async (payload: {
    memberId: string;
    role: BusinessRole;
    useCustomPermissions: boolean;
    customPermissions: Permission[];
    roleTemplateId?: string;
  }): Promise<boolean> => {
    if (!user || !businessId) return false;
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/staff', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update access settings');
      showSuccess('Member role & permissions saved cleanly.');
      await fetchStaffAndInvites();
      return true;
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Could not update member permissions');
      return false;
    }
  };

  const handleToggleSuspendMember = async (member: BusinessMember) => {
    if (!user || !businessId) return;
    const nextStatus = member.status === 'suspended' ? 'active' : 'suspended';
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/staff', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({ memberId: member.id, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to change account status');
      showSuccess(nextStatus === 'suspended' ? 'Staff portal access suspended.' : 'Staff portal access restored.');
      setDrawerMember((prev) => (prev?.id === member.id ? { ...prev, status: nextStatus } : prev));
      await fetchStaffAndInvites();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleRemoveMember = async (member: BusinessMember) => {
    if (!user || !businessId) return;
    if (!confirm(`Remove ${member.userEmail} from ${currentBusiness?.name || 'this organization'}?`)) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/staff?memberId=${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to remove member');
      showSuccess(`${member.userEmail} removed.`);
      await fetchStaffAndInvites();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Could not remove member');
    }
  };

  const handleSaveOrgDefaults = async () => {
    if (!user || !businessId) return;
    setSavingOrgDefaults(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/staff', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          action: 'update_role_permissions',
          rolePermissions: { staff: orgStaffPerms },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update organization defaults');
      showSuccess('Organization default Staff permissions saved.');
      setOrgStaffPermsDraft(null);
      await refreshBusiness();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Could not save default Staff permissions');
    } finally {
      setSavingOrgDefaults(false);
    }
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !businessId) return;
    setAddError(null);
    setAddSubmitting(true);
    try {
      const token = await user.getIdToken();
      const isDefaultInherit = role === 'staff' && addTemplateId === '__org_default__';
      const tpl = STAFF_ROLE_TEMPLATES.find((t) => t.id === addTemplateId);
      const res = await fetch('/api/staff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          email: email.trim(),
          displayName: displayName.trim(),
          role,
          ...(role === 'staff'
            ? {
                useCustomPermissions: !isDefaultInherit,
                ...(tpl ? { roleTemplateId: tpl.id, customPermissions: tpl.permissions } : {}),
              }
            : {}),
          ...(temporaryPassword.trim() ? { temporaryPassword: temporaryPassword.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add member');

      setAddModalOpen(false);
      if (data.isNewUser && data.temporaryPassword) {
        setCreatedCredentials({
          email: email.trim(),
          password: data.temporaryPassword,
          role,
          name: displayName.trim() || email.trim(),
        });
      } else {
        showSuccess(data.message || `${email} added to organization!`);
      }
      setEmail('');
      setDisplayName('');
      setTemporaryPassword('');
      setRole('staff');
      setAddTemplateId('__org_default__');
      await fetchStaffAndInvites();
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : 'Error adding team member');
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleCreateInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !businessId) return;
    setInviteError(null);
    setInviteSubmitting(true);
    try {
      const token = await user.getIdToken();
      const isDefaultInherit = inviteRole === 'staff' && inviteTemplateId === '__org_default__';
      const tpl = STAFF_ROLE_TEMPLATES.find((t) => t.id === inviteTemplateId);
      const res = await fetch('/api/invites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          role: inviteRole,
          ...(inviteRole === 'staff'
            ? {
                useCustomPermissions: !isDefaultInherit,
                ...(tpl ? { roleTemplateId: tpl.id, customPermissions: tpl.permissions } : {}),
              }
            : {}),
          ...(inviteEmail.trim() ? { invitedEmail: inviteEmail.trim() } : {}),
          expiresInDays: inviteExpiryDays,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create invite link');
      setCreatedInviteUrl(data.invite?.inviteUrl || null);
      setInviteEmail('');
      await fetchStaffAndInvites();
    } catch (err: unknown) {
      setInviteError(err instanceof Error ? err.message : 'Error generating invite link');
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!user || !businessId) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/invites?inviteId=${encodeURIComponent(inviteId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to revoke invite');
      showSuccess('Invitation revoked.');
      await fetchStaffAndInvites();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Could not revoke invitation');
    }
  };

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {/* Page Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-stone-900 font-heading tracking-tight">
                Staff &amp; Access Control
              </h1>
              <p className="text-xs text-stone-500 mt-1">
                Manage {currentBusiness?.name || 'organization'} team directory, least-privilege capabilities, invite links, and access change history.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManageStaff && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatedInviteUrl(null);
                      setInviteError(null);
                      setInviteModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-800 cursor-pointer shadow-xs"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#087F5B]" />
                    <span>Invite Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddError(null);
                      setAddModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold cursor-pointer shadow-xs"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add Staff Member</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* KPI Overview Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 font-mono">Active Team</p>
              <p className="text-2xl font-bold font-mono text-stone-900 mt-1">{stats.activeCount}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">{stats.ownersCount} Owner · {members.length} total</p>
            </div>
            <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 font-mono">Org Default Matrix</p>
              <p className="text-2xl font-bold font-mono text-[#087F5B] mt-1">{orgStaffPerms.length}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">Baseline staff permissions</p>
            </div>
            <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 font-mono">Custom Overrides</p>
              <p className="text-2xl font-bold font-mono text-indigo-700 mt-1">{stats.customCount}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">Staff with custom checkboxes</p>
            </div>
            <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 font-mono">Pending Invites</p>
              <p className="text-2xl font-bold font-mono text-amber-700 mt-1">{stats.pendingInvitesCount}</p>
              <p className="text-[11px] text-stone-500 mt-0.5">Unclaimed onboarding links</p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="border-b border-stone-200 flex items-center gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'members'
                  ? 'border-[#174A3A] text-[#174A3A]'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Team Directory &amp; Invites</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('roles')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'roles'
                  ? 'border-[#174A3A] text-[#174A3A]'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Organization Default Role</span>
            </button>
            {canViewAudit && (
              <button
                type="button"
                onClick={() => setActiveTab('audit')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
                  activeTab === 'audit'
                    ? 'border-[#174A3A] text-[#174A3A]'
                    : 'border-transparent text-stone-500 hover:text-stone-800'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Access Audit Trail</span>
              </button>
            )}
          </div>

          {/* TAB 1: MEMBERS & INVITES */}
          {activeTab === 'members' && (
            <div className="space-y-6">
              {/* Filter Bar */}
              <div className="bg-white border border-stone-200 rounded-2xl p-3.5 shadow-xs flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setMemberPage(1);
                    }}
                    placeholder="Search team by name or email..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#174A3A]/25"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={roleFilter}
                    onChange={(e) => {
                      setRoleFilter(e.target.value as 'ALL' | 'owner' | 'staff');
                      setMemberPage(1);
                    }}
                    className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-700"
                  >
                    <option value="ALL">All Roles</option>
                    <option value="owner">Owner</option>
                    <option value="staff">Staff</option>
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as 'ALL' | 'active' | 'suspended');
                      setMemberPage(1);
                    }}
                    className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-700"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void fetchStaffAndInvites()}
                    className="p-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 cursor-pointer"
                    title="Refresh directory"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Desktop Table */}
              <div className="bg-white border border-stone-200 rounded-2xl shadow-xs overflow-hidden hidden md:block">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                    <tr>
                      <th className="py-3 px-4">Team Member</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Permission Scope</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {loading && members.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-stone-500 font-mono">
                          Loading staff directory...
                        </td>
                      </tr>
                    ) : paginatedMembers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-stone-500">
                          No staff members match your current filters.
                        </td>
                      </tr>
                    ) : (
                      paginatedMembers.map((m) => {
                        const normRole = normalizeBusinessRole(m.role);
                        const effPerms = resolveEffectivePermissions(m, orgRoleOverrides);
                        const isSelf = m.userId === user?.uid;
                        const canDelete =
                          canManageStaff &&
                          !isSelf &&
                          !(normRole === 'owner' && !isCurrentUserOwnerOrPlatform);

                        return (
                          <tr key={m.id} className="hover:bg-stone-50/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-xl bg-stone-900 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                  {(m.userName || m.userEmail || 'U').slice(0, 2).toUpperCase()}
                                </div>
                                <div>
                                  <p className="font-bold text-stone-900">
                                    {m.userName || 'Team Member'}{' '}
                                    {isSelf && (
                                      <span className="ml-1 text-[10px] font-mono text-[#087F5B]">(You)</span>
                                    )}
                                  </p>
                                  <p className="text-[11px] text-stone-500 font-mono">{m.userEmail}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  normRole === 'owner'
                                    ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                    : 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                                }`}
                              >
                                {normRole}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              {normRole === 'owner' ? (
                                <span className="text-[11px] font-semibold text-stone-700">
                                  Full Organization Privileges
                                </span>
                              ) : m.useCustomPermissions ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-semibold">
                                  Custom Override · {effPerms.length} perms
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200 text-[10px] font-semibold">
                                  Inherits Org Default ({effPerms.length})
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  (m.status || 'active') === 'active'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {m.status || 'active'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right space-x-2">
                              <button
                                type="button"
                                onClick={() => setDrawerMember(m)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#174A3A] hover:bg-[#123B30] text-white text-[11px] font-bold cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Manage Access</span>
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveMember(m)}
                                  className="p-1.5 rounded-lg text-stone-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                  title="Remove member"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {paginatedMembers.map((m) => {
                  const normRole = normalizeBusinessRole(m.role);
                  const effPerms = resolveEffectivePermissions(m, orgRoleOverrides);
                  return (
                    <div key={m.id} className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-stone-900 truncate">{m.userName || 'Team Member'}</p>
                          <p className="text-[11px] text-stone-500 font-mono truncate">{m.userEmail}</p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            normRole === 'owner'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {normRole}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-stone-600">
                        <span>
                          {normRole === 'owner'
                            ? 'All Organization Permissions'
                            : m.useCustomPermissions
                            ? `Custom Override · ${effPerms.length} perms`
                            : `Org Default · ${effPerms.length} perms`}
                        </span>
                        <span
                          className={`font-bold uppercase ${
                            (m.status || 'active') === 'active' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {m.status || 'active'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDrawerMember(m)}
                        className="w-full py-2 rounded-xl bg-[#174A3A] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Manage Access</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalMemberPages > 1 && (
                <div className="flex items-center justify-between text-xs text-stone-500">
                  <span>
                    Page {memberPage} of {totalMemberPages} ({filteredMembers.length} members)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={memberPage <= 1}
                      onClick={() => setMemberPage((p) => Math.max(1, p - 1))}
                      className="p-2 rounded-lg border border-stone-200 bg-white disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={memberPage >= totalMemberPages}
                      onClick={() => setMemberPage((p) => Math.min(totalMemberPages, p + 1))}
                      className="p-2 rounded-lg border border-stone-200 bg-white disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Invitations Section */}
              <div className="bg-white border border-stone-200 rounded-2xl shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-stone-900">Onboarding Invite Links</h3>
                    <p className="text-[11px] text-stone-500">
                      Filter pending or claimed invitation links for this organization.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 bg-white border border-stone-200 rounded-lg p-0.5 text-[11px] font-bold">
                    {(['pending', 'accepted', 'all'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setInviteFilter(tab)}
                        className={`px-2.5 py-1 rounded-md capitalize cursor-pointer ${
                          inviteFilter === tab ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredInvites.length === 0 ? (
                  <div className="p-8 text-center text-xs text-stone-500">
                    No {inviteFilter === 'all' ? '' : inviteFilter} invitation links found.
                  </div>
                ) : (
                  <div className="divide-y divide-stone-100">
                    {filteredInvites.map((inv) => (
                      <div key={inv.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-stone-900">
                              {inv.invitedEmail || 'Open Station Invite Link'}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700 font-mono text-[10px] uppercase">
                              {inv.role}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                inv.status === 'pending'
                                  ? 'bg-amber-100 text-amber-800'
                                  : inv.status === 'accepted'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-stone-200 text-stone-700'
                              }`}
                            >
                              {inv.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-stone-500 font-mono">
                            {inv.acceptedBy
                              ? `Claimed by ${inv.acceptedName || inv.acceptedEmail}`
                              : inv.expiresAt
                              ? `Expires ${format(
                                  typeof (inv.expiresAt as { toDate?: () => Date })?.toDate === 'function'
                                    ? (inv.expiresAt as { toDate: () => Date }).toDate()
                                    : new Date(inv.expiresAt as string | number | Date),
                                  'MMM d, yyyy'
                                )}`
                              : ''}
                          </p>
                        </div>

                        {inv.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const url = `${window.location.origin}/join/${inv.id}`;
                                void navigator.clipboard.writeText(url);
                                showSuccess('Invite URL copied!');
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-[11px] font-bold text-stone-700 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Copy Link
                            </button>
                            {canRevokeInvite && (
                              <button
                                type="button"
                                onClick={() => void handleRevokeInvite(inv.id)}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 cursor-pointer"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: ORGANIZATION DEFAULT STAFF ROLE */}
          {activeTab === 'roles' && (
            <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-200">
                <div>
                  <h2 className="text-base font-bold text-stone-900 font-heading">
                    Organization Default Staff Permissions
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Baseline permissions inherited automatically by every Staff member set to &ldquo;Inherit Org Default&rdquo;. Does not overwrite staff with Custom Overrides.
                  </p>
                </div>
                {canManageAccessControl ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOrgStaffPerms(getRolePermissions('staff', null))}
                      className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset Preset
                    </button>
                    <button
                      type="button"
                      disabled={savingOrgDefaults}
                      onClick={() => void handleSaveOrgDefaults()}
                      className="px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{savingOrgDefaults ? 'Saving...' : 'Save Org Default Matrix'}</span>
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl font-semibold">
                    <Lock className="w-3.5 h-3.5" /> Read-only (Requires Manage Access Control)
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {PERMISSION_GROUPS.map((grp) => {
                  const isOpen = Boolean(expandedOrgGroups[grp.id]);
                  const activeCount = grp.permissions.filter((p) => orgStaffPerms.includes(p.key)).length;
                  const allActive = activeCount === grp.permissions.length;
                  return (
                    <div key={grp.id} className="border border-stone-200 rounded-2xl overflow-hidden">
                      <div
                        className="px-4 py-3 bg-stone-50/80 flex items-center justify-between gap-2 cursor-pointer"
                        onClick={() =>
                          setExpandedOrgGroups((prev) => ({ ...prev, [grp.id]: !prev[grp.id] }))
                        }
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
                          )}
                          <div>
                            <p className="text-xs font-bold text-stone-900">{grp.title}</p>
                            <p className="text-[11px] text-stone-500">{grp.description}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800">
                            {activeCount}/{grp.permissions.length}
                          </span>
                          {canManageAccessControl && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOrgStaffPerms((prev) =>
                                  applyPermissionGroupToggle(
                                    prev,
                                    grp.permissions.map((p) => p.key),
                                    !allActive
                                  ).permissions
                                );
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white border border-stone-300 text-[10px] font-bold text-stone-700 cursor-pointer"
                            >
                              {allActive ? 'Clear' : 'Select All'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isOpen && (
                        <div className="divide-y divide-stone-100">
                          {grp.permissions.map((perm) => (
                            <label
                              key={perm.key}
                              className={`px-4 py-2.5 flex items-start gap-3 text-xs ${
                                canManageAccessControl ? 'hover:bg-stone-50 cursor-pointer' : 'opacity-80'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={!canManageAccessControl}
                                checked={orgStaffPerms.includes(perm.key)}
                                onChange={(e) =>
                                  setOrgStaffPerms((prev) =>
                                    applyPermissionToggle(prev, perm.key, e.target.checked).permissions
                                  )
                                }
                                className="mt-0.5 w-4 h-4 rounded accent-[#174A3A]"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-stone-900">{perm.label}</span>
                                  {perm.sensitive && (
                                    <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold">
                                      Sensitive
                                    </span>
                                  )}
                                  <span className="text-[9px] font-mono text-stone-400">{perm.key}</span>
                                </div>
                                <p className="text-[11px] text-stone-500 mt-0.5">{perm.description}</p>
                              </div>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: AUDIT LOG */}
          {activeTab === 'audit' && canViewAudit && <StaffAuditTab />}
        </div>

        {/* Member Permissions Detail Drawer */}
        <StaffDetailDrawer
          key={drawerMember?.id || 'closed'}
          member={drawerMember}
          orgRoleOverrides={orgRoleOverrides}
          currentBusiness={currentBusiness}
          isCurrentUserOwnerOrPlatform={isCurrentUserOwnerOrPlatform}
          canManageAccessControl={canManageAccessControl}
          canManageStaff={canManageStaff}
          currentUserId={user?.uid}
          onClose={() => setDrawerMember(null)}
          onSaveMember={handleSaveDrawerMember}
          onToggleSuspend={handleToggleSuspendMember}
        />

        {/* Add Staff Member Modal */}
        {addModalOpen && (
          <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-stone-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="text-base font-bold text-stone-900 font-heading">Add Staff Member</h3>
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {addError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{addError}</span>
                </div>
              )}
              <form onSubmit={handleAddMemberSubmit} className="space-y-3.5 text-xs">
                <div>
                  <label className="font-bold text-stone-700 block mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Jane Wanjiku"
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="font-bold text-stone-700 block mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@station.co.ke"
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="font-bold text-stone-700 block mb-1">Organization Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as BusinessRole)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                  >
                    <option value="staff">Staff Member (Scoped Permissions)</option>
                    {isCurrentUserOwnerOrPlatform && (
                      <option value="owner">Organization Owner (Full Privileges)</option>
                    )}
                  </select>
                </div>
                {role === 'staff' && (
                  <div>
                    <label className="font-bold text-stone-700 block mb-1">Initial Permission Mode</label>
                    <select
                      value={addTemplateId}
                      onChange={(e) => setAddTemplateId(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                    >
                      <option value="__org_default__">
                        Inherit Organization Staff Default ({orgStaffPerms.length} perms)
                      </option>
                      {STAFF_ROLE_TEMPLATES.map((t) => (
                        <option key={t.id} value={t.id}>
                          Preset: {t.label} ({t.permissions.length} perms)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="font-bold text-stone-700 block mb-1">
                    Temporary Password <span className="text-stone-400 font-normal">(optional for new accounts)</span>
                  </label>
                  <input
                    type="text"
                    value={temporaryPassword}
                    onChange={(e) => setTemporaryPassword(e.target.value)}
                    placeholder="Auto-generated secure password if blank"
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAddModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-stone-300 font-bold text-stone-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={addSubmitting}
                    className="px-4 py-2 rounded-xl bg-[#174A3A] text-white font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {addSubmitting ? 'Adding...' : 'Add Team Member'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* New User Temporary Credentials Modal */}
        {createdCredentials && (
          <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-stone-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="w-5 h-5" />
                <h3 className="text-base font-bold font-heading">New Account Credentials Ready</h3>
              </div>
              <p className="text-stone-600">
                Share these one-time sign-in details with <strong>{createdCredentials.name}</strong>.
              </p>
              <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 font-mono space-y-1.5">
                <p>Email: <strong>{createdCredentials.email}</strong></p>
                <p>Temp Password: <strong>{createdCredentials.password}</strong></p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(
                      `Email: ${createdCredentials.email}\nPassword: ${createdCredentials.password}`
                    );
                    setCopiedCreds(true);
                  }}
                  className="px-4 py-2 rounded-xl border border-stone-300 font-bold text-stone-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCreds ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCreds ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedCredentials(null);
                    setCopiedCreds(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#174A3A] text-white font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Invite Link Generator Modal */}
        {inviteModalOpen && (
          <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-stone-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="text-base font-bold text-stone-900 font-heading">Generate Onboarding Invite</h3>
                <button
                  type="button"
                  onClick={() => setInviteModalOpen(false)}
                  className="p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {inviteError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">{inviteError}</div>
              )}

              {createdInviteUrl ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>One-time invitation link ready to share.</span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    value={createdInviteUrl}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono text-[11px] bg-stone-50"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(createdInviteUrl);
                        setInviteCopied(true);
                      }}
                      className="px-4 py-2 rounded-xl border border-stone-300 font-bold text-stone-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {inviteCopied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      {inviteCopied ? 'Copied!' : 'Copy Invite Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInviteModalOpen(false);
                        setCreatedInviteUrl(null);
                        setInviteCopied(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-[#174A3A] text-white font-bold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateInviteSubmit} className="space-y-3.5">
                  <div>
                    <label className="font-bold text-stone-700 block mb-1">
                      Invited Email <span className="text-stone-400 font-normal">(recommended for security)</span>
                    </label>
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="staff@station.co.ke"
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-stone-700 block mb-1">Assigned Role</label>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as BusinessRole)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                    >
                      <option value="staff">Staff Member</option>
                      {isCurrentUserOwnerOrPlatform && <option value="owner">Organization Owner</option>}
                    </select>
                  </div>
                  {inviteRole === 'staff' && (
                    <div>
                      <label className="font-bold text-stone-700 block mb-1">Permission Profile</label>
                      <select
                        value={inviteTemplateId}
                        onChange={(e) => setInviteTemplateId(e.target.value)}
                        className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                      >
                        <option value="__org_default__">
                          Inherit Organization Staff Default ({orgStaffPerms.length} perms)
                        </option>
                        {STAFF_ROLE_TEMPLATES.map((t) => (
                          <option key={t.id} value={t.id}>
                            Preset: {t.label} ({t.permissions.length} perms)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="font-bold text-stone-700 block mb-1">Link Expiration (days)</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={inviteExpiryDays}
                      onChange={(e) => setInviteExpiryDays(Number(e.target.value) || 7)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setInviteModalOpen(false)}
                      className="px-4 py-2 rounded-xl border border-stone-300 font-bold text-stone-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={inviteSubmitting}
                      className="px-4 py-2 rounded-xl bg-[#174A3A] text-white font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {inviteSubmitting ? 'Creating...' : 'Create Invite Link'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </SidebarLayout>
    </AdminGuard>
  );
}
