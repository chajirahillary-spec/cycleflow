import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { getKenyaDateString } from '@/lib/kenyaTime';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

const DEFAULT_PARTS = [
  { name: 'Standard Tube 26"', category: 'Tires & Tubes', openingStock: 10, unitCost: 300, sellingPrice: 400, reorderLevel: 3, location: 'Main Store' },
  { name: 'MTB Outer Tire 26"', category: 'Tires & Tubes', openingStock: 5, unitCost: 1200, sellingPrice: 1500, reorderLevel: 2, location: 'Main Store' },
  { name: 'Shimano Brake Pads (Pair)', category: 'Brakes', openingStock: 8, unitCost: 450, sellingPrice: 600, reorderLevel: 3, location: 'Main Store' },
  { name: 'Bicycle Chain (7/8 Speed)', category: 'Drivetrain', openingStock: 6, unitCost: 750, sellingPrice: 950, reorderLevel: 2, location: 'Main Store' },
  { name: 'Rear Derailleur', category: 'Drivetrain', openingStock: 4, unitCost: 1100, sellingPrice: 1400, reorderLevel: 2, location: 'Main Store' },
  { name: 'Standard Saddle / Seat', category: 'Cockpit & Seating', openingStock: 5, unitCost: 800, sellingPrice: 1000, reorderLevel: 2, location: 'Main Store' },
];

