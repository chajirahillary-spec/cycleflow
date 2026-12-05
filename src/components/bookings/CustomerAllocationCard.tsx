'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Heart,
  Lock,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { getFastIdToken } from '@/lib/swrCache';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import StatusBadge from '@/components/ui/StatusBadge';

export interface AllocationEvaluationState {
  customerFound: boolean;
  customerId: string | null;
  customerName: string | null;
  reliability: {
    tier: 'Excellent' | 'Good' | 'Under Review' | 'Restricted';
    score: number;
    completedRentals: number;
    cleanReturnsCount: number;
    confirmedIncidentCount: number;
    unresolvedIncidentCount: number;
    outstandingDamageBalance: number;
  };
  preferences?: {
    topBikeCode?: string | null;
    topBikeName?: string | null;
    topBikeRentals?: number;
    topCategory?: string | null;
  } | null;
  evaluations: Array<{
    bikeId: string;
    bikeCode: string;
    bikeName: string;
    bikeClassLabel: string;
    decision: string;
    allowedWithoutOverride: boolean;
    requiresAdminOverride: boolean;
    reason: string;
  }>;
  recommendedBikes: Array<{
    bikeId: string;
    bikeCode: string;
    bikeName: string;
    category: string;
    performanceClass: string;
    matchReason: string;
  }>;
  overallDecision: string;
  warnings: string[];
}

