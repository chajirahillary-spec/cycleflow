'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import type {
  DamageAttribution,
  DamageIncident,
  DamageIncidentStatus,
  DamageSeverity,
} from '@/lib/types';

const STATUS_TABS: Array<{ key: DamageIncidentStatus | 'ALL'; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'REPORTED', label: 'Reported' },
  { key: 'UNDER_INVESTIGATION', label: 'Under Review' },
  { key: 'DISPUTED', label: 'Disputed' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'RESOLVED', label: 'Resolved' },
  { key: 'NOT_ATTRIBUTABLE', label: 'Not Customer Fault' },
];

const STATUS_BADGE: Record<string, string> = {
  REPORTED: 'bg-amber-50 text-amber-800 border-amber-200',
  UNDER_INVESTIGATION: 'bg-blue-50 text-blue-800 border-blue-200',
  DISPUTED: 'bg-rose-50 text-rose-800 border-rose-200',
  CONFIRMED: 'bg-red-50 text-red-800 border-red-200',
  RESOLVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  NOT_ATTRIBUTABLE: 'bg-stone-100 text-stone-700 border-stone-200',
  CLOSED: 'bg-stone-100 text-stone-600 border-stone-200',
};

export default function DamageIncidentsPanel({
  businessId,
  customerId,
  bikeId,
  compact = false,
  onIncidentUpdated,
}: {
  businessId: string;
  customerId?: string;
  bikeId?: string;
  compact?: boolean;
  onIncidentUpdated?: () => void;
}) {
  const { user } = useAuth();
  const { formatCurrency, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const canManage = hasPerm('MANAGE_DAMAGE_INCIDENTS');

  const [incidents, setIncidents] = useState<DamageIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<DamageIncidentStatus | 'ALL'>('ALL');
  const [selected, setSelected] = useState<DamageIncident | null>(null);
  const [saving, setSaving] = useState(false);

  const [editStatus, setEditStatus] = useState<DamageIncidentStatus>('UNDER_INVESTIGATION');
  const [editAttribution, setEditAttribution] = useState<DamageAttribution>('PENDING');
  const [editSeverity, setEditSeverity] = useState<DamageSeverity>('NON_CUSTOMER');
  const [editCost, setEditCost] = useState('0');
  const [editSettled, setEditSettled] = useState('0');
  const [editResolutionNote, setEditResolutionNote] = useState('');

  const fetchIncidents = useCallback(async () => {
    if (!businessId || !user) return;
    setLoading(true);
    try {
      const token = await getFastIdToken(user);
      const q = new URLSearchParams({ limit: compact ? '30' : '100' });
      if (statusFilter !== 'ALL') q.set('status', statusFilter);
      if (customerId) q.set('customerId', customerId);
      if (bikeId) q.set('bikeId', bikeId);

      const res = await fetch(`/api/damage-incidents?${q.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      if (res.ok) {
        const data = await res.json();
        setIncidents(data.incidents || []);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [businessId, user, statusFilter, customerId, bikeId, compact]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  const openReview = (inc: DamageIncident) => {
    setSelected(inc);
    setEditStatus(inc.status);
    setEditAttribution(inc.attribution);
    setEditSeverity(inc.severity);
    setEditCost(String(inc.assessedRepairCost || 0));
    setEditSettled(String(inc.settledAmount || 0));
    setEditResolutionNote(inc.resolutionNote || '');
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !user || !canManage) return;
    setSaving(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch(`/api/damage-incidents/${selected.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          status: editStatus,
          attribution: editAttribution,
          severity: editSeverity,
          assessedRepairCost: Number(editCost) || 0,
          settledAmount: Number(editSettled) || 0,
          resolutionNote: editResolutionNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update incident');
      showSuccess('Damage incident updated & customer reliability recalculated.');
      setSelected(null);
      await fetchIncidents();
      onIncidentUpdated?.();
    } catch (err: any) {
      showError(err.message || 'Could not update damage incident');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatusFilter(t.key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                statusFilter === t.key
                  ? 'bg-[#17201D] text-white border-[#17201D]'
                  : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={fetchIncidents}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading && incidents.length === 0 ? (
        <div className="py-10 text-center text-xs text-stone-500">Loading damage review queue...</div>
      ) : incidents.length === 0 ? (
        <div className="py-10 text-center bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-500 space-y-1">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
          <p className="font-semibold text-stone-700">No incidents match this filter</p>
          <p>Normal wear-and-tear and resolved cases remain clearly separated from verified customer damage.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {incidents.map((inc) => {
            const outstanding = Math.max(0, (inc.assessedRepairCost || 0) - (inc.settledAmount || 0));
            return (
              <div
                key={inc.id}
                className="bg-white border border-stone-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-xs text-stone-900">{inc.bikeCode}</span>
                    <span className="text-xs font-semibold text-stone-800">{inc.category}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        STATUS_BADGE[inc.status] || 'bg-stone-100 text-stone-700 border-stone-200'
                      }`}
                    >
                      {inc.status.replace(/_/g, ' ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-700">
                      {inc.attribution.replace(/_/g, ' ')} · {inc.severity.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600">
                    Rider: <strong className="text-stone-900">{inc.customerName || 'Unknown'}</strong>
                    {inc.customerPhone ? ` (${inc.customerPhone})` : ''} · Booking{' '}
                    <span className="font-mono">{inc.bookingCode || inc.bookingId}</span>
                  </p>
                  {inc.description && <p className="text-[11px] text-stone-500">{inc.description}</p>}
                  {inc.disputeNote && (
                    <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 mt-1">
                      Customer dispute: &ldquo;{inc.disputeNote}&rdquo;
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {inc.assessedRepairCost > 0 && (
                    <div className="text-right">
                      <p className="text-[10px] text-stone-400 uppercase font-semibold">Repair Cost</p>
                      <p className="text-xs font-mono font-bold text-stone-900">
                        {formatCurrency(inc.assessedRepairCost)}
                      </p>
                      {outstanding > 0 && inc.attribution === 'CUSTOMER_ATTRIBUTABLE' && (
                        <p className="text-[10px] font-mono text-rose-600">
                          Due: {formatCurrency(outstanding)}
                        </p>
                      )}
                    </div>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openReview(inc)}
                      className="px-3 py-1.5 rounded-lg bg-[#174A3A] text-white text-xs font-bold hover:opacity-95 cursor-pointer inline-flex items-center gap-1"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      Review
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Incident Review Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-stone-900">
                  Review Damage Incident — {selected.bikeCode}
                </h3>
                <p className="text-xs text-stone-500">
                  {selected.customerName || 'Customer'} · Booking {selected.bookingCode || selected.bookingId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveReview} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Verification Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as DamageIncidentStatus)}
                    className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-stone-50"
                  >
                    <option value="REPORTED">Reported (Unverified)</option>
                    <option value="UNDER_INVESTIGATION">Under Investigation</option>
                    <option value="CONFIRMED">Confirmed Damage</option>
                    <option value="NOT_ATTRIBUTABLE">Not Attributable to Customer</option>
                    <option value="DISPUTED">Disputed</option>
                    <option value="RESOLVED">Resolved</option>
                    <option value="CLOSED">Closed</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Attribution</label>
                  <select
                    value={editAttribution}
                    onChange={(e) => setEditAttribution(e.target.value as DamageAttribution)}
                    className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-stone-50"
                  >
                    <option value="PENDING">Pending Assessment</option>
                    <option value="CUSTOMER_ATTRIBUTABLE">Customer Attributable</option>
                    <option value="NORMAL_WEAR">Normal Wear &amp; Tear (No Penalty)</option>
                    <option value="PRE_EXISTING">Pre-Existing Damage (No Penalty)</option>
                    <option value="MECHANICAL_FAILURE">Mechanical / Maintenance Failure (No Penalty)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Severity Classification</label>
                  <select
                    value={editSeverity}
                    onChange={(e) => setEditSeverity(e.target.value as DamageSeverity)}
                    className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-stone-50"
                  >
                    <option value="NON_CUSTOMER">Non-Customer / Wear (0 pts)</option>
                    <option value="MINOR_ACCIDENTAL">Minor Accidental (-6 / -3 pts)</option>
                    <option value="SIGNIFICANT">Significant (-18 / -10 pts)</option>
                    <option value="SEVERE">Severe (-35 / -20 pts)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Assessed Cost</label>
                    <input
                      type="number"
                      min="0"
                      value={editCost}
                      onChange={(e) => setEditCost(e.target.value)}
                      className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-stone-50 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Settled Paid</label>
                    <input
                      type="number"
                      min="0"
                      value={editSettled}
                      onChange={(e) => setEditSettled(e.target.value)}
                      className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-stone-50 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Resolution / Investigation Notes</label>
                <textarea
                  rows={2}
                  value={editResolutionNote}
                  onChange={(e) => setEditResolutionNote(e.target.value)}
                  placeholder="Record verification evidence, mechanical findings, or resolution..."
                  className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-stone-50"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="px-3.5 py-2 rounded-lg border border-stone-300 text-stone-700 font-semibold hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#174A3A] text-white font-bold hover:opacity-95 cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Assessment & Recalculate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
