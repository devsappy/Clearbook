export interface CurrencyMeta {
  code: string;
  symbol: string;
  name: string;
  decimals: number;
  grouping: 'western' | 'south_asian';
}

export const DEFAULT_CURRENCY = 'USD';

export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2, grouping: 'western' },
  { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2, grouping: 'western' },
  { code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2, grouping: 'western' },
  { code: 'BDT', symbol: '৳', name: 'Bangladeshi Taka', decimals: 2, grouping: 'south_asian' },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', decimals: 2, grouping: 'south_asian' },
  { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', decimals: 2, grouping: 'western' },
  { code: 'SAR', symbol: 'SAR ', name: 'Saudi Riyal', decimals: 2, grouping: 'western' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', decimals: 2, grouping: 'western' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', decimals: 2, grouping: 'western' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', decimals: 2, grouping: 'western' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen', decimals: 0, grouping: 'western' },
];

const CURRENCY_MAP: Record<string, CurrencyMeta> = Object.fromEntries(
  SUPPORTED_CURRENCIES.map((c) => [c.code, c])
);

let _activeCurrency = DEFAULT_CURRENCY;
const _listeners = new Set<(code: string) => void>();

export function normalizeCurrency(code?: string | null): string {
  if (!code) return DEFAULT_CURRENCY;
  const upper = String(code).trim().toUpperCase();
  return CURRENCY_MAP[upper] ? upper : DEFAULT_CURRENCY;
}

export function getCurrencyMeta(code?: string | null): CurrencyMeta {
  return CURRENCY_MAP[normalizeCurrency(code || _activeCurrency)] || CURRENCY_MAP[DEFAULT_CURRENCY];
}

export function getCurrencySymbol(code?: string | null): string {
  return getCurrencyMeta(code).symbol;
}

export function getActiveCurrency(): string {
  return _activeCurrency;
}

export function setActiveCurrency(code?: string | null): string {
  const next = normalizeCurrency(code);
  if (next === _activeCurrency) return next;
  _activeCurrency = next;
  _listeners.forEach((fn) => fn(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nirvul:currency-changed', { detail: { currency: next } }));
  }
  return next;
}

export function subscribeCurrency(listener: (code: string) => void): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}

function formatSouthAsianInt(intStr: string): string {
  if (intStr.length <= 3) return intStr;
  const last3 = intStr.slice(-3);
  const rest = intStr.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

/** Format integer minor units (e.g. cents / poisha = 1/100 major unit) using active or specified store currency. */
export function formatMoney(
  minorUnits: number | undefined | null,
  currencyCode?: string | null,
  options?: { showDecimals?: boolean; includeSymbol?: boolean }
): string {
  const meta = getCurrencyMeta(currencyCode);
  const includeSymbol = options?.includeSymbol !== false;
  const showDecimals = options?.showDecimals !== false;
  const sym = includeSymbol ? meta.symbol : '';

  if (minorUnits === undefined || minorUnits === null || Number.isNaN(minorUnits)) {
    return `${sym}0`;
  }

  const isNegative = minorUnits < 0;
  const absMajor = Math.abs(minorUnits) / 100;
  const parts = absMajor.toFixed(2).split('.');
  const intPart = parts[0];
  const decPart = parts[1];

  const grouped =
    meta.grouping === 'south_asian'
      ? formatSouthAsianInt(intPart)
      : Number(intPart).toLocaleString('en-US');

  const formatted =
    showDecimals && meta.decimals > 0 && decPart !== '00'
      ? `${grouped}.${decPart}`
      : grouped;

  return isNegative ? `-${sym}${formatted}` : `${sym}${formatted}`;
}

/** Format major currency units (e.g. 125.50 USD) using the active or specified store currency. */
export function formatMajorMoney(
  majorAmount: number | undefined | null,
  currencyCode?: string | null,
  options?: { showDecimals?: boolean; includeSymbol?: boolean }
): string {
  if (majorAmount === undefined || majorAmount === null || Number.isNaN(majorAmount)) {
    return formatMoney(0, currencyCode, options);
  }
  return formatMoney(Math.round(majorAmount * 100), currencyCode, options);
}
