import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { isRealMpesaReceipt, sanitizeMpesaReceipt } from '@/lib/mpesa/receipt';
import { prepareCustomerResolutionInTx, commitCustomerResolutionInTx } from '@/lib/customerResolver';
import { prepareReceiptCounterInTx, commitReceiptIssueInTx } from '@/lib/receipts/issueReceipt';

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'pos-sales-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_POS',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId } = authContext!;

    const limitParam = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get('limit') || 50)));
    const snap = await adminDb
      .collection('businesses')
      .doc(businessId)
      .collection('pos_sales')
      .orderBy('createdAt', 'desc')
      .limit(limitParam)
      .get();

    const sales = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return NextResponse.json({ success: true, sales });
  } catch (err: any) {
    console.error('GET POS sales error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to fetch POS sales' }, { status: 500 });
  }
}

/**
 * POST /api/pos/sales
 * Authoritative server-side POS checkout:
 * - Validates and decrements inventory stock inside a single Firestore transaction
 * - Resolves/links customer canonically via phoneIndex (when phone provided and non-internal)
 * - Records `pos_sales` document
 * - When `paymentStatus === 'PAID'` and `!isInternal`: writes `payments` + immutable `receipts` (`RCP-...`)
 * - When `linkedBookingId` has drinks/snacks: updates booking `attachedDrinks` & totals atomically in the SAME transaction
 *   without double-decrementing inventory or duplicating payment rows
 */
