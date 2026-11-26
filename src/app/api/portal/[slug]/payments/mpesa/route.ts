import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import {
  rateLimit,
  getClientIp,
  createRateLimitResponse,
} from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { reportIssue, wasReported } from '@/lib/diagnostics/server';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { MpesaConfigError, resolveMpesaConfig } from '@/lib/mpesa/config';
import { DarajaError, initiateStkPush } from '@/lib/mpesa/daraja';
import {
  MPESA_TX_COLLECTION,
  MAX_CONTRIBUTIONS,
  PAYABLE_BOOKING_STATUSES,
  computeBookingBalance,
  computePosBalance,
  isRealMpesaReceipt,
  isSamePhone,
  validateContributionAmount,
} from '@/lib/mpesa/settlement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

const MAX_PUSHES_PER_TARGET = 10;
/** A prompt stays live on the handset for roughly a minute — only allow another after this. */
const PENDING_PROMPT_LIFETIME_SECONDS = 75;
const MIN_SECONDS_BETWEEN_PUSHES = 3;

/** Distributed limits (shared across instances). */
const LIMIT_STAFF = { limit: 20, windowMs: 10 * 60_000 };
const LIMIT_PUBLIC_IP = { limit: 10, windowMs: 10 * 60_000 };
const LIMIT_PER_PHONE = { limit: 3, windowMs: 10 * 60_000 };

/**
 * GET /api/portal/[slug]/payments/mpesa?bookingId=...
 * Lets the portal UI know whether to show the "Pay with M-Pesa" option, and if a bookingId is
 * supplied, returns any in-flight `pendingCheckoutId` so a page refresh resumes polling seamlessly.
 */
export async function GET(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'portal-mpesa-info' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { slug } = await ctx.params;
  try {
    const business = await resolvePortalBusiness(slug);
    if (!business) return NextResponse.json({ enabled: false }, { status: 404 });
    const cfg = await resolveMpesaConfig(business.id, business.slug);

    const bookingId = req.nextUrl.searchParams.get('bookingId')?.trim() || '';
    let pendingCheckoutId: string | null = null;
    let pendingPhone: string | null = null;
    let bookingPaymentStatus: string | null = null;
    let mpesaReceiptNumber: string | null = null;
    let receiptPending = false;
    let amountPaid = 0;
    let balanceRemaining: number | null = null;
    let contributions: unknown[] = [];

    if (bookingId && adminDb) {
      const bSnap = await adminDb.collection('bookings').doc(bookingId).get();
      if (bSnap.exists && bSnap.data()?.businessId === business.id) {
        const b = bSnap.data()!;
        bookingPaymentStatus = b.paymentStatus || 'PENDING';
        mpesaReceiptNumber = isRealMpesaReceipt(b.mpesaReceiptNumber)
          ? String(b.mpesaReceiptNumber).trim().toUpperCase()
          : null;
        receiptPending = b.paymentStatus === 'PAID' && b.paymentMethod !== 'cash' && !mpesaReceiptNumber && Boolean(b.mpesaCheckoutRequestId);
        const bal = computeBookingBalance(b);
        amountPaid = bal.cashPaid;
        balanceRemaining = Math.ceil(bal.due);
        contributions = Array.isArray(b.paymentContributions)
          ? b.paymentContributions.map((c: any) => ({
              id: c.id,
              method: c.method,
              amount: c.amount,
              payerName: c.payerName,
              payerPhoneMasked: c.payerPhoneMasked,
              isThirdParty: c.isThirdParty,
              reference: isRealMpesaReceipt(c.reference) ? c.reference : '',
            }))
          : [];
        if (b.paymentStatus !== 'PAID' && b.mpesaPendingCheckoutId) {
          const txSnap = await adminDb.collection(MPESA_TX_COLLECTION).doc(b.mpesaPendingCheckoutId).get();
          if (txSnap.exists && txSnap.data()?.status === 'PENDING') {
            pendingCheckoutId = b.mpesaPendingCheckoutId;
            pendingPhone = txSnap.data()?.phone || null;
          }
        }
      }
    }

    return NextResponse.json({
      enabled: !!cfg,
      environment: cfg?.environment ?? null,
      pendingCheckoutId,
      pendingPhone,
      bookingPaymentStatus,
      mpesaReceiptNumber,
      receiptPending,
      amountPaid,
      balanceRemaining,
      contributions,
    });
  } catch (err) {
    if (err instanceof MpesaConfigError) console.error('[M-Pesa] Config error:', err.message);
    else console.error('[M-Pesa] Status check failed:', err);
    await reportIssue({
      req,
      error: err,
      area: 'mpesa',
      routeKey: 'portal.mpesa.info',
      businessId: slug,
      code: err instanceof MpesaConfigError ? 'MPESA_CONFIG_ERROR' : 'MPESA_INFO_FAILED',
      severity: err instanceof MpesaConfigError ? 'P1' : undefined,
    });
    return NextResponse.json({ enabled: false });
  }
}

