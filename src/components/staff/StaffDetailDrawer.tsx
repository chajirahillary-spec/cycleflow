'use client';

import React, { useMemo, useState } from 'react';
import { BusinessMember, BusinessRole } from '@/lib/types';
import {
  Permission,
  PERMISSION_GROUPS,
  PERMISSION_META_BY_KEY,
  STAFF_ROLE_TEMPLATES,
  applyPermissionGroupToggle,
  applyPermissionToggle,
  getRolePermissions,
  normalizeBusinessRole,
  resolveDefaultOperatorRoute,
  resolveEffectivePermissions,
} from '@/lib/permissions';
import {
  X,
  ShieldCheck,
  ShieldAlert,
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  Sparkles,
  UserCheck,
  Ban,
  PlayCircle,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

interface StaffDetailDrawerProps {
  member: BusinessMember | null;
  orgRoleOverrides?: Partial<Record<string, string[]>> | null;
  currentBusiness?: { cmsApproved?: boolean | null; settings?: { modules?: { websiteCms?: boolean } } } | null;
  isCurrentUserOwnerOrPlatform: boolean;
  canManageAccessControl: boolean;
  canManageStaff: boolean;
  currentUserId?: string;
  onClose: () => void;
  onSaveMember: (payload: {
    memberId: string;
    role: BusinessRole;
    useCustomPermissions: boolean;
    customPermissions: Permission[];
    roleTemplateId?: string;
  }) => Promise<boolean>;
  onToggleSuspend: (member: BusinessMember) => Promise<void>;
}

export default function StaffDetailDrawer({
  member,
  orgRoleOverrides,
  currentBusiness,
  isCurrentUserOwnerOrPlatform,
  canManageAccessControl,
  canManageStaff,
  currentUserId,
  onClose,
  onSaveMember,
  onToggleSuspend,
}: StaffDetailDrawerProps) {
  const orgDefaultPerms = useMemo(
    () => getRolePermissions('staff', orgRoleOverrides),
    [orgRoleOverrides]
  );

  const [draftRole, setDraftRole] = useState<BusinessRole>(() =>
    member ? normalizeBusinessRole(member.role) : 'staff'
  );
  const [draftUseCustom, setDraftUseCustom] = useState<boolean>(() =>
    Boolean(member?.useCustomPermissions)
  );
  const [draftPerms, setDraftPerms] = useState<Permission[]>(() =>
    member ? resolveEffectivePermissions(member, orgRoleOverrides) : []
  );
  const [draftTemplateId, setDraftTemplateId] = useState<string>(
    () => member?.roleTemplateId || ''
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const effective = member ? resolveEffectivePermissions(member, orgRoleOverrides) : [];
    const initOpen: Record<string, boolean> = {};
    for (const grp of PERMISSION_GROUPS) {
      initOpen[grp.id] = grp.permissions.some((p) => effective.includes(p.key));
    }
    return initOpen;
  });
  const [saving, setSaving] = useState(false);

  const effectiveDraftPerms = useMemo(() => {
    if (draftRole === 'owner') {
      return getRolePermissions('owner', orgRoleOverrides);
    }
    if (!draftUseCustom) {
      return orgDefaultPerms;
    }
    return draftPerms;
  }, [draftRole, draftUseCustom, draftPerms, orgDefaultPerms, orgRoleOverrides]);

  const defaultWorkspaceRoute = useMemo(
    () =>
      resolveDefaultOperatorRoute(
        (perm) => effectiveDraftPerms.includes(perm),
        currentBusiness,
        draftRole === 'owner'
      ),
    [effectiveDraftPerms, currentBusiness, draftRole]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (!member) return false;
    const origRole = normalizeBusinessRole(member.role);
    const origCustom = Boolean(member.useCustomPermissions);
    if (draftRole !== origRole) return true;
    if (draftRole === 'staff') {
      if (draftUseCustom !== origCustom) return true;
      if (draftUseCustom) {
        const origSet = new Set(resolveEffectivePermissions(member, orgRoleOverrides));
        if (origSet.size !== draftPerms.length) return true;
        for (const p of draftPerms) {
          if (!origSet.has(p)) return true;
        }
      }
    }
    return false;
  }, [member, draftRole, draftUseCustom, draftPerms, orgRoleOverrides]);

  if (!member) return null;

  const isTargetOwner = normalizeBusinessRole(member.role) === 'owner';
  const isSelf = member.userId === currentUserId;
  const readOnly =
    !canManageAccessControl ||
    (isTargetOwner && !isCurrentUserOwnerOrPlatform) ||
    isSelf;

  const sensitiveCount = effectiveDraftPerms.filter(
    (p) => Boolean(PERMISSION_META_BY_KEY[p]?.sensitive)
  ).length;

  const handleApplyTemplate = (templateId: string) => {
    setDraftTemplateId(templateId);
    if (templateId === '__org_default__') {
      setDraftUseCustom(false);
      setDraftPerms(orgDefaultPerms);
      return;
    }
    const tpl = STAFF_ROLE_TEMPLATES.find((t) => t.id === templateId);
    if (tpl) {
      setDraftUseCustom(true);
      setDraftPerms([...tpl.permissions]);
    }
  };

  const handleSave = async () => {
    if (readOnly || saving) return;
    setSaving(true);
    try {
      const ok = await onSaveMember({
        memberId: member.id,
        role: draftRole,
        useCustomPermissions: draftRole === 'owner' ? false : draftUseCustom,
        customPermissions: draftRole === 'owner' ? [] : draftUseCustom ? draftPerms : [],
        roleTemplateId: draftTemplateId && draftTemplateId !== '__org_default__' ? draftTemplateId : undefined,
      });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-stone-900/50 backdrop-blur-[2px] animate-in fade-in duration-150">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col border-l border-stone-200 animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-stone-200 bg-stone-50/80 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#174A3A] text-white font-bold text-sm flex items-center justify-center shrink-0">
              {(member.userName || member.userEmail || 'U').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-stone-900 font-heading truncate">
                  {member.userName || 'Team Member'}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    member.status === 'active'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {member.status || 'active'}
                </span>
              </div>
              <p className="text-xs text-stone-500 font-mono truncate">{member.userEmail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Account Access Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl border border-stone-200 bg-stone-50/50">
              <p className="text-[10px] font-bold uppercase text-stone-400 font-mono">Portal Landing</p>
              <p className="text-xs font-bold text-stone-900 font-mono mt-0.5">{defaultWorkspaceRoute}</p>
            </div>
            <div className="p-3 rounded-xl border border-stone-200 bg-stone-50/50">
              <p className="text-[10px] font-bold uppercase text-stone-400 font-mono">Active Capabilities</p>
              <p className="text-xs font-bold text-stone-900 mt-0.5">
                {draftRole === 'owner' ? 'All Organization Access' : `${effectiveDraftPerms.length} Permissions`}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-stone-200 bg-stone-50/50">
              <p className="text-[10px] font-bold uppercase text-stone-400 font-mono">Account Controls</p>
              {canManageStaff && !isSelf && !(isTargetOwner && !isCurrentUserOwnerOrPlatform) ? (
                <button
                  type="button"
                  onClick={() => void onToggleSuspend(member)}
                  className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                    member.status === 'suspended' ? 'text-emerald-700 hover:underline' : 'text-rose-700 hover:underline'
                  }`}
                >
                  {member.status === 'suspended' ? (
                    <>
                      <PlayCircle className="w-3.5 h-3.5" /> Restore Access
                    </>
                  ) : (
                    <>
                      <Ban className="w-3.5 h-3.5" /> Suspend Access
                    </>
                  )}
                </button>
              ) : (
                <p className="text-[11px] text-stone-500 mt-0.5">
                  {isSelf ? 'Your own account' : 'Locked by role'}
                </p>
              )}
            </div>
          </div>

          {readOnly && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Read-Only View</p>
                <p className="text-[11px] mt-0.5">
                  {isSelf
                    ? 'Self-modification of your own role or permissions is disabled for security.'
                    : isTargetOwner && !isCurrentUserOwnerOrPlatform
                    ? 'Only an Organization Owner or Platform Admin can modify an Owner account.'
                    : 'Modifying access control requires the Manage Access Control permission.'}
                </p>
              </div>
            </div>
          )}

          {/* 1. Primary Organization Role */}
          <div className="space-y-2.5">
            <label className="text-xs font-bold text-stone-800 uppercase tracking-wider font-mono block">
              Organization Role
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setDraftRole('staff')}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                  draftRole === 'staff'
                    ? 'border-[#174A3A] bg-emerald-50/60 ring-1 ring-[#174A3A]'
                    : 'border-stone-200 bg-white hover:bg-stone-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-[#087F5B]" /> Staff Member
                  </span>
                  {draftRole === 'staff' && <Check className="w-4 h-4 text-[#174A3A]" />}
                </div>
                <p className="text-[11px] text-stone-500 mt-1">
                  Scoped access using Organization Default permissions or custom overrides below.
                </p>
              </button>

              <button
                type="button"
                disabled={readOnly || !isCurrentUserOwnerOrPlatform}
                onClick={() => setDraftRole('owner')}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-50 ${
                  draftRole === 'owner'
                    ? 'border-amber-600 bg-amber-50/70 ring-1 ring-amber-600'
                    : 'border-stone-200 bg-white hover:bg-stone-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-700" /> Organization Owner
                  </span>
                  {draftRole === 'owner' && <Check className="w-4 h-4 text-amber-700" />}
                </div>
                <p className="text-[11px] text-stone-500 mt-1">
                  Full unrestricted control over all finances, settings, staff, and deletions.
                </p>
              </button>
            </div>
            {draftRole === 'owner' && !isTargetOwner && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-[11px] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Promoting this user to <strong>Owner</strong> grants full administrative &amp; financial authority across this organization.
                </span>
              </div>
            )}
          </div>

          {/* 2. Staff Permission Source & Categorized Matrix */}
          {draftRole === 'staff' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-stone-100">
                <div>
                  <h3 className="text-xs font-bold text-stone-800 uppercase tracking-wider font-mono">
                    Permission Mode &amp; Capabilities
                  </h3>
                  <p className="text-[11px] text-stone-500 mt-0.5">
                    Choose organization defaults or tailor specific capabilities cleanly by category.
                  </p>
                </div>
                {!readOnly && (
                  <select
                    value={draftUseCustom ? draftTemplateId || '' : '__org_default__'}
                    onChange={(e) => handleApplyTemplate(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                  >
                    <option value="">Quick Apply Preset…</option>
                    <option value="__org_default__">Inherit Org Staff Default ({orgDefaultPerms.length})</option>
                    {STAFF_ROLE_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({t.permissions.length} perms)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Org Default vs Custom Switcher */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    setDraftUseCustom(false);
                    setDraftPerms(orgDefaultPerms);
                  }}
                  className={`p-3 rounded-xl border text-left text-xs transition-all cursor-pointer disabled:opacity-60 ${
                    !draftUseCustom
                      ? 'border-[#174A3A] bg-emerald-50/50 font-bold text-stone-900'
                      : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span>Inherit Org Default</span>
                    {!draftUseCustom && <Check className="w-3.5 h-3.5 text-[#174A3A]" />}
                  </div>
                  <p className="text-[10px] font-normal text-stone-500 mt-0.5">
                    Tracks the organization&apos;s default Staff matrix ({orgDefaultPerms.length} perms).
                  </p>
                </button>

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => setDraftUseCustom(true)}
                  className={`p-3 rounded-xl border text-left text-xs transition-all cursor-pointer disabled:opacity-60 ${
                    draftUseCustom
                      ? 'border-indigo-600 bg-indigo-50/50 font-bold text-stone-900'
                      : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-600" /> Custom Override
                    </span>
                    {draftUseCustom && <Check className="w-3.5 h-3.5 text-indigo-700" />}
                  </div>
                  <p className="text-[10px] font-normal text-stone-500 mt-0.5">
                    Custom checkboxes tailored solely for this staff member ({draftPerms.length} selected).
                  </p>
                </button>
              </div>

              {sensitiveCount > 0 && draftUseCustom && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
                  <span>
                    Includes <strong>{sensitiveCount}</strong> sensitive financial, export, deletion, or access-control permission{sensitiveCount === 1 ? '' : 's'}.
                  </span>
                </div>
              )}

              {/* Categorized Permission Accordion */}
              <div className="space-y-2.5">
                {PERMISSION_GROUPS.map((group) => {
                  const isOpen = Boolean(expandedGroups[group.id]);
                  const activeInGroup = group.permissions.filter((p) =>
                    effectiveDraftPerms.includes(p.key)
                  ).length;
                  const allInGroup = activeInGroup === group.permissions.length;

                  return (
                    <div key={group.id} className="border border-stone-200 rounded-2xl overflow-hidden bg-white">
                      <div
                        className="px-4 py-3 bg-stone-50/80 flex items-center justify-between gap-2 cursor-pointer select-none"
                        onClick={() =>
                          setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                        }
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-stone-900 truncate">{group.title}</p>
                            <p className="text-[10px] text-stone-500 truncate">{group.description}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                              activeInGroup > 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-stone-200/70 text-stone-600'
                            }`}
                          >
                            {activeInGroup}/{group.permissions.length}
                          </span>
                          {!readOnly && draftUseCustom && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDraftPerms((prev) =>
                                  applyPermissionGroupToggle(
                                    prev,
                                    group.permissions.map((p) => p.key),
                                    !allInGroup
                                  ).permissions
                                );
                              }}
                              className="px-2 py-1 rounded-lg bg-white border border-stone-300 text-[10px] font-bold text-stone-700 hover:bg-stone-100 cursor-pointer"
                            >
                              {allInGroup ? 'Clear' : 'All'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isOpen && (
                        <div className="divide-y divide-stone-100">
                          {group.permissions.map((perm) => {
                            const checked = effectiveDraftPerms.includes(perm.key);
                            const disabled = readOnly || !draftUseCustom;
                            return (
                              <label
                                key={perm.key}
                                className={`px-4 py-2.5 flex items-start gap-3 text-xs ${
                                  disabled ? 'opacity-75 cursor-default' : 'hover:bg-stone-50/70 cursor-pointer'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={disabled}
                                  checked={checked}
                                  onChange={(e) => {
                                    if (disabled) return;
                                    setDraftPerms((prev) =>
                                      applyPermissionToggle(prev, perm.key, e.target.checked).permissions
                                    );
                                  }}
                                  className="mt-0.5 w-4 h-4 rounded accent-[#174A3A] cursor-pointer disabled:cursor-default"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-semibold text-stone-900">{perm.label}</span>
                                    {perm.isSidebarView && (
                                      <span className="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[9px] font-bold">
                                        Page Access
                                      </span>
                                    )}
                                    {perm.sensitive && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold">
                                        Sensitive
                                      </span>
                                    )}
                                    <span className="text-[9px] font-mono text-stone-400">
                                      {perm.key}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-stone-500 mt-0.5">{perm.description}</p>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-stone-200 bg-stone-50 flex items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-stone-500">
            {hasUnsavedChanges ? (
              <span className="font-semibold text-amber-700">Unsaved access changes</span>
            ) : (
              <span>No pending changes</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-stone-300 bg-white text-xs font-bold text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              Close
            </button>
            {!readOnly && (
              <button
                type="button"
                disabled={!hasUnsavedChanges || saving}
                onClick={() => void handleSave()}
                className="px-5 py-2 rounded-xl bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer shadow-xs"
              >
                {saving ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" /> Save Access Settings
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
