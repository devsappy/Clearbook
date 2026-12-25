'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ActionAlerts, Order, User } from '@/types';
import { useCurrency, SUPPORTED_CURRENCIES } from '@/lib/currencyContext';
import { useAppTheme } from '@/lib/themeContext';
import {
  AlertTriangle,
  Bell,
  BotMessageSquare,
  Calendar,
  ChevronDown,
  Menu,
  Moon,
  Plus,
  RotateCw,
  Search,
  Sun,
} from 'lucide-react';

export type TimeRangeOption = 'month' | 'last30' | 'last7' | 'custom';

interface HeaderProps {
  user: User | null;
  currentTab?: string;
  timeRange: TimeRangeOption;
  onTimeRangeChange: (range: TimeRangeOption, customDates?: { from: string; to: string }) => void;
  exceptionsCount: number;
  onReviewExceptions: () => void;
  onOpenExpenseModal: () => void;
  onOpenPurchaseModal: () => void;
  onRefresh: () => void;
  onOpenMobileMenu?: () => void;
  onSearchSubmit?: (query: string) => void;
  onCurrencyChange?: (code: string) => Promise<void> | void;
  onOpenSettings?: () => void;
  onOpenTab?: (tab: string) => void;
  alerts?: ActionAlerts | null;
  todayDeliveries?: Order[];
  customFrom?: string;
  customTo?: string;
}

