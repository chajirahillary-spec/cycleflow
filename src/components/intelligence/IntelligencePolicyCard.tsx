'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, ShieldCheck, Sliders } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { getFastIdToken } from '@/lib/swrCache';
import type { BikeClassificationRule, IntelligencePolicyConfig, ReliabilityTier } from '@/lib/types';

export default function IntelligencePolicyCard() {
  const { user } = useAuth();
  const { currentBusiness, hasPerm } = useTenant();
  const { showSuccess, showError } = useToast();
  const canManage = hasPerm('MANAGE_BIKE_CLASSIFICATIONS');
  const businessId = currentBusiness?.id;

  const [policy, setPolicy] = useState<IntelligencePolicyConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadPolicy = useCallback(async () => {
    if (!user || !businessId || !canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch('/api/intelligence/policy', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      if (res.ok) {
        const d = await res.json();
        setPolicy(d.policy || null);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [user, businessId, canManage]);

  useEffect(() => {
    loadPolicy();
  }, [loadPolicy]);

  if (!canManage || (!loading && !policy)) return null;

  const updateRule = (idx: number, patch: Partial<BikeClassificationRule>) => {
    if (!policy) return;
    const next = [...policy.classifications];
    next[idx] = { ...next[idx], ...patch };
    setPolicy({ ...policy, classifications: next });
  };

  const handleSave = async () => {
    if (!user || !businessId || !policy) return;
    setSaving(true);
    try {
      const token = await getFastIdToken(user);
      const res = await fetch('/api/intelligence/policy', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify(policy),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not save policy');
      setPolicy(d.policy);
      showSuccess('Bike classification & reliability allocation policy saved.');
    } catch (e: any) {
      showError(e.message || 'Failed to save intelligence policy');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-5 mt-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#EAF7F2] border border-[#087F5B]/20 flex items-center justify-center shrink-0">
            <Sliders className="w-4 h-4 text-[#087F5B]" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
              Smart Bike Classification &amp; Allocation Policy
            </h2>
            <p className="text-xs text-stone-500">
              Configure reliability tier requirements for Standard, High Performing, Premium, and Special Category bikes.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading || !policy}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#174A3A] text-white text-xs font-bold hover:opacity-95 cursor-pointer disabled:opacity-50"
        >
          {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          <span>{saving ? 'Saving Policy...' : 'Save Policy'}</span>
        </button>
      </div>

      {loading || !policy ? (
        <p className="text-xs text-stone-500">Loading bike classification policy...</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {policy.classifications.map((rule, idx) => (
              <div key={rule.id} className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/70 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#087F5B]" />
                    {rule.label}
                  </span>
                  <span className="text-[10px] font-mono text-stone-500 uppercase">{rule.id}</span>
                </div>
                <p className="text-[11px] text-stone-500">{rule.description}</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-stone-600 mb-1">Min Reliability Tier</label>
                    <select
                      value={rule.minReliabilityTier}
                      onChange={(e) => updateRule(idx, { minReliabilityTier: e.target.value as ReliabilityTier })}
                      className="w-full px-2 py-1.5 bg-white border border-stone-300 rounded-lg text-xs"
                    >
                      <option value="Restricted">Restricted (Any)</option>
                      <option value="Under Review">Under Review+</option>
                      <option value="Good">Good+ (First-Time Eligible)</option>
                      <option value="Excellent">Excellent Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-stone-600 mb-1">Min Clean Rides</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={rule.requireMinCleanRides}
                      onChange={(e) => updateRule(idx, { requireMinCleanRides: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-stone-700 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.priorityForExcellent}
                      onChange={(e) => updateRule(idx, { priorityForExcellent: e.target.checked })}
                      className="rounded border-stone-300"
                    />
                    Priority for Excellent riders
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.allowStaffOverride}
                      onChange={(e) => updateRule(idx, { allowStaffOverride: e.target.checked })}
                      className="rounded border-stone-300"
                    />
                    Allow staff override
                  </label>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-stone-100 text-xs">
            <div>
              <label className="block text-[10px] font-semibold text-stone-500 uppercase mb-1">
                Excellent Min Score
              </label>
              <input
                type="number"
                min="60"
                max="100"
                value={policy.scoring.excellentMinScore}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    scoring: { ...policy.scoring, excellentMinScore: Number(e.target.value) || 90 },
                  })
                }
                className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-stone-500 uppercase mb-1">
                Excellent Min Clean Rides
              </label>
              <input
                type="number"
                min="1"
                max="50"
                value={policy.scoring.excellentMinCleanRides}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    scoring: { ...policy.scoring, excellentMinCleanRides: Number(e.target.value) || 3 },
                  })
                }
                className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-stone-500 uppercase mb-1">
                Maint Ratio Alert (%)
              </label>
              <input
                type="number"
                min="10"
                max="100"
                value={Math.round((policy.alerts.highMaintenanceCostRatio || 0.4) * 100)}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    alerts: {
                      ...policy.alerts,
                      highMaintenanceCostRatio: Math.max(0.1, Math.min(1, (Number(e.target.value) || 40) / 100)),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-stone-500 uppercase mb-1">
                Repeated Damage Alert
              </label>
              <input
                type="number"
                min="2"
                max="20"
                value={policy.alerts.repeatedDamageThreshold}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    alerts: { ...policy.alerts, repeatedDamageThreshold: Number(e.target.value) || 2 },
                  })
                }
                className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg font-mono"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