export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'pos-sales-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    if (!hasAuthPermission(authContext!, 'MANAGE_POS') && !hasAuthPermission(authContext!, 'RECORD_PAYMENT')) {
      return NextResponse.json(
        { error: "Forbidden: Missing required permission 'MANAGE_POS' or 'RECORD_PAYMENT'" },
        { status: 403 }
      );
    }

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;

    const body = await req.json();
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'Cart is empty.' }, { status: 400 });
    }

    const isInternal = body?.isInternal === true;
    const customerName = isInternal
      ? `Internal Fleet (${body?.targetBikeCode || 'Shop Bike'})`
      : String(body?.customerName || '').trim() || 'Walk-in Customer';
    const customerPhone = isInternal ? '' : String(body?.customerPhone || '').trim();
    const saleType = String(body?.saleType || 'general');
    const paymentMethod = isInternal ? 'cash' : String(body?.paymentMethod || 'cash');
    const requestedPaid = isInternal ? true : body?.paymentStatus !== 'PENDING';
    const discount = isInternal ? 0 : Math.max(0, Number(body?.discount) || 0);
    const notes = String(body?.notes || '').trim();
    const dateStr =
      typeof body?.dateStr === 'string' && body.dateStr.trim()
        ? body.dateStr.trim()
        : new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    const linkedBookingId =
      typeof body?.linkedBookingId === 'string' && body.linkedBookingId.trim()
        ? body.linkedBookingId.trim()
        : null;
    const idempotencyKey =
      typeof body?.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : null;

    const cleanItems = rawItems
      .filter((i: any) => i && i.name && Number(i.quantity) > 0)
      .map((i: any) => {
        const qty = Number(i.quantity);
        const unitPrice = Number(i.unitPrice) || 0;
        const unitCost = Number(i.unitCost) || 0;
        const total = Number(i.total ?? qty * unitPrice);
        return {
          itemId: i.itemId ? String(i.itemId) : '',
          name: String(i.name),
          category: String(i.category || 'general'),
          quantity: qty,
          unitPrice,
          unitCost,
          total: Number(total.toFixed(2)),
        };
      });

    if (cleanItems.length === 0) {
      return NextResponse.json({ error: 'No valid cart items provided.' }, { status: 400 });
    }

    const subtotal = Number(cleanItems.reduce((s: number, i: any) => s + i.total, 0).toFixed(2));
    const totalAmount = Math.max(0, Number((subtotal - discount).toFixed(2)));

    // Validate manual M-Pesa receipt if provided on PAID M-Pesa sale
    const rawMpesaRef = typeof body?.paymentReference === 'string' ? body.paymentReference.trim().toUpperCase() : '';
    if (!isInternal && requestedPaid && paymentMethod === 'mpesa' && rawMpesaRef && !isRealMpesaReceipt(rawMpesaRef)) {
      return NextResponse.json(
        { error: 'Enter a valid 10-character Safaricom M-Pesa receipt code (e.g. UA28K7XYZ1).' },
        { status: 400 }
      );
    }
    const validatedMpesaRef =
      !isInternal && requestedPaid && paymentMethod === 'mpesa'
        ? sanitizeMpesaReceipt(rawMpesaRef)
        : null;

    const posCol = adminDb.collection('businesses').doc(businessId).collection('pos_sales');
    const saleDocId = idempotencyKey
      ? `pos_${createHash('sha1').update(`${businessId}:${idempotencyKey}`).digest('hex')}`
      : posCol.doc().id;
    const saleRef = posCol.doc(saleDocId);
    const counterRef = adminDb.collection('businesses').doc(businessId).collection('settings').doc('counters');
    const invCol = adminDb.collection('businesses').doc(businessId).collection('inventory');
    const bookingRef = linkedBookingId ? adminDb.collection('bookings').doc(linkedBookingId) : null;

    const result = await adminDb.runTransaction(async (tx) => {
      // 1. ALL READS FIRST
      const itemRefs = cleanItems.filter((i: any) => Boolean(i.itemId)).map((i: any) => invCol.doc(i.itemId));

      const [existingSaleSnap, counterSnap, bookingSnap, customerCandidate, receiptCounter, ...invSnaps] =
        await Promise.all([
          tx.get(saleRef),
          tx.get(counterRef),
          bookingRef ? tx.get(bookingRef) : Promise.resolve(null),
          !isInternal && customerPhone
            ? prepareCustomerResolutionInTx(tx, businessId, customerPhone)
            : Promise.resolve(null),
          !isInternal && requestedPaid
            ? prepareReceiptCounterInTx(tx, businessId)
            : Promise.resolve(null),
          ...itemRefs.map((r: FirebaseFirestore.DocumentReference) => tx.get(r)),
        ]);

      if (existingSaleSnap.exists) {
        const existing = existingSaleSnap.data()!;
        return {
          duplicate: true,
          id: existingSaleSnap.id,
          saleCode: existing.saleCode,
          receiptId: existing.latestReceiptId || null,
          receiptNumber: existing.latestReceiptNumber || null,
          paymentId: existing.latestPaymentId || null,
        };
      }

      // Verify inventory stock
      for (let idx = 0; idx < itemRefs.length; idx++) {
        const snap = invSnaps[idx];
        const reqItem = cleanItems.filter((i: any) => Boolean(i.itemId))[idx];
        if (snap.exists) {
          const avail = Number(snap.data()?.remainingStock) || 0;
          if (avail < reqItem.quantity) {
            throw new Error(`Insufficient stock for "${reqItem.name}". Available: ${avail}, requested: ${reqItem.quantity}`);
          }
        }
      }

      if (bookingRef && (!bookingSnap || !bookingSnap.exists || bookingSnap.data()?.businessId !== businessId)) {
        throw new Error('Linked booking not found for this organization.');
      }

      // 2. RESOLVE CUSTOMER & COUNTER
      const resolvedCust = customerCandidate
        ? commitCustomerResolutionInTx(tx, customerCandidate, {
            businessId,
            phone: customerPhone,
            name: customerName,
          })
        : null;

      const currentPosSeq = Number(counterSnap.data()?.posSales) || 10000;
      const nextPosSeq = currentPosSeq + 1;
      const saleCode =
        typeof body?.saleCode === 'string' && body.saleCode.trim()
          ? body.saleCode.trim()
          : `POS-${nextPosSeq}`;

      // 3. OPTIONAL LINKED BOOKING DRINKS UPDATE (single source of truth; zero duplicate payment/inventory writes)
      const drinksToAttach = linkedBookingId
        ? cleanItems.filter((i: any) => i.category === 'drink' || i.category === 'snack')
        : [];
      let attachedToBooking = false;

      if (bookingRef && bookingSnap?.exists && drinksToAttach.length > 0) {
        const booking = bookingSnap.data()!;
        const existingDrinks: any[] = Array.isArray(booking.attachedDrinks) ? [...booking.attachedDrinks] : [];
        for (const nd of drinksToAttach) {
          const mIdx = existingDrinks.findIndex(
            (e) => (nd.itemId && e.itemId === nd.itemId) || e.name.toLowerCase() === nd.name.toLowerCase()
          );
          if (mIdx >= 0) {
            const ex = existingDrinks[mIdx];
            const nq = ex.quantity + nd.quantity;
            existingDrinks[mIdx] = { ...ex, quantity: nq, total: Number((nq * ex.unitPrice).toFixed(2)) };
          } else {
            existingDrinks.push({
              itemId: nd.itemId,
              name: nd.name,
              quantity: nd.quantity,
              unitPrice: nd.unitPrice,
              total: nd.total,
            });
          }
        }
        const addedDrinksTotal = Number(drinksToAttach.reduce((s: number, d: any) => s + d.total, 0).toFixed(2));
        const currentFare = Number(booking.totalFare ?? booking.amountExpected ?? 0);
        const updatedTotalFare = Number((currentFare + addedDrinksTotal).toFixed(2));
        const existingDiscount = Number(booking.loyaltyDiscountAmount) || 0;
        const existingCashPaid =
          booking.paidCashAmount !== undefined && booking.paidCashAmount !== null
            ? Number(booking.paidCashAmount) || 0
            : Math.max(0, (Number(booking.amountPaid) || 0) - existingDiscount);
        const newCashPaid = requestedPaid
          ? Number((existingCashPaid + addedDrinksTotal).toFixed(2))
          : existingCashPaid;
        const netCollectible = Math.max(0, Number((updatedTotalFare - existingDiscount).toFixed(2)));
        const outstandingBalance = Math.max(0, Number((netCollectible - newCashPaid).toFixed(2)));

        tx.update(bookingRef, {
          attachedDrinks: existingDrinks,
          drinksTotal: Number(((Number(booking.drinksTotal) || 0) + addedDrinksTotal).toFixed(2)),
          totalFare: updatedTotalFare,
          grossFare: updatedTotalFare,
          netCollectibleAmount: netCollectible,
          paidCashAmount: newCashPaid,
          cashAmountPaid: newCashPaid,
          outstandingBalance,
          amountPaid: Number((newCashPaid + existingDiscount).toFixed(2)),
          paymentStatus: outstandingBalance <= 0.5 ? 'PAID' : 'PENDING',
          updatedAt: FieldValue.serverTimestamp(),
        });
        attachedToBooking = true;
      }

      // 4. DECREMENT INVENTORY ONCE
      for (let idx = 0; idx < itemRefs.length; idx++) {
        const ref = itemRefs[idx];
        const snap = invSnaps[idx];
        const reqItem = cleanItems.filter((i: any) => Boolean(i.itemId))[idx];
        if (snap.exists) {
          const prevRemaining = Number(snap.data()?.remainingStock) || 0;
          const newRemaining = Math.max(0, prevRemaining - reqItem.quantity);
          const reorderLevel = Number(snap.data()?.reorderLevel) || 5;
          tx.update(ref, {
            remainingStock: newRemaining,
            stockOutTotal: FieldValue.increment(reqItem.quantity),
            status: newRemaining <= 0 ? 'OUT_OF_STOCK' : newRemaining <= reorderLevel ? 'LOW_STOCK' : 'OK',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      // 5. PAYMENT + IMMUTABLE RECEIPT (`RCP-...`) IF PAID & EXTERNAL
      let paymentId: string | null = null;
      let receiptId: string | null = null;
      let receiptNumber: string | null = null;

      if (!isInternal && requestedPaid && receiptCounter) {
        const payRef = adminDb!.collection('payments').doc(`pay_${saleDocId}`);
        paymentId = payRef.id;

        const issued = commitReceiptIssueInTx(
          tx,
          receiptCounter,
          {
            businessId,
            paymentId,
            posSaleId: saleDocId,
            saleCode,
            customerId: resolvedCust?.customerId || null,
            customerName,
            customerPhone: customerPhone || null,
            method: paymentMethod,
            amount: totalAmount,
            currency: 'KES',
            mpesaReceiptNumber: paymentMethod === 'mpesa' ? validatedMpesaRef : null,
            recordedBy: email || uid,
            notes: notes || `POS Sale ${saleCode}`,
          },
          1
        );
        receiptId = issued.receiptId;
        receiptNumber = issued.receiptNumber;

        const payRefCode = paymentMethod === 'mpesa' ? (validatedMpesaRef || receiptNumber) : receiptNumber;
        tx.set(payRef, {
          id: paymentId,
          businessId,
          posSaleId: saleDocId,
          saleCode,
          ...(attachedToBooking && linkedBookingId ? { bookingId: linkedBookingId } : {}),
          customerId: resolvedCust?.customerId || null,
          customerName,
          customerPhone: customerPhone || null,
          amount: totalAmount,
          cashAmount: totalAmount,
          currency: 'KES',
          method: paymentMethod,
          receiptId,
          receiptNumber,
          reference: payRefCode,
          transactionCode: paymentMethod === 'mpesa' ? validatedMpesaRef : receiptNumber,
          ...(paymentMethod === 'mpesa'
            ? { mpesaReceiptNumber: validatedMpesaRef || null, receiptPending: !validatedMpesaRef }
            : {}),
          notes: `POS Sale #${saleCode} — ${receiptNumber}`,
          recordedBy: email || uid,
          status: 'COMPLETED',
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Update customer totalSpent when customer profile linked
        if (resolvedCust) {
          const prevSpent = Number(resolvedCust.existingData?.totalSpent) || 0;
          const newSpent = Number((prevSpent + totalAmount).toFixed(2));
          tx.update(resolvedCust.customerRef, {
            totalSpent: newSpent,
            'stats.totalPaidAmount': newSpent,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      // 6. WRITE POS_SALE & UPDATE COUNTER
      tx.set(saleRef, {
        id: saleDocId,
        businessId,
        saleCode,
        customerId: resolvedCust?.customerId || null,
        customerName,
        customerPhone,
        saleType,
        isInternal,
        ...(isInternal && body?.targetBikeId
          ? { targetBikeId: body.targetBikeId, targetBikeCode: body.targetBikeCode || '' }
          : {}),
        items: cleanItems,
        subtotal,
        discount,
        totalAmount,
        paymentMethod,
        paymentStatus: requestedPaid ? 'PAID' : 'PENDING',
        amountPaid: requestedPaid ? totalAmount : 0,
        ...(receiptId ? { receiptIds: [receiptId], latestReceiptId: receiptId, latestReceiptNumber: receiptNumber } : {}),
        ...(paymentId ? { latestPaymentId: paymentId } : {}),
        paymentReference:
          isInternal ? null : paymentMethod === 'mpesa' ? validatedMpesaRef || receiptNumber : receiptNumber,
        transactionCode:
          isInternal ? null : paymentMethod === 'mpesa' ? validatedMpesaRef : receiptNumber,
        ...(!isInternal && paymentMethod === 'mpesa'
          ? {
              mpesaReceiptNumber: validatedMpesaRef || null,
              mpesaReceiptPending: !validatedMpesaRef,
            }
          : {}),
        ...(linkedBookingId ? { linkedBookingId, drinksIncludedInPosSale: attachedToBooking } : {}),
        notes,
        servedBy: email || uid,
        servedByUid: uid,
        dateStr,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        counterRef,
        { posSales: nextPosSeq, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );

      return {
        duplicate: false,
        id: saleDocId,
        saleCode,
        receiptId,
        receiptNumber,
        paymentId,
      };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('POST POS sale error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to record POS sale' }, { status: 400 });
  }
}
