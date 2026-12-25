import { formatMoney } from './currency';

/**
 * Formula-safe CSV export helpers & shared numeric formatters.
 */

export function sanitizeCsvCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  const s = String(value);
  const first = s.charAt(0);
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return `'${s}`;
  }
  return s;
}

export function formatCsvField(value: unknown): string {
  const safe = sanitizeCsvCell(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>
): void {
  const lines = [
    headers.map(formatCsvField).join(','),
    ...rows.map((row) => row.map(formatCsvField).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', blobUrl);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(blobUrl);
}

/** Formats integer minor units as plain grouped digits without symbol prefix (e.g. "1,250"). */
export function formatMoneyNumber(amountMinorUnits?: number | null, currencyCode?: string | null): string {
  return formatMoney(amountMinorUnits, currencyCode, { showDecimals: false, includeSymbol: false });
}

/** Backwards-compatible alias for plain formatted money numbers. */
export function formatTakaNumber(amountMinorUnits?: number | null): string {
  return formatMoneyNumber(amountMinorUnits, 'BDT');
}
