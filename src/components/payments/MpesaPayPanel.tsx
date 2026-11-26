'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Smartphone, WifiOff, XCircle, RefreshCw } from 'lucide-react';
import { sanitizeMpesaReceipt } from '@/lib/mpesa/receipt';

type PanelState = 'checking' | 'disabled' | 'idle' | 'sending' | 'waiting' | 'success' | 'failed';

interface MpesaPayPanelProps {
  slug: string;
  bookingId: string;
  amount: number;
  defaultPhone?: string | null;
  /** Called once the payment is confirmed. */
  onPaid?: (info: { receiptNumber: string | null; amount: number }) => void;
  /** Rendered when M-Pesa isn't enabled for this business (e.g. the "pay at desk" notice). */
  fallback?: React.ReactNode;
}

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 200_000;

export default function MpesaPayPanel({ slug, bookingId, amount, defaultPhone, onPaid, fallback = null }: MpesaPayPanelProps) {
  const [state, setState] = useState<PanelState>('checking');
  const [phone, setPhone] = useState(defaultPhone || '');
  const [message, setMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [checkoutId, setCheckoutId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [checkingManual, setCheckingManual] = useState<boolean>(false);

  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef<number>(0);
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  useEffect(() => {
    if (defaultPhone && !phone) setPhone(defaultPhone);
  }, [defaultPhone]); // eslint-disable-line react-hooks/exhaustive-deps

  const storageKey = `cycleflow_mpesa_checkout_${bookingId}`;

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current);
    pollRef.current = null;
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const poll = useCallback(async (id: string, force = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      pollRef.current = setTimeout(() => poll(id, false), POLL_INTERVAL_MS);
      return;
    }

    try {
      const url = `/api/portal/${slug}/payments/mpesa/${encodeURIComponent(id)}${force ? '?force=1' : ''}`;
      const res = await fetch(url, { cache: 'no-store' });
      const data = await res.json();
      setIsOffline(false);

      if (res.ok && data.status === 'SUCCESS') {
        stopPolling();
        try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
        const cleanReceipt = sanitizeMpesaReceipt(data.receiptNumber);
        setReceipt(cleanReceipt);
        setMessage(data.message || 'Payment received.');
        setState('success');
        onPaidRef.current?.({ receiptNumber: cleanReceipt, amount: data.amount ?? amount });
        return;
      }
      if (res.ok && data.status && data.status !== 'PENDING') {
        stopPolling();
        if (data.status !== 'TIMEOUT') {
          try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
        }
        setMessage(data.message || 'The payment did not complete.');
        setState('failed');
        return;
      }
    } catch {
      // Network disconnected during poll — keep waiting and extend timeout clock while offline
      setIsOffline(true);
      startedAtRef.current = Math.max(startedAtRef.current, Date.now() - 30_000);
    }

    if (!isOffline && Date.now() - startedAtRef.current > POLL_TIMEOUT_MS) {
      stopPolling();
      setMessage('We have not received confirmation yet. If you already entered your M-Pesa PIN, tap "I Have Paid — Check Status" below or refresh this page.');
      setState('failed');
      return;
    }
    pollRef.current = setTimeout(() => poll(id, false), POLL_INTERVAL_MS);
  }, [slug, amount, stopPolling, storageKey, isOffline]);

  const startPolling = useCallback((id: string) => {
    stopPolling();
    setCheckoutId(id);
    try { localStorage.setItem(storageKey, id); } catch { /* ignore */ }
    startedAtRef.current = Date.now();
    pollRef.current = setTimeout(() => poll(id, false), 1500);
  }, [poll, stopPolling, storageKey]);

  // Check if M-Pesa is enabled AND recover any in-flight STK Push after screen refresh
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/portal/${slug}/payments/mpesa?bookingId=${encodeURIComponent(bookingId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d?.bookingPaymentStatus === 'PAID') {
          try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
          const cleanReceipt = sanitizeMpesaReceipt(d.mpesaReceiptNumber);
          setReceipt(cleanReceipt);
          setMessage('Payment received.');
          setState('success');
          onPaidRef.current?.({ receiptNumber: cleanReceipt, amount });
          return;
        }
        if (!d?.enabled) {
          setState('disabled');
          return;
        }
        let savedId: string | null = d.pendingCheckoutId || null;
        if (!savedId) {
          try { savedId = localStorage.getItem(storageKey); } catch { /* ignore */ }
        }
        if (d.pendingPhone && !phone) {
          setPhone(d.pendingPhone);
        }
        if (savedId) {
          setMessage('Resuming M-Pesa confirmation check… Enter your PIN on your phone if prompted.');
          setState('waiting');
          startPolling(savedId);
        } else {
          setState('idle');
        }
      })
      .catch(() => {
        if (!cancelled) setState('disabled');
      });
    return () => { cancelled = true; };
  }, [slug, bookingId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatically re-sync when internet reconnects or customer switches back from SIM Toolkit app
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      if (checkoutId && (state === 'waiting' || state === 'failed')) {
        startedAtRef.current = Date.now();
        setState('waiting');
        poll(checkoutId, true);
      }
    };
    const handleOffline = () => setIsOffline(true);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && checkoutId && state === 'waiting') {
        poll(checkoutId, true);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkoutId, state, poll]);

  const handleManualCheck = async () => {
    if (!checkoutId) return;
    setCheckingManual(true);
    setState('waiting');
    setMessage('Checking payment status with M-Pesa…');
    startedAtRef.current = Date.now();
    try {
      await poll(checkoutId, true);
    } finally {
      setCheckingManual(false);
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending');
    setMessage(null);
    try {
      const res = await fetch(`/api/portal/${slug}/payments/mpesa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        // A prompt was sent moments ago — resume watching it instead of erroring.
        if (res.status === 429 && data.checkoutRequestId) {
          setMessage('A prompt was already sent. Check your phone and enter your M-Pesa PIN.');
          setState('waiting');
          startPolling(data.checkoutRequestId);
          return;
        }
        throw new Error(data.error || 'Could not start the payment.');
      }
      setMessage(data.message || 'Check your phone and enter your M-Pesa PIN.');
      setState('waiting');
      startPolling(data.checkoutRequestId);
    } catch (err: any) {
      setMessage(err.message || 'Could not start the payment.');
      setState('failed');
    }
  };

  if (state === 'checking') {
    return (
      <div className="p-4 rounded-2xl border border-stone-200 bg-stone-50 flex items-center justify-center gap-2 text-xs text-stone-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading payment options…
      </div>
    );
  }

  if (state === 'disabled') return <>{fallback}</>;

  if (state === 'success') {
    const validReceipt = sanitizeMpesaReceipt(receipt);
    return (
      <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50 text-left space-y-1.5 text-xs">
        <div className="flex items-center gap-2 font-bold text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>Paid via M-Pesa</span>
        </div>
        <p className="text-[11px] text-emerald-800">{message}</p>
        {validReceipt ? (
          <p className="text-[11px] text-emerald-900 font-mono">
            M-Pesa Receipt: <strong>{validReceipt}</strong>
          </p>
        ) : (
          <p className="text-[11px] text-amber-800 font-medium">
            M-Pesa receipt code: <span className="italic">Receipt pending (will sync shortly)</span>
          </p>
        )}
      </div>
    );
  }

  if (state === 'waiting') {
    return (
      <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 text-left space-y-2.5 text-xs">
        <div className="flex items-center gap-2 font-bold text-emerald-950">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
          <span>Waiting for M-Pesa confirmation</span>
        </div>
        <p className="text-[11px] text-emerald-900 leading-relaxed">
          {message} A prompt for <strong>KES {Math.ceil(amount).toLocaleString()}</strong> was sent to{' '}
          <span className="font-mono">{phone || 'your phone'}</span>.
        </p>

        {isOffline && (
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-[11px] text-amber-900">
            <WifiOff className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>
              <strong>Internet connection lost.</strong> M-Pesa prompts still work without data! Enter your PIN on your phone — your receipt will sync automatically once your connection returns.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={checkingManual}
            onClick={handleManualCheck}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer transition-colors"
          >
            {checkingManual ? 'Checking…' : "I've Entered My PIN — Check Now"}
          </button>

          <button
            type="button"
            onClick={() => { stopPolling(); setState('idle'); setMessage(null); }}
            className="text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer"
          >
            Change number / Resend prompt
          </button>
        </div>
      </div>
    );
  }

  // idle | sending | failed
  return (
    <form onSubmit={handlePay} className="p-4 rounded-2xl border border-stone-200 bg-white text-left space-y-3 text-xs">
      <div className="flex items-center gap-2 font-bold text-stone-900">
        <Smartphone className="w-4 h-4 text-emerald-700" />
        <span>Pay with M-Pesa</span>
      </div>

      {state === 'failed' && message && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2 text-[11px] text-rose-800">
          <div className="flex items-start gap-2">
            <XCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{message}</span>
          </div>
          {checkoutId && (
            <button
              type="button"
              disabled={checkingManual}
              onClick={handleManualCheck}
              className="w-full py-1.5 px-3 rounded-lg bg-white border border-rose-300 text-rose-900 font-bold hover:bg-rose-100 transition-colors cursor-pointer text-center"
            >
              {checkingManual ? 'Checking M-Pesa…' : 'I Already Entered My PIN — Check Payment Status'}
            </button>
          )}
        </div>
      )}

      <div>
        <label htmlFor={`mpesa-phone-${bookingId}`} className="block text-[11px] font-semibold text-stone-700 mb-1">
          M-Pesa phone number
        </label>
        <input
          id={`mpesa-phone-${bookingId}`}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="e.g. 0712 345 678"
          required
          className="w-full px-3 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs font-mono text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
        />
      </div>

      <button
        type="submit"
        disabled={state === 'sending'}
        className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2"
      >
        {state === 'sending' ? (
          <><Loader2 className="w-4 h-4 animate-spin" /> Sending prompt…</>
        ) : state === 'failed' ? (
          <><RefreshCw className="w-4 h-4" /> Send New Prompt — KES {Math.ceil(amount).toLocaleString()}</>
        ) : (
          <>Pay KES {Math.ceil(amount).toLocaleString()}</>
        )}
      </button>
      <p className="text-[10px] text-stone-400 text-center">
        You&apos;ll get a prompt on your phone. Enter your M-Pesa PIN to complete payment.
        <br />
        Prefer cash? Pay the attendant at the desk.
      </p>
      {checkoutId && state === 'failed' && (
        <p className="text-[9px] text-stone-300 text-center font-mono">Ref: {checkoutId}</p>
      )}
    </form>
  );
}
