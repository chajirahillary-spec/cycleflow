/**
 * Cycleflow Offline Reservation Storage Engine
 * 
 * Provides client-side local persistence for reservation passes and station PINs.
 * Ensures that riders who reserve a bike online can reliably view their authoritative
 * reservation PIN, bike details, and station instructions even when they experience
 * complete loss of cellular/Wi-Fi data on arrival at the station.
 */

export interface OfflineReservation {
  bookingId: string;
  bookingCode: string;
  businessSlug: string;
  bikeId: string;
  bikeCode: string;
  bikeName: string;
  rentalType: 'hourly' | 'daily';
  reservationPin: string; // Authoritative strictly 4-digit station PIN
  customerName: string;
  customerPhone: string;
  registrationNumber?: string | null;
  scheduledDate?: string | null;
  scheduledStartAt?: string | null;
  reservationExpiresAt: string | null; // ISO timestamp
  expiresAtMillis: number | null;
  holdWindowMinutes: number | null;
  formattedWindow: string; // e.g. "10:00 AM – 10:25 AM"
  status: string; // 'PENDING' | 'SCHEDULED' | 'CONFIRMED' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED'
  cachedAt: number;
  instructions: string;
}

const STORAGE_PREFIX = 'cycleflow_res_';
const ACTIVE_POINTER_PREFIX = 'cycleflow_active_res_';
const HISTORY_PREFIX = 'cycleflow_res_history_';

/**
 * Format a human-readable reservation window (e.g. "10:00 AM – 10:25 AM" or "Full-Day Pass")
 */
export function formatReservationWindow(
  startIso?: string | null,
  expiresAtIso?: string | null,
  rentalType: 'hourly' | 'daily' = 'hourly'
): string {
  if (rentalType === 'daily') {
    return 'Full-Day Pass (Valid all day)';
  }

  const startTime = startIso ? new Date(startIso) : new Date();
  const endTime = expiresAtIso ? new Date(expiresAtIso) : new Date(startTime.getTime() + 25 * 60 * 1000);

  const formatTime = (d: Date) =>
    d.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: true });

  return `${formatTime(startTime)} – ${formatTime(endTime)}`;
}

/**
 * Safely save an offline reservation to local storage
 */
export function saveOfflineReservation(
  slug: string,
  res: Partial<OfflineReservation> & {
    bookingId: string;
    bookingCode: string;
    bikeId: string;
    bikeCode: string;
    bikeName: string;
    reservationPin: string;
  }
): OfflineReservation {
  if (typeof window === 'undefined') return res as OfflineReservation;

  const now = Date.now();
  const expiresAtMillis = res.expiresAtMillis || (res.reservationExpiresAt ? new Date(res.reservationExpiresAt).getTime() : (res.rentalType === 'daily' ? null : now + 25 * 60 * 1000));
  const reservationExpiresAt = res.reservationExpiresAt || (expiresAtMillis ? new Date(expiresAtMillis).toISOString() : null);

  const formattedWindow = res.formattedWindow || formatReservationWindow(res.scheduledStartAt, reservationExpiresAt, res.rentalType);

  const completeRecord: OfflineReservation = {
    bookingId: res.bookingId,
    bookingCode: res.bookingCode,
    businessSlug: slug,
    bikeId: res.bikeId,
    bikeCode: res.bikeCode,
    bikeName: res.bikeName,
    rentalType: res.rentalType || 'hourly',
    reservationPin: res.reservationPin,
    customerName: res.customerName || 'Rider',
    customerPhone: res.customerPhone || '',
    registrationNumber: res.registrationNumber || null,
    scheduledDate: res.scheduledDate || null,
    scheduledStartAt: res.scheduledStartAt || new Date().toISOString(),
    reservationExpiresAt,
    expiresAtMillis,
    holdWindowMinutes: res.holdWindowMinutes || (res.rentalType === 'daily' ? null : 25),
    formattedWindow,
    status: res.status || 'PENDING',
    cachedAt: now,
    instructions: res.instructions || 'Present this 6-digit Station PIN to station staff upon arrival to inspect your bike and start your ride.',
  };

  try {
    // 1. Save specific booking doc
    localStorage.setItem(`${STORAGE_PREFIX}${slug}_${res.bookingId}`, JSON.stringify(completeRecord));

    // 2. Update active pointer
    localStorage.setItem(`${ACTIVE_POINTER_PREFIX}${slug}`, JSON.stringify({
      bookingId: res.bookingId,
      bookingCode: res.bookingCode,
      bikeCode: res.bikeCode,
      rentalType: completeRecord.rentalType,
      expiresAtMillis: completeRecord.expiresAtMillis,
      reservationPin: completeRecord.reservationPin,
      status: completeRecord.status,
    }));

    // 3. Append to history list
    const historyKey = `${HISTORY_PREFIX}${slug}`;
    const existingHistoryStr = localStorage.getItem(historyKey);
    let history: OfflineReservation[] = existingHistoryStr ? JSON.parse(existingHistoryStr) : [];
    history = history.filter(item => item.bookingId !== res.bookingId);
    history.unshift(completeRecord);
    // Keep max 20 reservations locally
    if (history.length > 20) history = history.slice(0, 20);
    localStorage.setItem(historyKey, JSON.stringify(history));
  } catch (err) {
    console.warn('[OfflineStorage] Error saving offline reservation:', err);
  }

  return completeRecord;
}

