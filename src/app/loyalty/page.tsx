'use client';

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { TableSkeleton } from '@/components/common/Skeleton';
import { useTenant } from '@/context/TenantContext';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { auth, db } from '@/lib/firebase/client';
import { collection, query, where, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { Customer } from '@/lib/types';
import { phoneMatchesQuery, matchCustomerQuery, formatPhoneDisplay } from '@/lib/phoneUtils';
import { pointsToKES } from '@/lib/loyaltyMeter';
import { fetchWithSWR, getCachedSWR, setCachedSWR, invalidateSWR, getFastIdToken } from '@/lib/swrCache';
import {
  Trophy,
  Gift,
  Coins,
  ShieldAlert,
  Search,
  RefreshCw,
  Plus,
  Minus,
  Sparkles,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Award,
  CheckCircle2,
  X,
  Clock,
  User,
  Sliders,
  FileText,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Filter,
  BarChart3,
  PiggyBank,
  DollarSign,
  Star,
} from 'lucide-react';


interface LoyaltyRuleItem {
  id: string;
  type: string;
  name: string;
  points: number;
  enabled: boolean;
  description: string;
}

interface LoyaltyRewardItem {
  id: string;
  name: string;
  pointsRequired: number;
  rewardType: string;
  value: number;
  enabled: boolean;
  description?: string;
}

interface LoyaltyPenaltyItem {
  id: string;
  type: string;
  name: string;
  points: number;
  enabled: boolean;
  description: string;
}

interface LoyaltyTransactionItem {
  id: string;
  businessId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  type: string;
  points: number;
  description: string;
  reason?: string | null;
  adminEmail?: string | null;
  balanceBefore: number;
  balanceAfter: number;
  bookingCode?: string | null;
  createdAt: string;
}

const TIER_BADGES: Record<string, { bg: string; text: string; border: string }> = {
  Bronze: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200' },
  Silver: { bg: 'bg-slate-100', text: 'text-slate-800', border: 'border-slate-300' },
  Gold: { bg: 'bg-yellow-100', text: 'text-yellow-900', border: 'border-yellow-300' },
  Platinum: { bg: 'bg-indigo-50', text: 'text-indigo-800', border: 'border-indigo-200' },
};

const TX_BADGES: Record<string, { bg: string; text: string; label: string }> = {
  EARN: { bg: 'bg-emerald-100', text: 'text-emerald-800', label: 'Earned' },
  BONUS: { bg: 'bg-teal-100', text: 'text-teal-800', label: 'Admin Bonus' },
  REDEEM: { bg: 'bg-indigo-100', text: 'text-indigo-800', label: 'Redeemed' },
  PENALTY: { bg: 'bg-rose-100', text: 'text-rose-800', label: 'Penalty' },
  MANUAL_ADJUSTMENT: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Adjusted' },
};

function formatIsoDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-KE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function LoyaltyManagementContent() {
  const { currentBusiness, hasPerm } = useTenant();
  const { user, isPlatformAdmin } = useAuth();
  const { showSuccess, showError, showInfo } = useToast();
  const businessId = currentBusiness?.id;
  const searchParams = useSearchParams();

  // Tabs
  const [activeTab, setActiveTab] = useState<'CUSTOMERS' | 'LEDGER' | 'RULES' | 'REWARDS' | 'FINANCIALS' | 'AUDIT'>('CUSTOMERS');

  // Customer List (with 0ms SWR initial hydration)
  const [customers, setCustomers] = useState<Customer[]>(() =>
    businessId ? (getCachedSWR<Customer[]>(`loyalty:customers:${businessId}`) || []) : []
  );
  const [customerLimit, setCustomerLimit] = useState(200);
  const [loadingCustomers, setLoadingCustomers] = useState<boolean>(() =>
    businessId ? !getCachedSWR(`loyalty:customers:${businessId}`) : true
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [debouncedCustomerSearch, setDebouncedCustomerSearch] = useState('');
  const [serverMatchedCustomers, setServerMatchedCustomers] = useState<Customer[]>([]);
  const [tierFilter, setTierFilter] = useState('ALL');
  const [customerPage, setCustomerPage] = useState(1);
  const CUSTOMER_PAGE_SIZE = 10;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCustomerSearch(customerSearch), 200);
    return () => clearTimeout(t);
  }, [customerSearch]);

  // Reset page when filters change
  useEffect(() => {
    setCustomerPage(1);
  }, [debouncedCustomerSearch, tierFilter]);

  // Transaction Ledger
  const [transactions, setTransactions] = useState<LoyaltyTransactionItem[]>(() =>
    businessId ? (getCachedSWR<LoyaltyTransactionItem[]>(`loyalty:ledger:${businessId}:ALL`) || []) : []
  );
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [txTypeFilter, setTxTypeFilter] = useState('ALL');
  const [txSearch, setTxSearch] = useState('');
  const [debouncedTxSearch, setDebouncedTxSearch] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const LEDGER_PAGE_SIZE = 10;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedTxSearch(txSearch), 200);
    return () => clearTimeout(t);
  }, [txSearch]);

  // Reset ledger page when filters change
  useEffect(() => {
    setLedgerPage(1);
  }, [debouncedTxSearch, txTypeFilter]);

  // Rules & Rewards
  const initialConfig = useMemo(
    () => (businessId ? getCachedSWR<any>(`loyalty:config:${businessId}`) : undefined),
    [businessId]
  );
  const [rules, setRules] = useState<LoyaltyRuleItem[]>(() => initialConfig?.rules || []);
  const [rewards, setRewards] = useState<LoyaltyRewardItem[]>(() => initialConfig?.rewards || []);
  const [penalties, setPenalties] = useState<LoyaltyPenaltyItem[]>(() => initialConfig?.penalties || []);
  const [conversionRateKesPerPoint, setConversionRateKesPerPoint] = useState<string>(() =>
    String(initialConfig?.conversion?.kesPerPoint ?? 0.5)
  );
  const [minPointsToRedeem, setMinPointsToRedeem] = useState<string>(() =>
    String(initialConfig?.conversion?.minPointsToRedeem ?? 2)
  );
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Redemption Overcharge Audit
  const [redemptionAudit, setRedemptionAudit] = useState<any | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [compensatingTxId, setCompensatingTxId] = useState<string | null>(null);

  // Manual Adjust Modal
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustTargetCustomer, setAdjustTargetCustomer] = useState<Customer | null>(null);
  const [adjustAction, setAdjustAction] = useState<'award' | 'deduct' | 'redeem'>('award');
  const [adjustPoints, setAdjustPoints] = useState<string>('20');
  const [adjustReason, setAdjustReason] = useState<string>('');
  const [adjustRewardId, setAdjustRewardId] = useState<string>(() => initialConfig?.rewards?.[0]?.id || '');
  const [adjusting, setAdjusting] = useState(false);
  const [recalculatingId, setRecalculatingId] = useState<string | null>(null);

  // Financials / P&L Dashboard
  const [financials, setFinancials] = useState<any | null>(() =>
    businessId ? (getCachedSWR<any>(`loyalty:financials:${businessId}:30`) ?? null) : null
  );
  const [loadingFinancials, setLoadingFinancials] = useState(false);
  const [financialsDays, setFinancialsDays] = useState(30);

  // Authoritative Recalculation Engine
  const [recalcModalOpen, setRecalcModalOpen] = useState(false);
  const [recalculatingAll, setRecalculatingAll] = useState(false);
  const [recalcDryRun, setRecalcDryRun] = useState(false);
  const [recalcScopePlatform, setRecalcScopePlatform] = useState(false);
  const [recalcSummary, setRecalcSummary] = useState<any | null>(null);
  const [recalcSearch, setRecalcSearch] = useState('');
  const [recalcPage, setRecalcPage] = useState(1);
  const RECALC_PAGE_SIZE = 8;

  // Deep-link: auto-focus customer when coming from /customers page
  useEffect(() => {
    const incomingSearch = searchParams.get('search');
    const incomingId = searchParams.get('customerId');
    const incomingAction = searchParams.get('action');
    if (incomingAction === 'recalculate') {
      setRecalcSummary(null);
      setRecalcModalOpen(true);
    }
    if (incomingSearch) {
      setCustomerSearch(incomingSearch);
      setActiveTab('CUSTOMERS');
    } else if (incomingId) {
      setCustomerSearch(incomingId);
      setActiveTab('CUSTOMERS');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync Customers via Firestore (bounded by customerLimit, with 0ms SWR cache)
  useEffect(() => {
    if (!businessId) return;
    const swrKey = `loyalty:customers:${businessId}`;
    const cached = getCachedSWR<Customer[]>(swrKey, true);
    if (cached && cached.length > 0) {
      setCustomers(cached);
      setLoadingCustomers(false);
    } else {
      setLoadingCustomers(true);
    }

    const q = query(
      collection(db, 'customers'),
      where('businessId', '==', businessId),
      orderBy('name', 'asc'),
      limit(customerLimit)
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: Customer[] = [];
        snap.forEach((doc) => {
          const d = doc.data();
          if (d?.status !== 'ARCHIVED') {
            list.push({ id: doc.id, ...d } as Customer);
          }
        });
        setCustomers(list);
        setLoadingCustomers(false);
        setCachedSWR(swrKey, list);
      },
      (err) => {
        console.error('Loyalty customers fetch error:', err);
        setLoadingCustomers(false);
      }
    );

    return () => unsubscribe();
  }, [businessId, customerLimit]);

  // Fetch Rules & Rewards (with 0ms SWR cache and 401 token refresh safety)
  const fetchConfig = useCallback(async (forceArg?: boolean | React.MouseEvent) => {
    if (!businessId || !user) return;
    const forceRefresh = forceArg === true;
    const swrKey = `loyalty:config:${businessId}`;
    const hasCached = Boolean(getCachedSWR(swrKey, true));
    if (!hasCached) setLoadingConfig(true);
    try {
      const applyConfig = (data: any) => {
        if (!data) return;
        setRules(data.rules || []);
        setRewards(data.rewards || []);
        setPenalties(data.penalties || []);
        if (data.conversion) {
          if (data.conversion.kesPerPoint !== undefined) {
            setConversionRateKesPerPoint(String(data.conversion.kesPerPoint));
          }
          if (data.conversion.minPointsToRedeem !== undefined) {
            setMinPointsToRedeem(String(data.conversion.minPointsToRedeem));
          }
        }
        if (data.rewards?.length > 0 && !adjustRewardId) {
          setAdjustRewardId(data.rewards[0].id);
        }
      };

      const data = await fetchWithSWR(
        swrKey,
        async () => {
          let token = await getFastIdToken(auth.currentUser || user);
          let res = await fetch('/api/loyalty/rules', {
            headers: {
              Authorization: `Bearer ${token}`,
              'x-business-id': businessId,
            },
          });
          if (res.status === 401) {
            token = await getFastIdToken(auth.currentUser || user, true);
            res = await fetch('/api/loyalty/rules', {
              headers: {
                Authorization: `Bearer ${token}`,
                'x-business-id': businessId,
              },
            });
          }
          if (!res.ok) throw new Error('Failed to load rules');
          return res.json();
        },
        {
          freshTtlMs: 60_000,
          forceRefresh,
          onRevalidate: applyConfig,
        }
      );
      applyConfig(data);
    } catch {
      showError('Could not load loyalty configuration');
    } finally {
      setLoadingConfig(false);
    }
  }, [businessId, user, adjustRewardId, showError]);

  useEffect(() => {
    if (businessId && user) {
      fetchConfig();
    }
  }, [businessId, user, fetchConfig]);

  // Fetch Transactions Ledger (with 0ms SWR cache)
  const fetchLedger = useCallback(async (forceArg?: boolean | React.MouseEvent) => {
    if (!businessId) return;
    const forceRefresh = forceArg === true;
    const swrKey = `loyalty:ledger:${businessId}:${txTypeFilter}`;
    const hasCached = Boolean(getCachedSWR(swrKey));
    if (!hasCached) setLoadingLedger(true);
    try {
      const data = await fetchWithSWR(
        swrKey,
        async () => {
          const token = await getFastIdToken(auth.currentUser);
          const params = new URLSearchParams({ limit: '500' });
          if (txTypeFilter !== 'ALL') params.set('type', txTypeFilter);

          const res = await fetch(`/api/loyalty/transactions?${params}`, {
            headers: {
              Authorization: `Bearer ${token}`,
              'x-business-id': businessId,
            },
          });
          if (!res.ok) throw new Error('Failed to load ledger');
          const json = await res.json();
          return json.transactions || [];
        },
        {
          freshTtlMs: 20_000,
          forceRefresh,
          onRevalidate: (fresh) => setTransactions(fresh),
        }
      );
      setTransactions(data || []);
    } catch {
      showError('Could not load loyalty ledger');
    } finally {
      setLoadingLedger(false);
    }
  }, [businessId, txTypeFilter, showError]);

  // Fetch Financials / P&L Data (with 0ms SWR cache)
  const fetchFinancials = useCallback(async (forceArg?: boolean | React.MouseEvent) => {
    if (!businessId) return;
    const forceRefresh = forceArg === true;
    const swrKey = `loyalty:financials:${businessId}:${financialsDays}`;
    const hasCached = Boolean(getCachedSWR(swrKey));
    if (!hasCached) setLoadingFinancials(true);
    try {
      const data = await fetchWithSWR(
        swrKey,
        async () => {
          const token = await getFastIdToken(auth.currentUser);
          const res = await fetch(`/api/loyalty/financials?days=${financialsDays}`, {
            headers: {
              Authorization: `Bearer ${token}`,
              'x-business-id': businessId,
            },
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson.error || `HTTP error ${res.status}`);
          }
          return res.json();
        },
        {
          freshTtlMs: 30_000,
          forceRefresh,
          onRevalidate: (fresh) => setFinancials(fresh),
        }
      );
      setFinancials(data);
    } catch (err: any) {
      console.error('Fetch financials error:', err);
      showError(err.message || 'Could not load loyalty financials');
    } finally {
      setLoadingFinancials(false);
    }
  }, [businessId, financialsDays, showError]);

  const fetchRedemptionAudit = useCallback(async () => {
    if (!businessId) return;
    setLoadingAudit(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/redemption-audit', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to run redemption audit');
      setRedemptionAudit(json);
    } catch (err: any) {
      showError(err.message || 'Could not load redemption audit');
    } finally {
      setLoadingAudit(false);
    }
  }, [businessId, showError]);

  const handleCompensateOvercharge = async (transactionId: string) => {
    if (!businessId) return;
    setCompensatingTxId(transactionId);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/redemption-audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({ transactionId, confirmCompensation: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Compensation failed');
      showSuccess(
        json.duplicate
          ? 'This redemption was already compensated.'
          : `Credited +${json.creditedPoints} pts via audited ledger adjustment.`
      );
      invalidateSWR('loyalty:ledger:');
      invalidateSWR('loyalty:financials:');
      await fetchRedemptionAudit();
    } catch (err: any) {
      showError(err.message || 'Could not compensate transaction');
    } finally {
      setCompensatingTxId(null);
    }
  };

  useEffect(() => {
    if (activeTab === 'LEDGER') {
      fetchLedger();
    }
    if (activeTab === 'FINANCIALS' && hasPerm('VIEW_FINANCIAL_METRICS')) {
      fetchFinancials();
    }
    if (activeTab === 'AUDIT') {
      fetchRedemptionAudit();
    }
  }, [activeTab, fetchLedger, fetchFinancials, fetchRedemptionAudit, hasPerm]);

  // Handle Manual Points Adjustment
  const handleExecuteAdjustment = async () => {
    if (!adjustTargetCustomer) {
      showError('Please select a customer.');
      return;
    }
    if (!adjustReason.trim()) {
      showError('A mandatory reason is required for points audit tracking.');
      return;
    }

    const pts = Math.abs(parseInt(adjustPoints, 10) || 0);
    if (adjustAction !== 'redeem' && pts <= 0) {
      showError('Please enter a valid points amount greater than 0.');
      return;
    }

    setAdjusting(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/adjust', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
        body: JSON.stringify({
          customerId: adjustTargetCustomer.id,
          action: adjustAction,
          points: pts,
          reason: adjustReason.trim(),
          rewardId: adjustAction === 'redeem' ? adjustRewardId : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to adjust points');

      invalidateSWR('loyalty:ledger:');
      invalidateSWR('loyalty:financials:');
      showSuccess(`Points updated! New balance: ${data.balanceAfter} pts.`);
      setAdjustModalOpen(false);
      setAdjustReason('');
      setAdjustPoints('20');
      if (activeTab === 'LEDGER') fetchLedger(true);
    } catch (err: any) {
      showError(err.message || 'Error executing adjustment.');
    } finally {
      setAdjusting(false);
    }
  };

  // Handle Save Rules & Rewards Configuration
  const handleSaveConfig = async () => {
    const parsedRate = Number(conversionRateKesPerPoint);
    const parsedMinPts = Math.max(1, Math.round(Number(minPointsToRedeem) || 2));
    if (!Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 100) {
      showError('Conversion rate must be between 0.01 and 100 KES per point.');
      return;
    }

    setSavingConfig(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/rules', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
        body: JSON.stringify({
          rules,
          rewards,
          penalties,
          conversion: {
            kesPerPoint: parsedRate,
            minPointsToRedeem: parsedMinPts,
          },
        }),
      });

      if (!res.ok) throw new Error('Failed to save configuration');
      invalidateSWR(`loyalty:config:${businessId}`);
      invalidateSWR(`loyalty:financials:${businessId}:`);
      showSuccess('Loyalty rules and conversion rates saved successfully.');
    } catch (err: any) {
      showError(err.message || 'Error saving loyalty rules.');
    } finally {
      setSavingConfig(false);
    }
  };

  // Execute Authoritative Recalculation (Dry-Run or Live)
  const executeRecalculation = async (dryRun: boolean, scopePlatform: boolean) => {
    setRecalculatingAll(true);
    setRecalcSummary(null);
    setRecalcPage(1);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/recalculate-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
        body: JSON.stringify({
          dryRun,
          allBusinesses: scopePlatform && isPlatformAdmin,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Recalculation failed');

      setRecalcSummary(data);
      if (!dryRun) {
        invalidateSWR('loyalty:');
        showSuccess(`Recalculation complete! Updated ${data.updatedCustomers} customer(s).`);
        if (activeTab === 'LEDGER') fetchLedger(true);
      } else {
        showInfo(`Dry-run analysis complete: ${data.updatedCustomers} customer(s) would be updated.`);
      }
    } catch (err: any) {
      showError(err.message || 'Error executing points recalculation.');
    } finally {
      setRecalculatingAll(false);
    }
  };

  // Per-customer loyalty recalculate
  const handleRecalculateCustomer = async (cust: Customer) => {
    setRecalculatingId(cust.id);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch('/api/loyalty/recalculate-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
        body: JSON.stringify({ customerId: cust.id, dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Recalculate failed');
      const custResult = data.customers?.[0];
      if (custResult) {
        if (custResult.pointDiff !== 0) {
          showSuccess(`${cust.name}: Updated balance to ${custResult.newLoyaltyPoints} pts (${custResult.pointDiff > 0 ? '+' : ''}${custResult.pointDiff} pts diff).`);
        } else {
          showInfo(`${cust.name}: Balance is already accurate (${custResult.newLoyaltyPoints} pts).`);
        }
      } else {
        showSuccess(`Recalculated loyalty points for ${cust.name}.`);
      }
      invalidateSWR('loyalty:ledger:');
      invalidateSWR('loyalty:financials:');
      if (activeTab === 'LEDGER') fetchLedger(true);
    } catch (err: any) {
      showError(err.message || 'Error recalculating points.');
    } finally {
      setRecalculatingId(null);
    }
  };

  // Calculated Metrics
  const metrics = useMemo(() => {
    let totalCirculating = 0;
    let totalLifetime = 0;
    let bronze = 0;
    let silver = 0;
    let gold = 0;
    let platinum = 0;

    for (const c of customers) {
      const pts = Number(c.loyaltyPoints) || 0;
      const life = Number(c.lifetimePoints) || pts;
      totalCirculating += pts;
      totalLifetime += life;
      const t = c.membershipTier || 'Bronze';
      if (t === 'Platinum') platinum++;
      else if (t === 'Gold') gold++;
      else if (t === 'Silver') silver++;
      else bronze++;
    }

    const circulatingLiabilityKES = pointsToKES(totalCirculating);
    const totalRedemptionCostKES = customers.reduce(
      (sum, c) => sum + (Number(c.loyaltyRedemptionCostKES) || 0), 0
    );
    const totalRevenue = customers.reduce((sum, c) => sum + (Number(c.totalSpent) || 0), 0);

    return { totalCirculating, totalLifetime, bronze, silver, gold, platinum, circulatingLiabilityKES, totalRedemptionCostKES, totalRevenue };
  }, [customers]);

  // Canonical server directory search so Loyalty finds every customer beyond the 200-doc client slice
  useEffect(() => {
    if (!businessId || customerSearch.trim().length < 2) {
      setServerMatchedCustomers([]);
      return;
    }
    const abortController = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const token = await getFastIdToken(auth.currentUser);
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        headers['x-business-id'] = businessId;
        const res = await fetch(
          `/api/customers/directory?module=loyalty&q=${encodeURIComponent(customerSearch.trim())}`,
          { headers, signal: abortController.signal }
        );
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data.customers) ? data.customers : [];
          setServerMatchedCustomers(
            list.map((dc: {
              customerId: string;
              name: string;
              phone: string;
              registrationNumber?: string;
              loyaltyPoints?: number;
              lifetimePoints?: number;
              membershipTier?: string;
              totalRentals?: number;
              status?: string;
            }) => ({
              id: dc.customerId,
              name: dc.name,
              phone: dc.phone,
              registrationNumber: dc.registrationNumber || undefined,
              loyaltyPoints: dc.loyaltyPoints || 0,
              lifetimePoints: dc.lifetimePoints || 0,
              membershipTier: (dc.membershipTier as Customer['membershipTier']) || 'Bronze',
              totalRentals: dc.totalRentals || 0,
              status: dc.status,
            }))
          );
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          console.error('Loyalty directory search error:', err);
        }
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      abortController.abort();
    };
  }, [customerSearch, businessId]);

  const serverMatchedIds = useMemo(
    () => new Set(serverMatchedCustomers.map((c) => c.id)),
    [serverMatchedCustomers]
  );

  const mergedCustomers = useMemo(() => {
    if (serverMatchedCustomers.length === 0) return customers;
    const seen = new Set(customers.map((c) => c.id));
    const out = [...customers];
    for (const sc of serverMatchedCustomers) {
      if (!seen.has(sc.id)) out.push(sc);
    }
    return out;
  }, [customers, serverMatchedCustomers]);

  // Filtered Customers
  const filteredCustomers = useMemo(() => {
    return mergedCustomers.filter((c) => {
      const matchesTier = tierFilter === 'ALL' || (c.membershipTier || 'Bronze') === tierFilter;
      if (!matchesTier) return false;
      if (!debouncedCustomerSearch.trim()) return true;
      return serverMatchedIds.has(c.id) || matchCustomerQuery(c, debouncedCustomerSearch);
    });
  }, [mergedCustomers, serverMatchedIds, tierFilter, debouncedCustomerSearch]);

  // Paginated Customers (10 per page)
  const totalCustomerPages = Math.max(1, Math.ceil(filteredCustomers.length / CUSTOMER_PAGE_SIZE));
  const currentCustomerPage = Math.min(customerPage, totalCustomerPages);
  const startCustomerIndex = (currentCustomerPage - 1) * CUSTOMER_PAGE_SIZE;
  const paginatedCustomers = useMemo(() => {
    return filteredCustomers.slice(startCustomerIndex, startCustomerIndex + CUSTOMER_PAGE_SIZE);
  }, [filteredCustomers, startCustomerIndex]);

  // Filtered Ledger
  const filteredLedger = useMemo(() => {
    return transactions.filter((tx) => {
      const matchesType = txTypeFilter === 'ALL' || tx.type === txTypeFilter;
      if (!matchesType) return false;
      if (!debouncedTxSearch.trim()) return true;
      const q = debouncedTxSearch.toLowerCase().trim();
      return (
        (tx.customerName && tx.customerName.toLowerCase().includes(q)) ||
        phoneMatchesQuery(tx.customerPhone, debouncedTxSearch) ||
        (tx.description && tx.description.toLowerCase().includes(q)) ||
        (tx.bookingCode && tx.bookingCode.toLowerCase().includes(q)) ||
        (tx.adminEmail && tx.adminEmail.toLowerCase().includes(q)) ||
        matchCustomerQuery(tx as any, debouncedTxSearch)
      );
    });
  }, [transactions, debouncedTxSearch, txTypeFilter]);

  // Paginated Ledger (10 per page)
  const totalLedgerPages = Math.max(1, Math.ceil(filteredLedger.length / LEDGER_PAGE_SIZE));
  const currentLedgerPage = Math.min(ledgerPage, totalLedgerPages);
  const startLedgerIndex = (currentLedgerPage - 1) * LEDGER_PAGE_SIZE;
  const paginatedLedger = useMemo(() => {
    return filteredLedger.slice(startLedgerIndex, startLedgerIndex + LEDGER_PAGE_SIZE);
  }, [filteredLedger, startLedgerIndex]);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-amber-500/10 text-amber-700 rounded-xl border border-amber-200 shadow-xs">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-stone-900 font-heading">
                Loyalty &amp; Rewards Management
              </h1>
              <p className="text-xs text-stone-500 mt-0.5">
                Manage rider points balances, configure earn rules, and review tamper-proof ledger transactions.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'LEDGER') fetchLedger();
              fetchConfig();
            }}
            className="p-2.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-600 transition-all cursor-pointer shadow-xs"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loadingConfig || loadingLedger ? 'animate-spin' : ''}`} />
          </button>

          {hasPerm('MANAGE_LOYALTY_POINTS') && (
            <>
              <button
                type="button"
                onClick={() => {
                  setRecalcSummary(null);
                  setRecalcModalOpen(true);
                }}
                disabled={recalculatingAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-[0.98] cursor-pointer"
                title="Authoritative recalculation of all rider loyalty points across the platform"
              >
                <Sparkles className={`w-4 h-4 ${recalculatingAll ? 'animate-spin' : ''}`} />
                <span>{recalculatingAll ? 'Recalculating...' : 'Recalculate All Points'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdjustTargetCustomer(null);
                  setAdjustAction('award');
                  setAdjustModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-[0.98] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Adjust Rider Points</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">
              Circulating Balance
            </span>
            <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
              <Coins className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono text-stone-900 mt-2">
            {metrics.totalCirculating.toLocaleString()} <span className="text-xs font-normal text-stone-400">pts</span>
          </p>
          <p className="text-[11px] text-amber-700 font-semibold mt-1 font-mono">
            ≡ KES {metrics.circulatingLiabilityKES.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} liability
          </p>
          <p className="text-[10px] text-stone-400 mt-0.5">Usable by active riders today</p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">
              Lifetime Issued
            </span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono text-emerald-800 mt-2">
            {metrics.totalLifetime.toLocaleString()} <span className="text-xs font-normal text-stone-400">pts</span>
          </p>
          <p className="text-[11px] text-emerald-700 mt-1">Total points ever awarded</p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">
              Total Redemption Cost
            </span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center">
              <PiggyBank className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono text-rose-800 mt-2">
            KES <span className="text-xl">{metrics.totalRedemptionCostKES.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </p>
          <p className="text-[11px] text-rose-700 mt-1">Actual cost of redeemed rewards</p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">
              Tier Breakdown
            </span>
            <div className="w-7 h-7 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono">
              P: {metrics.platinum}
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-50 text-yellow-800 border border-yellow-200 font-mono">
              G: {metrics.gold}
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800 border border-slate-200 font-mono">
              S: {metrics.silver}
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 font-mono">
              B: {metrics.bronze}
            </span>
          </div>
          <p className="text-[11px] text-stone-500 mt-1">Tier distribution</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-stone-200">
        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto scrollbar-hide pb-0.5">
          {[
            { id: 'CUSTOMERS', label: 'Rider Balances', icon: User },
            { id: 'LEDGER', label: 'Audit Ledger', icon: FileText },
            { id: 'RULES', label: 'Earn Rules & Rates', icon: Sliders },
            { id: 'REWARDS', label: 'Rewards & Penalties', icon: Gift },
            { id: 'AUDIT', label: 'Redemption Audit', icon: ShieldAlert },
            ...(hasPerm('VIEW_FINANCIAL_METRICS')
              ? [{ id: 'FINANCIALS', label: 'Loyalty P&L', icon: BarChart3 }]
              : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'border-[#174A3A] text-[#174A3A]'
                    : 'border-transparent text-stone-500 hover:text-stone-800 hover:border-stone-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Rider Balances */}
      {activeTab === 'CUSTOMERS' && (
        <div className="space-y-4">
          {/* Search + Filter */}
          <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search rider by name, phone, reg#..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:ring-2 focus:ring-[#174A3A] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto">
              {['ALL', 'Bronze', 'Silver', 'Gold', 'Platinum'].map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    tierFilter === tier
                      ? 'bg-stone-900 text-white font-bold'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          {loadingCustomers ? (
            <TableSkeleton rows={8} cols={7} />
          ) : (
            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
              {filteredCustomers.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <User className="w-10 h-10 text-stone-300 mx-auto" />
                <h3 className="text-sm font-bold text-stone-800">No riders match your search</h3>
                <p className="text-xs text-stone-400">Try adjusting your filters or search terms.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                      <tr>
                        <th className="py-3 px-4">Rider</th>
                        <th className="py-3 px-4">Tier</th>
                        <th className="py-3 px-4 font-mono">Usable Points</th>
                        <th className="py-3 px-4 font-mono">Lifetime Points</th>
                        <th className="py-3 px-4">Rides</th>
                        <th className="py-3 px-4 font-mono">Platform P&L</th>
                        <th className="py-3 px-4 text-right">Quick Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {paginatedCustomers.map((cust) => {
                        const tier = cust.membershipTier || 'Bronze';
                        const badge = TIER_BADGES[tier] || TIER_BADGES.Bronze;
                        const pts = Number(cust.loyaltyPoints) || 0;
                        const life = Number(cust.lifetimePoints) || pts;
                        const totalRides = Number(cust.totalRentals) || 0;
                        const revenueKES = Number(cust.totalSpent) || 0;
                        const costKES = Number(cust.loyaltyRedemptionCostKES) || 0;
                        const netKES = Number((revenueKES - costKES).toFixed(2));
                        const isProfit = netKES >= 0;
                        const ridesNeeded = Math.max(0, 10 - totalRides);

                        return (
                          <tr key={cust.id} className="hover:bg-stone-50/80 transition-colors">
                            <td className="py-3.5 px-4">
                              <p className="font-bold text-stone-900 leading-tight">{cust.name}</p>
                              <p className="text-[11px] text-stone-500 font-mono mt-0.5">
                                {formatPhoneDisplay(cust.phone)} {cust.registrationNumber || (cust as any).customerRegNumber || (cust as any).studentId ? `• ${cust.registrationNumber || (cust as any).customerRegNumber || (cust as any).studentId}` : ''}
                              </p>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.bg} ${badge.text} ${badge.border}`}>
                                {tier}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 font-mono font-bold text-amber-700 text-sm">
                              {pts.toLocaleString()} pts
                            </td>
                            <td className="py-3.5 px-4 font-mono text-stone-600">
                              {life.toLocaleString()} pts
                            </td>
                            <td className="py-3.5 px-4 text-stone-600">
                              <span className="font-semibold">{totalRides}</span>
                              {ridesNeeded > 0 && (
                                <p className="text-[10px] text-amber-600 font-mono mt-0.5">
                                  {ridesNeeded} to free-ride
                                </p>
                              )}
                              {ridesNeeded === 0 && (
                                <p className="text-[10px] text-emerald-600 font-mono mt-0.5">
                                  ✓ Eligible
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="space-y-0.5">
                                <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                                  isProfit ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                  {isProfit ? '🟢' : '🔴'} {isProfit ? '+' : ''}KES {netKES.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                                {costKES > 0 && (
                                  <p className="text-[10px] text-stone-400 font-mono">
                                    Rev: {revenueKES.toFixed(0)} − Cost: {costKES.toFixed(0)}
                                  </p>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => handleRecalculateCustomer(cust)}
                                  disabled={recalculatingId === cust.id || recalculatingAll}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
                                  title="Recalculate loyalty points from completed rides & group rides"
                                >
                                  {recalculatingId === cust.id ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  Recalc
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustTargetCustomer(cust);
                                    setAdjustAction('award');
                                    setAdjustPoints('20');
                                    setAdjustModalOpen(true);
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                                  title="Award Bonus Points"
                                >
                                  + Award
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustTargetCustomer(cust);
                                    setAdjustAction('deduct');
                                    setAdjustPoints('10');
                                    setAdjustModalOpen(true);
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 transition-colors cursor-pointer"
                                  title="Deduct Points"
                                >
                                  − Deduct
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustTargetCustomer(cust);
                                    setAdjustAction('redeem');
                                    setAdjustModalOpen(true);
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer"
                                  title="Redeem for Reward"
                                >
                                  Redeem
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                <div className="px-4 py-3.5 border-t border-stone-200 bg-stone-50/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-500">
                  <div className="font-medium">
                    Showing <span className="font-bold text-stone-900 font-mono">{startCustomerIndex + 1}</span> to{' '}
                    <span className="font-bold text-stone-900 font-mono">
                      {Math.min(startCustomerIndex + CUSTOMER_PAGE_SIZE, filteredCustomers.length)}
                    </span>{' '}
                    of <span className="font-bold text-stone-900 font-mono">{filteredCustomers.length}</span> riders
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCustomerPage((prev) => Math.max(1, prev - 1))}
                      disabled={currentCustomerPage <= 1}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-semibold text-stone-700 transition-colors shadow-xs"
                      title="Previous 10 riders"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>

                    <span className="px-3 py-1 rounded-lg bg-stone-100 font-mono font-bold text-stone-800 text-[11px]">
                      Page {currentCustomerPage} of {totalCustomerPages}
                    </span>

                    <button
                      type="button"
                      onClick={() => setCustomerPage((prev) => Math.min(totalCustomerPages, prev + 1))}
                      disabled={currentCustomerPage >= totalCustomerPages}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-semibold text-stone-700 transition-colors shadow-xs"
                      title="Next 10 riders"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    {customers.length >= customerLimit && (
                      <button
                        type="button"
                        onClick={() => setCustomerLimit((prev) => prev + 200)}
                        className="ml-1 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold transition-colors cursor-pointer"
                        title="Load more riders from server"
                      >
                        Load More (+200)
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    )}

      {/* TAB 2: Audit Transaction Ledger */}
      {activeTab === 'LEDGER' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search ledger by rider, reason, staff..."
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:ring-2 focus:ring-[#174A3A] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto">
              {['ALL', 'EARN', 'BONUS', 'REDEEM', 'PENALTY', 'MANUAL_ADJUSTMENT'].map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setTxTypeFilter(type)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    txTypeFilter === type
                      ? 'bg-stone-900 text-white font-bold'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  {type === 'ALL' ? 'All Types' : type}
                </button>
              ))}
            </div>
          </div>

          {loadingLedger ? (
            <TableSkeleton rows={8} cols={7} />
          ) : (
            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
              {filteredLedger.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <FileText className="w-10 h-10 text-stone-300 mx-auto" />
                <h3 className="text-sm font-bold text-stone-800">No transaction records found</h3>
                <p className="text-xs text-stone-400">Transactions generated from ride completions and manual adjustments appear here.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                    <tr>
                      <th className="py-3 px-4">Date / Time</th>
                      <th className="py-3 px-4">Rider</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4 font-mono">Points</th>
                      <th className="py-3 px-4">Description / Audit Reason</th>
                      <th className="py-3 px-4 font-mono">Balance (Before → After)</th>
                      <th className="py-3 px-4">Authorized By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 font-sans">
                    {paginatedLedger.map((tx) => {
                      const badge = TX_BADGES[tx.type] || TX_BADGES.MANUAL_ADJUSTMENT;
                      const isPositive = tx.points > 0;

                      return (
                        <tr key={tx.id} className="hover:bg-stone-50/80 transition-colors">
                          <td className="py-3 px-4 font-mono text-[11px] text-stone-500 whitespace-nowrap">
                            {formatIsoDate(tx.createdAt)}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-stone-900 leading-tight">{tx.customerName}</p>
                            <p className="text-[10px] text-stone-500 font-mono mt-0.5">{tx.customerPhone}</p>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.bg} ${badge.text}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">
                            <span className={isPositive ? 'text-emerald-700' : 'text-rose-700'}>
                              {isPositive ? `+${tx.points}` : tx.points} pts
                            </span>
                          </td>
                          <td className="py-3 px-4 text-stone-700 max-w-xs">
                            <p className="truncate font-medium">{tx.description}</p>
                            {tx.reason && tx.reason !== tx.description && (
                              <p className="text-[10px] text-stone-400 mt-0.5">Audit: {tx.reason}</p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-stone-600 whitespace-nowrap">
                            {tx.balanceBefore} → <strong className="text-stone-900">{tx.balanceAfter}</strong>
                          </td>
                          <td className="py-3 px-4 text-stone-500 text-[11px] whitespace-nowrap">
                            {tx.adminEmail || 'System Auto'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Ledger Pagination Controls */}
            {filteredLedger.length > LEDGER_PAGE_SIZE && (
              <div className="px-4 py-3.5 border-t border-stone-200 bg-stone-50/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-500">
                <div className="font-medium">
                  Showing <span className="font-bold text-stone-900 font-mono">{startLedgerIndex + 1}</span> to{' '}
                  <span className="font-bold text-stone-900 font-mono">
                    {Math.min(startLedgerIndex + LEDGER_PAGE_SIZE, filteredLedger.length)}
                  </span>{' '}
                  of <span className="font-bold text-stone-900 font-mono">{filteredLedger.length}</span> transactions
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLedgerPage((prev) => Math.max(1, prev - 1))}
                    disabled={currentLedgerPage <= 1}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-semibold text-stone-700 transition-colors shadow-xs"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                  <span className="px-2.5 py-1 font-mono font-bold text-stone-800 text-xs bg-white border border-stone-200 rounded-lg">
                    {currentLedgerPage} / {totalLedgerPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLedgerPage((prev) => Math.min(totalLedgerPages, prev + 1))}
                    disabled={currentLedgerPage >= totalLedgerPages}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer font-semibold text-stone-700 transition-colors shadow-xs"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    )}
  </div>
)}

      {/* TAB 3: Points Rules & Rates */}
      {activeTab === 'RULES' && (
        <div className="space-y-4">
          {/* Authoritative Conversion Rate Config */}
          <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100">
              <div>
                <h3 className="text-sm font-bold text-stone-900 font-heading">Redemption Conversion Rate</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Configure the exact proportional monetary value of each loyalty point used across checkout, ledger valuation, and auditing.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="px-4 py-2 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer shadow-xs self-start sm:self-auto"
              >
                {savingConfig ? 'Saving...' : 'Save Changes'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-stone-200 bg-stone-50/50 space-y-1.5">
                <label className="text-xs font-bold text-stone-800 block">Value Per Point (KES)</label>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-stone-500">1 pt = KES</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.01"
                    max="100"
                    value={conversionRateKesPerPoint}
                    onChange={(e) => setConversionRateKesPerPoint(e.target.value)}
                    className="w-24 px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                  />
                </div>
                <p className="text-[11px] text-stone-500">
                  100 pts = KES {((Number(conversionRateKesPerPoint) || 0.5) * 100).toFixed(0)} · KES 1 ={' '}
                  {Math.ceil(1 / Math.max(0.01, Number(conversionRateKesPerPoint) || 0.5))} pts
                </p>
              </div>

              <div className="p-4 rounded-xl border border-stone-200 bg-stone-50/50 space-y-1.5">
                <label className="text-xs font-bold text-stone-800 block">Minimum Points to Redeem</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={minPointsToRedeem}
                    onChange={(e) => setMinPointsToRedeem(e.target.value)}
                    className="w-24 px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                  />
                  <span className="text-xs font-mono text-stone-500">pts</span>
                </div>
                <p className="text-[11px] text-stone-500">
                  Allows micro-redemptions (e.g. KES 2 ride ={' '}
                  {Math.round(2 / Math.max(0.01, Number(conversionRateKesPerPoint) || 0.5))} pts).
                </p>
              </div>

              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-1">
                <p className="text-xs font-bold text-emerald-900">Proportional Anti-Overcharge Active</p>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  Checkout deducts only the exact points needed for the fare or split allocation—never a fixed 100-point block for short rides.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <div>
                <h3 className="text-sm font-bold text-stone-900 font-heading">Earn Rates Configuration</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Define points riders automatically earn upon completed rides and community activities.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rules.map((rule, idx) => (
                <div key={rule.type || idx} className="p-4 rounded-xl border border-stone-200 bg-stone-50/50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-stone-900">{rule.name}</span>
                    <label className="flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.enabled !== false}
                        onChange={(e) => {
                          const updated = [...rules];
                          updated[idx] = { ...rule, enabled: e.target.checked };
                          setRules(updated);
                        }}
                        className="rounded text-[#174A3A] focus:ring-[#174A3A]"
                      />
                      <span>Active</span>
                    </label>
                  </div>
                  <p className="text-[11px] text-stone-500">{rule.description}</p>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs font-semibold text-stone-700">Points Awarded:</span>
                    <input
                      type="number"
                      value={rule.points}
                      onChange={(e) => {
                        const updated = [...rules];
                        updated[idx] = { ...rule, points: parseInt(e.target.value, 10) || 0 };
                        setRules(updated);
                      }}
                      className="w-24 px-2.5 py-1 bg-white border border-stone-300 rounded-lg text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                    />
                    <span className="text-xs font-mono text-stone-500">pts</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Rewards Catalog & Penalties */}
      {activeTab === 'REWARDS' && (
        <div className="space-y-6">
          {/* Rewards Section */}
          <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <div>
                <h3 className="text-sm font-bold text-stone-900 font-heading">Redeemable Rewards Catalog</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Rewards riders can unlock by redeeming their points balance.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="px-4 py-2 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {savingConfig ? 'Saving...' : 'Save Rewards'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {rewards.map((reward, idx) => (
                <div key={reward.id || idx} className="p-4 rounded-xl border border-stone-200 bg-stone-50/50 space-y-3 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-xs text-stone-900">{reward.name}</h4>
                      <label className="flex items-center gap-1 text-[11px] text-stone-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reward.enabled !== false}
                          onChange={(e) => {
                            const updated = [...rewards];
                            updated[idx] = { ...reward, enabled: e.target.checked };
                            setRewards(updated);
                          }}
                          className="rounded text-[#174A3A] focus:ring-[#174A3A]"
                        />
                        <span>Active</span>
                      </label>
                    </div>
                    {reward.description && <p className="text-[11px] text-stone-500">{reward.description}</p>}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                    <span className="text-[11px] text-stone-500">Points Cost:</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={reward.pointsRequired}
                        onChange={(e) => {
                          const updated = [...rewards];
                          updated[idx] = { ...reward, pointsRequired: parseInt(e.target.value, 10) || 1 };
                          setRewards(updated);
                        }}
                        className="w-20 px-2 py-1 bg-white border border-stone-300 rounded-lg text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                      />
                      <span className="text-xs font-mono text-stone-500">pts</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Penalties Section */}
          <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="pb-3 border-b border-stone-100">
              <h3 className="text-sm font-bold text-stone-900 font-heading">Verified Damage &amp; Penalty Matrix</h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Standard points deducted when attendant logs verified equipment damage or severe return delay. Usable balance cannot fall below zero.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {penalties.map((penalty, idx) => (
                <div key={penalty.type || idx} className="p-4 rounded-xl border border-stone-200 bg-rose-50/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-stone-900">{penalty.name}</span>
                    <span className="font-mono text-xs font-bold text-rose-700">{penalty.points} pts</span>
                  </div>
                  <p className="text-[11px] text-stone-500">{penalty.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Redemption Discrepancy Audit */}
      {activeTab === 'AUDIT' && (
        <div className="space-y-4">
          <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-stone-900 font-heading">Historical Redemption Discrepancy Audit</h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Scans REDEEM transactions to flag historical over-deductions (such as 100-point block charges on low-fare rides) and lets authorized managers issue idempotent ledger compensations.
              </p>
            </div>
            <button
              type="button"
              onClick={fetchRedemptionAudit}
              disabled={loadingAudit}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
              {loadingAudit ? 'Scanning...' : 'Re-scan Ledger'}
            </button>
          </div>

          {loadingAudit ? (
            <div className="py-12 text-center bg-white border border-stone-200 rounded-2xl">
              <RefreshCw className="w-6 h-6 animate-spin text-stone-400 mx-auto" />
              <p className="text-xs text-stone-500 mt-2">Auditing loyalty redemption transactions...</p>
            </div>
          ) : !redemptionAudit ? (
            <div className="py-12 text-center bg-white border border-stone-200 rounded-2xl">
              <ShieldAlert className="w-8 h-8 text-stone-300 mx-auto" />
              <p className="text-xs text-stone-500 mt-2">Run scan to inspect historical redemption accuracy.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase font-mono">Scanned Redemptions</p>
                  <p className="text-xl font-bold font-mono text-stone-900 mt-1">{redemptionAudit.totalRedemptionsScanned ?? 0}</p>
                </div>
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase font-mono">Uncompensated Issues</p>
                  <p className={`text-xl font-bold font-mono mt-1 ${(redemptionAudit.uncompensatedCount || 0) > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {redemptionAudit.uncompensatedCount ?? 0}
                  </p>
                </div>
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase font-mono">Excess Points Owed</p>
                  <p className="text-xl font-bold font-mono text-amber-700 mt-1">
                    +{Number(redemptionAudit.totalExcessPoints || 0).toLocaleString()} pts
                  </p>
                </div>
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase font-mono">Monetary Value Impact</p>
                  <p className="text-xl font-bold font-mono text-stone-900 mt-1">
                    KES {Number(redemptionAudit.totalMonetaryImpactKes || 0).toFixed(2)}
                  </p>
                </div>
              </div>

              {(redemptionAudit.discrepancies || []).length === 0 ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center space-y-1">
                  <CheckCircle2 className="w-7 h-7 text-emerald-700 mx-auto" />
                  <p className="text-sm font-bold text-emerald-900">All Loyalty Redemptions Reconciled</p>
                  <p className="text-xs text-emerald-700">No excess point deductions found against applied KES discounts.</p>
                </div>
              ) : (
                <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                        <tr>
                          <th className="py-3 px-4">Rider / Booking</th>
                          <th className="py-3 px-4 font-mono">Applied Discount</th>
                          <th className="py-3 px-4 font-mono">Deducted vs Expected</th>
                          <th className="py-3 px-4 font-mono">Overcharge</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {redemptionAudit.discrepancies.map((d: any) => (
                          <tr key={d.transactionId} className="hover:bg-stone-50/70">
                            <td className="py-3 px-4">
                              <p className="font-bold text-stone-900">{d.customerName || 'Rider'}</p>
                              <p className="text-[10px] font-mono text-stone-500">
                                {d.bookingCode || d.transactionId} · {d.createdAt ? formatIsoDate(d.createdAt) : ''}
                              </p>
                            </td>
                            <td className="py-3 px-4 font-mono text-stone-700">
                              KES {Number(d.discountAppliedKes || 0).toFixed(0)} (fare KES {Number(d.rideFareKes || 0).toFixed(0)})
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <span className="text-rose-700 font-bold">{d.pointsDeducted}</span>
                              <span className="text-stone-400 mx-1">vs</span>
                              <span className="text-emerald-700 font-bold">{d.expectedPointsDeduction}</span> pts
                            </td>
                            <td className="py-3 px-4 font-mono text-amber-800 font-bold">
                              +{d.excessPointsDeducted} pts (KES {Number(d.monetaryImpactKes || 0).toFixed(2)})
                            </td>
                            <td className="py-3 px-4 text-right">
                              {d.compensated ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3" /> Compensated
                                </span>
                              ) : hasPerm('MANAGE_LOYALTY_POINTS') ? (
                                <button
                                  type="button"
                                  disabled={compensatingTxId === d.transactionId}
                                  onClick={() => handleCompensateOvercharge(d.transactionId)}
                                  className="px-3 py-1.5 rounded-lg bg-[#174A3A] hover:bg-[#123B30] text-white text-[11px] font-bold transition-all disabled:opacity-50 cursor-pointer"
                                >
                                  {compensatingTxId === d.transactionId ? 'Crediting...' : `Restore +${d.excessPointsDeducted} pts`}
                                </button>
                              ) : (
                                <span className="text-[10px] text-stone-400">Requires Loyalty Manage Perm</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 6: Loyalty P&L / Financials */}
      {activeTab === 'FINANCIALS' && hasPerm('VIEW_FINANCIAL_METRICS') && (
        <div className="space-y-5">
          {/* Period Selector & Refresh */}
          <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-stone-900 font-heading">Loyalty Programme P&L</h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Platform cost accounting — every point issued is a liability. Track profit vs redemption cost.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-stone-500 font-medium">Period:</span>
              {[7, 14, 30, 60, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => { setFinancialsDays(d); }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    financialsDays === d
                      ? 'bg-stone-900 text-white'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  {d}d
                </button>
              ))}
              <button
                type="button"
                onClick={fetchFinancials}
                className="p-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-600 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loadingFinancials ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {loadingFinancials ? (
            <div className="py-16 text-center space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-stone-400 mx-auto" />
              <p className="text-xs text-stone-500">Loading loyalty financials...</p>
            </div>
          ) : !financials ? (
            <div className="py-16 text-center">
              <BarChart3 className="w-10 h-10 text-stone-300 mx-auto" />
              <p className="text-sm font-bold text-stone-700 mt-2">No financials data yet</p>
              <p className="text-xs text-stone-400">Select a period above to load P&L data</p>
            </div>
          ) : (
            <>
              {/* Summary KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">Outstanding Liability</p>
                  <p className="text-xl font-bold font-mono text-amber-700 mt-1">
                    KES {Number(financials.summary?.outstandingLiabilityKES || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-[10px] text-amber-600 mt-0.5 font-mono">
                    {Number(financials.summary?.totalCirculatingPoints || 0).toLocaleString()} pts × KES {Number(financials.summary?.kesPerPoint ?? conversionRateKesPerPoint ?? 0.5).toFixed(2)}
                  </p>
                  <p className="text-[10px] text-stone-400 mt-1">If all points were redeemed today</p>
                </div>
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">Total Redemption Cost</p>
                  <p className="text-xl font-bold font-mono text-rose-700 mt-1">
                    KES {Number(financials.summary?.totalRedemptionCostKES || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-[10px] text-rose-600 mt-0.5 font-mono">{Number(financials.summary?.totalPointsRedeemed || 0).toLocaleString()} pts redeemed</p>
                  <p className="text-[10px] text-stone-400 mt-1">Actual cost paid out to riders</p>
                </div>
                <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs">
                  <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">Total Revenue</p>
                  <p className="text-xl font-bold font-mono text-emerald-700 mt-1">
                    KES {Number(financials.summary?.totalTotalSpentKES || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-[10px] text-emerald-600 mt-0.5">Cumulative from all riders</p>
                </div>
                <div className={`rounded-2xl p-4 shadow-xs border ${
                  Number(financials.summary?.lifetimePlatformNetKES || 0) >= 0
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-rose-50 border-rose-200'
                }`}>
                  <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wider font-mono">Net Platform Profit</p>
                  <p className={`text-xl font-bold font-mono mt-1 ${Number(financials.summary?.lifetimePlatformNetKES || 0) >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                    {Number(financials.summary?.lifetimePlatformNetKES || 0) >= 0 ? '+' : ''}KES {Number(financials.summary?.lifetimePlatformNetKES || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-[10px] text-stone-500 mt-0.5">Revenue − redemption cost</p>
                </div>
              </div>

              {/* Profitability Explainer */}
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-stone-600" />
                  <h4 className="text-sm font-bold text-stone-900">Loyalty Programme Economics</h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="bg-white border border-stone-200 rounded-xl p-3 space-y-1">
                    <p className="font-bold text-stone-700">Points Value</p>
                    <p className="text-stone-500">100 pts = 1 Free Hour</p>
                    <p className="text-stone-500">1 pt = KES 0.50 cost</p>
                    <p className="font-semibold text-amber-700">60 pts max per ride</p>
                  </div>
                  <div className="bg-white border border-stone-200 rounded-xl p-3 space-y-1">
                    <p className="font-bold text-stone-700">10-Ride Gate Rule</p>
                    <p className="text-stone-500">10 rides × avg KES 50 = KES 500</p>
                    <p className="text-stone-500">Free hour cost = KES 50</p>
                    <p className="font-semibold text-emerald-700">Net profit = KES 450 (90%)</p>
                  </div>
                  <div className="bg-white border border-stone-200 rounded-xl p-3 space-y-1">
                    <p className="font-bold text-stone-700">Daily Ride Cap</p>
                    <p className="text-stone-500">Full-day = KES 300 revenue</p>
                    <p className="text-stone-500">Max award = 60 pts = KES 30 liability</p>
                    <p className="font-semibold text-emerald-700">90% margin per daily ride</p>
                  </div>
                </div>
              </div>

              {/* Daily Points Chart */}
              {financials.dailySeries && financials.dailySeries.length > 0 && (
                <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-stone-900">Daily Points Activity ({financialsDays}d)</h4>
                    <div className="flex items-center gap-3 text-[10px] font-bold">
                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" /> Issued</span>
                      <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-400 inline-block" /> Redeemed</span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <div className="flex items-end gap-1 min-w-max" style={{ height: '100px' }}>
                      {financials.dailySeries.slice(-30).map((day: any) => {
                        const maxPts = Math.max(...financials.dailySeries.map((d: any) => d.pointsIssued + d.pointsRedeemed), 1);
                        const issuedH = Math.max(2, (day.pointsIssued / maxPts) * 90);
                        const redeemedH = Math.max(0, (day.pointsRedeemed / maxPts) * 90);
                        return (
                          <div key={day.date} className="flex flex-col items-center gap-0.5 group relative" style={{ minWidth: '16px' }}>
                            <div className="absolute bottom-full mb-1 bg-stone-900 text-white text-[9px] rounded px-1.5 py-0.5 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 pointer-events-none font-mono">
                              {day.date}: +{day.pointsIssued}pts issued, −{day.pointsRedeemed}pts redeemed<br />
                              Cost: KES {day.redemptionCostKES}
                            </div>
                            <div className="flex flex-col items-center gap-px">
                              <div className="w-3 rounded-t-sm bg-amber-400" style={{ height: `${issuedH}px` }} />
                              {redeemedH > 0 && <div className="w-3 bg-rose-400" style={{ height: `${redeemedH}px` }} />}
                            </div>
                            <span className="text-[8px] text-stone-400 font-mono rotate-90 origin-center mt-1" style={{ writingMode: 'vertical-lr', fontSize: '7px' }}>
                              {day.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Per-User P&L Table */}
              {financials.perUserPnL && financials.perUserPnL.length > 0 && (
                <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
                  <div className="px-5 py-4 border-b border-stone-100">
                    <h4 className="text-sm font-bold text-stone-900">Per-Rider Platform P&L</h4>
                    <p className="text-xs text-stone-500 mt-0.5">Revenue earned from each rider vs loyalty redemption cost. Sorted by revenue.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                        <tr>
                          <th className="py-3 px-4">Rider</th>
                          <th className="py-3 px-4">Rides</th>
                          <th className="py-3 px-4 font-mono">Revenue (KES)</th>
                          <th className="py-3 px-4 font-mono">Redeem Cost (KES)</th>
                          <th className="py-3 px-4 font-mono">Net P&L</th>
                          <th className="py-3 px-4">Pts Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {financials.perUserPnL.slice(0, 50).map((u: any) => (
                          <tr key={u.customerId} className="hover:bg-stone-50/80 transition-colors">
                            <td className="py-3 px-4">
                              <p className="font-bold text-stone-900 leading-tight">{u.customerName}</p>
                              <p className="text-[10px] text-stone-400 font-mono">{u.customerPhone}</p>
                            </td>
                            <td className="py-3 px-4 text-stone-600 font-mono">{u.totalRides}</td>
                            <td className="py-3 px-4 font-mono text-emerald-700 font-semibold">
                              {Number(u.revenueKES).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3 px-4 font-mono text-rose-600">
                              {Number(u.costKES).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3 px-4">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                                u.isProfit ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                              }`}>
                                {u.isProfit ? '🟢 +' : '🔴 '}KES {Math.abs(Number(u.netKES)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-amber-700">
                              {Number(u.loyaltyPoints).toLocaleString()} pts
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {financials.perUserPnL.length > 50 && (
                    <div className="px-5 py-3 bg-stone-50 border-t border-stone-200 text-xs text-stone-500 text-center">
                      Showing top 50 riders by revenue. {financials.perUserPnL.length - 50} more riders not shown.
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Manual Points Adjustment Modal */}
      {adjustModalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white border border-stone-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
                  <Coins className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 font-heading">Manual Points Adjustment</h3>
                  <p className="text-xs text-stone-500">Total admin override with mandatory audit trail logging.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Target Customer Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-stone-700">Target Rider</label>
              {adjustTargetCustomer ? (
                <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-stone-900">{adjustTargetCustomer.name}</p>
                    <p className="text-[10px] text-stone-500 font-mono">
                      {adjustTargetCustomer.phone} • Current Balance: <strong>{adjustTargetCustomer.loyaltyPoints || 0} pts</strong> ({adjustTargetCustomer.membershipTier || 'Bronze'})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdjustTargetCustomer(null)}
                    className="text-[11px] text-emerald-800 font-bold hover:underline"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <select
                  onChange={(e) => {
                    const c = customers.find(x => x.id === e.target.value);
                    if (c) setAdjustTargetCustomer(c);
                  }}
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                  defaultValue=""
                >
                  <option value="" disabled>-- Select a Rider to Adjust --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone}) — {c.loyaltyPoints || 0} pts
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Action Type */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-stone-700">Adjustment Type</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: 'award', label: 'Award (Bonus)', color: 'text-emerald-800 border-emerald-300 bg-emerald-50' },
                  { key: 'deduct', label: 'Deduct (Penalty)', color: 'text-rose-800 border-rose-300 bg-rose-50' },
                  { key: 'redeem', label: 'Redeem Reward', color: 'text-indigo-800 border-indigo-300 bg-indigo-50' },
                ].map((act) => (
                  <button
                    key={act.key}
                    type="button"
                    onClick={() => setAdjustAction(act.key as any)}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer text-center ${
                      adjustAction === act.key
                        ? `${act.color} ring-2 ring-current shadow-xs`
                        : 'border-stone-200 text-stone-600 bg-stone-50 hover:bg-stone-100'
                    }`}
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            </div>

            {/* If Redeem: Pick reward */}
            {adjustAction === 'redeem' ? (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-700">Select Reward</label>
                <select
                  value={adjustRewardId}
                  onChange={(e) => setAdjustRewardId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                >
                  {rewards.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.pointsRequired} pts)
                    </option>
                  ))}
                </select>
                {(() => {
                  const selReward = rewards.find(r => r.id === adjustRewardId);
                  if (selReward?.rewardType === 'FREE_HOUR' && adjustTargetCustomer) {
                    const rides = Number(adjustTargetCustomer.totalRentals) || 0;
                    const hasRedeemed = (Number(adjustTargetCustomer.loyaltyRedemptionCostKES) || 0) > 0;
                    if (!hasRedeemed && rides < 10) {
                      return (
                        <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 space-y-0.5">
                          <p className="font-bold flex items-center gap-1 text-[11px]">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            10-Ride Qualification Gate Notice
                          </p>
                          <p className="text-[10px] text-amber-800 leading-snug">
                            This rider has completed <strong>{rides}</strong> of 10 required rides (needs <strong>{10 - rides}</strong> more). The system gate will enforce 10 completed rides before this reward can be disbursed.
                          </p>
                        </div>
                      );
                    }
                  }
                  return null;
                })()}
              </div>
            ) : (
              /* Points input */
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-700">Points to {adjustAction === 'award' ? 'Award' : 'Deduct'}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    value={adjustPoints}
                    onChange={(e) => setAdjustPoints(e.target.value)}
                    className="w-32 px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
                  />
                  <div className="flex gap-1.5">
                    {[10, 20, 50, 100].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => setAdjustPoints(String(quick))}
                        className="px-2.5 py-1 text-xs font-mono font-semibold bg-stone-100 hover:bg-stone-200 rounded-lg text-stone-700 cursor-pointer"
                      >
                        +{quick}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Mandatory Reason */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-stone-700 flex items-center justify-between">
                <span>Audit Reason / Justification</span>
                <span className="text-[10px] text-rose-600 font-normal">Mandatory</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Good service compensation, Equipment damage deduction..."
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#174A3A]"
              />
              <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                {[
                  'Goodwill Compensation',
                  'Minor Bike Defect',
                  'Campus Promo Bonus',
                  'Overdue Return Penalty',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAdjustReason(preset)}
                    className="px-2 py-0.5 text-[10px] bg-stone-100 hover:bg-stone-200 text-stone-600 rounded whitespace-nowrap cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Balance Preview */}
            {adjustTargetCustomer && (
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 font-mono block">Balance Preview</span>
                <p className="text-amber-950 font-mono">
                  Current: <strong>{adjustTargetCustomer.loyaltyPoints || 0} pts</strong> →{' '}
                  New Balance:{' '}
                  <strong className="text-emerald-800">
                    {adjustAction === 'award'
                      ? (adjustTargetCustomer.loyaltyPoints || 0) + (parseInt(adjustPoints, 10) || 0)
                      : adjustAction === 'deduct'
                      ? Math.max(0, (adjustTargetCustomer.loyaltyPoints || 0) - (parseInt(adjustPoints, 10) || 0))
                      : Math.max(0, (adjustTargetCustomer.loyaltyPoints || 0) - (rewards.find(r => r.id === adjustRewardId)?.pointsRequired || 0))} pts
                  </strong>
                </p>
              </div>
            )}

            {/* Modal Actions */}
            <div className="pt-2 border-t border-stone-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={adjusting || !adjustTargetCustomer || !adjustReason.trim()}
                onClick={handleExecuteAdjustment}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#174A3A] hover:bg-[#123B30] disabled:opacity-50 cursor-pointer shadow-xs transition-all active:scale-[0.98]"
              >
                {adjusting ? 'Processing...' : 'Confirm Adjustment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Platform-Wide Recalculation Modal ── */}
      {recalcModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-stone-200 max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-stone-100 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-gradient-to-br from-amber-500 to-amber-700 text-white rounded-xl shadow-xs">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 font-heading">
                    Authoritative Points Recalculation
                  </h3>
                  <p className="text-xs text-stone-500">
                    Recomputes points from verified bookings, caps unbilled hours, and credits group rides.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecalcModalOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1 custom-scrollbar">
              {/* Rules banner */}
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs space-y-2 text-amber-950">
                <p className="font-bold flex items-center gap-1.5 text-amber-900">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                  Audit &amp; Recalculation Policy Enforced:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-amber-900">
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-700">1.</span>
                    <span><strong>Paid-Hours Capping:</strong> Only paid rental hours earn points. Overdue or forgotten return clicks are strictly capped.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-700">2.</span>
                    <span><strong>Test Ride Filtering:</strong> Instant cancellations or developer test dispatches (&lt; 5 mins, fare &le; KES 5) earn 0 points.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-700">3.</span>
                    <span><strong>Group Rides:</strong> Official completed community group rides are credited toward lifetime and usable points.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-700">4.</span>
                    <span><strong>Balance Safety:</strong> Non-negative balance policy is strictly maintained. Audit entries are logged in the tamper-proof ledger.</span>
                  </div>
                </div>
              </div>

              {/* In Progress Loading State */}
              {recalculatingAll && (
                <div className="py-12 flex flex-col items-center justify-center space-y-3">
                  <div className="w-12 h-12 rounded-full border-4 border-amber-200 border-t-amber-600 animate-spin" />
                  <p className="text-sm font-bold text-stone-800">Recalculating Platform Loyalty Points...</p>
                  <p className="text-xs text-stone-500 max-w-md text-center">
                    Auditing completed bookings, matching customer accounts, capping paid durations, and recalculating authoritative tiers.
                  </p>
                </div>
              )}

              {/* Pre-Recalculation Configuration (when not running and no results yet) */}
              {!recalculatingAll && !recalcSummary && (
                <div className="space-y-4 pt-2">
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
                    <span className="text-xs font-bold text-stone-800 uppercase tracking-wider font-mono">
                      Execution Scope &amp; Mode
                    </span>

                    {/* Dry Run Toggle */}
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={recalcDryRun}
                        onChange={(e) => setRecalcDryRun(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-stone-300"
                      />
                      <div>
                        <p className="text-xs font-bold text-stone-800">Dry-Run Preview Mode</p>
                        <p className="text-[11px] text-stone-500">
                          Inspect point adjustments and see which customers will change without saving changes to the database.
                        </p>
                      </div>
                    </label>

                    {/* Platform-wide Toggle (only for platform admins) */}
                    {isPlatformAdmin && (
                      <label className="flex items-center gap-3 cursor-pointer pt-2 border-t border-stone-200">
                        <input
                          type="checkbox"
                          checked={recalcScopePlatform}
                          onChange={(e) => setRecalcScopePlatform(e.target.checked)}
                          className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-stone-300"
                        />
                        <div>
                          <p className="text-xs font-bold text-stone-800">Recalculate Platform-Wide (All Organizations)</p>
                          <p className="text-[11px] text-stone-500">
                            Apply recalculation across all tenant organizations on the Cycleflow platform, not just the active business.
                          </p>
                        </div>
                      </label>
                    )}
                  </div>
                </div>
              )}

              {/* Results View (when recalcSummary is available) */}
              {!recalculatingAll && recalcSummary && (
                <div className="space-y-4">
                  {/* Results Header Status */}
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                      recalcSummary.dryRun 
                        ? 'bg-amber-100 text-amber-900 border border-amber-300' 
                        : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                    }`}>
                      {recalcSummary.dryRun ? '🔍 Dry-Run Preview (No database changes saved)' : '✓ Live Recalculation Applied'}
                    </span>
                    <span className="text-xs text-stone-500 font-mono">
                      {recalcSummary.scannedCustomers} customers scanned
                    </span>
                  </div>

                  {/* 4 Summary Metric Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl">
                      <span className="text-[10px] font-bold text-stone-400 uppercase font-mono">Scanned</span>
                      <p className="text-xl font-bold font-mono text-stone-900 mt-1">{recalcSummary.scannedCustomers}</p>
                      <p className="text-[10px] text-stone-500">Riders checked</p>
                    </div>

                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl">
                      <span className="text-[10px] font-bold text-stone-400 uppercase font-mono">Updates</span>
                      <p className="text-xl font-bold font-mono text-amber-700 mt-1">{recalcSummary.updatedCustomers}</p>
                      <p className="text-[10px] text-stone-500">{recalcSummary.unchangedCustomers} unchanged</p>
                    </div>

                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl">
                      <span className="text-[10px] font-bold text-stone-400 uppercase font-mono">Valid Rides</span>
                      <p className="text-xl font-bold font-mono text-emerald-800 mt-1">{recalcSummary.totalQualifyingBookings}</p>
                      <p className="text-[10px] text-stone-500">+{recalcSummary.totalGroupRidesAwarded} group rides</p>
                    </div>

                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl">
                      <span className="text-[10px] font-bold text-stone-400 uppercase font-mono">Net Circulating</span>
                      <p className="text-xl font-bold font-mono text-stone-900 mt-1">
                        {recalcSummary.totalCirculatingAfter.toLocaleString()} <span className="text-xs font-normal text-stone-400">pts</span>
                      </p>
                      <p className="text-[10px] font-mono font-semibold text-stone-500">
                        {recalcSummary.totalCirculatingAfter >= recalcSummary.totalCirculatingBefore ? '+' : ''}
                        {(recalcSummary.totalCirculatingAfter - recalcSummary.totalCirculatingBefore).toLocaleString()} pts net
                      </p>
                    </div>
                  </div>

                  {/* Filter / Search within results */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                      <input
                        type="text"
                        placeholder="Search rider by name or phone in recalculated results..."
                        value={recalcSearch}
                        onChange={(e) => {
                          setRecalcSearch(e.target.value);
                          setRecalcPage(1);
                        }}
                        className="w-full pl-8 pr-3 py-1.5 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-600"
                      />
                    </div>
                  </div>

                  {/* Results Table */}
                  {(() => {
                    const filtered = (recalcSummary.customers || []).filter((c: any) => {
                      if (!recalcSearch.trim()) return true;
                      const q = recalcSearch.toLowerCase().trim();
                      return (
                        c.customerName?.toLowerCase().includes(q) ||
                        c.customerPhone?.toLowerCase().includes(q)
                      );
                    });

                    const totalP = Math.max(1, Math.ceil(filtered.length / RECALC_PAGE_SIZE));
                    const curP = Math.min(recalcPage, totalP);
                    const paged = filtered.slice((curP - 1) * RECALC_PAGE_SIZE, curP * RECALC_PAGE_SIZE);

                    return (
                      <div className="space-y-2">
                        <div className="border border-stone-200 rounded-xl overflow-hidden overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                              <tr>
                                <th className="py-2.5 px-3">Rider</th>
                                <th className="py-2.5 px-3">Rides</th>
                                <th className="py-2.5 px-3 font-mono">Before</th>
                                <th className="py-2.5 px-3 font-mono">Authoritative</th>
                                <th className="py-2.5 px-3 font-mono">Diff</th>
                                <th className="py-2.5 px-3">Tier</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                              {paged.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="py-6 text-center text-xs text-stone-400">
                                    No customers found matching &quot;{recalcSearch}&quot;
                                  </td>
                                </tr>
                              ) : (
                                paged.map((c: any) => {
                                  const diff = c.pointDiff;
                                  const hasDiff = diff !== 0;

                                  return (
                                    <tr key={c.customerId} className="hover:bg-stone-50/80 transition-colors">
                                      <td className="py-2 px-3">
                                        <p className="font-bold text-stone-900 leading-tight">{c.customerName}</p>
                                        <p className="text-[10px] text-stone-500 font-mono">{formatPhoneDisplay(c.customerPhone)}</p>
                                      </td>
                                      <td className="py-2 px-3 font-mono text-stone-600">
                                        <span>{c.qualifyingRidesCount} rides</span>
                                        {c.groupRidesCount > 0 && (
                                          <span className="text-[10px] text-emerald-700 block">+{c.groupRidesCount} group</span>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 font-mono text-stone-500">
                                        {c.oldLoyaltyPoints} pts
                                      </td>
                                      <td className="py-2 px-3 font-mono font-bold text-stone-900">
                                        {c.newLoyaltyPoints} pts
                                      </td>
                                      <td className="py-2 px-3 font-mono">
                                        {hasDiff ? (
                                          <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                            diff > 0 
                                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                                              : 'bg-rose-50 text-rose-800 border border-rose-200'
                                          }`}>
                                            {diff > 0 ? '+' : ''}{diff} pts
                                          </span>
                                        ) : (
                                          <span className="text-[10px] text-stone-400">Accurate</span>
                                        )}
                                      </td>
                                      <td className="py-2 px-3">
                                        <span className={`inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                          TIER_BADGES[c.newTier]?.bg || 'bg-amber-50'
                                        } ${TIER_BADGES[c.newTier]?.text || 'text-amber-800'} ${TIER_BADGES[c.newTier]?.border || 'border-amber-200'}`}>
                                          {c.newTier}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>

                        {/* Modal Pagination */}
                        {totalP > 1 && (
                          <div className="flex items-center justify-between text-xs text-stone-500 pt-1">
                            <span>Showing {paged.length} of {filtered.length} riders</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={curP <= 1}
                                onClick={() => setRecalcPage(p => Math.max(1, p - 1))}
                                className="px-2 py-1 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-700 cursor-pointer"
                              >
                                &larr; Prev
                              </button>
                              <span className="font-mono text-xs">{curP} / {totalP}</span>
                              <button
                                type="button"
                                disabled={curP >= totalP}
                                onClick={() => setRecalcPage(p => Math.min(totalP, p + 1))}
                                className="px-2 py-1 rounded bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-700 cursor-pointer"
                              >
                                Next &rarr;
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="pt-3 border-t border-stone-100 shrink-0 flex items-center justify-between gap-2">
              <div className="text-[11px] text-stone-400">
                {!recalcSummary ? 'Calculates points per minute & enforces paid hours capping' : 'Recalculation audit completed'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRecalcModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
                >
                  {recalcSummary ? 'Done / Close' : 'Cancel'}
                </button>

                {!recalcSummary && (
                  <button
                    type="button"
                    disabled={recalculatingAll}
                    onClick={() => executeRecalculation(recalcDryRun, recalcScopePlatform)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 disabled:opacity-50 cursor-pointer shadow-xs active:scale-[0.98]"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{recalcDryRun ? 'Run Dry-Run Analysis' : 'Execute Recalculation'}</span>
                  </button>
                )}

                {recalcSummary?.dryRun && (
                  <button
                    type="button"
                    disabled={recalculatingAll}
                    onClick={() => executeRecalculation(false, recalcScopePlatform)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer shadow-xs active:scale-[0.98]"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Commit &amp; Apply Changes Live</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoyaltyPage() {
  return (
    <AdminGuard>
      <SidebarLayout>
        <Suspense fallback={
          <div className="flex items-center justify-center h-64">
            <RefreshCw className="w-6 h-6 animate-spin text-stone-400" />
          </div>
        }>
          <LoyaltyManagementContent />
        </Suspense>
      </SidebarLayout>
    </AdminGuard>
  );
}
