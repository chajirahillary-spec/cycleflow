'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import { auth } from '@/lib/firebase/client';
import { getFastIdToken } from '@/lib/swrCache';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ModalShell from '@/components/ui/ModalShell';
import type {
  MpesaEnvironment,
  MpesaTransactionType,
  SafeTenantGatewaySummary,
} from '@/lib/mpesa/tenantConfigPure';

export interface MpesaAuditEvent {
  id: string;
  action: string;
  performedByEmail: string | null;
  createdAt: string | null;
  summary: string;
}

export interface MpesaGatewayFormProps {
  business: {
    id: string;
    name: string;
    slug?: string;
    codePrefix?: string;
  };
  initialGateway?: SafeTenantGatewaySummary | null;
  canEditCredentials?: boolean;
  onSaved?: (gateway: SafeTenantGatewaySummary) => void | Promise<void>;
  onCancel?: () => void;
  compactHeader?: boolean;
}

function formatAuditTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-KE', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function MpesaGatewayForm({
  business,
  initialGateway,
  canEditCredentials = true,
  onSaved,
  onCancel,
  compactHeader = false,
}: MpesaGatewayFormProps) {
  const [loading, setLoading] = useState(false);
  const [gateway, setGateway] = useState<SafeTenantGatewaySummary | null>(
    initialGateway ?? null
  );
  const [auditTrail, setAuditTrail] = useState<MpesaAuditEvent[]>([]);
  const [vaultHealth, setVaultHealth] = useState<{
    vaultMode: string;
    canDecryptStoredSecrets: boolean;
    issueMessage: string | null;
  } | null>(null);

  const [enabled, setEnabled] = useState<boolean>(initialGateway?.enabled ?? true);
  const [environment, setEnvironment] = useState<MpesaEnvironment>(
    initialGateway?.environment || 'production'
  );
  const [transactionType, setTransactionType] = useState<MpesaTransactionType>(
    initialGateway?.transactionType || 'CustomerBuyGoodsOnline'
  );
  const [shortCode, setShortCode] = useState<string>(initialGateway?.shortCode || '');
  const [partyB, setPartyB] = useState<string>(initialGateway?.partyB || '');
  const [accountReference, setAccountReference] = useState<string>(
    initialGateway?.accountReference || ''
  );

  // Never prefilled from server — entering values intentionally updates stored secrets.
  const [consumerKey, setConsumerKey] = useState('');
  const [consumerSecret, setConsumerSecret] = useState('');
  const [passkey, setPasskey] = useState('');

  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showPasskey, setShowPasskey] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const [confirmProdReplaceOpen, setConfirmProdReplaceOpen] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);

  // Step-up re-auth modal when Firebase ID token auth_time is older than 15m
  const [reauthModalOpen, setReauthModalOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [pendingActionAfterReauth, setPendingActionAfterReauth] = useState<
    'save' | 'rotate' | null
  >(null);

  const syncFromSummary = useCallback((g: SafeTenantGatewaySummary) => {
    setGateway(g);
    setEnabled(g.configured ? g.enabled : true);
    setEnvironment(g.environment);
    setTransactionType(g.transactionType);
    setShortCode(g.shortCode || '');
    setPartyB(g.partyB || '');
    setAccountReference(g.accountReference || '');
  }, []);

  const getToken = useCallback(async (forceRefresh = false): Promise<string> => {
    await (auth as { authStateReady?: () => Promise<void> }).authStateReady?.();
    if (forceRefresh && auth.currentUser) {
      return await auth.currentUser.getIdToken(true);
    }
    return (await getFastIdToken()) || (await auth.currentUser?.getIdToken()) || '';
  }, []);

  const loadGateway = useCallback(async () => {
    if (!business.id) return;
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch(
        `/api/platform/mpesa?businessId=${encodeURIComponent(business.id)}&includeAudit=1`,
        {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'x-business-id': business.id,
          },
          cache: 'no-store',
        }
      );
      const json = await res.json().catch(() => null);
      if (res.ok && json?.gateway) {
        syncFromSummary(json.gateway as SafeTenantGatewaySummary);
        setAuditTrail(Array.isArray(json.auditTrail) ? json.auditTrail : []);
        setVaultHealth(json.vaultHealth || null);
      }
    } catch {
      // Keep initialGateway summary if fetch fails
    } finally {
      setLoading(false);
    }
  }, [business.id, getToken, syncFromSummary]);

  useEffect(() => {
    const t = setTimeout(() => {
      setStatusBanner(null);
      setConsumerKey('');
      setConsumerSecret('');
      setPasskey('');
      void loadGateway();
    }, 0);
    return () => clearTimeout(t);
  }, [loadGateway]);

  const executeSave = async (forceTokenRefresh = false) => {
    setSaving(true);
    setStatusBanner(null);
    try {
      const token = await getToken(forceTokenRefresh);
      const res = await fetch('/api/platform/mpesa', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'x-business-id': business.id,
        },
        body: JSON.stringify({
          action: 'save',
          businessId: business.id,
          enabled,
          environment,
          transactionType,
          shortCode,
          partyB: transactionType === 'CustomerPayBillOnline' ? shortCode : partyB,
          accountReference,
          consumerKey: consumerKey.trim() || undefined,
          consumerSecret: consumerSecret.trim() || undefined,
          passkey: passkey.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);

      if (res.status === 401 && json?.code === 'REAUTH_REQUIRED') {
        setPendingActionAfterReauth('save');
        setReauthError(null);
        setReauthModalOpen(true);
        return;
      }

      if (!res.ok) {
        setStatusBanner({
          kind: 'error',
          text: json?.error || 'Could not save M-Pesa gateway settings.',
        });
        return;
      }

      if (json?.gateway) {
        syncFromSummary(json.gateway as SafeTenantGatewaySummary);
        setConsumerKey('');
        setConsumerSecret('');
        setPasskey('');
        setShowKey(false);
        setShowSecret(false);
        setShowPasskey(false);
        await onSaved?.(json.gateway as SafeTenantGatewaySummary);
      }

      await loadGateway();

      if (json?.oauthTest && !json.oauthTest.ok) {
        setStatusBanner({
          kind: 'warning',
          text: `Credentials encrypted and saved, but Daraja verification reported: ${json.oauthTest.message}. Double-check keys and environment.`,
        });
      } else {
        setStatusBanner({
          kind: 'success',
          text: enabled
            ? `M-Pesa ${environment.toUpperCase()} gateway encrypted, verified, and active for ${business.name}.`
            : `M-Pesa credentials encrypted and saved (paused) for ${business.name}.`,
        });
      }
    } catch {
      setStatusBanner({
        kind: 'error',
        text: 'Network error while saving encrypted M-Pesa settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCredentials || saving) return;

    const replacingProdSecrets =
      gateway?.configured &&
      (gateway.environment === 'production' || environment === 'production') &&
      Boolean(consumerKey.trim() || consumerSecret.trim() || passkey.trim());

    if (replacingProdSecrets) {
      setConfirmProdReplaceOpen(true);
      return;
    }
    executeSave();
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusBanner(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/platform/mpesa', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'x-business-id': business.id,
        },
        body: JSON.stringify({
          action: 'test',
          businessId: business.id,
          environment,
          transactionType,
          shortCode,
          partyB: transactionType === 'CustomerPayBillOnline' ? shortCode : partyB,
          accountReference,
          consumerKey: consumerKey.trim() || undefined,
          consumerSecret: consumerSecret.trim() || undefined,
          passkey: passkey.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      await loadGateway();

      if (!res.ok) {
        setStatusBanner({
          kind: 'error',
          text: json?.error || json?.message || 'Configuration incomplete',
        });
        return;
      }

      setStatusBanner({
        kind: json?.ok ? 'success' : 'error',
        text: json?.message || (json?.ok ? 'Connection successful' : 'Authentication failed'),
      });
    } catch {
      setStatusBanner({
        kind: 'error',
        text: 'Service temporarily unavailable',
      });
    } finally {
      setTesting(false);
    }
  };

  const executeRotateToken = async (forceTokenRefresh = false) => {
    setRotating(true);
    setStatusBanner(null);
    try {
      const token = await getToken(forceTokenRefresh);
      const res = await fetch('/api/platform/mpesa', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'x-business-id': business.id,
        },
        body: JSON.stringify({
          action: 'rotate_callback_token',
          businessId: business.id,
        }),
      });
      const json = await res.json().catch(() => null);

      if (res.status === 401 && json?.code === 'REAUTH_REQUIRED') {
        setPendingActionAfterReauth('rotate');
        setReauthError(null);
        setReauthModalOpen(true);
        return;
      }

      if (!res.ok) {
        setStatusBanner({
          kind: 'error',
          text: json?.error || 'Failed to rotate webhook verification token.',
        });
        return;
      }
      if (json?.gateway) {
        syncFromSummary(json.gateway as SafeTenantGatewaySummary);
        await onSaved?.(json.gateway as SafeTenantGatewaySummary);
      }
      await loadGateway();
      setStatusBanner({
        kind: 'success',
        text: 'Webhook verification token rotated securely.',
      });
    } catch {
      setStatusBanner({
        kind: 'error',
        text: 'Network error while rotating webhook token.',
      });
    } finally {
      setRotating(false);
    }
  };

  const handleGoogleReauth = async () => {
    if (!auth.currentUser) return;
    setReauthBusy(true);
    setReauthError(null);
    try {
      await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
      setReauthModalOpen(false);
      const actionToRetry = pendingActionAfterReauth;
      setPendingActionAfterReauth(null);
      if (actionToRetry === 'save') await executeSave(true);
      else if (actionToRetry === 'rotate') await executeRotateToken(true);
    } catch (err: unknown) {
      setReauthError(
        err instanceof Error ? err.message : 'Google re-authentication failed.'
      );
    } finally {
      setReauthBusy(false);
    }
  };

  const handlePasswordReauth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser?.email || !reauthPassword) return;
    setReauthBusy(true);
    setReauthError(null);
    try {
      const cred = EmailAuthProvider.credential(auth.currentUser.email, reauthPassword);
      await reauthenticateWithCredential(auth.currentUser, cred);
      setReauthPassword('');
      setReauthModalOpen(false);
      const actionToRetry = pendingActionAfterReauth;
      setPendingActionAfterReauth(null);
      if (actionToRetry === 'save') await executeSave(true);
      else if (actionToRetry === 'rotate') await executeRotateToken(true);
    } catch (err: unknown) {
      setReauthError(
        err instanceof Error ? err.message : 'Invalid password or re-authentication failed.'
      );
    } finally {
      setReauthBusy(false);
    }
  };

  const hasPasswordProvider = Boolean(
    auth.currentUser?.providerData?.some((p) => p.providerId === 'password')
  );
  const hasGoogleProvider = Boolean(
    auth.currentUser?.providerData?.some((p) => p.providerId === 'google.com')
  );

  return (
    <div className="space-y-5">
      {!compactHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0E2E25] px-5 py-4 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-bold text-sm truncate">M-Pesa Daraja Integration</h4>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/10 text-emerald-200 border border-white/15">
                  {business.name}
                </span>
              </div>
              <p className="text-xs text-emerald-100/75 mt-0.5">
                Isolated organization credentials encrypted server-side with AES-256-GCM
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                gateway?.gatewayReady
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                  : gateway?.configured
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    : 'bg-white/10 text-stone-200 border-white/20'
              }`}
            >
              {gateway?.gatewayReady
                ? 'Active & Ready'
                : gateway?.configured
                  ? 'Configured (Paused)'
                  : 'Pending Credentials'}
            </span>
          </div>
        </div>
      )}

      {/* Health & Secret Status Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#68736F] block">
            Consumer Key
          </span>
          <span
            className={`mt-1 inline-flex items-center gap-1.5 text-xs font-bold ${
              gateway?.hasConsumerKey ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {gateway?.hasConsumerKey ? 'Configured' : 'Not Set'}
          </span>
        </div>

        <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#68736F] block">
            Consumer Secret
          </span>
          <span
            className={`mt-1 inline-flex items-center gap-1.5 text-xs font-bold ${
              gateway?.hasConsumerSecret ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            {gateway?.hasConsumerSecret ? 'Configured' : 'Not Set'}
          </span>
        </div>

        <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#68736F] block">
            Daraja Passkey
          </span>
          <span
            className={`mt-1 inline-flex items-center gap-1.5 text-xs font-bold ${
              gateway?.hasPasskey ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            {gateway?.hasPasskey ? 'Configured' : 'Not Set'}
          </span>
        </div>

        <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#68736F] block">
            Last Health Check
          </span>
          <span
            className={`mt-1 inline-flex items-center gap-1.5 text-xs font-bold ${
              gateway?.lastTestOk === true
                ? 'text-emerald-700'
                : gateway?.lastTestOk === false
                  ? 'text-red-700'
                  : 'text-[#68736F]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {gateway?.lastTestMessage || 'Not tested'}
          </span>
        </div>
      </div>

      {vaultHealth?.issueMessage && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Server M-Pesa Vault Key Mismatch / Missing</p>
            <p className="leading-relaxed">{vaultHealth.issueMessage}</p>
          </div>
        </div>
      )}

      {/* Security Information Panel */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Zero-Exposure Secret Vault Policy</p>
          <p className="text-emerald-900/90 leading-relaxed">
            Daraja keys, secrets, passkeys, and webhook tokens are encrypted on the server
            (AES-256-GCM) strictly for <strong>{business.name}</strong> and are never returned to the
            browser. Leave any secret input blank while updating settings to keep the encrypted value
            currently on file.
          </p>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
            statusBanner.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : statusBanner.kind === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {statusBanner.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="font-medium leading-relaxed">{statusBanner.text}</span>
        </div>
      )}

      {loading && !gateway ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#68736F]">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Loading gateway readiness...</span>
        </div>
      ) : (
        <form onSubmit={handleSaveClick} autoComplete="off" className="space-y-4">
          {/* Enable + Environment + Channel */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[#E2E5E2] bg-white cursor-pointer">
              <div>
                <span className="block text-xs font-bold text-[#17201D]">Gateway Status</span>
                <span className="block text-[11px] text-[#68736F]">
                  {enabled ? 'Live for STK Push' : 'Paused'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                disabled={!canEditCredentials}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#174A3A] rounded cursor-pointer"
              />
            </label>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#68736F] mb-1">
                Environment
              </label>
              <select
                value={environment}
                disabled={!canEditCredentials}
                onChange={(e) => {
                  const next = e.target.value as MpesaEnvironment;
                  setEnvironment(next);
                  if (next === 'sandbox' && !shortCode) setShortCode('174379');
                }}
                className="w-full px-3 py-2 text-xs font-semibold border border-[#E2E5E2] rounded-xl bg-white text-[#17201D] focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
              >
                <option value="production">Production (Live)</option>
                <option value="sandbox">Sandbox (Testing)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#68736F] mb-1">
                Settlement Channel
              </label>
              <select
                value={transactionType}
                disabled={!canEditCredentials}
                onChange={(e) =>
                  setTransactionType(e.target.value as MpesaTransactionType)
                }
                className="w-full px-3 py-2 text-xs font-semibold border border-[#E2E5E2] rounded-xl bg-white text-[#17201D] focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
              >
                <option value="CustomerBuyGoodsOnline">Buy Goods (Till Number)</option>
                <option value="CustomerPayBillOnline">Paybill</option>
              </select>
            </div>
          </div>

          {/* Non-secret identifiers */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#68736F] mb-1">
                {transactionType === 'CustomerBuyGoodsOnline'
                  ? 'Store / HO Shortcode *'
                  : 'Paybill Number *'}
              </label>
              <input
                type="text"
                value={shortCode}
                disabled={!canEditCredentials}
                onChange={(e) => {
                  setShortCode(e.target.value);
                  if (transactionType === 'CustomerPayBillOnline') {
                    setPartyB(e.target.value);
                  }
                }}
                placeholder={environment === 'sandbox' ? '174379' : 'e.g. 551122'}
                className="w-full px-3 py-2 text-xs font-mono border border-[#E2E5E2] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#68736F] mb-1">
                {transactionType === 'CustomerBuyGoodsOnline'
                  ? 'Till Number (Party B) *'
                  : 'Paybill Party B *'}
              </label>
              <input
                type="text"
                value={transactionType === 'CustomerPayBillOnline' ? shortCode : partyB}
                disabled={!canEditCredentials || transactionType === 'CustomerPayBillOnline'}
                onChange={(e) => setPartyB(e.target.value)}
                placeholder={
                  transactionType === 'CustomerPayBillOnline'
                    ? 'Matches Paybill'
                    : 'e.g. 889900'
                }
                className="w-full px-3 py-2 text-xs font-mono border border-[#E2E5E2] rounded-xl bg-white disabled:bg-[#FDFBF7] disabled:text-[#68736F] focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#68736F] mb-1">
                Account Reference
              </label>
              <input
                type="text"
                maxLength={12}
                value={accountReference}
                disabled={!canEditCredentials}
                onChange={(e) => setAccountReference(e.target.value)}
                placeholder="Booking code fallback"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-[#E2E5E2] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
              />
            </div>
          </div>

          {/* Encrypted Daraja Secret Inputs (never pre-populated) */}
          <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#17201D]">
                <KeyRound className="w-4 h-4 text-[#174A3A]" />
                <span>Daraja API Credentials</span>
              </div>
              {gateway?.vaultEncrypted && (
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                  AES-256-GCM Encrypted
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-[#17201D]">Consumer Key</label>
                  <span
                    className={`text-[10px] font-semibold ${
                      gateway?.hasConsumerKey ? 'text-emerald-700' : 'text-[#68736F]'
                    }`}
                  >
                    {gateway?.hasConsumerKey ? 'Configured (leave blank to keep)' : 'Required'}
                  </span>
                </div>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    autoComplete="new-password"
                    disabled={!canEditCredentials}
                    value={consumerKey}
                    onChange={(e) => setConsumerKey(e.target.value)}
                    placeholder={
                      gateway?.hasConsumerKey
                        ? 'Enter new key to replace...'
                        : 'Paste Consumer Key'
                    }
                    className="w-full pl-3 pr-9 py-2 text-xs font-mono border border-[#E2E5E2] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#68736F] hover:text-[#17201D]"
                    aria-label={showKey ? 'Hide Consumer Key' : 'Show Consumer Key'}
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-[#17201D]">Consumer Secret</label>
                  <span
                    className={`text-[10px] font-semibold ${
                      gateway?.hasConsumerSecret ? 'text-emerald-700' : 'text-[#68736F]'
                    }`}
                  >
                    {gateway?.hasConsumerSecret
                      ? 'Configured (leave blank to keep)'
                      : 'Required'}
                  </span>
                </div>
                <div className="relative">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    autoComplete="new-password"
                    disabled={!canEditCredentials}
                    value={consumerSecret}
                    onChange={(e) => setConsumerSecret(e.target.value)}
                    placeholder={
                      gateway?.hasConsumerSecret
                        ? 'Enter new secret to replace...'
                        : 'Paste Consumer Secret'
                    }
                    className="w-full pl-3 pr-9 py-2 text-xs font-mono border border-[#E2E5E2] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#68736F] hover:text-[#17201D]"
                    aria-label={showSecret ? 'Hide Consumer Secret' : 'Show Consumer Secret'}
                  >
                    {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-[#17201D]">
                  Lipa Na M-Pesa Online Passkey
                </label>
                <span
                  className={`text-[10px] font-semibold ${
                    gateway?.hasPasskey ? 'text-emerald-700' : 'text-[#68736F]'
                  }`}
                >
                  {gateway?.hasPasskey ? 'Configured (leave blank to keep)' : 'Required'}
                </span>
              </div>
              <div className="relative">
                <input
                  type={showPasskey ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={!canEditCredentials}
                  value={passkey}
                  onChange={(e) => setPasskey(e.target.value)}
                  placeholder={
                    gateway?.hasPasskey ? 'Enter new passkey to replace...' : 'Paste Passkey'
                  }
                  className="w-full pl-3 pr-9 py-2 text-xs font-mono border border-[#E2E5E2] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPasskey((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#68736F] hover:text-[#17201D]"
                  aria-label={showPasskey ? 'Hide Passkey' : 'Show Passkey'}
                >
                  {showPasskey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {/* Webhook Verification Token Status (zero token exposure) */}
          <div className="rounded-xl border border-[#E2E5E2] bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-[#17201D]">
                <Wifi className="w-4 h-4 text-[#174A3A]" />
                <span>Webhook Verification</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {gateway?.hasCallbackToken ? 'Protected (Isolated Token)' : 'Auto-provisioned on save'}
                </span>
              </div>
              <p className="text-[11px] text-[#68736F] font-mono truncate">
                Callback host: {gateway?.callbackBaseUrl || 'https://cycleflow.site'} (secret path hidden)
              </p>
            </div>

            {canEditCredentials && gateway?.source === 'firestore' && (
              <button
                type="button"
                disabled={rotating}
                onClick={() => setConfirmRotateOpen(true)}
                className="px-3 py-1.5 rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] hover:bg-stone-100 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                <span>Rotate Webhook Token</span>
              </button>
            )}
          </div>

          {/* Recent Security Audit Events */}
          {auditTrail.length > 0 && (
            <div className="rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#68736F]">
                <History className="w-3.5 h-3.5 text-[#174A3A]" />
                <span>Recent M-Pesa Security Activity</span>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {auditTrail.slice(0, 6).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 text-[11px] bg-white border border-[#E2E5E2]/80 rounded-lg px-2.5 py-1.5"
                  >
                    <span className="font-medium text-[#17201D] truncate">{ev.summary}</span>
                    <span className="text-[#68736F] font-mono shrink-0">
                      {ev.performedByEmail ? `${ev.performedByEmail.split('@')[0]} • ` : ''}
                      {formatAuditTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={testing || saving}
              onClick={handleTest}
              className="px-4 py-2 rounded-xl border border-[#E2E5E2] bg-white hover:bg-[#FDFBF7] text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              <span>{testing ? 'Checking Daraja...' : 'Test Connection'}</span>
            </button>

            <div className="flex items-center gap-2 ml-auto">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={saving}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#68736F] hover:bg-stone-100"
                >
                  Close
                </button>
              )}
              {canEditCredentials && (
                <button
                  type="submit"
                  disabled={saving || testing}
                  className="px-5 py-2 rounded-xl bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Encrypting & Saving...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Save Encrypted Credentials</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {/* Production Replacement Confirmation */}
      <ConfirmDialog
        isOpen={confirmProdReplaceOpen}
        onClose={() => setConfirmProdReplaceOpen(false)}
        onConfirm={() => {
          setConfirmProdReplaceOpen(false);
          executeSave();
        }}
        title="Replace Live Production Credentials?"
        message={`You are about to overwrite active M-Pesa API credentials for ${business.name}. Live STK Push prompts will immediately use the new keys. Continue?`}
        confirmLabel="Replace Credentials"
        destructive
        loading={saving}
      />

      {/* Webhook Token Rotation Confirmation */}
      <ConfirmDialog
        isOpen={confirmRotateOpen}
        onClose={() => setConfirmRotateOpen(false)}
        onConfirm={() => {
          setConfirmRotateOpen(false);
          executeRotateToken();
        }}
        title="Rotate Webhook Verification Token?"
        message={`This generates a new isolated callback verification token for ${business.name}. In-flight prompts issued before rotation may still settle via STK Query reconciliation. Continue?`}
        confirmLabel="Rotate Token"
        loading={rotating}
      />

      {/* Step-up Re-Authentication Modal */}
      <ModalShell
        isOpen={reauthModalOpen}
        onClose={() => setReauthModalOpen(false)}
        title="Verify Your Identity"
        subtitle="Recent authentication is required to modify payment gateway credentials"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#68736F] leading-relaxed">
            For security, saving or rotating Daraja credentials requires a sign-in within the last 15
            minutes. Re-authenticate below to complete your change automatically.
          </p>

          {reauthError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {reauthError}
            </div>
          )}

          {hasGoogleProvider && (
            <button
              type="button"
              disabled={reauthBusy}
              onClick={handleGoogleReauth}
              className="w-full py-2.5 px-4 rounded-xl border border-[#E2E5E2] bg-white hover:bg-[#FDFBF7] text-xs font-bold text-[#17201D] flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4 text-[#174A3A]" />
              <span>{reauthBusy ? 'Verifying...' : 'Re-authenticate with Google'}</span>
            </button>
          )}

          {hasPasswordProvider && (
            <form onSubmit={handlePasswordReauth} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#68736F] mb-1">
                  Account Password ({auth.currentUser?.email})
                </label>
                <input
                  type="password"
                  required
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3 py-2 text-xs border border-[#E2E5E2] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20"
                />
              </div>
              <button
                type="submit"
                disabled={reauthBusy || !reauthPassword}
                className="w-full py-2.5 px-4 rounded-xl bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold disabled:opacity-50"
              >
                {reauthBusy ? 'Verifying...' : 'Verify & Continue'}
              </button>
            </form>
          )}

          {!hasGoogleProvider && !hasPasswordProvider && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Please sign out and sign back in to refresh your authentication session.
            </p>
          )}
        </div>
      </ModalShell>
    </div>
  );
}