/**
 * POST /api/portal/[slug]/payments/mpesa
 * Body: { bookingId | posSaleId, phone?, amount?, payerName?, redeemLoyalty?, ... }
 *
 * Sends an STK Push prompt for (part of) the outstanding balance.
 *  - STAFF (Bearer token) may charge POS sales, choose a partial `amount`, and name the payer.
 *  - PUBLIC portal callers may only pay the full outstanding balance of a booking.
 * The balance is always computed server-side — the client never decides what is owed.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  // Layer 1: cheap in-memory burst limiter
  const burst = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'portal-mpesa-stk' });
  if (!burst.success) return createRateLimitResponse(burst.reset);

  const { slug } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  const db = adminDb;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
  const posSaleId = typeof body?.posSaleId === 'string' ? body.posSaleId.trim() : '';
  if (!bookingId && !posSaleId) {
    return NextResponse.json({ error: 'Missing bookingId or posSaleId' }, { status: 400 });
  }

  const business = await resolvePortalBusiness(slug);
  if (!business) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });

  // ── Who is calling? Staff must present a valid token; anonymous callers get the public path ──
  const hasBearer = (req.headers.get('authorization') || '').startsWith('Bearer ');
  let staffUid: string | null = null;
  if (hasBearer) {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredBusinessId: business.id,
      ...(posSaleId && !bookingId ? { requiredPermission: 'MANAGE_POS' as const } : {}),
    });
    if (errorResponse) return errorResponse;
    staffUid = authContext!.uid;
  } else if (posSaleId && !bookingId) {
    return NextResponse.json(
      { error: 'Sign in as staff to send a payment prompt for a POS sale.' },
      { status: 401 }
    );
  }
  const isStaff = staffUid !== null;

  // ── Distributed rate limits (shared across instances) ──
  const callerKey = isStaff ? `stk:staff:${staffUid}` : `stk:ip:${getClientIp(req)}`;
  const callerLimit = await checkDistributedRateLimit(callerKey, isStaff ? LIMIT_STAFF : LIMIT_PUBLIC_IP);
  if (!callerLimit.success) return createRateLimitResponse(callerLimit.retryAfterSeconds);

  let cfg;
  try {
    cfg = await resolveMpesaConfig(business.id, business.slug);
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error('[M-Pesa] Config error:', errorMsg);
    await reportIssue({
      req,
      error: err,
      area: 'mpesa',
      routeKey: 'portal.mpesa.stkpush',
      businessId: business.id,
      code: 'MPESA_CONFIG_UNAVAILABLE',
      severity: 'P0', // customers cannot pay by M-Pesa at all
    });
    return NextResponse.json(
      {
        error: 'M-Pesa payments are temporarily unavailable. Please pay at the desk.',
        details: errorMsg,
      },
      { status: 503 }
    );
  }
  if (!cfg) {
    return NextResponse.json({ error: 'M-Pesa payments are not enabled for this station.' }, { status: 403 });
  }

  const rawPhoneFromBody =
    typeof body.phone === 'string' && body.phone.trim()
      ? body.phone.trim()
      : typeof body.phoneNumber === 'string' && body.phoneNumber.trim()
      ? body.phoneNumber.trim()
      : '';

  // Only staff may pick a partial amount / label the payer.
  const requestedAmount =
    isStaff && body.amount !== undefined && body.amount !== null && body.amount !== ''
      ? Number(body.amount)
      : null;
  const payerName = isStaff && typeof body.payerName === 'string'
    ? body.payerName.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 60)
    : '';

  // ── Pre-flight read: resolve the phone + short-circuit a still-live prompt BEFORE spending rate limit ──
  const isPosTarget = Boolean(posSaleId) && !bookingId;
  const parentRef = isPosTarget
    ? db.collection('businesses').doc(business.id).collection('pos_sales').doc(posSaleId)
    : db.collection('bookings').doc(bookingId);
  const parentSnap = await parentRef.get();
  if (!parentSnap.exists) {
    return NextResponse.json({ error: isPosTarget ? 'POS sale not found' : 'Booking not found' }, { status: 404 });
  }
  const parent = parentSnap.data()!;
  if (!isPosTarget && parent.businessId !== business.id) {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  }

  const livePending = await findLivePendingPrompt(db, parent);
  if (livePending) {
    return NextResponse.json(
      {
        error: `A prompt is already waiting for the PIN. Wait for it to finish or expire (${livePending.secondsLeft}s).`,
        checkoutRequestId: livePending.checkoutRequestId,
      },
      { status: 409 }
    );
  }

  const phoneForLimit = normalizeKenyanPhone(
    rawPhoneFromBody || parent.mpesaPromptPhone || parent.customerPhone || ''
  );
  if (phoneForLimit.isValid) {
    const phoneLimit = await checkDistributedRateLimit(`stk:phone:${phoneForLimit.digitsOnly}`, LIMIT_PER_PHONE);
    if (!phoneLimit.success) {
      const mins = Math.max(1, Math.ceil(phoneLimit.retryAfterSeconds / 60));
      return NextResponse.json(
        {
          error: `Too many prompts have been sent to this number. Try again in ~${mins} min, use a different number, or record cash.`,
          retryAfterSeconds: phoneLimit.retryAfterSeconds,
        },
        { status: 429, headers: { 'Retry-After': String(phoneLimit.retryAfterSeconds) } }
      );
    }
  }

  // ── PATH A: POS Sale STK Push (`posSaleId`) ─────────────────────────────────
  if (posSaleId && !bookingId) {
    const posSaleRef = parentRef;

    let posLock: {
      amount: number;
      phone: string;
      saleCode: string;
      customerName: string;
      isThirdParty: boolean;
    };

    try {
      posLock = await db.runTransaction(async (t) => {
        const snap = await t.get(posSaleRef);
        if (!snap.exists) throw new HttpError(404, 'POS sale not found');
        const sale = snap.data()!;
        if (sale.paymentStatus === 'PAID') {
          throw new HttpError(409, 'This POS sale is already paid.');
        }
        if ((Number(sale.paymentContributionCount) || 0) >= MAX_CONTRIBUTIONS) {
          throw new HttpError(429, `Maximum of ${MAX_CONTRIBUTIONS} payments reached on this sale.`);
        }

        const bal = computePosBalance(sale);
        const amountCheck = validateContributionAmount(requestedAmount, bal.due);
        if (!amountCheck.ok) throw new HttpError(409, amountCheck.error);

        const phoneInput = rawPhoneFromBody || sale.mpesaPromptPhone || sale.customerPhone || '';
        const phone = normalizeKenyanPhone(phoneInput);
        if (!phone.isValid) {
          throw new HttpError(400, 'Enter a valid Safaricom M-Pesa phone number, e.g. 0712 345 678.');
        }

        const nowMs = Date.now();
        const lastMs = sale.mpesaLastPushAt?.toMillis?.() ?? 0;
        if ((nowMs - lastMs) / 1000 < MIN_SECONDS_BETWEEN_PUSHES) {
          throw new HttpError(429, 'Please wait a moment before requesting another prompt.');
        }
        if ((Number(sale.mpesaPushCount) || 0) >= MAX_PUSHES_PER_TARGET) {
          throw new HttpError(429, 'Too many payment attempts on this sale.');
        }

        t.update(posSaleRef, {
          mpesaPromptPhone: phone.digitsOnly,
          mpesaLastPushAt: Timestamp.fromMillis(nowMs),
          mpesaPushCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return {
          amount: amountCheck.amount,
          phone: phone.digitsOnly,
          saleCode: String(sale.saleCode || posSaleId.slice(0, 8)),
          customerName: sale.customerName || 'Walk-in Customer',
          isThirdParty: !!sale.customerPhone && !isSamePhone(phone.digitsOnly, sale.customerPhone),
        };
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message, ...err.extra }, { status: err.status });
      }
      console.error('[M-Pesa] POS validation failed:', err);
      await reportIssue({ req, error: err, area: 'mpesa', routeKey: 'portal.mpesa.stkpush.pos', businessId: business.id, code: 'MPESA_POS_VALIDATION_FAILED', status: 500 });
      return NextResponse.json({ error: 'Could not start POS payment' }, { status: 500 });
    }

    try {
      const stk = await initiateStkPush(cfg, {
        amount: posLock.amount,
        phone: posLock.phone,
        accountReference: cfg.accountReference || posLock.saleCode,
        description: `POS ${posLock.saleCode}`,
      });

      const txRef = db.collection(MPESA_TX_COLLECTION).doc(stk.CheckoutRequestID);
      await db.runTransaction(async (t) => {
        const existingTx = await t.get(txRef);
        const sSnap = await t.get(posSaleRef);
        if (!existingTx.exists) {
          t.set(txRef, {
            id: stk.CheckoutRequestID,
            checkoutRequestId: stk.CheckoutRequestID,
            merchantRequestId: stk.MerchantRequestID,
            businessId: business.id,
            businessSlug: business.slug,
            posSaleId,
            saleCode: posLock.saleCode,
            customerName: posLock.customerName,
            payerName: payerName || null,
            isThirdParty: posLock.isThirdParty,
            initiatedBy: staffUid,
            phone: posLock.phone,
            amount: posLock.amount,
            environment: cfg.environment,
            shortCode: cfg.shortCode,
            partyB: cfg.partyB,
            transactionType: cfg.transactionType,
            configSource: cfg.source,
            status: 'PENDING',
            customerMessage: stk.CustomerMessage || null,
            queryCount: 0,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        if (sSnap.exists && sSnap.data()?.paymentStatus !== 'PAID') {
          t.update(posSaleRef, {
            mpesaPendingCheckoutId: stk.CheckoutRequestID,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });

      return NextResponse.json({
        success: true,
        checkoutRequestId: stk.CheckoutRequestID,
        amount: posLock.amount,
        phone: posLock.phone,
        message: stk.CustomerMessage || 'Check your phone and enter your M-Pesa PIN.',
      });
    } catch (err) {
      await posSaleRef.update({ mpesaLastPushAt: null }).catch(() => {});
      if (!wasReported(err)) {
        await reportIssue({
          req,
          error: err,
          area: 'mpesa',
          routeKey: 'portal.mpesa.stkpush.pos',
          businessId: business.id,
          code: err instanceof DarajaError ? 'MPESA_STK_PUSH_REJECTED' : 'MPESA_STK_PUSH_FAILED',
          status: 502,
          external: err instanceof DarajaError ? { provider: 'daraja', endpoint: 'stkpush', code: err.code } : undefined,
        });
      }
      if (err instanceof DarajaError) {
        return NextResponse.json(
          { error: 'M-Pesa could not send the prompt right now. Please try again.', code: err.code ?? null },
          { status: 502 }
        );
      }
      return NextResponse.json({ error: 'Could not reach M-Pesa. Please try again.' }, { status: 502 });
    }
  }

  // ── PATH B: Booking STK Push (`bookingId`) ──────────────────────────────────
  const bookingRef = parentRef;

  // ── 1. Validate booking + throttle + optional loyalty discount, atomically ──
  let lock: {
    amount: number;
    phone: string;
    bookingCode: string;
    customerId: string | null;
    customerName: string;
    loyaltyPointsToRedeem: number;
    loyaltyDiscountAmount: number;
    isThirdParty: boolean;
  };
  try {
    lock = await db.runTransaction(async (t) => {
      const snap = await t.get(bookingRef);
      if (!snap.exists) throw new HttpError(404, 'Booking not found');
      const b = snap.data()!;

      if (b.businessId !== business.id) throw new HttpError(404, 'Booking not found');
      if (b.paymentStatus === 'PAID') throw new HttpError(409, 'This booking is already paid.');
      if (!PAYABLE_BOOKING_STATUSES.includes(b.bookingStatus)) {
        throw new HttpError(409, 'Payment opens once the attendant has checked in your bicycle.');
      }
      if ((Number(b.paymentContributionCount) || 0) >= MAX_CONTRIBUTIONS) {
        throw new HttpError(429, `Maximum of ${MAX_CONTRIBUTIONS} payments reached on this booking.`);
      }

      const bal = computeBookingBalance(b);
      const existingLoyaltyDiscount = bal.loyaltyDiscount;

      // Optional loyalty discount requested with this STK Push
      let loyaltyPointsToRedeem = 0;
      let loyaltyDiscountAmount = existingLoyaltyDiscount;

      if (!existingLoyaltyDiscount && body.redeemLoyalty && Number(body.pointsToRedeem) > 0) {
        const reqPoints = Math.floor(Number(body.pointsToRedeem));
        const reqDiscount = Math.max(0, Number(body.loyaltyDiscountAmount) || Math.floor(reqPoints * 0.5));
        if (reqPoints > 0 && reqDiscount > 0) {
          loyaltyPointsToRedeem = reqPoints;
          loyaltyDiscountAmount = Math.min(reqDiscount, Math.max(0, bal.total - bal.cashPaid - 1));
        }
      }

      const dueExact = bal.total - loyaltyDiscountAmount - bal.cashPaid;
      const amountCheck = validateContributionAmount(requestedAmount, dueExact);
      if (!amountCheck.ok) throw new HttpError(409, amountCheck.error);

      const phoneInput = rawPhoneFromBody || b.mpesaPromptPhone || b.customerPhone;
      const phone = normalizeKenyanPhone(phoneInput);
      if (!phone.isValid) throw new HttpError(400, 'Enter a valid Safaricom M-Pesa phone number, e.g. 0712 345 678.');

      const nowMs = Date.now();
      const lastMs = b.mpesaLastPushAt?.toMillis?.() ?? 0;
      const elapsed = (nowMs - lastMs) / 1000;
      if (elapsed < MIN_SECONDS_BETWEEN_PUSHES) {
        throw new HttpError(429, `Please wait ${Math.ceil(MIN_SECONDS_BETWEEN_PUSHES - elapsed)}s before requesting another prompt.`, {
          checkoutRequestId: b.mpesaPendingCheckoutId || null,
        });
      }
      if ((Number(b.mpesaPushCount) || 0) >= MAX_PUSHES_PER_TARGET) {
        throw new HttpError(429, 'Too many payment attempts on this booking.');
      }

      t.update(bookingRef, {
        mpesaLastPushAt: Timestamp.fromMillis(nowMs),
        mpesaPushCount: FieldValue.increment(1),
        mpesaPromptPhone: phone.digitsOnly,
      });

      return {
        amount: amountCheck.amount,
        phone: phone.digitsOnly,
        bookingCode: String(b.bookingCode || bookingId.slice(0, 8)),
        customerId: b.customerId || null,
        customerName: b.customerName || 'Customer',
        loyaltyPointsToRedeem,
        loyaltyDiscountAmount: loyaltyPointsToRedeem > 0 ? loyaltyDiscountAmount : 0,
        isThirdParty: !!b.customerPhone && !isSamePhone(phone.digitsOnly, b.customerPhone),
      };
    });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message, ...err.extra }, { status: err.status });
    console.error('[M-Pesa] Booking validation failed:', err);
    await reportIssue({ req, error: err, area: 'mpesa', routeKey: 'portal.mpesa.stkpush.booking', businessId: business.id, code: 'MPESA_BOOKING_VALIDATION_FAILED', status: 500 });
    return NextResponse.json({ error: 'Could not start payment' }, { status: 500 });
  }

  // ── 2. Send the STK prompt ──────────────────────────────────────────────────
  try {
    const stk = await initiateStkPush(cfg, {
      amount: lock.amount,
      phone: lock.phone,
      accountReference: cfg.accountReference || lock.bookingCode,
      description: `Ride ${lock.bookingCode}`,
    });

    const txRef = db.collection(MPESA_TX_COLLECTION).doc(stk.CheckoutRequestID);
    await db.runTransaction(async (t) => {
      const existingTx = await t.get(txRef);
      const bSnap = await t.get(bookingRef);
      if (!existingTx.exists) {
        t.set(txRef, {
          id: stk.CheckoutRequestID,
          checkoutRequestId: stk.CheckoutRequestID,
          merchantRequestId: stk.MerchantRequestID,
          businessId: business.id,
          businessSlug: business.slug,
          bookingId,
          bookingCode: lock.bookingCode,
          customerId: lock.customerId,
          customerName: lock.customerName,
          payerName: payerName || null,
          isThirdParty: lock.isThirdParty,
          initiatedBy: staffUid,
          phone: lock.phone,
          amount: lock.amount,
          ...(lock.loyaltyPointsToRedeem > 0 ? {
            loyaltyPointsToRedeem: lock.loyaltyPointsToRedeem,
            loyaltyDiscountAmount: lock.loyaltyDiscountAmount,
          } : {}),
          environment: cfg.environment,
          shortCode: cfg.shortCode,
          partyB: cfg.partyB,
          transactionType: cfg.transactionType,
          configSource: cfg.source,
          status: 'PENDING',
          customerMessage: stk.CustomerMessage || null,
          queryCount: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (bSnap.exists && bSnap.data()?.paymentStatus !== 'PAID') {
        t.update(bookingRef, {
          mpesaPendingCheckoutId: stk.CheckoutRequestID,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      checkoutRequestId: stk.CheckoutRequestID,
      amount: lock.amount,
      phone: lock.phone,
      loyaltyPointsToRedeem: lock.loyaltyPointsToRedeem,
      loyaltyDiscountAmount: lock.loyaltyDiscountAmount,
      message: stk.CustomerMessage || 'Check your phone and enter your M-Pesa PIN.',
    });
  } catch (err) {
    // Release the throttle so the customer can retry immediately — no prompt was sent.
    await bookingRef.update({ mpesaLastPushAt: null }).catch(() => {});
    if (!wasReported(err)) {
      await reportIssue({
        req,
        error: err,
        area: 'mpesa',
        routeKey: 'portal.mpesa.stkpush.booking',
        businessId: business.id,
        code: err instanceof DarajaError ? 'MPESA_STK_PUSH_REJECTED' : 'MPESA_STK_PUSH_FAILED',
        status: 502,
        external: err instanceof DarajaError ? { provider: 'daraja', endpoint: 'stkpush', code: err.code } : undefined,
      });
    }
    if (err instanceof DarajaError) {
      console.error('[M-Pesa] STK push rejected:', err.code, err.message);
      return NextResponse.json(
        { error: 'M-Pesa could not send the prompt right now. Please try again or pay at the desk.', code: err.code ?? null },
        { status: 502 }
      );
    }
    console.error('[M-Pesa] STK push failed:', err);
    return NextResponse.json({ error: 'Could not reach M-Pesa. Please try again.' }, { status: 502 });
  }
}

/**
 * If the parent (booking / POS sale) still has a PENDING STK prompt younger than the handset
 * lifetime, returns it — so we never stack a second prompt on top of one that is still live.
 */
async function findLivePendingPrompt(
  db: FirebaseFirestore.Firestore,
  parent: FirebaseFirestore.DocumentData
): Promise<{ checkoutRequestId: string; secondsLeft: number } | null> {
  const pendingId: string | null = parent.mpesaPendingCheckoutId || null;
  if (!pendingId) return null;
  const txSnap = await db.collection(MPESA_TX_COLLECTION).doc(pendingId).get();
  if (!txSnap.exists || txSnap.data()?.status !== 'PENDING') return null;
  const createdMs: number = txSnap.data()?.createdAt?.toMillis?.() ?? 0;
  if (!createdMs) return null;
  const ageSec = (Date.now() - createdMs) / 1000;
  if (ageSec >= PENDING_PROMPT_LIFETIME_SECONDS) return null;
  return {
    checkoutRequestId: pendingId,
    secondsLeft: Math.max(1, Math.ceil(PENDING_PROMPT_LIFETIME_SECONDS - ageSec)),
  };
}

class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}