function computeStockStatus(stock: number, reorderLevel: number): 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK' {
  if (stock <= 0) return 'OUT_OF_STOCK';
  if (stock <= reorderLevel) return 'LOW_STOCK';
  return 'OK';
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'inventory-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_INVENTORY',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const body = await req.json();
    const action = String(body?.action || 'save');

    const invCol = adminDb.collection('businesses').doc(businessId).collection('inventory');

    if (action === 'seed_defaults') {
      const existingSnap = await invCol.limit(1).get();
      if (!existingSnap.empty) {
        return NextResponse.json({ success: true, seeded: 0 });
      }
      const batch = adminDb.batch();
      for (const def of DEFAULT_PARTS) {
        const ref = invCol.doc();
        batch.set(ref, {
          id: ref.id,
          businessId,
          name: def.name,
          category: def.category,
          openingStock: def.openingStock,
          stockInTotal: 0,
          stockOutTotal: 0,
          remainingStock: def.openingStock,
          quantity: def.openingStock,
          unitCost: def.unitCost,
          sellingPrice: def.sellingPrice,
          reorderLevel: def.reorderLevel,
          minAlertLevel: def.reorderLevel,
          status: computeStockStatus(def.openingStock, def.reorderLevel),
          location: def.location,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
      return NextResponse.json({ success: true, seeded: DEFAULT_PARTS.length });
    }

    if (action === 'restock') {
      const itemId = String(body?.itemId || '').trim();
      const qty = parseInt(String(body?.quantity || 0), 10);
      const cost = parseFloat(String(body?.unitCost || 0));
      const autoLogExpense = Boolean(body?.autoLogExpense);

      if (!itemId || !Number.isFinite(qty) || qty <= 0) {
        return NextResponse.json({ error: 'Valid itemId and positive quantity are required.' }, { status: 400 });
      }
      const safeCost = Number.isFinite(cost) && cost >= 0 ? cost : 0;
      const totalCost = qty * safeCost;
      const todayStr = getKenyaDateString();

      const itemRef = invCol.doc(itemId);
      let linkedExpenseId = '';

      await adminDb.runTransaction(async (tx) => {
        const itemSnap = await tx.get(itemRef);
        if (!itemSnap.exists) {
          throw new Error('Inventory item not found.');
        }
        const itemData = itemSnap.data()!;
        const currentRemaining = Number(itemData.remainingStock ?? itemData.quantity ?? 0);
        const reorder = Number(itemData.reorderLevel ?? itemData.minAlertLevel ?? 5);
        const newRemaining = currentRemaining + qty;
        const newStatus = computeStockStatus(newRemaining, reorder);

        if (autoLogExpense && totalCost > 0) {
          const expRef = adminDb!.collection('businesses').doc(businessId).collection('expenses').doc();
          const expCode = `EXP-${Math.floor(1000 + Math.random() * 9000)}`;
          linkedExpenseId = expRef.id;
          tx.set(expRef, {
            id: expRef.id,
            businessId,
            expenseCode: expCode,
            date: FieldValue.serverTimestamp(),
            dateStr: todayStr,
            item: `Restock: ${itemData.name || 'Part'}`,
            category: 'Stock',
            quantity: qty,
            unitPrice: safeCost,
            amount: totalCost,
            note: `Auto-logged from Inventory Restock (${qty} units @ KES ${safeCost})`,
            linkedInventoryId: itemId,
            recordedBy: email || uid || 'Staff',
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        const logRef = adminDb!.collection('businesses').doc(businessId).collection('stock_in_log').doc();
        tx.set(logRef, {
          id: logRef.id,
          businessId,
          date: FieldValue.serverTimestamp(),
          dateStr: todayStr,
          inventoryItemId: itemId,
          itemName: itemData.name || 'Part',
          quantityAdded: qty,
          unitCost: safeCost,
          totalCost,
          linkedExpenseId,
          recordedBy: email || uid || 'Staff',
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.update(itemRef, {
          remainingStock: FieldValue.increment(qty),
          stockInTotal: FieldValue.increment(qty),
          quantity: FieldValue.increment(qty),
          unitCost: safeCost,
          status: newStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const auditRef = adminDb!.collection('auditLogs').doc();
        tx.set(auditRef, {
          id: auditRef.id,
          businessId,
          action: 'INVENTORY_RESTOCK',
          performedByUid: uid,
          performedByEmail: email || 'staff',
          entityId: itemId,
          details: {
            item: itemData.name || itemId,
            quantityAdded: qty,
            unitCost: safeCost,
            totalCost,
            linkedExpenseId: linkedExpenseId || null,
          },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({ success: true, linkedExpenseId: linkedExpenseId || null });
    }

    // Default: create or update item
    const itemId = body?.id ? String(body.id).trim() : '';
    const itemName = String(body?.name || '').trim();
    if (!itemName) {
      return NextResponse.json({ error: 'Item name is required.' }, { status: 400 });
    }
    const category = String(body?.category || 'Spare Parts').trim();
    const stock = Math.max(0, parseInt(String(body?.initialStock ?? body?.quantity ?? 0), 10) || 0);
    const cost = Math.max(0, parseFloat(String(body?.unitCost ?? 0)) || 0);
    const price = Math.max(0, parseFloat(String(body?.sellingPrice ?? cost)) || cost);
    const reorder = Math.max(0, parseInt(String(body?.reorderLevel ?? body?.minAlertLevel ?? 5), 10) || 0);
    const location = String(body?.location || 'Main Store').trim();

    if (itemId) {
      const itemRef = invCol.doc(itemId);
      const snap = await itemRef.get();
      if (snap.exists) {
        const existingRemaining = body?.quantity !== undefined ? stock : Number(snap.data()?.remainingStock ?? stock);
        await itemRef.update({
          name: itemName,
          category,
          unitCost: cost,
          sellingPrice: price,
          reorderLevel: reorder,
          minAlertLevel: reorder,
          location,
          ...(body?.quantity !== undefined ? { remainingStock: existingRemaining, quantity: existingRemaining } : {}),
          status: computeStockStatus(existingRemaining, reorder),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return NextResponse.json({ success: true, id: itemId, updated: true });
      }
    }

    const newRef = itemId ? invCol.doc(itemId) : invCol.doc();
    await newRef.set({
      id: newRef.id,
      businessId,
      name: itemName,
      category,
      openingStock: stock,
      stockInTotal: 0,
      stockOutTotal: 0,
      remainingStock: stock,
      quantity: stock,
      unitCost: cost,
      sellingPrice: price,
      reorderLevel: reorder,
      minAlertLevel: reorder,
      status: computeStockStatus(stock, reorder),
      location,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'INVENTORY_CREATE',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: newRef.id,
      details: { name: itemName, category, stock, unitCost: cost },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id: newRef.id, created: true });
  } catch (err: unknown) {
    console.error('Inventory API POST error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save inventory item' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'inventory-del' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_INVENTORY',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const id = req.nextUrl.searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing inventory item id' }, { status: 400 });
    }

    const itemRef = adminDb.collection('businesses').doc(businessId).collection('inventory').doc(id);
    const snap = await itemRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Inventory item not found' }, { status: 404 });
    }

    await itemRef.delete();
    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'INVENTORY_DELETE',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: id,
      details: { name: snap.data()?.name || id },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    console.error('Inventory API DELETE error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete inventory item' },
      { status: 500 }
    );
  }
}
