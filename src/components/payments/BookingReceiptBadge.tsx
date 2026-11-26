'use client';

import React, { useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { auth } from '@/lib/firebase/client';
import { useToast } from '@/context/ToastContext';
import {
  getMpesaReceiptUiState,
  MPESA_RECEIPT_REGEX,
  normalizeMpesaReceipt,
  type MpesaReceiptRecordLike,
} from '@/lib/mpesa/receipt';

export interface BookingReceiptBadgeProps {
  booking: MpesaReceiptRecordLike & {
    id: string;
    bookingCode?: string | null;
    mpesaCheckoutRequestId?: string | null;
  };
  businessId?: string | null;
  variant?: 'pill' | 'row';
  allowAttach?: boolean;
  onAttached?: (receipt: string) => void;
}

export default function BookingReceiptBadge({
  booking,
  businessId,
  variant = 'pill',
  allowAttach = true,
  onAttached,
}: BookingReceiptBadgeProps) {
  const { showSuccess, showError } = useToast();
  const [editing, setEditing] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [localSavedReceipt, setLocalSavedReceipt] = useState<string | null>(null);

  const effectiveRecord: MpesaReceiptRecordLike = localSavedReceipt
    ? { ...booking, mpesaReceiptNumber: localSavedReceipt, mpesaReceiptPending: false }
    : booking;

  const state = getMpesaReceiptUiState(effectiveRecord);

  if (state.kind === 'genuine') {
    if (variant === 'row') {
      return (
        <div className="flex justify-between items-center text-xs text-emerald-800 pt-1">
          <span className="font-semibold">M-Pesa Receipt:</span>
          <span className="font-mono font-bold tracking-wider px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200">
            {state.receipt}
          </span>
        </div>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold tracking-wider"
        title="Safaricom M-Pesa Receipt Code"
      >
        M-Pesa: {state.receipt}
      </span>
    );
  }

  if (state.kind === 'non_mpesa_ref') {
    if (variant === 'row') {
      return (
        <div className="flex justify-between items-center text-xs text-emerald-800 pt-1">
          <span className="font-semibold">Transaction Ref:</span>
          <span className="font-mono font-bold tracking-wider px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200">
            {state.ref}
          </span>
        </div>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200 text-[9px] font-mono font-bold tracking-wider"
        title="Transaction / Payment Reference Code"
      >
        Ref: {state.ref}
      </span>
    );
  }

  if (state.kind === 'none') {
    return null;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const normalized = normalizeMpesaReceipt(codeInput);
    if (!normalized || !MPESA_RECEIPT_REGEX.test(normalized)) {
      showError('Enter the exact 10-character Safaricom M-Pesa code (e.g. UA28K7XYZ1).');
      return;
    }
    setSaving(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(businessId ? { 'x-business-id': businessId } : {}),
        },
        body: JSON.stringify({
          action: 'attach-mpesa-receipt',
          receipt: normalized,
          checkoutRequestId: booking.mpesaCheckoutRequestId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showError(data.error || 'Could not save M-Pesa receipt code.');
        return;
      }
      const saved = String(data.receipt || normalized).toUpperCase();
      setLocalSavedReceipt(saved);
      setCodeInput('');
      setEditing(false);
      showSuccess(`M-Pesa receipt ${saved} attached.`);
      onAttached?.(saved);
    } catch {
      showError('Network error while saving M-Pesa receipt code.');
    } finally {
      setSaving(false);
    }
  };

  if (editing && allowAttach) {
    return (
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className={
          variant === 'row'
            ? 'flex items-center justify-between gap-2 pt-1'
            : 'inline-flex items-center gap-1'
        }
      >
        <input
          type="text"
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
          placeholder="UA28K7XYZ1"
          maxLength={10}
          autoFocus
          disabled={saving}
          className="w-24 px-1.5 py-0.5 rounded border border-stone-300 bg-white text-[10px] font-mono uppercase text-stone-900 focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
        />
        <button
          type="submit"
          disabled={saving}
          className="p-1 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white cursor-pointer"
          title="Save M-Pesa receipt"
        >
          <Check className="w-3 h-3" />
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={(e) => {
            e.stopPropagation();
            setEditing(false);
            setCodeInput('');
          }}
          className="p-1 rounded border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 cursor-pointer"
          title="Cancel"
        >
          <X className="w-3 h-3" />
        </button>
      </form>
    );
  }

  const isPendingCallback = state.kind === 'pending_callback';

  if (variant === 'row') {
    return (
      <div className="flex justify-between items-center text-xs pt-1">
        <span className={`font-semibold ${isPendingCallback ? 'text-amber-800' : 'text-stone-600'}`}>
          M-Pesa Receipt:
        </span>
        <div className="flex items-center gap-1.5">
          {isPendingCallback ? (
            <span className="font-mono italic px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
              Receipt pending
            </span>
          ) : (
            <span className="text-[11px] text-stone-500">Not recorded</span>
          )}
          {allowAttach && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-stone-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 text-stone-700 hover:text-emerald-800 text-[10px] font-semibold cursor-pointer"
            >
              <Pencil className="w-2.5 h-2.5" />
              Add M-Pesa ref
            </button>
          )}
        </div>
      </div>
    );
  }

  if (isPendingCallback) {
    return (
      <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <span
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-mono italic"
          title="Awaiting Safaricom callback receipt"
        >
          Receipt pending
        </span>
        {allowAttach && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="p-0.5 rounded text-stone-400 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
            title="Enter M-Pesa receipt code from SMS"
          >
            <Pencil className="w-2.5 h-2.5" />
          </button>
        )}
      </div>
    );
  }

  if (!allowAttach) return null;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-50 hover:bg-emerald-50 text-stone-600 hover:text-emerald-800 border border-stone-200 hover:border-emerald-200 text-[9px] font-semibold cursor-pointer transition-colors"
      title="Attach Safaricom M-Pesa SMS receipt code"
    >
      <Pencil className="w-2.5 h-2.5" />
      Add M-Pesa ref
    </button>
  );
}
