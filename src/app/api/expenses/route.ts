import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { getKenyaDateString } from '@/lib/kenyaTime';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

function parseExpenseTimestamp(dateStr: string): Timestamp {
  const parsed = new Date(`${dateStr}T12:00:00+03:00`);
  if (Number.isNaN(parsed.getTime())) {
    return Timestamp.now();
  }
  return Timestamp.fromDate(parsed);
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'expenses-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_EXPENSES',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const body = await req.json();

    const item = String(body?.item || '').trim();
    if (!item) {
      return NextResponse.json({ error: 'Expense item description is required.' }, { status: 400 });
    }
    const category = String(body?.category || 'Other').trim();
    const quantity = Math.max(1, parseInt(String(body?.quantity ?? 1), 10) || 1);
    const unitPrice = Math.max(0, parseFloat(String(body?.unitPrice ?? 0)) || 0);
    const totalAmount = Number((quantity * unitPrice).toFixed(2));
    const dateStr = typeof body?.dateStr === 'string' && body.dateStr.trim() ? body.dateStr.trim() : getKenyaDateString();
    const note = typeof body?.note === 'string' ? body.note.trim() : '';

    const expRef = adminDb.collection('businesses').doc(businessId).collection('expenses').doc();
    const codeSuffix = Math.floor(1000 + Math.random() * 9000);

    await expRef.set({
      id: expRef.id,
      businessId,
      expenseCode: `EXP-${codeSuffix}`,
      item,
      category,
      quantity,
      unitPrice,
      amount: totalAmount,
      date: parseExpenseTimestamp(dateStr),
      dateStr,
      note,
      recordedBy: email || 'Admin',
      recordedByUid: uid,
      createdAt: FieldValue.serverTimestamp(),
    });

    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'EXPENSE_CREATED',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: expRef.id,
      details: { item, category, amount: totalAmount, dateStr },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id: expRef.id });
  } catch (err: unknown) {
    console.error('Expenses POST error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create expense' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'expenses-patch' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_EXPENSES',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const body = await req.json();

    const id = String(body?.id || '').trim();
    const item = String(body?.item || '').trim();
    if (!id || !item) {
      return NextResponse.json({ error: 'Expense id and item are required.' }, { status: 400 });
    }

    const expRef = adminDb.collection('businesses').doc(businessId).collection('expenses').doc(id);
    const snap = await expRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Expense record not found.' }, { status: 404 });
    }

    const category = String(body?.category || snap.data()?.category || 'Other').trim();
    const quantity = Math.max(1, parseInt(String(body?.quantity ?? 1), 10) || 1);
    const unitPrice = Math.max(0, parseFloat(String(body?.unitPrice ?? 0)) || 0);
    const totalAmount = Number((quantity * unitPrice).toFixed(2));
    const dateStr = typeof body?.dateStr === 'string' && body.dateStr.trim() ? body.dateStr.trim() : getKenyaDateString();
    const note = typeof body?.note === 'string' ? body.note.trim() : '';

    await expRef.update({
      item,
      category,
      quantity,
      unitPrice,
      amount: totalAmount,
      date: parseExpenseTimestamp(dateStr),
      dateStr,
      note,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'EXPENSE_UPDATED',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: id,
      details: { item, category, amount: totalAmount, dateStr },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    console.error('Expenses PATCH error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update expense' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'expenses-del' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_EXPENSES',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const id = req.nextUrl.searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing expense id' }, { status: 400 });
    }

    const expRef = adminDb.collection('businesses').doc(businessId).collection('expenses').doc(id);
    const snap = await expRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Expense record not found.' }, { status: 404 });
    }

    await expRef.delete();
    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'EXPENSE_DELETED',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: id,
      details: { item: snap.data()?.item || id, amount: snap.data()?.amount || 0 },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    console.error('Expenses DELETE error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete expense' },
      { status: 500 }
    );
  }
}
