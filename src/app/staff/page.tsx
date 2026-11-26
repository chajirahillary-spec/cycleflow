'use client';

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { BusinessMember, BusinessRole, OrganizationInvite } from '@/lib/types';
import {
  Permission,
  ROLE_DEFINITIONS,
  PERMISSION_GROUPS,
  DEFAULT_ROLE_PERMISSIONS,
  GROUP_CHECKOUT_PERMISSIONS,
  PERMISSION_META_BY_KEY,
  applyPermissionToggle,
  applyPermissionGroupToggle,
  normalizeBusinessRole,
  getRolePermissions,
  resolveEffectivePermissions,
} from '@/lib/permissions';
import {
  Plus,
  UserPlus,
  Trash2,
  ShieldCheck,
  Mail,
  X,
  Check,
  AlertCircle,
  RefreshCw,
  KeyRound,
  Copy,
  CheckCircle2,
  Share2,
  SlidersHorizontal,
  Eye,
  Users,
  RotateCcw,
} from 'lucide-react';
import { format } from 'date-fns';

export default function StaffPage() {
  const { user, isPlatformAdmin } = useAuth();
  const { currentBusiness, currentRole, hasPerm, refreshBusiness } = useTenant();
  const { showSuccess, showError } = useToast();

  const [activeTab, setActiveTab] = useState<'members' | 'roles'>('members');
  const [members, setMembers] = useState<BusinessMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Invite Link State
  const [invites, setInvites] = useState<OrganizationInvite[]>([]);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteRole, setInviteRole] = useState<BusinessRole>('staff');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteExpiryDays, setInviteExpiryDays] = useState(7);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Success Credentials Dialog State
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
    role: string;
    name: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Reset Password Modal State
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetMember, setResetMember] = useState<BusinessMember | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  // Add Member Form State
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<BusinessRole>('staff');
  const [temporaryPassword, setTemporaryPassword] = useState('');

  // Per-Member Permissions Checkboxes Modal State
  const [editingMember, setEditingMember] = useState<BusinessMember | null>(null);
  const [memberDraftRole, setMemberDraftRole] = useState<BusinessRole>('staff');
  const [memberUseCustomPerms, setMemberUseCustomPerms] = useState<boolean>(false);
  const [memberDraftPerms, setMemberDraftPerms] = useState<Permission[]>([]);
  const [savingMemberPerms, setSavingMemberPerms] = useState<boolean>(false);

  // Organization Default Staff Permissions State
  const [orgRoleOverrides, setOrgRoleOverrides] = useState<Partial<Record<BusinessRole, string[]>>>({});
  const [savingRoleMatrix, setSavingRoleMatrix] = useState(false);

  const businessId = currentBusiness?.id;
  const canManageStaff = isPlatformAdmin || currentRole === 'owner' || hasPerm('MANAGE_STAFF');

  useEffect(() => {
    if (currentBusiness?.settings?.rolePermissions) {
      setOrgRoleOverrides(currentBusiness.settings.rolePermissions);
    } else {
      setOrgRoleOverrides({});
    }
  }, [currentBusiness?.settings?.rolePermissions]);

  const fetchMembers = async () => {
    if (!user || !businessId) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/staff', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      if (res.ok) {
        const data = await res.json();
        setMembers(data.members || []);
      }
    } catch (err) {
      console.error('Failed to fetch staff members:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchInvites = async () => {
    if (!user || !businessId) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/invites', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      if (res.ok) {
        const data = await res.json();
        setInvites(data.invites || []);
      }
    } catch (err) {
      console.error('Failed to fetch invites:', err);
    }
  };

  useEffect(() => {
    fetchMembers();
    fetchInvites();
  }, [user, businessId]);

  const handleRoleChange = async (member: BusinessMember, newRole: BusinessRole) => {
    if (!user || !businessId || !canManageStaff) return;
    setMembers((prev) =>
      prev.map((item) =>
        item.id === member.id ? { ...item, role: newRole, roles: [newRole] } : item
      )
    );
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
          memberId: member.id,
          role: newRole,
          roles: [newRole],
        }),
      });
      if (res.ok) {
        showSuccess(`Updated role to ${ROLE_DEFINITIONS[newRole].label}.`);
      } else {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to update role');
      }
    } catch (err: any) {
      showError(err.message || 'Failed to update role.');
      await fetchMembers();
    }
  };

  // Open the detailed per-staff Permissions Approval Modal
  const openMemberPermissionsModal = (member: BusinessMember) => {
    const normalizedRole = normalizeBusinessRole(member.role);
    const effective = resolveEffectivePermissions(member, orgRoleOverrides);
    setEditingMember(member);
    setMemberDraftRole(normalizedRole);
    setMemberUseCustomPerms(Boolean(member.useCustomPermissions));
    setMemberDraftPerms(effective);
  };

  const notifyCascadeChanges = (autoAdded: Permission[], autoRemoved: Permission[]) => {
    if (autoAdded.length > 0) {
      const labels = autoAdded.map((p) => PERMISSION_META_BY_KEY[p]?.label || p).join(', ');
      showSuccess(`Also enabled required prerequisite(s): ${labels}`);
    }
    if (autoRemoved.length > 0) {
      const labels = autoRemoved.map((p) => PERMISSION_META_BY_KEY[p]?.label || p).join(', ');
      showSuccess(`Also disabled dependent permission(s): ${labels}`);
    }
  };

  // Toggle individual permission checkbox inside the per-staff modal
  const toggleDraftMemberPerm = (perm: Permission) => {
    if (memberDraftRole === 'owner') return;
    const res = applyPermissionToggle(memberDraftPerms, perm);
    setMemberUseCustomPerms(true);
    setMemberDraftPerms(res.permissions);
    notifyCascadeChanges(res.autoAdded, res.autoRemoved);
  };

  const toggleAllGroupInMemberModal = (groupPermissions: Permission[], selectAll: boolean) => {
    if (memberDraftRole === 'owner') return;
    const res = applyPermissionGroupToggle(memberDraftPerms, groupPermissions, selectAll);
    setMemberUseCustomPerms(true);
    setMemberDraftPerms(res.permissions);
    notifyCascadeChanges(res.autoAdded, res.autoRemoved);
  };

  const resetDraftMemberToStaffDefaults = () => {
    setMemberUseCustomPerms(false);
    const defaults = getRolePermissions('staff', orgRoleOverrides);
    setMemberDraftPerms(defaults);
  };

  const handleSaveMemberPermissions = async () => {
    if (!user || !businessId || !editingMember) return;
    setSavingMemberPerms(true);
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
          memberId: editingMember.id,
          role: memberDraftRole,
          roles: [memberDraftRole],
          useCustomPermissions: memberDraftRole === 'staff' ? memberUseCustomPerms : false,
          customPermissions:
            memberDraftRole === 'staff' && memberUseCustomPerms ? memberDraftPerms : [],
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save staff permissions');
      }
      showSuccess(
        `Approved permissions saved for ${editingMember.userName || editingMember.userEmail}!`
      );
      setEditingMember(null);
      await fetchMembers();
    } catch (err: any) {
      showError(err.message || 'Failed to save staff permissions');
    } finally {
      setSavingMemberPerms(false);
    }
  };

  // Organization-Wide Default Staff Permissions Handlers
  const defaultStaffEffectivePerms = useMemo(() => {
    return getRolePermissions('staff', orgRoleOverrides);
  }, [orgRoleOverrides]);

  const toggleDefaultStaffPermission = (perm: Permission) => {
    const currentList = getRolePermissions('staff', orgRoleOverrides);
    const res = applyPermissionToggle(currentList, perm);
    setOrgRoleOverrides((prev) => ({
      ...prev,
      staff: res.permissions,
    }));
    notifyCascadeChanges(res.autoAdded, res.autoRemoved);
  };

  const toggleAllGroupInDefaultStaff = (groupPermissions: Permission[], selectAll: boolean) => {
    const currentList = getRolePermissions('staff', orgRoleOverrides);
    const res = applyPermissionGroupToggle(currentList, groupPermissions, selectAll);
    setOrgRoleOverrides((prev) => ({
      ...prev,
      staff: res.permissions,
    }));
    notifyCascadeChanges(res.autoAdded, res.autoRemoved);
  };

  const handleResetDefaultStaffPermissions = () => {
    setOrgRoleOverrides((prev) => ({
      ...prev,
      staff: [...DEFAULT_ROLE_PERMISSIONS.staff],
    }));
  };

  const handleSaveDefaultStaffPermissions = async () => {
    if (!user || !businessId) return;
    setSavingRoleMatrix(true);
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
          rolePermissions: orgRoleOverrides,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save staff permissions');
      }
      await refreshBusiness();
      showSuccess('Default Staff permissions saved! Staff sidebar & access updated immediately.');
    } catch (err: any) {
      showError(err.message || 'Failed to save staff permissions.');
    } finally {
      setSavingRoleMatrix(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !businessId) return;
    setInviteSubmitting(true);
    setInviteError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/invites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          role: inviteRole,
          roles: [inviteRole],
          invitedEmail: inviteEmail.trim() || undefined,
          expiresInDays: inviteExpiryDays,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to generate invitation link.');
      }

      const data = await res.json();
      setCreatedInviteUrl(data.invite.inviteUrl);
      showSuccess('Invitation link generated successfully!');
      await fetchInvites();
    } catch (err: any) {
      console.error('Failed to create invite:', err);
      setInviteError(err.message || 'Failed to generate invite link.');
      showError(err.message || 'Failed to generate invite link.');
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !businessId || !email) return;
    setSubmitting(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/staff', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          email,
          displayName,
          role,
          roles: [role],
          temporaryPassword: temporaryPassword || undefined,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to add staff member.');
      }

      const data = await res.json();
      setCreatedCredentials({
        email: email.trim(),
        password: data.temporaryPassword || temporaryPassword || 'Assigned Password',
        role: ROLE_DEFINITIONS[role]?.label || role,
        name: displayName || email.split('@')[0],
      });

      setModalOpen(false);
      setEmail('');
      setDisplayName('');
      setRole('staff');
      setTemporaryPassword('');
      showSuccess('Team member added successfully.');
      await fetchMembers();
    } catch (err: any) {
      console.error('Failed to add staff:', err);
      setError(err.message || 'Failed to add staff member.');
      showError(err.message || 'Failed to add staff member.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !businessId || !resetMember || !newPassword) return;
    if (newPassword.trim().length < 6) {
      showError('Password must be at least 6 characters long.');
      return;
    }
    setResetSubmitting(true);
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
          memberId: resetMember.id,
          newPassword: newPassword.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to reset password');
      }
      setCreatedCredentials({
        email: resetMember.userEmail,
        password: newPassword.trim(),
        role: ROLE_DEFINITIONS[normalizeBusinessRole(resetMember.role)].label,
        name: resetMember.userName || resetMember.userEmail.split('@')[0],
      });
      setResetModalOpen(false);
      setResetMember(null);
      setNewPassword('');
      showSuccess('Password reset successfully.');
    } catch (err: any) {
      showError(err.message || 'Error resetting password. Please try again.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleRemoveMember = async (memberId: string, memberEmail: string) => {
    if (!user || !businessId) return;
    if (!confirm(`Are you sure you want to remove ${memberEmail} from ${currentBusiness?.name}?`)) return;

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/staff?memberId=${encodeURIComponent(memberId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      if (res.ok) {
        showSuccess('Team member removed successfully.');
        await fetchMembers();
      } else {
        const errData = await res.json().catch(() => ({}));
        showError(errData.error || 'Failed to remove member.');
      }
    } catch (err: any) {
      console.error('Failed to delete member:', err);
      showError(err.message || 'Failed to remove member. Please try again.');
    }
  };

  return (
    <AdminGuard requiredPermission="MANAGE_STAFF">
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-stone-900 font-heading">
                Staff & Permissions Management
              </h1>
              <p className="text-sm text-stone-500 font-mono">
                Manage Owner & Staff access and approve checkboxes for what Staff can see in{' '}
                {currentBusiness?.name}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setCreatedInviteUrl(null);
                  setInviteCopied(false);
                  setInviteRole('staff');
                  setInviteModalOpen(true);
                }}
                className="px-3.5 py-2 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 font-semibold rounded-lg shadow-xs text-xs flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-emerald-800" />
                <span>Invite via Link</span>
              </button>
              <button
                onClick={() => {
                  setRole('staff');
                  setModalOpen(true);
                }}
                className="px-3.5 py-2 bg-[#087F5B] text-white font-semibold rounded-lg shadow-xs hover:bg-[#075E4A] transition-colors flex items-center gap-2 text-xs cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Staff Member</span>
              </button>
            </div>
          </div>

          {/* Primary Navigation Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3">
            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'members'
                  ? 'bg-[#0E2E25] text-white shadow-xs'
                  : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Team Directory ({members.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('roles')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'roles'
                  ? 'bg-[#0E2E25] text-white shadow-xs'
                  : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>What Staff Can See (Approve Checkboxes)</span>
            </button>
          </div>

          {activeTab === 'members' ? (
            <>
              {/* Strict Two Organization Roles Banner: Owner & Staff */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white p-4 border border-stone-200 rounded-xl shadow-xs flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300">
                        <ShieldCheck className="w-3.5 h-3.5" /> Owner
                      </span>
                      <span className="text-xs font-mono text-stone-500">
                        {members.filter((m) => normalizeBusinessRole(m.role) === 'owner').length} member(s)
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 mt-1">
                      Full administrative authority over business settings, pricing, financials, staff management, and all operational modules.
                    </p>
                  </div>
                </div>

                <div className="bg-white p-4 border border-stone-200 rounded-xl shadow-xs flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <ShieldCheck className="w-3.5 h-3.5" /> Staff
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('roles')}
                        className="text-xs font-bold text-emerald-800 hover:text-emerald-950 underline underline-offset-2 cursor-pointer"
                      >
                        Approve What Staff Can See →
                      </button>
                    </div>
                    <p className="text-xs text-stone-600 mt-1">
                      Team members whose visible sidebar pages and allowed actions (bookings, fleet, loyalty, POS, reports, etc.) are approved by the Owner via checkboxes.
                    </p>
                  </div>
                </div>
              </div>

              {/* Members Table */}
              <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
                <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-sm text-stone-800 uppercase tracking-wider">
                      Active Organization Members ({members.length})
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Click <strong>Approve What Staff Can See</strong> on any staff member to check or uncheck their allowed sidebar pages and permissions.
                    </p>
                  </div>
                  <button
                    onClick={fetchMembers}
                    className="p-1.5 rounded hover:bg-stone-100 text-stone-400 hover:text-stone-600 transition-colors cursor-pointer"
                    title="Refresh"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>

                {loading ? (
                  <div className="p-12 text-center">
                    <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
                    <p className="text-xs text-stone-400 font-mono">Loading team members...</p>
                  </div>
                ) : members.length === 0 ? (
                  <div className="p-12 text-center text-xs text-stone-400">
                    No team members found. Add a team member above.
                  </div>
                ) : (
                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="min-w-full divide-y divide-stone-100 text-xs">
                      <thead className="bg-stone-50/70">
                        <tr>
                          <th className="px-6 py-3 text-left font-semibold text-stone-500 uppercase tracking-wider">
                            Member
                          </th>
                          <th className="px-6 py-3 text-left font-semibold text-stone-500 uppercase tracking-wider">
                            Role (Owner / Staff)
                          </th>
                          <th className="px-6 py-3 text-left font-semibold text-stone-500 uppercase tracking-wider">
                            Approved Sidebar Pages & Permissions
                          </th>
                          <th className="px-6 py-3 text-left font-semibold text-stone-500 uppercase tracking-wider">
                            Status
                          </th>
                          <th className="px-6 py-3 text-right font-semibold text-stone-500 uppercase tracking-wider">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {members.map((m) => {
                          const normalizedRole = normalizeBusinessRole(m.role);
                          const effectivePerms = resolveEffectivePermissions(m, orgRoleOverrides);
                          const visiblePages = PERMISSION_GROUPS.flatMap((g) => g.permissions)
                            .filter((p) => p.isSidebarView && effectivePerms.includes(p.key))
                            .map((p) => p.label.replace(/^View\s+/i, '').replace(/\s+Page$/i, ''));

                          return (
                            <tr key={m.id} className="hover:bg-stone-50/50">
                              <td className="px-6 py-4 whitespace-nowrap">
                                <div className="font-bold text-stone-900">
                                  {m.userName || m.userEmail.split('@')[0]}
                                </div>
                                <div className="text-stone-400 font-mono flex items-center gap-1 mt-0.5">
                                  <Mail className="w-3 h-3" /> {m.userEmail}
                                </div>
                              </td>

                              <td className="px-6 py-4 whitespace-nowrap">
                                {canManageStaff && m.userId !== user?.uid ? (
                                  <select
                                    value={normalizedRole}
                                    onChange={(e) =>
                                      handleRoleChange(m, e.target.value as BusinessRole)
                                    }
                                    className="px-2.5 py-1.5 border border-stone-200 rounded-lg font-bold text-xs bg-white focus:ring-1 focus:ring-[#087F5B] cursor-pointer"
                                  >
                                    <option value="staff">Staff</option>
                                    <option value="owner">Owner</option>
                                  </select>
                                ) : (
                                  <span
                                    className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border font-mono ${ROLE_DEFINITIONS[normalizedRole].badgeClass}`}
                                  >
                                    {ROLE_DEFINITIONS[normalizedRole].label}
                                  </span>
                                )}
                              </td>

                              <td className="px-6 py-4">
                                {normalizedRole === 'owner' ? (
                                  <span className="text-xs font-semibold text-amber-800">
                                    Full Owner Access (All Pages & Permissions)
                                  </span>
                                ) : (
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap gap-1">
                                      {visiblePages.slice(0, 6).map((pageName) => (
                                        <span
                                          key={pageName}
                                          className="px-2 py-0.5 bg-stone-100 text-stone-700 rounded text-[10px] font-semibold border border-stone-200"
                                        >
                                          {pageName}
                                        </span>
                                      ))}
                                      {visiblePages.length > 6 && (
                                        <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 rounded text-[10px] font-bold border border-emerald-200">
                                          +{visiblePages.length - 6} more
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => openMemberPermissionsModal(m)}
                                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                      >
                                        <Eye className="w-3.5 h-3.5 text-emerald-700" />
                                        <span>
                                          Approve What They Can See ({effectivePerms.length} checked)
                                        </span>
                                      </button>
                                      {m.useCustomPermissions && (
                                        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                                          Custom Checkboxes
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </td>

                              <td className="px-6 py-4 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                                  {m.status}
                                </span>
                              </td>

                              <td className="px-6 py-4 text-right whitespace-nowrap">
                                {canManageStaff && (
                                  <div className="flex justify-end items-center gap-1.5">
                                    {normalizedRole === 'staff' && (
                                      <button
                                        onClick={() => openMemberPermissionsModal(m)}
                                        className="p-1.5 rounded hover:bg-emerald-50 text-stone-500 hover:text-emerald-800 transition-colors cursor-pointer"
                                        title="Approve Permissions Checkboxes"
                                      >
                                        <SlidersHorizontal className="w-4 h-4" />
                                      </button>
                                    )}
                                    {m.userId !== user?.uid && (
                                      <>
                                        <button
                                          onClick={() => {
                                            setResetMember(m);
                                            setNewPassword('');
                                            setResetModalOpen(true);
                                          }}
                                          className="p-1.5 rounded hover:bg-stone-100 text-stone-400 hover:text-stone-700 transition-colors cursor-pointer"
                                          title="Reset Password"
                                        >
                                          <KeyRound className="w-4 h-4 text-amber-600" />
                                        </button>
                                        <button
                                          onClick={() => handleRemoveMember(m.id, m.userEmail)}
                                          className="p-1.5 rounded hover:bg-red-50 text-stone-400 hover:text-red-600 transition-colors cursor-pointer"
                                          title="Remove from team"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Pending Team Invitations Section */}
              <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
                <div className="p-4 border-b border-stone-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-emerald-800" />
                      Pending Organization Invitations
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Shareable invite links generated for prospective staff members.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setCreatedInviteUrl(null);
                      setInviteCopied(false);
                      setInviteRole('staff');
                      setInviteModalOpen(true);
                    }}
                    className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold hover:bg-emerald-100 transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Invite Link
                  </button>
                </div>

                {invites.length === 0 ? (
                  <div className="p-8 text-center text-xs text-stone-500 space-y-1">
                    <p>No active or pending invitation links.</p>
                    <p className="text-stone-400">
                      Click &ldquo;New Invite Link&rdquo; above to invite staff members to{' '}
                      {currentBusiness?.name}.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50 text-stone-400 uppercase font-semibold">
                        <tr>
                          <th className="px-4 py-2.5 text-left">Role</th>
                          <th className="px-4 py-2.5 text-left">Invited Recipient</th>
                          <th className="px-4 py-2.5 text-left">Status</th>
                          <th className="px-4 py-2.5 text-left">Expires</th>
                          <th className="px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {invites.map((inv) => {
                          const r = normalizeBusinessRole(inv.role);
                          return (
                            <tr key={inv.id} className="hover:bg-stone-50/50">
                              <td className="px-4 py-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${ROLE_DEFINITIONS[r].badgeClass}`}
                                >
                                  {ROLE_DEFINITIONS[r].label}
                                </span>
                              </td>
                              <td className="px-4 py-3 font-mono text-stone-600">
                                {inv.invitedEmail || 'Any team member with link'}
                              </td>
                              <td className="px-4 py-3">
                                {inv.status === 'accepted' ? (
                                  <div>
                                    <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200">
                                      Accepted
                                    </span>
                                    {(inv.acceptedName || inv.acceptedEmail) && (
                                      <p className="text-[11px] font-bold text-stone-900 mt-1">
                                        {inv.acceptedName || inv.acceptedEmail}
                                      </p>
                                    )}
                                    {inv.acceptedEmail && inv.acceptedName && (
                                      <p className="text-[10px] text-stone-500 font-mono">{inv.acceptedEmail}</p>
                                    )}
                                    {inv.acceptedAt && (
                                      <p className="text-[9px] text-stone-400 mt-0.5">
                                        {format(new Date(inv.acceptedAt), 'dd MMM yyyy, HH:mm')}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                                      inv.status === 'expired'
                                        ? 'bg-stone-100 text-stone-500 border border-stone-200'
                                        : 'bg-blue-50 text-blue-800 border border-blue-200'
                                    }`}
                                  >
                                    {inv.status}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-stone-500 font-mono">
                                {inv.expiresAt
                                  ? format(
                                      inv.expiresAt?.toDate ? inv.expiresAt.toDate() : new Date(inv.expiresAt),
                                      'dd MMM yyyy'
                                    )
                                  : '7 Days'}
                              </td>
                              <td className="px-4 py-3 text-right">
                                {inv.status === 'pending' && (
                                  <button
                                    onClick={() => {
                                      const url = inv.inviteUrl || `${window.location.origin}/join/${inv.id}`;
                                      navigator.clipboard.writeText(url);
                                      showSuccess('Invite link copied to clipboard!');
                                    }}
                                    className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Copy className="w-3 h-3" /> Copy Link
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* TAB 2: APPROVE WHAT STAFF CAN SEE & DO (CHECKBOXES) */
            <div className="bg-white border border-stone-200 rounded-2xl shadow-xs overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-stone-200 bg-stone-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-emerald-800" />
                    Approve What Staff Can See & Do ({defaultStaffEffectivePerms.length} Checked)
                  </h2>
                  <p className="text-xs text-stone-500 mt-1">
                    Click the checkboxes below to approve which sidebar pages and actions your <strong>Staff</strong> members can access across {currentBusiness?.name}.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const orgGroupCheckoutAllOn = GROUP_CHECKOUT_PERMISSIONS.every((p) =>
                      defaultStaffEffectivePerms.includes(p)
                    );
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          toggleAllGroupInDefaultStaff(
                            GROUP_CHECKOUT_PERMISSIONS,
                            !orgGroupCheckoutAllOn
                          )
                        }
                        className={`px-3 py-2 border rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                          orgGroupCheckoutAllOn
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                            : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>
                          Group Check-Out Access: {orgGroupCheckoutAllOn ? 'Full On' : 'Off / Partial'}
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={handleResetDefaultStaffPermissions}
                    className="px-3 py-2 bg-white border border-stone-300 hover:bg-stone-100 text-stone-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset to Default</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingRoleMatrix}
                    onClick={handleSaveDefaultStaffPermissions}
                    className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {savingRoleMatrix ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Save Approved Staff Permissions</span>
                  </button>
                </div>
              </div>

              {/* Permission Groups Checkboxes Grid */}
              <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
                {PERMISSION_GROUPS.map((group) => {
                  const groupKeys = group.permissions.map((p) => p.key);
                  const checkedInGroup = groupKeys.filter((k) =>
                    defaultStaffEffectivePerms.includes(k)
                  ).length;
                  const allChecked = checkedInGroup === groupKeys.length;

                  return (
                    <div
                      key={group.id}
                      className="border border-stone-200 rounded-xl overflow-hidden bg-white shadow-2xs"
                    >
                      <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider">
                            {group.title}
                          </h4>
                          <p className="text-[11px] text-stone-500">{group.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleAllGroupInDefaultStaff(groupKeys, !allChecked)}
                          className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 whitespace-nowrap cursor-pointer"
                        >
                          {allChecked ? 'Uncheck All' : 'Check All'}
                        </button>
                      </div>

                      <div className="divide-y divide-stone-100">
                        {group.permissions.map((perm) => {
                          const isChecked = defaultStaffEffectivePerms.includes(perm.key);
                          return (
                            <label
                              key={perm.key}
                              className={`flex items-start gap-3 px-4 py-3 transition-colors cursor-pointer ${
                                isChecked ? 'bg-emerald-50/30' : 'bg-white hover:bg-stone-50/70'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleDefaultStaffPermission(perm.key)}
                                className="mt-0.5 w-4 h-4 rounded text-[#087F5B] focus:ring-[#087F5B] cursor-pointer"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-bold text-stone-900">
                                    {perm.label}
                                  </span>
                                  {perm.isSidebarView && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                                      Sidebar Page
                                    </span>
                                  )}
                                  {perm.dependsOn && perm.dependsOn.length > 0 && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                      Requires:{' '}
                                      {perm.dependsOn
                                        .map((d) => PERMISSION_META_BY_KEY[d]?.label || d)
                                        .join(' + ')}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                                  {perm.description}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* PER-STAFF MEMBER PERMISSIONS CHECKBOXES MODAL */}
        {editingMember && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-900/60 backdrop-blur-xs">
            <div className="bg-white border border-stone-200 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50">
                <div>
                  <h3 className="font-bold text-stone-900 text-sm sm:text-base flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#087F5B]" />
                    <span>
                      Approve What {editingMember.userName || editingMember.userEmail.split('@')[0]} Can See & Do
                    </span>
                  </h3>
                  <p className="text-xs text-stone-500 font-mono mt-0.5">
                    {editingMember.userEmail}
                  </p>
                </div>
                <button
                  onClick={() => setEditingMember(null)}
                  className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="p-5 overflow-y-auto space-y-5 flex-1">
                {/* Role Selection: Strictly Owner or Staff */}
                <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider">
                      Organization Role
                    </h4>
                    <p className="text-[11px] text-stone-500">
                      Choose whether this team member is an <strong>Owner</strong> or <strong>Staff</strong>.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(['staff', 'owner'] as BusinessRole[]).map((rKey) => {
                      const active = memberDraftRole === rKey;
                      const isSelfOwner =
                        editingMember.userId === user?.uid && rKey !== 'owner';
                      return (
                        <button
                          key={rKey}
                          type="button"
                          disabled={isSelfOwner}
                          onClick={() => setMemberDraftRole(rKey)}
                          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0E2E25] text-white border-[#0E2E25]'
                              : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                          } ${isSelfOwner ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          {ROLE_DEFINITIONS[rKey].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Permission Checkboxes */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-stone-900 uppercase tracking-wider">
                        Checkboxes for What This Staff Member Can See ({memberDraftRole === 'owner' ? 'All' : memberDraftPerms.length} Approved)
                      </h4>
                      <p className="text-[11px] text-stone-500">
                        Check or uncheck any box below to approve or hide specific sidebar pages and actions for this staff member.
                      </p>
                    </div>
                    {memberDraftRole === 'staff' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {(() => {
                          const memberGroupCheckoutAllOn = GROUP_CHECKOUT_PERMISSIONS.every((p) =>
                            memberDraftPerms.includes(p)
                          );
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                toggleAllGroupInMemberModal(
                                  GROUP_CHECKOUT_PERMISSIONS,
                                  !memberGroupCheckoutAllOn
                                )
                              }
                              className={`px-3 py-1.5 border rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                                memberGroupCheckoutAllOn
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                                  : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'
                              }`}
                            >
                              <Users className="w-3.5 h-3.5" />
                              <span>
                                Group Check-Out:{' '}
                                {memberGroupCheckoutAllOn ? 'Full On' : 'Grant All'}
                              </span>
                            </button>
                          );
                        })()}
                        {memberUseCustomPerms && (
                          <button
                            type="button"
                            onClick={resetDraftMemberToStaffDefaults}
                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg text-[11px] font-bold flex items-center gap-1.5 self-start cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset to Default Staff Checkboxes</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {PERMISSION_GROUPS.map((group) => {
                      const groupKeys = group.permissions.map((p) => p.key);
                      const checkedInGroup = groupKeys.filter(
                        (k) => memberDraftRole === 'owner' || memberDraftPerms.includes(k)
                      ).length;
                      const allChecked = checkedInGroup === groupKeys.length;

                      return (
                        <div
                          key={group.id}
                          className="border border-stone-200 rounded-xl overflow-hidden bg-white"
                        >
                          <div className="px-3.5 py-2.5 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
                            <h5 className="text-xs font-bold text-stone-800">{group.title}</h5>
                            {memberDraftRole === 'staff' && (
                              <button
                                type="button"
                                onClick={() => toggleAllGroupInMemberModal(groupKeys, !allChecked)}
                                className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
                              >
                                {allChecked ? 'Uncheck All' : 'Check All'}
                              </button>
                            )}
                          </div>
                          <div className="divide-y divide-stone-100">
                            {group.permissions.map((perm) => {
                              const isChecked =
                                memberDraftRole === 'owner' ||
                                memberDraftPerms.includes(perm.key);
                              return (
                                <label
                                  key={perm.key}
                                  className={`flex items-start gap-2.5 px-3.5 py-2.5 text-xs transition-colors ${
                                    isChecked ? 'bg-emerald-50/30' : 'bg-white hover:bg-stone-50'
                                  } ${
                                    memberDraftRole === 'owner'
                                      ? 'cursor-not-allowed opacity-80'
                                      : 'cursor-pointer'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={memberDraftRole === 'owner'}
                                    onChange={() => toggleDraftMemberPerm(perm.key)}
                                    className="mt-0.5 w-4 h-4 rounded text-[#087F5B] focus:ring-[#087F5B] cursor-pointer"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-semibold text-stone-900">
                                        {perm.label}
                                      </span>
                                      {perm.isSidebarView && (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-blue-50 text-blue-700 border border-blue-200">
                                          Sidebar Page
                                        </span>
                                      )}
                                      {perm.dependsOn && perm.dependsOn.length > 0 && (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                          Requires:{' '}
                                          {perm.dependsOn
                                            .map((d) => PERMISSION_META_BY_KEY[d]?.label || d)
                                            .join(' + ')}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-stone-500 mt-0.5">
                                      {perm.description}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex items-center justify-between gap-3">
                <div className="text-xs text-stone-500">
                  {memberDraftRole === 'owner' ? (
                    <span>Owner has full access to all pages and settings</span>
                  ) : memberUseCustomPerms ? (
                    <span className="text-amber-800 font-semibold">
                      Custom checkboxes approved for this staff member
                    </span>
                  ) : (
                    <span>Using organization default Staff checkboxes</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingMember(null)}
                    className="px-4 py-2 border border-stone-300 rounded-xl text-xs font-semibold text-stone-700 hover:bg-stone-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingMemberPerms}
                    onClick={handleSaveMemberPermissions}
                    className="px-5 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {savingMemberPerms ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Approve & Save Access</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Credentials Created/Reset Success Modal */}
        {createdCredentials && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
            <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-2xl max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-150">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-2">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="text-center">
                <h3 className="font-bold text-stone-900 text-base">Staff Credentials Configured</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Share these login credentials directly with your staff member.
                </p>
              </div>

              <div className="bg-stone-50 p-4 rounded-xl border border-stone-200 space-y-2.5 text-xs">
                <div>
                  <span className="text-stone-400 uppercase font-semibold text-[10px] tracking-wider block">
                    Staff Name:
                  </span>
                  <span className="font-bold text-stone-900">{createdCredentials.name}</span>
                </div>
                <div>
                  <span className="text-stone-400 uppercase font-semibold text-[10px] tracking-wider block">
                    Email (Login):
                  </span>
                  <span className="font-mono font-bold text-stone-900">{createdCredentials.email}</span>
                </div>
                <div>
                  <span className="text-stone-400 uppercase font-semibold text-[10px] tracking-wider block">
                    Password:
                  </span>
                  <span className="font-mono font-bold text-emerald-800 text-sm bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block mt-0.5">
                    {createdCredentials.password}
                  </span>
                </div>
                <div>
                  <span className="text-stone-400 uppercase font-semibold text-[10px] tracking-wider block">
                    Role:
                  </span>
                  <span className="font-bold text-stone-700 uppercase font-mono">
                    {createdCredentials.role}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const text = `CycleFlow Staff Login Credentials:\nEmail: ${createdCredentials.email}\nPassword: ${createdCredentials.password}\nRole: ${createdCredentials.role}\nLogin URL: ${window.location.origin}/login`;
                    navigator.clipboard.writeText(text);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4" /> Copied to Clipboard!
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" /> Copy Login Details
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setCreatedCredentials(null)}
                  className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Reset Password Modal */}
        {resetModalOpen && resetMember && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
            <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-2xl max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="font-bold text-stone-900 flex items-center gap-2 text-sm">
                  <KeyRound className="w-4 h-4 text-amber-600" />
                  Reset Staff Password
                </h3>
                <button
                  onClick={() => setResetModalOpen(false)}
                  className="p-1 rounded hover:bg-stone-100 text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs text-stone-600 bg-stone-50 p-3 rounded-lg border border-stone-200">
                Resetting password for:{' '}
                <strong className="text-stone-900 font-mono">{resetMember.userEmail}</strong> (
                {resetMember.userName || 'Staff'})
              </div>

              <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">
                    New Password (Min 6 chars) *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password (e.g. Cycle2026!)"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono focus:ring-1 focus:ring-emerald-800"
                  />
                </div>

                <div className="flex items-center justify-end space-x-2 pt-2 border-t border-stone-100">
                  <button
                    type="button"
                    onClick={() => setResetModalOpen(false)}
                    className="px-4 py-2 border border-stone-200 rounded-lg text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-xs transition-colors disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {resetSubmitting ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Save New Password
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Add Team Member Modal (Owner / Staff Only) */}
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs">
            <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xl max-w-md w-full space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="font-bold text-stone-900 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#087F5B]" />
                  Add Team Member
                </h3>
                <button
                  onClick={() => setModalOpen(false)}
                  className="p-1 rounded hover:bg-stone-100 text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <div className="p-3 rounded bg-red-50 border border-red-100 text-red-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleAddMember} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@organization.com"
                    className="w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">
                    Full Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">
                    Access Role *
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as BusinessRole)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white focus:ring-1 focus:ring-[#087F5B]"
                  >
                    <option value="staff">Staff</option>
                    <option value="owner">Owner</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">
                    Temporary Password
                  </label>
                  <input
                    type="text"
                    minLength={6}
                    value={temporaryPassword}
                    onChange={(e) => setTemporaryPassword(e.target.value)}
                    placeholder="Leave empty to auto-generate"
                    className="w-full px-3 py-2 border border-stone-300 rounded-md text-sm font-mono focus:ring-1 focus:ring-[#087F5B]"
                  />
                  <p className="text-[10px] text-stone-400 mt-1">
                    If the user is new to CycleFlow, they will sign in with this password.
                  </p>
                </div>

                <div className="flex items-center justify-end space-x-3 pt-3 border-t border-stone-100">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 border border-stone-200 rounded-md text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 bg-[#087F5B] text-white font-semibold rounded-md text-xs hover:bg-[#075E4A] transition-colors disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {submitting ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Add to Team
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Shareable Invite Link Modal (Owner / Staff Only) */}
        {inviteModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs">
            <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-2xl max-w-md w-full space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                <h3 className="font-bold text-stone-900 flex items-center gap-2 text-sm">
                  <Share2 className="w-4 h-4 text-emerald-800" />
                  Generate Team Invitation Link
                </h3>
                <button
                  onClick={() => setInviteModalOpen(false)}
                  className="p-1 rounded hover:bg-stone-100 text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {inviteError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{inviteError}</span>
                </div>
              )}

              {createdInviteUrl ? (
                <div className="space-y-4 text-center py-2">
                  <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-bold text-stone-900 text-sm">Invitation Link Ready!</h4>
                    <p className="text-xs text-stone-500">
                      Send this link to the team member. When they open it, CycleFlow will register them into{' '}
                      {currentBusiness?.name} as <strong>{ROLE_DEFINITIONS[inviteRole].label}</strong>.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 p-2 bg-stone-50 border border-stone-200 rounded-xl">
                    <input
                      type="text"
                      readOnly
                      value={createdInviteUrl}
                      className="flex-1 bg-transparent text-xs font-mono text-stone-800 select-all outline-none truncate"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(createdInviteUrl);
                        setInviteCopied(true);
                        setTimeout(() => setInviteCopied(false), 2000);
                      }}
                      className="px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                    >
                      {inviteCopied ? 'Copied!' : 'Copy'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setCreatedInviteUrl(null);
                      setInviteModalOpen(false);
                    }}
                    className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <form onSubmit={handleCreateInvite} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Role to Assign *
                    </label>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as BusinessRole)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                    >
                      <option value="staff">Staff</option>
                      <option value="owner">Owner</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Restrict to Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="e.g. staff@example.com (Leave blank for anyone with link)"
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                    />
                    <p className="text-[10px] text-stone-400 mt-1">
                      If provided, only someone logging in with this specific email address can accept.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Link Expiration
                    </label>
                    <select
                      value={inviteExpiryDays}
                      onChange={(e) => setInviteExpiryDays(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                    >
                      <option value={7}>Expires in 7 days</option>
                      <option value={14}>Expires in 14 days</option>
                      <option value={30}>Expires in 30 days</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100">
                    <button
                      type="button"
                      onClick={() => setInviteModalOpen(false)}
                      className="px-4 py-2 border border-stone-200 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={inviteSubmitting}
                      className="px-5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {inviteSubmitting ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Share2 className="w-3.5 h-3.5" />
                      )}
                      <span>Generate Invite Link</span>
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
