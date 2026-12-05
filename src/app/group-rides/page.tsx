'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import {
  Users, Bike, Calendar, MapPin, Plus, Trash2,
  RefreshCw, ChevronDown, ChevronUp, Play, CheckCircle2,
  XCircle, UserPlus, ArrowRight, AlertCircle, Clock,
  Activity, BarChart3,
} from 'lucide-react';

interface GroupRideAdmin {
  id: string;
  title: string;
  description: string;
  routeName: string;
  startLocationName: string;
  scheduledAt: string;
  distanceKm: number;
  estimatedDurationMinutes: number;
  maxParticipants: number;
  currentParticipantsCount: number;
  difficulty: string;
  status: string;
  organizerName: string;
  organizerPhone: string;
  coverImageUrl?: string | null;
  createdAt: string;
}

interface RideMember {
  id: string;
  customerName: string;
  customerPhone: string;
  customerPhoneMasked: string;
  role: string;
  joinedAt: string;
  selectedBikeCode?: string | null;
}

const STATUS_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  PUBLISHED: { bg: 'bg-emerald-100', text: 'text-emerald-800', label: 'Open' },
  FULL: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Full' },
  IN_PROGRESS: { bg: 'bg-indigo-100', text: 'text-indigo-800', label: 'In Progress' },
  COMPLETED: { bg: 'bg-stone-100', text: 'text-stone-700', label: 'Completed' },
  CANCELLED: { bg: 'bg-rose-100', text: 'text-rose-700', label: 'Cancelled' },
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-KE', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function AdminGroupRidesContent() {
  const { user } = useAuth();
  const { currentBusiness, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const slug = currentBusiness?.slug || '';

  const businessId = currentBusiness?.id || '';

  const getAuthHeaders = useCallback(async (withJson = false): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {};
    if (withJson) headers['Content-Type'] = 'application/json';
    if (businessId) headers['x-business-id'] = businessId;
    if (user) {
      try {
        const token = await getFastIdToken(user);
        if (token) headers['Authorization'] = `Bearer ${token}`;
      } catch {
        // Ignore token errors
      }
    }
    return headers;
  }, [user, businessId]);

  const [rides, setRides] = useState<GroupRideAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedRideId, setExpandedRideId] = useState<string | null>(null);
  const [rideMembers, setRideMembers] = useState<Record<string, RideMember[]>>({});
  const [loadingMembers, setLoadingMembers] = useState<string | null>(null);
  const [deletingRideId, setDeletingRideId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  // Add member form state
  const [addMemberRideId, setAddMemberRideId] = useState<string | null>(null);
  const [addMemberPhone, setAddMemberPhone] = useState('');
  const [addMemberName, setAddMemberName] = useState('');
  const [addingMember, setAddingMember] = useState(false);

  const fetchRides = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides?status=ALL&limit=100`);
      if (!res.ok) throw new Error('Failed to load rides');
      const data = await res.json();
      setRides(data.rides || []);
    } catch {
      showError('Failed to load group rides');
    } finally {
      setLoading(false);
    }
  }, [slug, showError]);

  useEffect(() => { fetchRides(); }, [fetchRides]);

  const fetchMembers = async (rideId: string) => {
    if (rideMembers[rideId]) {
      setExpandedRideId(expandedRideId === rideId ? null : rideId);
      return;
    }
    setLoadingMembers(rideId);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}`);
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      setRideMembers((prev) => ({ ...prev, [rideId]: data.members || [] }));
      setExpandedRideId(rideId);
    } catch {
      showError('Failed to load members');
    } finally {
      setLoadingMembers(null);
    }
  };

  const handleDeleteRide = async (ride: GroupRideAdmin) => {
    if (!confirm(`Delete "${ride.title}"? This cannot be undone.`)) return;
    setDeletingRideId(ride.id);
    try {
      const headers = await getAuthHeaders(false);
      const res = await fetch(`/api/portal/${slug}/group-rides/${ride.id}`, { method: 'DELETE', headers });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed to delete');
      }
      showSuccess(`"${ride.title}" deleted.`);
      fetchRides();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Error deleting ride');
    } finally {
      setDeletingRideId(null);
    }
  };

  const handleStatusChange = async (rideId: string, action: 'start' | 'complete' | 'cancel') => {
    let reason = '';
    if (action === 'cancel') {
      const r = prompt('Reason for cancellation:');
      if (r === null) return;
      reason = r;
    }
    setUpdatingStatusId(rideId);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ action, adminOverride: true, cancellationReason: reason }),
      });
      if (!res.ok) throw new Error('Failed');
      showSuccess('Ride status updated.');
      fetchRides();
    } catch {
      showError('Failed to update status');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleAddMember = async (rideId: string) => {
    if (!addMemberPhone || !addMemberName) return;
    setAddingMember(true);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/join`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerPhone: addMemberPhone,
          customerName: addMemberName,
          safetyGuidelineVersion: 1,
          adminOverride: true,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed to add member');
      }
      showSuccess(`${addMemberName} added to ride.`);
      setAddMemberRideId(null);
      setAddMemberPhone('');
      setAddMemberName('');
      // Refresh members and ride list in parallel
      await Promise.all([
        fetch(`/api/portal/${slug}/group-rides/${rideId}`).then(async (refreshed) => {
          if (refreshed.ok) {
            const d = await refreshed.json();
            setRideMembers((prev) => ({ ...prev, [rideId]: d.members || [] }));
          }
        }),
        fetchRides(),
      ]);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Error adding member');
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveMember = async (rideId: string, memberPhone: string, memberName: string) => {
    if (!confirm(`Remove ${memberName} from this ride?`)) return;
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/leave`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ customerPhone: memberPhone, adminOverride: true }),
      });
      if (!res.ok) throw new Error('Failed');
      showSuccess(`${memberName} removed from ride.`);
      await Promise.all([
        fetch(`/api/portal/${slug}/group-rides/${rideId}`).then(async (refreshed) => {
          if (refreshed.ok) {
            const d = await refreshed.json();
            setRideMembers((prev) => ({ ...prev, [rideId]: d.members || [] }));
          }
        }),
        fetchRides(),
      ]);
    } catch {
      showError('Failed to remove member');
    }
  };

  const activeRides = rides.filter((r) => ['PUBLISHED', 'IN_PROGRESS', 'FULL'].includes(r.status));
  const totalParticipants = rides.reduce((sum, r) => sum + r.currentParticipantsCount, 0);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-stone-900">Group Rides</h1>
          <p className="text-xs text-stone-500 mt-0.5">Manage all community group rides for your station.</p>
        </div>
        <button
          type="button"
          onClick={fetchRides}
          className="self-start sm:self-center p-2.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-600 transition-all cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold">Total Rides</p>
          <p className="text-2xl font-bold text-stone-900 mt-1">{rides.length}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold">Active</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{activeRides.length}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] text-stone-500 uppercase tracking-wider font-semibold">Participants</p>
          <p className="text-2xl font-bold text-stone-900 mt-1">{totalParticipants}</p>
        </div>
      </div>

      {/* Rides List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-stone-200 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : rides.length === 0 ? (
        <div className="py-16 text-center bg-white border border-stone-200 rounded-2xl">
          <Users className="w-10 h-10 text-stone-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-stone-800">No group rides yet</h3>
          <p className="text-xs text-stone-500 mt-1">Group rides created by customers will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rides.map((ride) => {
            const statusCfg = STATUS_STYLES[ride.status] || STATUS_STYLES.PUBLISHED;
            const isExpanded = expandedRideId === ride.id;
            const members = rideMembers[ride.id] || [];
            const isAddingToThisRide = addMemberRideId === ride.id;

            return (
              <div key={ride.id} className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
                {/* Ride header row */}
                <div className="p-4">
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-stone-900 truncate">{ride.title}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusCfg.bg} ${statusCfg.text}`}>
                          {statusCfg.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-stone-500">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatDate(ride.scheduledAt)}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {ride.startLocationName}
                        </span>
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {ride.currentParticipantsCount}/{ride.maxParticipants} riders
                        </span>
                        <span className="flex items-center gap-1">
                          <Bike className="w-3 h-3" />
                          {ride.distanceKm} km · {ride.difficulty}
                        </span>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {/* Status actions */}
                      {hasPerm('MANAGE_GROUP_RIDES') && ride.status === 'PUBLISHED' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ride.id, 'start')}
                          disabled={updatingStatusId === ride.id}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Start
                        </button>
                      )}
                      {hasPerm('MANAGE_GROUP_RIDES') && ride.status === 'IN_PROGRESS' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ride.id, 'complete')}
                          disabled={updatingStatusId === ride.id}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Complete
                        </button>
                      )}
                      {hasPerm('MANAGE_GROUP_RIDES') && ['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(ride.status) && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ride.id, 'cancel')}
                          disabled={updatingStatusId === ride.id}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-stone-100 text-stone-700 hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      )}
                      {hasPerm('MANAGE_GROUP_RIDES') && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRide(ride)}
                          disabled={deletingRideId === ride.id}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {deletingRideId === ride.id ? '...' : 'Delete'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => fetchMembers(ride.id)}
                        disabled={loadingMembers === ride.id}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-stone-100 text-stone-700 hover:bg-stone-200 transition-colors cursor-pointer"
                      >
                        {loadingMembers === ride.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        Members
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expanded members section */}
                {isExpanded && (
                  <div className="border-t border-stone-100 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-stone-900">Members ({members.length})</h4>
                      <button
                        type="button"
                        onClick={() => setAddMemberRideId(isAddingToThisRide ? null : ride.id)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-stone-900 text-white hover:bg-stone-800 transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Add Member
                      </button>
                    </div>

                    {/* Add member form */}
                    {isAddingToThisRide && (
                      <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 space-y-2">
                        <p className="text-[11px] font-bold text-stone-700">Add member manually</p>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Name"
                            value={addMemberName}
                            onChange={(e) => setAddMemberName(e.target.value)}
                            className="flex-1 px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                          <input
                            type="text"
                            placeholder="Phone (e.g. 0712...)"
                            value={addMemberPhone}
                            onChange={(e) => setAddMemberPhone(e.target.value)}
                            className="flex-1 px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddMember(ride.id)}
                            disabled={addingMember || !addMemberPhone || !addMemberName}
                            className="px-3 py-1.5 bg-emerald-700 text-white rounded-lg text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer transition-colors"
                          >
                            {addingMember ? '...' : 'Add'}
                          </button>
                        </div>
                      </div>
                    )}

                    {members.length === 0 ? (
                      <p className="text-xs text-stone-500 py-2">No members yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {members.map((member) => (
                          <div key={member.id} className="flex items-center justify-between py-2 px-3 bg-stone-50 rounded-xl">
                            <div>
                              <p className="text-xs font-bold text-stone-900">{member.customerName}</p>
                              <p className="text-[10px] text-stone-500 font-mono">{member.customerPhoneMasked} · {member.role}</p>
                              {member.selectedBikeCode && (
                                <p className="text-[10px] text-emerald-700">Bike: {member.selectedBikeCode}</p>
                              )}
                            </div>
                            {member.role !== 'ORGANIZER' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(ride.id, member.customerPhone, member.customerName)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                title="Remove member"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function GroupRidesManagementPage() {
  return (
    <AdminGuard>
      <SidebarLayout>
        <AdminGroupRidesContent />
      </SidebarLayout>
    </AdminGuard>
  );
}
