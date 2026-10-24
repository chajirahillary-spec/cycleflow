import { db } from '@/lib/firebase/client';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';

export interface AuditLogPayload {
  businessId: string;
  action: 'FARE_OVERRIDE' | 'SHIFT_CLOSEOUT' | 'STATUS_OVERRIDE' | 'CUSTOMER_DELETE' | 'BIKE_DELETE' | 'PLAN_CHANGE' | 'POS_SALE' | 'EXPENSE_CREATE' | 'INVENTORY_RESTOCK';
  performedByUid: string;
  performedByEmail: string;
  entityId: string; // e.g. bookingId, bikeId, customerId
  details: Record<string, any>;
  notes?: string;
}

export async function logAuditEvent(payload: AuditLogPayload): Promise<string | null> {
  try {
    const docRef = await addDoc(collection(db, 'auditLogs'), {
      ...payload,
      timestamp: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    console.error('Failed to write audit log:', err);
    return null;
  }
}
