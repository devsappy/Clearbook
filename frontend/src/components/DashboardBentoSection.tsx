'use client';

import React from 'react';
import { AnalyticsBento } from '@/components/ui/analytics-bento';
import { DashboardData } from '@/types';
import { useCurrency, formatMajorMoney } from '@/lib/currencyContext';

interface DashboardBentoSectionProps {
  dashboard: DashboardData;
}

export function DashboardBentoSection({ dashboard }: DashboardBentoSectionProps) {
  const { currency, symbol } = useCurrency();
  const activeCurrency = dashboard.currency || currency;
  const activeSymbol = dashboard.currency_symbol || symbol;
  const bento = dashboard.analytics_bento;

  const fallbackRevenue = Math.round((dashboard.kpis?.delivered_sales ?? 0) / 100);
  const deliveredOrders = dashboard.kpis?.delivered_orders ?? 0;
  const avgOrder = bento?.revenue?.avg_order ?? (deliveredOrders > 0 ? Math.round(fallbackRevenue / deliveredOrders) : 0);

  const revenueData = bento?.revenue
    ? {
        label: bento.revenue.label,
        value: bento.revenue.value,
        delta: bento.revenue.delta,
        note: (
          <>
            Avg. order <span className="font-medium text-foreground">{formatMajorMoney(avgOrder, activeCurrency, { showDecimals: false })}</span>
          </>
        ),
        caption: bento.revenue.caption || dashboard.range?.label || 'Last 30 days',
        series: bento.revenue.series,
      }
    : {
        label: 'Revenue',
        value: fallbackRevenue,
        delta: '0.0%',
        note: (
          <>
            Avg. order <span className="font-medium text-foreground">{formatMajorMoney(avgOrder, activeCurrency, { showDecimals: false })}</span>
          </>
        ),
        caption: dashboard.range?.label || 'Last 30 days',
        series: [
          { label: dashboard.range?.from || 'Start', value: 0 },
          { label: dashboard.range?.to || 'Current', value: fallbackRevenue },
        ],
      };

  const zeroWave = Array.from({ length: 25 }, () => 0);
  const sessionsData = bento?.sessions
    ? {
        label: bento.sessions.label,
        value: bento.sessions.value,
        delta: bento.sessions.delta,
        note: bento.sessions.note,
        desktop: bento.sessions.desktop,
        mobile: bento.sessions.mobile,
        labels: bento.sessions.labels,
      }
    : {
        label: 'Order activity',
        value: dashboard.kpis?.orders_placed ?? 0,
        delta: '0.0%',
        note: 'By hour, last 3 weeks',
        desktop: [zeroWave],
        mobile: [zeroWave],
        labels: {
          desktop: 'Online / Web',
          mobile: 'POS & Chat',
          prior: 'Prior weeks',
          current: 'this week',
        },
      };

  const rawCategories = bento?.categories || {
    title: 'Sales by category',
    groups: [
      { id: 'online', name: 'Online Store', color: '#7CFF5B', ink: 'dark' as const },
      { id: 'pos', name: 'POS Retail', color: '#8B3DFF', ink: 'light' as const },
      { id: 'courier', name: 'Courier COD', color: '#FFB800', ink: 'dark' as const },
      { id: 'chat', name: 'WhatsApp', color: '#FF5A1F', ink: 'dark' as const },
      { id: 'direct', name: 'Direct', color: '#94A3B8', ink: 'dark' as const },
    ],
    periods: [
      { label: 'Weekly', total: fallbackRevenue, delta: '0.0%', compare: 'Last 7 days' },
      { label: 'Monthly', total: fallbackRevenue, delta: '0.0%', compare: 'Last 30 days' },
      { label: 'Yearly', total: fallbackRevenue, delta: '0.0%', compare: 'Last 365 days' },
    ],
    items: [],
    table: undefined,
  };
  const categoriesData = {
    ...rawCategories,
    table: rawCategories.table ?? undefined,
  };

  const currentYear = String(new Date().getFullYear());
  const seasonalityData = bento?.seasonality || {
    title: 'Seasonality',
    axis: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    years: [
      {
        label: currentYear,
        values: Array.from({ length: 12 }, () => 0),
        stats: [
          { label: 'Monthly avg', value: 0, delta: '0.0%', note: '0 orders' },
          { label: 'Year total', value: 0, delta: '0.0%', note: '0 delivered' },
        ],
        rows: [],
      },
    ],
  };

  return (
    <AnalyticsBento
      currency={activeSymbol}
      revenue={revenueData}
      sessions={sessionsData}
      categories={categoriesData}
      seasonality={seasonalityData}
      fontFamily="var(--font-geist-sans), ui-sans-serif, system-ui, -apple-system, sans-serif"
      monoFamily="var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace"
      credit={false}
    />
  );
}
