'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  CurrencyMeta,
  getActiveCurrency,
  getCurrencyMeta,
  getCurrencySymbol,
  normalizeCurrency,
  setActiveCurrency,
  subscribeCurrency,
  formatMoney,
  formatMajorMoney,
} from './currency';

export {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  getActiveCurrency,
  getCurrencyMeta,
  getCurrencySymbol,
  normalizeCurrency,
  setActiveCurrency,
  subscribeCurrency,
  formatMoney,
  formatMajorMoney,
};
export type { CurrencyMeta };

interface CurrencyContextValue {
  currency: string;
  symbol: string;
  meta: CurrencyMeta;
  setCurrency: (code: string) => void;
  formatMoney: (minorUnits: number | undefined | null, options?: { showDecimals?: boolean; includeSymbol?: boolean }) => string;
  formatMajor: (majorAmount: number | undefined | null, options?: { showDecimals?: boolean; includeSymbol?: boolean }) => string;
}

const CurrencyContext = createContext<CurrencyContextValue>({
  currency: DEFAULT_CURRENCY,
  symbol: '$',
  meta: getCurrencyMeta(DEFAULT_CURRENCY),
  setCurrency: () => {},
  formatMoney: (m, opts) => formatMoney(m, DEFAULT_CURRENCY, opts),
  formatMajor: (m, opts) => formatMajorMoney(m, DEFAULT_CURRENCY, opts),
});

export function CurrencyProvider({
  initialCurrency = DEFAULT_CURRENCY,
  children,
}: {
  initialCurrency?: string;
  children: React.ReactNode;
}) {
  const [currency, setCurrencyState] = useState<string>(() => normalizeCurrency(initialCurrency || getActiveCurrency()));

  useEffect(() => {
    setActiveCurrency(currency);
  }, [currency]);

  useEffect(() => {
    return subscribeCurrency((next) => {
      setCurrencyState(next);
    });
  }, []);

  const setCurrency = useCallback((code: string) => {
    const normalized = setActiveCurrency(code);
    setCurrencyState(normalized);
  }, []);

  const meta = getCurrencyMeta(currency);

  const value: CurrencyContextValue = {
    currency,
    symbol: meta.symbol,
    meta,
    setCurrency,
    formatMoney: (minorUnits, opts) => formatMoney(minorUnits, currency, opts),
    formatMajor: (majorAmount, opts) => formatMajorMoney(majorAmount, currency, opts),
  };

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): CurrencyContextValue {
  return useContext(CurrencyContext);
}
