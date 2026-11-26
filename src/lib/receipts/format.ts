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
  seq: number
): string {
  const cleanPrefix =
    (codePrefix || 'CF')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'CF';
  const cleanYm = yearMonth.replace(/[^0-9]/g, '').slice(0, 6) || getEatYearMonth();
  const safeSeq = Math.max(1, Math.floor(seq));
  return `RCP-${cleanPrefix}-${cleanYm}-${String(safeSeq).padStart(6, '0')}`;
}