/**
 * Retrieve an offline reservation by bookingId
 */
export function getOfflineReservation(slug: string, bookingId: string): OfflineReservation | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${slug}_${bookingId}`);
    if (raw) return JSON.parse(raw);

    // Fallback: search in history
    const historyKey = `${HISTORY_PREFIX}${slug}`;
    const existingHistoryStr = localStorage.getItem(historyKey);
    if (existingHistoryStr) {
      const history: OfflineReservation[] = JSON.parse(existingHistoryStr);
      const match = history.find(h => h.bookingId === bookingId);
      if (match) return match;
    }
  } catch (err) {
    console.warn('[OfflineStorage] Error reading offline reservation:', err);
  }

  return null;
}

/**
 * Retrieve the most recent active offline reservation for a slug
 */
export function getActiveOfflineReservation(slug: string): OfflineReservation | null {
  if (typeof window === 'undefined') return null;

  try {
    const activePointer = localStorage.getItem(`${ACTIVE_POINTER_PREFIX}${slug}`);
    if (activePointer) {
      const parsed = JSON.parse(activePointer);
      if (parsed?.bookingId) {
        const full = getOfflineReservation(slug, parsed.bookingId);
        if (full) return full;
      }
    }

    // Fallback: check most recent history item
    const historyKey = `${HISTORY_PREFIX}${slug}`;
    const historyStr = localStorage.getItem(historyKey);
    if (historyStr) {
      const history: OfflineReservation[] = JSON.parse(historyStr);
      if (history.length > 0) return history[0];
    }
  } catch (err) {
    console.warn('[OfflineStorage] Error reading active offline reservation:', err);
  }

  return null;
}

/**
 * Update the status of a locally cached reservation (e.g. 'ACTIVE', 'EXPIRED', 'CANCELLED')
 */
export function updateOfflineReservationStatus(
  slug: string,
  bookingId: string,
  status: string
): void {
  if (typeof window === 'undefined') return;

  try {
    const current = getOfflineReservation(slug, bookingId);
    if (current) {
      current.status = status;
      current.cachedAt = Date.now();
      localStorage.setItem(`${STORAGE_PREFIX}${slug}_${bookingId}`, JSON.stringify(current));

      // Update pointer if matches
      const activePointer = localStorage.getItem(`${ACTIVE_POINTER_PREFIX}${slug}`);
      if (activePointer) {
        const parsed = JSON.parse(activePointer);
        if (parsed?.bookingId === bookingId) {
          localStorage.setItem(`${ACTIVE_POINTER_PREFIX}${slug}`, JSON.stringify({
            ...parsed,
            status,
          }));
        }
      }

      // Update in history
      const historyKey = `${HISTORY_PREFIX}${slug}`;
      const historyStr = localStorage.getItem(historyKey);
      if (historyStr) {
        const history: OfflineReservation[] = JSON.parse(historyStr);
        const idx = history.findIndex(h => h.bookingId === bookingId);
        if (idx !== -1) {
          history[idx].status = status;
          localStorage.setItem(historyKey, JSON.stringify(history));
        }
      }
    }
  } catch (err) {
    console.warn('[OfflineStorage] Error updating status:', err);
  }
}

/**
 * Clear or dismiss active reservation from active pointer
 */
export function clearActiveOfflineReservation(slug: string, bookingId?: string): void {
  if (typeof window === 'undefined') return;

  try {
    if (bookingId) {
      updateOfflineReservationStatus(slug, bookingId, 'COMPLETED');
    }
    localStorage.removeItem(`${ACTIVE_POINTER_PREFIX}${slug}`);
    localStorage.removeItem(`cycleflow_active_booking_${slug}`);
  } catch {
    // ignore
  }
}