export default function CustomerAllocationCard({
  businessId,
  customerPhone,
  bikeIds,
  overrideReason,
  onOverrideReasonChange,
  onSelectRecommendedBike,
  onEvaluationChange,
}: {
  businessId: string;
  customerPhone: string;
  bikeIds: string[];
  overrideReason?: string;
  onOverrideReasonChange?: (val: string) => void;
  onSelectRecommendedBike?: (bikeId: string) => void;
  onEvaluationChange?: (evalData: AllocationEvaluationState | null) => void;
}) {
  const { user } = useAuth();
  const { hasPerm } = useTenant();
  const canViewReliability = hasPerm('VIEW_CUSTOMER_RELIABILITY');
  const canOverride = hasPerm('OVERRIDE_ALLOCATION_RESTRICTION');

  const [evalData, setEvalData] = useState<AllocationEvaluationState | null>(null);
  const [loading, setLoading] = useState(false);

  const bikeKey = bikeIds.filter(Boolean).join(',');

  useEffect(() => {
    if (!businessId || !user || !canViewReliability) {
      setEvalData(null);
      onEvaluationChange?.(null);
      return;
    }

    const norm = normalizeKenyanPhone(customerPhone);
    if (!norm.isValid && customerPhone.trim().length < 7) {
      setEvalData(null);
      onEvaluationChange?.(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const token = await getFastIdToken(user);
        const res = await fetch('/api/allocations/evaluate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'x-business-id': businessId,
          },
          body: JSON.stringify({
            customerPhone: norm.isValid ? norm.local : customerPhone.trim(),
            bikeIds: bikeIds.filter(Boolean),
          }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = await res.json();
        setEvalData(json);
        onEvaluationChange?.(json);
      } catch {
        // ignore abort/transient lookup failures
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [businessId, customerPhone, bikeKey, user, canViewReliability]);

  if (!canViewReliability || (!loading && !evalData)) return null;

  if (loading && !evalData) {
    return (
      <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3 text-xs text-[#68736F]">
        Checking customer bike-care reliability & bike eligibility...
      </div>
    );
  }

  if (!evalData) return null;

  const { reliability, preferences, overallDecision, warnings, recommendedBikes } = evalData;
  const isBlocked = overallDecision === 'RESTRICTED_BLOCKED';
  const isWarning = overallDecision === 'WARNING_UNDER_REVIEW';
  const isPriority = overallDecision === 'PRIORITY_MATCH';

  return (
    <div
      className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
        isBlocked
          ? 'border-red-300 bg-red-50/50'
          : isWarning
          ? 'border-amber-300 bg-amber-50/50'
          : isPriority
          ? 'border-emerald-300 bg-emerald-50/50'
          : 'border-[#E2E5E2] bg-[#FDFBF7]'
      }`}
    >
      {/* Top Reliability Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isBlocked ? (
            <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
          ) : isWarning ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <Award className="w-4 h-4 text-emerald-700 shrink-0" />
          )}
          <span className="font-bold text-[#17201D]">
            Bike-Care Reliability:{' '}
            <StatusBadge
              label={reliability.tier}
              tone={
                reliability.tier === 'Excellent'
                  ? 'emerald'
                  : reliability.tier === 'Restricted'
                  ? 'red'
                  : reliability.tier === 'Under Review'
                  ? 'amber'
                  : 'blue'
              }
            />
          </span>
        </div>
        <span className="font-mono font-bold text-[#17201D]">
          Score: {reliability.score}/100
        </span>
      </div>

      {/* Metrics Summary */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#68736F]">
        <span>
          Clean returns:{' '}
          <strong className="font-mono text-[#17201D]">
            {reliability.cleanReturnsCount}/{reliability.completedRentals}
          </strong>
        </span>
        <span>
          Confirmed damages:{' '}
          <strong className="font-mono text-[#17201D]">
            {reliability.confirmedIncidentCount}
          </strong>
        </span>
        {reliability.unresolvedIncidentCount > 0 && (
          <span className="text-red-700 font-semibold">
            Unresolved: {reliability.unresolvedIncidentCount}
          </span>
        )}
        {preferences?.topBikeCode && (
          <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold">
            <Heart className="w-3 h-3" />
            Fav/Top: {preferences.topBikeCode} ({preferences.topBikeRentals}x)
          </span>
        )}
      </div>

      {/* Warnings & Eligibility Verdict */}
      {isPriority && (
        <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Priority Eligible — Responsible rental record verified for this bike category.
        </p>
      )}

      {warnings.length > 0 && (
        <div className="space-y-1">
          {warnings.map((w, idx) => (
            <p
              key={idx}
              className={`text-[11px] font-semibold ${isBlocked ? 'text-red-800' : 'text-amber-800'}`}
            >
              • {w}
            </p>
          ))}
        </div>
      )}

      {/* Restricted Override Control (Owner/Manager Only) */}
      {isBlocked && (
        <div className="pt-2 border-t border-red-200/80 space-y-2">
          {canOverride && onOverrideReasonChange ? (
            <div>
              <label className="block text-[11px] font-bold text-red-900 mb-1">
                Admin Override Reason Required (Audit Logged) *
              </label>
              <input
                type="text"
                value={overrideReason || ''}
                onChange={(e) => onOverrideReasonChange(e.target.value)}
                placeholder="Explain authorization reason (min 5 chars)..."
                className="w-full px-2.5 py-1.5 bg-white border border-red-300 rounded-lg text-xs outline-none focus:border-red-500"
              />
            </div>
          ) : (
            <p className="text-[11px] font-bold text-red-800 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              Policy Restriction: Staff cannot override this bike category. Select an eligible Standard bike below or request an Owner override.
            </p>
          )}
        </div>
      )}

      {/* Eligible Available Recommendations */}
      {recommendedBikes.length > 0 && onSelectRecommendedBike && (
        <div className="pt-2 border-t border-stone-200/80 space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-emerald-700" />
            Smart Eligible Bike Suggestions
          </p>
          <div className="flex flex-wrap gap-1.5">
            {recommendedBikes.map((rec) => (
              <button
                key={rec.bikeId}
                type="button"
                onClick={() => onSelectRecommendedBike(rec.bikeId)}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] hover:border-[#087F5B] text-[11px] font-semibold text-[#17201D] transition-colors cursor-pointer"
                title={rec.matchReason}
              >
                <span className="font-mono font-bold text-[#087F5B]">{rec.bikeCode}</span> · {rec.matchReason}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
