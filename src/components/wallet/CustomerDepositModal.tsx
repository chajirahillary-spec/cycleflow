'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import ModalShell from '@/components/ui/ModalShell';
import { getWalletTermsDocument, type WalletTermsDocument } from '@/lib/wallet/terms';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Smartphone,
  Building2,
  ShieldCheck,
  FileText,
} from 'lucide-react';

const DEPOSIT_PRESETS = [200, 500, 1000, 2000];

export interface DepositResultPayload {
  amountKes?: number;
  mpesaReceiptNumber?: string | null;
  updatedWalletBalanceKes?: number;
  ledgerEntryId?: string | null;
}

export default function CustomerDepositModal({
  isOpen,
  onClose,
  organizationName,
  organizationSlug,
  limits,
  termsDocument,
  termsAcceptedOnServer,
  amountInput,
  setAmountInput,
  phoneInput,
  setPhoneInput,
  depositState,
  depositMessage,
  activeDepositId,
  depositResult,
  hasPendingConflict,
  onSendStkPush,
  onCheckStatusNow,
}: {
  isOpen: boolean;
  onClose: () => void;
  organizationName: string;
  organizationSlug?: string | null;
  limits: {
    minimumDepositKes: number;
    maximumDepositKes: number;
    dailyUsedKes: number;
    dailyDepositLimitKes: number;
    termsVersion: string;
  };
  termsDocument?: WalletTermsDocument | null;
  termsAcceptedOnServer: boolean;
  amountInput: string;
  setAmountInput: (val: string) => void;
  phoneInput: string;
  setPhoneInput: (val: string) => void;
  depositState: 'idle' | 'initiating' | 'pending' | 'posted' | 'failed';
  depositMessage: string | null;
  activeDepositId: string | null;
  depositResult: DepositResultPayload | null;
  hasPendingConflict: boolean;
  onSendStkPush: (acceptedVersion: string) => Promise<void>;
  onCheckStatusNow: (depositId: string) => void;
}) {
  const [termsChecked, setTermsChecked] = useState(termsAcceptedOnServer);
  const [showTermsPreview, setShowTermsPreview] = useState(false);

  const termsDoc =
    termsDocument && termsDocument.sections?.length
      ? termsDocument
      : getWalletTermsDocument(limits.termsVersion);
  const fullTermsHref = `/wallet-terms?${new URLSearchParams({
    ...(organizationSlug ? { org: organizationSlug } : {}),
    version: termsDoc.version,
  }).toString()}`;
  const numericAmount = Number(amountInput) || 0;
  const amountValid =
    Number.isInteger(numericAmount) &&
    numericAmount >= limits.minimumDepositKes &&
    numericAmount <= limits.maximumDepositKes;

  const canSubmit =
    termsChecked &&
    amountValid &&
    phoneInput.trim().length >= 9 &&
    depositState !== 'initiating' &&
    depositState !== 'pending' &&
    !hasPendingConflict;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={`Deposit Credit via M-Pesa`}
      subtitle={`Prepaid rental credit for ${organizationName}`}
      maxWidthClass="max-w-lg"
    >
      {depositState === 'posted' && depositResult ? (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/25 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-bold text-[#087F5B] text-sm">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>Deposit Credited Successfully</span>
            </div>
            <p className="text-[#17201D]">
              Your M-Pesa payment was verified and added to your {organizationName} Digital Wallet.
            </p>
            <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-[#087F5B]/15 text-[#17201D]">
              <div>
                <p className="text-[10px] text-[#68736F] uppercase">Deposited</p>
                <p className="font-mono font-bold">KES {depositResult.amountKes?.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] text-[#68736F] uppercase">Updated Balance</p>
                <p className="font-mono font-bold text-[#087F5B]">
                  KES {depositResult.updatedWalletBalanceKes?.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#68736F] uppercase">M-Pesa Receipt</p>
                <p className="font-mono font-bold">{depositResult.mpesaReceiptNumber || 'Verified'}</p>
              </div>
              <div>
                <p className="text-[10px] text-[#68736F] uppercase">Ledger Ref</p>
                <p className="font-mono text-[11px] truncate">{depositResult.ledgerEntryId || '—'}</p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] text-white text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      ) : depositState === 'pending' ? (
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-[#EEF4FA] border border-[#2563A6]/25 space-y-3">
            <div className="flex items-center gap-2 font-bold text-[#1E4B80] text-sm">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Waiting for M-Pesa Confirmation…</span>
            </div>
            <p className="text-[#1E4B80] leading-relaxed">
              {depositMessage ||
                'Your M-Pesa prompt was sent. Enter your PIN on your phone. Please do not initiate another deposit until this payment is resolved.'}
            </p>
            <div className="text-[11px] text-[#1E4B80]/80 font-mono">
              Wallet balance updates only after verified confirmation from Safaricom.
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            {activeDepositId && (
              <button
                type="button"
                onClick={() => onCheckStatusNow(activeDepositId)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#2563A6] hover:bg-[#1D4E87] text-white font-bold cursor-pointer"
              >
                I Entered My PIN — Check Status
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 rounded-xl border border-[#E2E5E2] bg-white font-semibold text-[#68736F] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) void onSendStkPush(limits.termsVersion);
          }}
          className="space-y-4 text-xs"
        >
          {depositState === 'failed' && depositMessage && (
            <div className="p-3 rounded-xl bg-[#FDECEC] border border-[#C24141]/25 text-[#C24141] flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{depositMessage}</span>
            </div>
          )}

          {/* Receiving Organization Card (Transparency without extra review step) */}
          <div className="rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-[#68736F] font-semibold">
                  Receiving Organization
                </p>
                <p className="font-bold text-[#17201D] truncate">{organizationName}</p>
              </div>
            </div>
            <span className="font-semibold text-[11px] px-2.5 py-1 rounded-full bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] shrink-0">
              Verified M-Pesa
            </span>
          </div>

          {/* Preset Chips */}
          <div>
            <p className="text-[11px] font-semibold text-[#68736F] mb-1.5">Quick Amount</p>
            <div className="grid grid-cols-4 gap-2">
              {DEPOSIT_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountInput(String(amt))}
                  className={`py-2 rounded-xl text-xs font-mono font-bold border cursor-pointer transition-colors ${
                    Number(amountInput) === amt
                      ? 'text-white border-transparent bg-[var(--brand-primary,#174A3A)]'
                      : 'bg-[#FDFBF7] text-[#17201D] border-[#E2E5E2] hover:bg-stone-100'
                  }`}
                >
                  {amt.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#68736F] mb-1">
                Deposit Amount (KES {limits.minimumDepositKes} – {limits.maximumDepositKes.toLocaleString()})
              </label>
              <input
                type="number"
                required
                min={limits.minimumDepositKes}
                max={limits.maximumDepositKes}
                step={1}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E2E5E2] text-sm font-mono font-bold text-[#17201D] bg-[#FDFBF7]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#68736F] mb-1">
                M-Pesa Phone Number
              </label>
              <div className="relative">
                <Smartphone className="w-3.5 h-3.5 text-[#68736F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="0712 345 678"
                  className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-[#E2E5E2] text-sm font-mono text-[#17201D] bg-[#FDFBF7]"
                />
              </div>
            </div>
          </div>

          {/* Transparent Terms & Disclosures */}
          <div className="rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] p-3 space-y-2">
            <label className="flex items-start gap-2 cursor-pointer text-[#3E4A45]">
              <input
                type="checkbox"
                checked={termsChecked}
                onChange={(e) => setTermsChecked(e.target.checked)}
                className="mt-0.5 accent-[#087F5B]"
              />
              <span>
                I confirm this M-Pesa payment goes directly to <strong>{organizationName}</strong> as prepaid rental
                credit usable only within {organizationName}, and I accept the{' '}
                <button
                  type="button"
                  onClick={() => setShowTermsPreview((v) => !v)}
                  className="text-[#087F5B] font-bold underline cursor-pointer"
                >
                  Digital Wallet Terms ({limits.termsVersion})
                </button>
                .
              </span>
            </label>

            {showTermsPreview && (
              <div className="mt-2 p-2.5 rounded-lg bg-white border border-[#E2E5E2] max-h-40 overflow-y-auto space-y-1.5 text-[11px] text-[#68736F]">
                <div className="flex items-center justify-between font-bold text-[#17201D]">
                  <span className="inline-flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-[#087F5B]" /> {termsDoc.title} (v{termsDoc.version})
                  </span>
                  <Link href={fullTermsHref} target="_blank" className="text-[#087F5B] underline">
                    Full Terms
                  </Link>
                </div>
                {termsDoc.sections.slice(0, 5).map((s) => (
                  <p key={s.id}>
                    <strong className="text-[#17201D]">{s.heading}:</strong> {s.summary}
                  </p>
                ))}
              </div>
            )}

            <p className="text-[11px] text-[#68736F] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
              No Cycleflow deposit fee • Daily remaining limit: KES{' '}
              {Math.max(0, limits.dailyDepositLimitKes - limits.dailyUsedKes).toLocaleString()}
            </p>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full py-3 rounded-xl font-bold text-white text-sm cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors bg-[var(--brand-primary,#174A3A)] hover:opacity-95"
          >
            {depositState === 'initiating' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Sending M-Pesa Prompt…
              </>
            ) : (
              `Deposit KES ${numericAmount.toLocaleString()}`
            )}
          </button>
        </form>
      )}
    </ModalShell>
  );
}