export function Header({
  user,
  currentTab = 'dashboard',
  timeRange,
  onTimeRangeChange,
  exceptionsCount,
  onReviewExceptions,
  onOpenExpenseModal,
  onOpenPurchaseModal,
  onRefresh,
  onOpenMobileMenu,
  onSearchSubmit,
  onCurrencyChange,
  onOpenSettings,
  onOpenTab,
  alerts,
  todayDeliveries = [],
  customFrom = '',
  customTo = '',
}: HeaderProps) {
  const { currency, symbol } = useCurrency();
  const { theme, toggleTheme } = useAppTheme();
  const canSwitchCurrency = !user?.role || ['owner', 'agency_owner', 'admin', 'super_admin'].includes(user.role);
  const [updatingCurrency, setUpdatingCurrency] = useState(false);
  const isSuperAdmin = user?.role === 'super_admin';

  const [searchValue, setSearchValue] = useState('');
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [dismissedTray, setDismissedTray] = useState(false);
  const [startDate, setStartDate] = useState(
    customFrom || new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState(customTo || new Date().toISOString().slice(0, 10));

  const trayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!trayOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (trayRef.current && !trayRef.current.contains(e.target as Node)) {
        setTrayOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrayOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [trayOpen]);

  if (isSuperAdmin && currentTab.startsWith('admin_')) {
    return null;
  }

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (startDate && endDate) {
      onTimeRangeChange('custom', { from: startDate, to: endDate });
      setShowCustomPicker(false);
    }
  };

  const initials = user?.name
    ? user.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((n) => n[0].toUpperCase())
        .join('')
    : 'U';

  const hasUnread = !dismissedTray && exceptionsCount > 0;

  return (
    <header className="no-print relative z-30 flex flex-wrap items-center gap-2 sm:gap-3 rounded-[22px] sm:rounded-[26px] bg-muted px-3 py-2.5 sm:px-4 sm:py-3 border border-border/60 shadow-[var(--fy-shadow)]">
      {/* Mobile Menu Trigger */}
      {onOpenMobileMenu && (
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="fy-focus lg:hidden grid h-10 w-10 flex-none place-items-center rounded-full bg-card border border-border text-foreground"
          title="Open Navigation Menu"
          aria-label="Open Navigation Menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      {/* Pill Search Bar */}
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (searchValue.trim() && onSearchSubmit) {
            onSearchSubmit(searchValue.trim());
          }
        }}
        className="relative min-w-[140px] flex-1 sm:max-w-[380px]"
      >
        <label htmlFor="nirvul-global-search" className="sr-only">
          Search orders, products, entries
        </label>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          id="nirvul-global-search"
          name="globalSearch"
          type="search"
          autoComplete="off"
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSearchValue('');
          }}
          placeholder="Search orders, parcels, SKU…"
          className="h-10 w-full rounded-full border border-border/70 bg-card pl-10 pr-4 text-[13.5px] text-foreground outline-none placeholder:text-[var(--fy-faint)] focus-visible:shadow-[0_0_0_3px_hsl(var(--muted)),0_0_0_5px_var(--fy-600)] [&::-webkit-search-cancel-button]:hidden"
        />
      </form>

      {/* Date Range Segmented Pill */}
      <div className="relative order-3 w-full md:order-none md:w-auto flex h-auto md:h-10 flex-wrap md:flex-nowrap items-center justify-between sm:justify-start gap-1 rounded-[20px] md:rounded-full bg-card p-1 border border-border/70">
        {([
          { id: 'month' as const, label: 'This Month' },
          { id: 'last30' as const, label: '30D' },
          { id: 'last7' as const, label: '7D' },
        ]).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              setShowCustomPicker(false);
              onTimeRangeChange(opt.id);
            }}
            className={`fy-focus h-8 px-3 rounded-full text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
              timeRange === opt.id
                ? 'fy-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'
            }`}
          >
            {opt.label}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setShowCustomPicker((v) => !v)}
          className={`fy-focus h-8 px-3 rounded-full text-[12.5px] font-semibold whitespace-nowrap transition-colors inline-flex items-center gap-1 ${
            timeRange === 'custom'
              ? 'fy-primary shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Custom</span>
          <ChevronDown className="w-3 h-3" aria-hidden="true" />
        </button>

        {showCustomPicker && (
          <div className="absolute left-0 md:left-auto md:right-0 top-full mt-2 z-50 w-[min(18rem,calc(100vw-2rem))] rounded-[20px] bg-card p-4 shadow-[var(--fy-pop)]">
            <form onSubmit={handleApplyCustom} className="flex flex-col gap-3">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <span className="text-xs font-bold text-foreground">Custom Date Range</span>
                <button
                  type="button"
                  onClick={() => setShowCustomPicker(false)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  &times;
                </button>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="w-full rounded-[10px] border border-border bg-muted px-3 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:border-[var(--fy-600)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                  className="w-full rounded-[10px] border border-border bg-muted px-3 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:border-[var(--fy-600)]"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCustomPicker(false)}
                  className="fy-ghost px-3 py-1.5 rounded-full text-xs font-semibold"
                >
                  Cancel
                </button>
                <button type="submit" className="fy-primary px-3.5 py-1.5 rounded-full text-xs font-semibold">
                  Apply Range
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Right Utilities Cluster */}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
        {/* Universal Currency Pill */}
        {canSwitchCurrency ? (
          <label className="fy-focus-in inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-3 h-10 text-xs font-semibold text-foreground shadow-sm">
            <span className="text-muted-foreground">{symbol.trim()}</span>
            <select
              aria-label="Store currency"
              name="storeCurrency"
              value={currency}
              disabled={updatingCurrency}
              onChange={async (e) => {
                const next = e.target.value;
                if (!onCurrencyChange) return;
                setUpdatingCurrency(true);
                try {
                  await onCurrencyChange(next);
                } finally {
                  setUpdatingCurrency(false);
                }
              }}
              className="bg-card font-semibold text-foreground focus:outline-none cursor-pointer pr-0.5"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-card text-foreground">
                  {c.code}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-3 h-10 text-xs font-semibold text-foreground">
            {currency}
          </span>
        )}

        {/* AI Assistant Quick Pill */}
        <button
          type="button"
          onClick={() => onOpenTab?.('ai_assistant')}
          title="Open AI Assistant"
          aria-label="Open AI Assistant"
          className={`fy-focus inline-flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 h-10 text-[12.5px] font-semibold transition-colors ${
            currentTab === 'ai_assistant'
              ? 'fy-primary shadow-sm'
              : 'bg-card border border-border/70 hover:bg-[var(--fy-soft)] text-foreground'
          }`}
        >
          <BotMessageSquare className={`w-3.5 h-3.5 ${currentTab === 'ai_assistant' ? 'text-white' : 'text-[var(--fy-mark)]'}`} aria-hidden="true" />
          <span className="hidden sm:inline">AI Assistant</span>
        </button>

        {/* Quick Entry Buttons on 2xl viewports (Hero exposes primary CTAs cleanly on laptop/tablet) */}
        <button
          type="button"
          onClick={onOpenExpenseModal}
          className="fy-focus hidden 2xl:inline-flex items-center gap-1.5 rounded-full bg-card border border-border/70 hover:bg-[var(--fy-soft)] px-3.5 h-10 text-[12.5px] font-semibold text-foreground transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--fy-mark)]" aria-hidden="true" />
          <span>Expense</span>
        </button>

        <button
          type="button"
          onClick={onOpenPurchaseModal}
          className="fy-focus hidden 2xl:inline-flex items-center gap-1.5 rounded-full bg-card border border-border/70 hover:bg-[var(--fy-soft)] px-3.5 h-10 text-[12.5px] font-semibold text-foreground transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--fy-mark)]" aria-hidden="true" />
          <span>Purchase</span>
        </button>

        {/* Exceptions Quick Pill if active */}
        {exceptionsCount > 0 && (
          <button
            type="button"
            onClick={onReviewExceptions}
            aria-label={`Review ${exceptionsCount} open accounting exceptions`}
            className="fy-focus hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[var(--fy-amber-bg)] px-3 h-10 text-[12.5px] font-semibold text-[var(--fy-amber)] transition hover:brightness-95 tabular-nums"
            title="Review accounting exceptions"
          >
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{exceptionsCount}</span>
          </button>
        )}

        {/* Refresh */}
        <button
          type="button"
          onClick={onRefresh}
          title="Refresh Ledger"
          aria-label="Refresh Ledger"
          className="fy-focus grid h-10 w-10 place-items-center rounded-full bg-card border border-border/70 text-foreground hover:bg-[var(--fy-soft)] transition-colors"
        >
          <RotateCw className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          className="fy-focus grid h-10 w-10 place-items-center rounded-full bg-card border border-border/70 text-foreground hover:bg-[var(--fy-soft)] transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
        </button>

        {/* Notifications Bell + Tray */}
        <div className="relative" ref={trayRef}>
          <button
            type="button"
            onClick={() => setTrayOpen((o) => !o)}
            aria-expanded={trayOpen}
            aria-label={exceptionsCount > 0 ? `Notifications, ${exceptionsCount} open alerts` : 'Notifications'}
            className="fy-focus relative grid h-10 w-10 place-items-center rounded-full bg-card border border-border/70 text-foreground hover:bg-[var(--fy-soft)] transition-colors"
          >
            <Bell className="w-4 h-4" aria-hidden="true" />
            {hasUnread && (
              <span
                aria-hidden="true"
                className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[var(--fy-rose)] shadow-[0_0_0_2px_hsl(var(--card))]"
              />
            )}
          </button>

          {trayOpen && (
            <div
              role="dialog"
              aria-label="Workspace notifications"
              className="absolute right-0 top-[calc(100%+10px)] z-50 w-[min(340px,calc(100vw-24px))] rounded-[20px] bg-card p-3 shadow-[var(--fy-pop)]"
            >
              <div className="flex items-center justify-between px-2 py-1.5 border-b border-border/70">
                <span className="text-[15px] font-semibold tracking-tight text-foreground">Notifications</span>
                {exceptionsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setDismissedTray(true)}
                    className="text-[12px] font-semibold text-[var(--fy-text)] hover:underline"
                  >
                    Mark read
                  </button>
                )}
              </div>

              <div className="mt-2 flex flex-col gap-1">
                {alerts && alerts.stuck_parcels > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrayOpen(false);
                      onReviewExceptions();
                    }}
                    className="flex items-start gap-2.5 rounded-[12px] p-2.5 text-left hover:bg-muted transition"
                  >
                    <span className="mt-1 h-2 w-2 rounded-full bg-[var(--fy-amber)] shrink-0" />
                    <div className="min-w-0 flex-1 text-[13px]">
                      <p className="font-semibold text-foreground">{alerts.stuck_parcels} stuck parcels</p>
                      <p className="text-muted-foreground text-[12px]">Review transit delays &amp; follow up</p>
                    </div>
                  </button>
                )}

                {alerts && alerts.missing_costs > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrayOpen(false);
                      onOpenTab?.('products');
                    }}
                    className="flex items-start gap-2.5 rounded-[12px] p-2.5 text-left hover:bg-muted transition"
                  >
                    <span className="mt-1 h-2 w-2 rounded-full bg-[var(--fy-rose)] shrink-0" />
                    <div className="min-w-0 flex-1 text-[13px]">
                      <p className="font-semibold text-foreground">{alerts.missing_costs} SKUs missing cost</p>
                      <p className="text-muted-foreground text-[12px]">Set COGS to keep gross margin exact</p>
                    </div>
                  </button>
                )}

                {alerts && alerts.courier_settlements_pending > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrayOpen(false);
                      onOpenTab?.('settlements');
                    }}
                    className="flex items-start gap-2.5 rounded-[12px] p-2.5 text-left hover:bg-muted transition"
                  >
                    <span className="mt-1 h-2 w-2 rounded-full bg-[var(--fy-600)] shrink-0" />
                    <div className="min-w-0 flex-1 text-[13px]">
                      <p className="font-semibold text-foreground">
                        {alerts.courier_settlements_pending} pending courier payouts
                      </p>
                      <p className="text-muted-foreground text-[12px]">Reconcile COD remittance statements</p>
                    </div>
                  </button>
                )}

                {todayDeliveries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrayOpen(false);
                      onOpenTab?.('orders');
                    }}
                    className="flex items-start gap-2.5 rounded-[12px] p-2.5 text-left hover:bg-muted transition"
                  >
                    <span className="mt-1 h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                    <div className="min-w-0 flex-1 text-[13px]">
                      <p className="font-semibold text-foreground">
                        {todayDeliveries.length} recent order updates
                      </p>
                      <p className="text-muted-foreground text-[12px]">Open Orders Kanban board</p>
                    </div>
                  </button>
                )}

                {exceptionsCount === 0 && todayDeliveries.length === 0 && (
                  <p className="px-3 py-4 text-center text-[13px] text-muted-foreground">
                    Everything in your books looks balanced.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Profile Pill */}
        <button
          type="button"
          onClick={() => onOpenSettings?.()}
          aria-label={`Account settings for ${user?.name || 'User'}`}
          className="fy-focus hidden sm:flex items-center gap-2.5 rounded-full py-0.5 pl-0.5 pr-2 text-left hover:bg-card/80 transition"
        >
          <span
            className="grid h-10 w-10 place-items-center rounded-full text-[12px] font-bold text-[#131a15]"
            style={{ background: '#f4c9b4' }}
          >
            {initials}
          </span>
          <span className="hidden xl:grid">
            <span className="max-w-[140px] truncate text-[13.5px] font-semibold leading-tight text-foreground">
              {user?.name || 'Merchant'}
            </span>
            <span className="max-w-[140px] truncate text-[11.5px] text-muted-foreground">
              {user?.email || user?.whatsapp || 'Settings'}
            </span>
          </span>
        </button>
      </div>
    </header>
  );
}
