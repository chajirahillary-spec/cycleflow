/**
 * Pure receipt number formatting helpers (no Firebase/Next.js runtime dependencies).
 */

export function getEatYearMonth(date: Date = new Date()): string {
  const eatMs = date.getTime() + 3 * 3600 * 1000;
  const eat = new Date(eatMs);
  const year = eat.getUTCFullYear();
  const month = String(eat.getUTCMonth() + 1).padStart(2, '0');
  return `${year}${month}`;
}

export function formatReceiptNumber(
  codePrefix: string,
  yearMonth: string,
  seq: number,
  receiptKind: 'RCP' | 'WLT' = 'RCP'
): string {
  const cleanPrefix =
    (codePrefix || 'CF')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'CF';
  const cleanYm = yearMonth.replace(/[^0-9]/g, '').slice(0, 6) || getEatYearMonth();
  const safeSeq = Math.max(1, Math.floor(seq));
  const cleanKind = receiptKind === 'WLT' ? 'WLT' : 'RCP';
  return `${cleanKind}-${cleanPrefix}-${cleanYm}-${String(safeSeq).padStart(6, '0')}`;
}

export function formatWalletReceiptNumber(
  codePrefix: string,
  yearMonth: string,
  seq: number
): string {
  return formatReceiptNumber(codePrefix, yearMonth, seq, 'WLT');
}

export function isWalletReceiptRef(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const cleaned = value.trim().toUpperCase().replace(/\s+/g, '');
  return /^WLT-[A-Z0-9]{1,8}-\d{6}-\d{4,}$/.test(cleaned) || cleaned.startsWith('WLT-');
}
