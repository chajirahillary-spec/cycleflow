'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Wallet, CheckCircle2, AlertTriangle, Loader2, ArrowRight } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

interface WalletPayPanelProps {
  slug: string;
  bookingId: string;
  amountDue: number;
  onPaid: (info: { receiptNumber: string; amountPaid: number }) => void;
}

export default function WalletPayPanel({
  slug,
  bookingId,
  amountDue,
  onPaid,
}: WalletPayPanelProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [availableKes, setAvailableKes] = useState<number>(0);
  const [canSpend, setCanSpend] = useState<boolean>(false);
  const [orgEnabled, setOrgEnabled] = useState<boolean>(false);
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paidReceipt, setPaidReceipt] = useState<string | null>(null);

  const idempotencyKeyRef = useRef<string>('');

  useEffect(() => {
    if (!user || !slug) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/wallet?limit=1`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled) return;
        setOrgEnabled(Boolean(json?.availability?.orgWalletEnabled));
        setCanSpend(Boolean(json?.availability?.canSpend));
        setGateMessage(json?.availability?.spendGateMessage || null);
        setAvailableKes(Number(json?.wallet?.availableBalanceKes) || 0);
      } catch {
        // silent
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, slug]);

  if (loading || !user || !orgEnabled) {
    return null;
  }

  if (paidReceipt) {
    return (
      <div className="p-4 rounded-2xl border border-[#087F5B]/30 bg-[#EAF7F2] text-left space-y-1.5 text-xs">
        <div className="flex items-center gap-2 font-bold text-[#087F5B]">
          <CheckCircle2 className="w-4 h-4" />
          <span>Paid from Organization Wallet</span>
        </div>
        <p className="text-[#17201D] font-mono">
          Official Receipt: <strong>{paidReceipt}</strong>
        </p>
      </div>
    );
  }

  const shortfall = Math.max(0, Number((amountDue - availableKes).toFixed(2)));
  const isSufficient = availableKes >= amountDue && amountDue > 0;

  const handlePayWithWallet = async () => {
    if (!user || !isSufficient || !canSpend) return;
    setSubmitting(true);
    setError(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `wpay_${bookingId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    }

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/portal/${encodeURIComponent(slug)}/wallet/pay-booking`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Wallet payment failed.');
      }
      setPaidReceipt(json.receiptNumber);
      setAvailableKes(Number(json.newWalletBalanceKes) ?? availableKes - amountDue);
      idempotencyKeyRef.current = '';
      onPaid({ receiptNumber: json.receiptNumber, amountPaid: json.amountKes ?? amountDue });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not settle with wallet.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl border border-[#087F5B]/25 bg-[#EAF7F2]/50 text-left space-y-2.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-bold text-[#17201D] flex items-center gap-1.5">
          <Wallet className="w-4 h-4 text-[#087F5B]" />
          <span>Pay with Digital Wallet</span>
        </span>
        <span className="font-mono font-bold text-[#087F5B] bg-white px-2.5 py-0.5 rounded-full border border-[#087F5B]/20">
          Bal: KES {availableKes.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-[#FDECEC] border border-[#C24141]/25 text-[#C24141] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!canSpend ? (
        <p className="text-[11px] text-[#7C5313]">
          {gateMessage || 'Wallet spending is currently paused. Use M-Pesa or pay at the desk.'}
        </p>
      ) : isSufficient ? (
        <button
          type="button"
          disabled={submitting}
          onClick={handlePayWithWallet}
          className="w-full py-2.5 px-4 rounded-xl bg-[#174A3A] hover:bg-[#11382B] disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Settling from Wallet…</span>
            </>
          ) : (
            <>
              <Wallet className="w-4 h-4" />
              <span>Pay Full Fare (KES {amountDue.toLocaleString()}) with Wallet</span>
            </>
          )}
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] text-[#68736F]">
            Your balance is <strong className="text-[#C24141]">KES {shortfall.toLocaleString()}</strong> short of the KES {amountDue.toLocaleString()} fare (no partial deduction will be made).
          </p>
          <Link
            href={`/portal/${slug}/wallet`}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#087F5B] hover:underline"
          >
            <span>Top up Wallet via M-Pesa</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      )}
    </div>
  );
}
