'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  Gift,
  Award,
  Sparkles,
  ArrowRight,
  Clock,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  AlertCircle,
  Users,
  ShieldAlert,
  Zap,
  Tag,
  Star,
  X,
} from 'lucide-react';

interface LoyaltyRule {
  id: string;
  type: string;
  name: string;
  points: number;
  description: string;
}

interface LoyaltyReward {
  id: string;
  name: string;
  pointsRequired: number;
  rewardType: string;
  value: number;
  description?: string;
}

interface LoyaltyTx {
  id: string;
  type: string;
  penaltyType?: string | null;
  points: number;
  description: string;
  reference: string;
  balanceBefore: number;
  balanceAfter: number;
  createdAt: string;
}

interface ActiveVoucher {
  id: string;
  code: string;
  rewardType: string;
  pointsCost: number;
  beneficiaryPhone: string | null;
  createdAt: string;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const TIER_THRESHOLDS = [
  { tier: 'Bronze', min: 0, next: 100, color: '#CD7F32' },
  { tier: 'Silver', min: 100, next: 250, color: '#9CA3AF' },
  { tier: 'Gold', min: 250, next: 500, color: '#F59E0B' },
  { tier: 'Platinum', min: 500, next: null, color: '#818CF8' },
];

export default function LoyaltyPage() {
  const params = useParams();
  const slug = params.slug as string;
  const { userProfile } = useAuth();

  const [customerPhone, setCustomerPhone] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const [loyaltyPoints, setLoyaltyPoints] = useState<number>(0);
  const [lifetimePoints, setLifetimePoints] = useState<number>(0);
  const [tier, setTier] = useState<string>('Bronze');
  const [totalRentals, setTotalRentals] = useState<number>(0);
  const [howYouEarn, setHowYouEarn] = useState<LoyaltyRule[]>([]);
  const [availableRewards, setAvailableRewards] = useState<LoyaltyReward[]>([]);
  const [transactions, setTransactions] = useState<LoyaltyTx[]>([]);
  const [activeVouchers, setActiveVouchers] = useState<ActiveVoucher[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination states
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [pageIndex, setPageIndex] = useState(1);

  // Redemption modal
  const [selectedReward, setSelectedReward] = useState<LoyaltyReward | null>(null);
  const [beneficiaryPhone, setBeneficiaryPhone] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemSuccess, setRedeemSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile?.phone) {
      setCustomerPhone(userProfile.phone);
      setPhoneInput(userProfile.phone);
      setSubmitted(true);
      return;
    }
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.phone) {
          setCustomerPhone(parsed.phone);
          setPhoneInput(parsed.phone);
          setSubmitted(true);
        }
      }
    } catch {
      // ignore
    }
  }, [userProfile?.phone]);

  const fetchLoyaltyData = async (phone: string, cursor: string | null = null) => {
    setLoading(true);
    setError(null);
    try {
      let url = `/api/portal/${slug}/rewards?phone=${encodeURIComponent(phone)}&limit=10`;
      if (cursor) {
        url += `&cursor=${encodeURIComponent(cursor)}`;
      }
      const res = await fetch(url);
      if (!res.ok) throw new Error('Could not load rewards.');
      const data = await res.json();

      setLoyaltyPoints(data.loyaltyPoints || 0);
      setLifetimePoints(data.lifetimePoints || 0);
      setTier(data.membershipTier || 'Bronze');
      setTotalRentals(data.totalRentals || 0);
      setHowYouEarn(data.howYouEarn || []);
      setAvailableRewards(data.availableRewards || []);
      setTransactions(data.transactions || []);
      setActiveVouchers(data.activeVouchers || []);
      setNextCursor(data.nextCursor || null);
      setHasMore(Boolean(data.hasMore));
    } catch (err: any) {
      setError(err.message || 'Failed to load loyalty information.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (customerPhone) {
      fetchLoyaltyData(customerPhone, currentCursor);
      setSubmitted(true);
    } else {
      setLoading(false);
    }
  }, [customerPhone, currentCursor, slug]);

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim()) return;
    setCustomerPhone(phoneInput.trim());
    setSubmitted(true);
    setCurrentCursor(null);
    setCursorHistory([]);
    setPageIndex(1);
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      const existing = saved ? JSON.parse(saved) : {};
      localStorage.setItem('cycleflow_customer', JSON.stringify({ ...existing, phone: phoneInput.trim() }));
    } catch {
      // ignore
    }
  };

  const handleNextPage = () => {
    if (!nextCursor || !hasMore) return;
    setCursorHistory((prev) => [...prev, currentCursor || '']);
    setCurrentCursor(nextCursor);
    setPageIndex((prev) => prev + 1);
  };

  const handlePrevPage = () => {
    if (cursorHistory.length === 0) return;
    const newHistory = [...cursorHistory];
    const prevCursor = newHistory.pop() || null;
    setCursorHistory(newHistory);
    setCurrentCursor(prevCursor === '' ? null : prevCursor);
    setPageIndex((prev) => Math.max(1, prev - 1));
  };

  const handleRedeemClick = (reward: LoyaltyReward) => {
    setSelectedReward(reward);
    setBeneficiaryPhone('');
    setRedeemSuccess(null);
  };

  const handleConfirmRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReward) return;
    setRedeeming(true);
    try {
      const res = await fetch(`/api/portal/${slug}/rewards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerPhone,
          rewardId: selectedReward.id,
          rewardType: selectedReward.rewardType,
          beneficiaryPhone: beneficiaryPhone.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to redeem reward');

      // Immediately deduct points locally so the balance updates in the UI without any lag
      const updatedBalance = typeof data.newBalance === 'number'
        ? data.newBalance
        : Math.max(0, loyaltyPoints - selectedReward.pointsRequired);
      setLoyaltyPoints(updatedBalance);

      setRedeemSuccess(data.message || `Reward unlocked! Code: ${data.voucherCode}`);

      // Refresh all loyalty records (active vouchers and transactions) immediately in background
      fetchLoyaltyData(customerPhone, null);

      // Keep success banner visible for 2.5s before dismissing the modal
      setTimeout(() => {
        setSelectedReward(null);
        setRedeemSuccess(null);
      }, 2500);
    } catch (err: any) {
      alert(err.message || 'Redemption failed');
    } finally {
      setRedeeming(false);
    }
  };

  // Next reward calculations
  const nextTierInfo = TIER_THRESHOLDS.find((t) => t.tier === tier);
  const minRequiredReward = availableRewards.length > 0
    ? Math.min(...availableRewards.map((r) => r.pointsRequired))
    : 100;
  const pointsUntilReward = Math.max(0, minRequiredReward - loyaltyPoints);

  if (!submitted && !customerPhone) {
    return (
      <div className="max-w-md mx-auto py-12 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-center mx-auto">
            <Gift className="w-7 h-7 text-emerald-700" />
          </div>
          <h1 className="text-xl font-bold font-heading text-stone-900">PedalPoints & Rewards</h1>
          <p className="text-xs text-stone-500">
            Enter your phone number to check your loyalty balance and redeem rewards.
          </p>
        </div>

        <form
          onSubmit={handlePhoneSubmit}
          className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4 shadow-2xs"
        >
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">
              Phone Number
            </label>
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="e.g. 0712345678"
              required
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
          >
            Check Rewards Balance
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <h1 className="text-xl font-bold font-heading text-stone-900">Cycleflow Rewards</h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Earn PedalPoints with every completed ride hour and community group ride.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchLoyaltyData(customerPhone, currentCursor)}
            disabled={loading}
            className="px-3 py-1.5 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => {
              setCustomerPhone('');
              setSubmitted(false);
            }}
            className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-medium rounded-lg transition-colors cursor-pointer"
          >
            Change Phone
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-800 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Points Card (Section 57 Structure) */}
      <div className="bg-gradient-to-br from-stone-900 via-stone-800 to-stone-950 text-white rounded-3xl p-6 sm:p-8 shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-emerald-300 text-xs font-semibold border border-white/10">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              <span>{tier} Member · {lifetimePoints} All-Time Points</span>
            </div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-400">
              Available Loyalty Balance
            </h2>
            <div className="flex items-baseline gap-2">
              <span className="text-5xl sm:text-6xl font-black font-mono tracking-tight text-white">
                {loyaltyPoints.toLocaleString()}
              </span>
              <span className="text-lg font-bold text-emerald-400 font-heading">POINTS</span>
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 sm:max-w-xs w-full space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-300 font-medium">Next Free Reward</span>
              <span className="font-bold text-emerald-300 font-mono">
                {pointsUntilReward === 0 ? 'Ready!' : `${pointsUntilReward} pts away`}
              </span>
            </div>
            <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-teal-300 rounded-full transition-all duration-500"
                style={{
                  width: `${Math.min(100, Math.max(5, (loyaltyPoints / minRequiredReward) * 100))}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-stone-400 leading-relaxed">
              {pointsUntilReward === 0
                ? 'You have enough points to unlock a free ride voucher!'
                : `${pointsUntilReward} points until your next reward voucher.`}
            </p>
          </div>
        </div>
      </div>

      {/* Active Vouchers Bar (if any) */}
      {activeVouchers.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
            Active Unused Vouchers
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {activeVouchers.map((v) => (
              <div
                key={v.id}
                className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-200/60 px-2 py-0.5 rounded-md">
                    Ready to Apply
                  </span>
                  <Tag className="w-4 h-4 text-emerald-700" />
                </div>
                <p className="text-sm font-bold text-stone-900 font-mono">{v.code}</p>
                <p className="text-[11px] text-emerald-900">
                  {v.rewardType === 'FREE_HOUR' ? '1-Hour Free Ride' : 'Rental Discount Pass'}
                </p>
                {v.beneficiaryPhone && (
                  <p className="text-[10px] text-stone-500">Gifted to: {v.beneficiaryPhone}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Available Rewards (Firestore-driven from loyaltyRewards) */}
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Available Rewards</h2>
          <p className="text-xs text-stone-500">
            Redeem your earned PedalPoints for ride credits and passes.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {availableRewards.map((reward) => {
            const canAfford = loyaltyPoints >= reward.pointsRequired;
            const isFreeHour = reward.rewardType === 'FREE_HOUR';
            const meetsRideGate = !isFreeHour || totalRentals >= 10;
            const ridesNeeded = Math.max(0, 10 - totalRentals);
            const canRedeem = canAfford && meetsRideGate;

            return (
              <div
                key={reward.id}
                className={`bg-white border rounded-2xl p-5 flex flex-col justify-between space-y-4 shadow-2xs transition-all ${
                  canRedeem ? 'border-stone-200 hover:border-emerald-300' : 'border-stone-200 opacity-80'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                      <Gift className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-bold font-mono px-2 py-0.5 rounded-full bg-stone-100 text-stone-800">
                      {reward.pointsRequired} pts
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-stone-900">{reward.name}</h3>
                  {reward.description && (
                    <p className="text-xs text-stone-500 leading-relaxed">{reward.description}</p>
                  )}
                  {isFreeHour && (
                    <div className="pt-1">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold font-mono border ${
                        meetsRideGate
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        {meetsRideGate
                          ? '✓ 10-Ride Qualification Met'
                          : `🔒 Gate: ${totalRentals}/10 rides completed (needs ${ridesNeeded} more)`}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleRedeemClick(reward)}
                  disabled={!canRedeem}
                  className={`w-full py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    canRedeem
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-400 cursor-not-allowed'
                  }`}
                >
                  <span>
                    {!meetsRideGate
                      ? `Complete 10 rides to unlock (${totalRentals}/10)`
                      : canAfford
                      ? 'Redeem Reward'
                      : `Need ${reward.pointsRequired - loyaltyPoints} more pts`}
                  </span>
                  {canRedeem && <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. How You Earn (Firestore-driven from loyaltyRules) */}
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-stone-900">How You Earn</h2>
          <p className="text-xs text-stone-500">
            Current organization earning rules configured in Cycleflow.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {howYouEarn.map((rule) => (
            <div
              key={rule.id}
              className="bg-stone-50 border border-stone-200 rounded-2xl p-4 flex items-start gap-3"
            >
              <div className="w-7 h-7 rounded-lg bg-white border border-stone-200 flex items-center justify-center text-emerald-700 shrink-0 mt-0.5">
                <Zap className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-stone-900">{rule.name}</span>
                  <span className="text-[11px] font-bold font-mono text-emerald-700">
                    +{rule.points} pts
                  </span>
                </div>
                <p className="text-[11px] text-stone-500 leading-snug">{rule.description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Recent Activity: Table-Oriented Ledger (Section 61 & 62) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-stone-900">Recent Activity</h2>
            <p className="text-xs text-stone-500">
              Immutable transaction ledger tracking points earned, redeemed, and verified penalties.
            </p>
          </div>
        </div>

        {transactions.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-xs text-stone-500">
            No loyalty transactions recorded yet. Complete a bike ride to earn your first points!
          </div>
        ) : (
          <div className="space-y-3">
            {/* Desktop Table Layout */}
            <div className="hidden sm:block bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-2xs">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px] font-semibold tracking-wider">
                    <th className="py-3 px-3.5">Date</th>
                    <th className="py-3 px-3.5">Description</th>
                    <th className="py-3 px-3.5">Type</th>
                    <th className="py-3 px-3.5">Points</th>
                    <th className="py-3 px-3.5">Reference</th>
                    <th className="py-3 px-3.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {transactions.map((tx) => {
                    const isPositive = tx.points > 0;
                    const isPenalty = tx.type === 'PENALTY';

                    return (
                      <tr key={tx.id} className="hover:bg-stone-50/50 transition-colors">
                        <td className="py-3 px-3.5 text-stone-600 font-medium whitespace-nowrap">
                          {formatDate(tx.createdAt)}
                        </td>
                        <td className="py-3 px-3.5 font-semibold text-stone-800">
                          {tx.description}
                        </td>
                        <td className="py-3 px-3.5">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isPenalty
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : tx.type === 'REDEEM'
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {tx.type}
                          </span>
                        </td>
                        <td className="py-3 px-3.5 font-mono font-bold whitespace-nowrap">
                          <span
                            className={
                              isPenalty
                                ? 'text-rose-600'
                                : isPositive
                                ? 'text-emerald-700'
                                : 'text-stone-700'
                            }
                          >
                            {isPositive ? `+${tx.points}` : tx.points}
                          </span>
                        </td>
                        <td className="py-3 px-3.5 font-mono text-[11px] text-stone-500">
                          {tx.reference}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-bold text-stone-900">
                          {tx.balanceAfter}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Structured Records */}
            <div className="sm:hidden space-y-2.5">
              {transactions.map((tx) => {
                const isPositive = tx.points > 0;
                const isPenalty = tx.type === 'PENALTY';

                return (
                  <div
                    key={tx.id}
                    className="bg-white border border-stone-200 rounded-2xl p-4 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-stone-900">{tx.description}</p>
                        <p className="text-[10px] text-stone-400 font-medium">
                          {formatDate(tx.createdAt)} · Ref: {tx.reference}
                        </p>
                      </div>
                      <span
                        className={`text-sm font-mono font-bold ${
                          isPenalty
                            ? 'text-rose-600'
                            : isPositive
                            ? 'text-emerald-700'
                            : 'text-stone-700'
                        }`}
                      >
                        {isPositive ? `+${tx.points}` : tx.points}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-stone-100 text-[11px]">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          isPenalty
                            ? 'bg-rose-50 text-rose-700'
                            : tx.type === 'REDEEM'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {tx.type}
                      </span>
                      <span className="font-mono text-stone-600">
                        Balance after: <strong className="text-stone-900">{tx.balanceAfter}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Ledger Cursor Pagination Controls */}
            <div className="flex items-center justify-between pt-3 border-t border-stone-200 text-xs">
              <span className="text-stone-500 font-medium">
                Page {pageIndex} · 10 per page
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevPage}
                  disabled={cursorHistory.length === 0 || loading}
                  className="px-3 py-1.5 bg-white border border-stone-200 text-stone-700 rounded-lg font-semibold hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextPage}
                  disabled={!hasMore || loading}
                  className="px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-semibold hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Redemption Confirmation Modal */}
      {selectedReward && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-xl border border-stone-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-heading text-stone-900">
                Unlock {selectedReward.name}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedReward(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {redeemSuccess ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <p className="text-xs font-bold text-emerald-900">{redeemSuccess}</p>
              </div>
            ) : (
              <form onSubmit={handleConfirmRedeem} className="space-y-4">
                <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-stone-500">Points required</span>
                    <span className="font-bold font-mono text-stone-900">
                      {selectedReward.pointsRequired} pts
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">Current balance</span>
                    <span className="font-mono text-stone-700">{loyaltyPoints} pts</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-stone-200">
                    <span className="font-semibold text-stone-700">Remaining balance</span>
                    <span className="font-bold font-mono text-emerald-700">
                      {loyaltyPoints - selectedReward.pointsRequired} pts
                    </span>
                  </div>
                </div>

                {selectedReward.rewardType === 'RIDE_FOR_SOMEONE_ELSE' && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Friend&apos;s Phone Number
                    </label>
                    <input
                      type="tel"
                      value={beneficiaryPhone}
                      onChange={(e) => setBeneficiaryPhone(e.target.value)}
                      placeholder="e.g. 0712345678"
                      required
                      className="w-full px-3.5 py-2 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono"
                    />
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedReward(null)}
                    className="flex-1 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={redeeming}
                    className="flex-1 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    {redeeming ? 'Unlocking...' : 'Confirm'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}