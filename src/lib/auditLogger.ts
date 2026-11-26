import { auth } from '@/lib/firebase/client';

export interface AuditLogPayload {
  businessId: string;
  action:
    | 'FARE_OVERRIDE'
    | 'SHIFT_CLOSEOUT'
    | 'STATUS_OVERRIDE'
    | 'CUSTOMER_DELETE'
    | 'CUSTOMER_ARCHIVE'
    | 'BIKE_DELETE'
    | 'PLAN_CHANGE'
    | 'POS_SALE'
    | 'EXPENSE_CREATE'
    | 'INVENTORY_RESTOCK'
    | 'GROUP_CHECKOUT_EVENT';
  performedByUid?: string;
  performedByEmail?: string;
  entityId: string; // e.g. bookingId, bikeId, customerId
  details: Record<string, any>;
  notes?: string;
}

export async function logAuditEvent(payload: AuditLogPayload): Promise<string | null> {
  try {
    const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
    if (!token) return null;

    const res = await fetch('/api/audit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'x-business-id': payload.businessId,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.id || null;
  } catch (err) {
    console.error('Failed to write audit log:', err);
    return null;
  }
}
