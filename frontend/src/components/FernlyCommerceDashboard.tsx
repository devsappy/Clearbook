'use client';

import React, { useEffect, useId, useRef, useState, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type Variants,
} from 'motion/react';
import {
  ArrowUpRight,
  ChevronUp,
  Plus,
  RotateCw,
  Truck,
  Wallet,
} from 'lucide-react';
import type { DashboardData, Order, ProductPerformanceSummaryItem, User } from '@/types';
import { useCurrency } from '@/lib/currencyContext';

const E_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const E_P4: [number, number, number, number] = [0.16, 1, 0.3, 1];
const E_INOUT: [number, number, number, number] = [0.65, 0, 0.35, 1];

const cardV: Variants = {
  hidden: { opacity: 0, y: 24, scale: 0.988 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.65, ease: E_OUT } },
};

const PICO_CLASSES = ['api', 'flow', 'dash', 'speed', 'qa'] as const;
const AVATAR_TINTS = ['#f4c9b4', '#f6c6c2', '#cdeccf', '#cfd6f7', '#f5dfb5', '#e5d3f5'];

function initials(name?: string | null): string {
  const clean = (name || 'Customer').trim();
  if (!clean) return 'CU';
  return clean
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function RiseTitle({ text }: { text: string }) {
  const words = text.split(' ');
  let n = 0;
  return (
    <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-[34px] xl:text-[38px] text-foreground">
      {words.map((w, wi) => (
        <span key={wi}>
          {wi > 0 ? ' ' : null}
          <span aria-hidden="true" className="-mb-[0.08em] inline-block overflow-hidden pb-[0.08em] align-top">
            {[...w].map((ch, ci) => {
              const i = n++;
              return (
                <motion.span
                  key={ci}
                  className="inline-block"
                  initial={{ y: '110%' }}
                  animate={{ y: 0 }}
                  transition={{ duration: 0.72, ease: E_P4, delay: 0.06 + i * 0.018 }}
                >
                  {ch}
                </motion.span>
              );
            })}
          </span>
        </span>
      ))}
    </h1>
  );
}

function Magnetic({
  children,
  className = '',
  onClick,
  label,
}: {
  children: ReactNode;
  className?: string;
  onClick: () => void;
  label?: string;
}) {
  const reduce = useReducedMotion();
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const x = useSpring(mx, { stiffness: 260, damping: 26, mass: 0.6 });
  const y = useSpring(my, { stiffness: 260, damping: 26, mass: 0.6 });
  return (
    <motion.button
      type="button"
      aria-label={label}
      onClick={onClick}
      style={{ x, y }}
      onPointerMove={(e: ReactPointerEvent<HTMLButtonElement>) => {
        if (reduce || e.pointerType !== 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        mx.set((e.clientX - r.left - r.width / 2) * 0.25);
        my.set((e.clientY - r.top - r.height / 2) * 0.3);
      }}
      onPointerLeave={() => {
        mx.set(0);
        my.set(0);
      }}
      className={`fy-focus inline-flex h-10 sm:h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] px-4 sm:px-5 text-[14px] font-medium transition-[background-color,box-shadow,color] duration-200 ${className}`}
    >
      {children}
    </motion.button>
  );
}

function useCountUp(to: number, duration = 1.1) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(0);
  const ref = useRef(0);
  useEffect(() => {
    if (reduce) {
      ref.current = to;
      setN(to);
      return;
    }
    const ctrl = animate(ref.current, to, {
      duration,
      ease: E_OUT,
      onUpdate: (v) => {
        ref.current = v;
        setN(Math.round(v));
      },
    });
    return () => ctrl.stop();
  }, [to, duration, reduce]);
  return n;
}

function Card({
  children,
  className = '',
  area,
  label,
}: {
  children: ReactNode;
  className?: string;
  area?: string;
  label?: string;
}) {
  return (
    <motion.section
      variants={cardV}
      initial="hidden"
      animate="show"
      aria-label={label}
      style={area ? { gridArea: area } : undefined}
      className={`relative min-w-0 rounded-[16px] bg-card p-5 sm:p-6 shadow-[var(--fy-shadow)] border border-border/70 flex flex-col ${className}`}
    >
      {children}
    </motion.section>
  );
}

function StatCard({
  title,
  rawValue,
  displayText,
  note,
  badge,
  hero,
  area,
  onOpen,
}: {
  title: string;
  rawValue?: number;
  displayText?: string;
  note: string;
  badge?: string;
  hero?: boolean;
  area: string;
  onOpen: () => void;
}) {
  const [arrow, setArrow] = useState(false);
  const count = useCountUp(rawValue ?? 0);
  const rendered = displayText ?? count.toLocaleString('en-US');

  return (
    <Card area={area} label={title} className={`${hero ? 'fy-hero border-0' : ''} h-full justify-between transition-transform duration-300 hover:-translate-y-0.5`}>
      <div className="flex items-start justify-between gap-2">
        <h2
          className={`text-[15.5px] sm:text-[17px] font-medium leading-[1.3] tracking-[-0.02em] ${
            hero ? 'text-white/95' : 'text-foreground'
          }`}
        >
          {title}
        </h2>
        <button
          type="button"
          onClick={onOpen}
          onMouseEnter={() => setArrow(true)}
          onMouseLeave={() => setArrow(false)}
          aria-label={`Open ${title}`}
          className={`fy-focus grid h-9 w-9 sm:h-10 sm:w-10 flex-none place-items-center rounded-full border transition-colors ${
            hero
              ? 'fy-on-dark-pill'
              : 'border-border bg-card text-foreground hover:bg-muted'
          }`}
        >
          <motion.span animate={{ rotate: arrow ? 45 : 0 }} transition={{ type: 'spring', stiffness: 420, damping: 24 }}>
            <ArrowUpRight className="h-[17px] w-[17px]" strokeWidth={1.85} aria-hidden="true" />
          </motion.span>
        </button>
      </div>

      <p className="mt-3 text-[28px] sm:text-[34px] xl:text-[38px] font-semibold leading-none tracking-[-0.03em] tabular-nums truncate">
        {rendered}
      </p>

      <div className={`mt-4 min-h-[24px] flex items-center gap-2 text-[12.5px] sm:text-[13px] ${hero ? 'text-white/80' : 'text-[var(--fy-text)]'}`}>
        {badge && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-semibold leading-none tabular-nums ${
              hero
                ? 'border-white/35 bg-white/10 text-white'
                : 'border-[color-mix(in_srgb,var(--fy-600)_45%,transparent)] bg-[var(--fy-soft)] text-[var(--fy-text)]'
            }`}
          >
            <ChevronUp className="w-3 h-3 shrink-0" strokeWidth={2.4} aria-hidden="true" />
            <span>{badge}</span>
          </span>
        )}
        <span className="truncate">{note}</span>
      </div>
    </Card>
  );
}

interface RevenueBarItem {
  label: string;
  shortLabel: string;
  value: number;
  kind: 'plan' | 'light' | 'mid' | 'dark';
}

function RevenueBarsCard({
  series,
  delta,
  rangeLabel,
  formatMajor,
}: {
  series: Array<{ label: string; value: number }>;
  delta?: string;
  rangeLabel: string;
  formatMajor: (n: number) => string;
}) {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  const normalized: RevenueBarItem[] = (() => {
    const src = series.length >= 2 ? series.slice(-7) : [];
    if (src.length === 0) {
      return [
        { label: 'Mon', shortLabel: 'M', value: 0, kind: 'plan' },
        { label: 'Tue', shortLabel: 'T', value: 0, kind: 'light' },
        { label: 'Wed', shortLabel: 'W', value: 0, kind: 'mid' },
        { label: 'Thu', shortLabel: 'T', value: 0, kind: 'dark' },
        { label: 'Fri', shortLabel: 'F', value: 0, kind: 'mid' },
        { label: 'Sat', shortLabel: 'S', value: 0, kind: 'plan' },
        { label: 'Sun', shortLabel: 'S', value: 0, kind: 'plan' },
      ];
    }
    const maxV = Math.max(...src.map((s) => s.value), 1);
    return src.map((pt) => {
      const ratio = pt.value / maxV;
      const kind: RevenueBarItem['kind'] =
        pt.value <= 0 ? 'plan' : ratio >= 0.85 ? 'dark' : ratio >= 0.55 ? 'mid' : 'light';
      return {
        label: pt.label,
        shortLabel: pt.label.length <= 6 ? pt.label : pt.label.slice(0, 6),
        value: pt.value,
        kind,
      };
    });
  })();

  const maxBarValue = Math.max(...normalized.map((b) => b.value), 1);

  const barBg = (kind: RevenueBarItem['kind']) => {
    if (kind === 'plan') return undefined;
    if (kind === 'light') return 'linear-gradient(180deg, hsl(var(--chart-4)), hsl(var(--chart-3)))';
    if (kind === 'mid') return 'linear-gradient(180deg, hsl(var(--chart-3)), hsl(var(--chart-1)))';
    return 'linear-gradient(180deg, hsl(var(--chart-2)), hsl(var(--chart-1)))';
  };

  const showTip = (el: HTMLElement | null, item: RevenueBarItem) => {
    if (!el || !hostRef.current) return;
    const hr = hostRef.current.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setTip({
      x: r.left - hr.left + r.width / 2,
      y: r.top - hr.top - 10,
      text: `${item.label}: ${formatMajor(item.value)}`,
    });
  };

  return (
    <Card area="an" label="Revenue Analytics" className="h-full justify-between">
      <div className="flex items-start justify-between gap-2 min-h-[42px]">
        <div>
          <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Revenue Analytics</h2>
          <p className="text-[12px] text-muted-foreground mt-0.5 tabular-nums">{rangeLabel}</p>
        </div>
        {delta && (
          <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--fy-text)] tabular-nums shrink-0">
            {delta}
          </span>
        )}
      </div>

      <div ref={hostRef} onPointerLeave={() => setTip(null)} className="relative mt-auto pt-4">
        <div
          className="grid items-end gap-2 sm:gap-3 border-b border-border/60 pb-2.5"
          style={{ gridTemplateColumns: `repeat(${normalized.length}, minmax(0, 1fr))` }}
        >
          {normalized.map((b, i) => {
            const pct = b.value > 0 ? Math.max(20, Math.round((b.value / maxBarValue) * 100)) : 24;
            return (
              <div key={`${b.label}-${i}`} className="flex flex-col items-center gap-2">
                <div className="flex h-[132px] w-full items-end justify-center">
                  <motion.button
                    type="button"
                    aria-label={`${b.label}: ${formatMajor(b.value)}`}
                    onPointerEnter={(e: ReactPointerEvent<HTMLButtonElement>) => showTip(e.currentTarget, b)}
                    onFocus={(e: ReactFocusEvent<HTMLButtonElement>) => showTip(e.currentTarget, b)}
                    onBlur={() => setTip(null)}
                    initial={{ scaleY: 0, opacity: 0.4 }}
                    animate={{ scaleY: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 200, damping: 24, delay: 0.1 + i * 0.05 }}
                    className={`fy-focus w-full max-w-[44px] origin-bottom rounded-[14px] transition-[filter] duration-150 hover:brightness-[1.06] ${
                      b.kind === 'plan' ? 'fy-hatch' : ''
                    }`}
                    style={{
                      height: `${pct}%`,
                      background: barBg(b.kind),
                    }}
                  />
                </div>
                <span className="text-[11.5px] font-semibold text-[var(--fy-faint)] truncate max-w-full tabular-nums">
                  {b.shortLabel}
                </span>
              </div>
            );
          })}
        </div>

        <AnimatePresence>
          {tip && (
            <motion.div
              initial={{ opacity: 0, scale: 0.86 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.16, ease: E_OUT }}
              style={{ transform: `translate(${tip.x}px, ${tip.y}px) translate(-50%, -100%)` }}
              className="fy-stem pointer-events-none absolute left-0 top-0 z-10 whitespace-nowrap rounded-[8px] bg-card px-2.5 py-1 text-[11.5px] font-semibold text-foreground tabular-nums shadow-[0_0_0_1px_hsl(var(--border)),0_8px_20px_-8px_rgb(19_26_21/0.35)]"
            >
              {tip.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Card>
  );
}

function DeliveryGauge({ deliveredPct, transitPct }: { deliveredPct: number; transitPct: number }) {
  const pid = useId().replace(/:/g, '');
  const safeDel = Math.max(0, Math.min(100, Math.round(deliveredPct)));
  const safeTransit = Math.max(0, Math.min(100 - safeDel, Math.round(transitPct)));
  const pendingRem = Math.max(0, 100 - safeDel - safeTransit);

  const n = useCountUp(safeDel, 1.2);
  const segs = [
    { k: 'done', len: safeDel, off: 0, stroke: 'hsl(var(--chart-1))' },
    { k: 'transit', len: safeTransit, off: -safeDel, stroke: 'hsl(var(--chart-2))' },
    { k: 'rest', len: pendingRem, off: -(safeDel + safeTransit), stroke: `url(#${pid})` },
  ].filter((s) => s.len > 0);

  const D = 'M32 120a98 98 0 0 1 196 0';

  return (
    <div className="relative mx-auto mt-4 grid w-full max-w-[272px] flex-1 place-items-end">
      <svg viewBox="0 0 260 142" className="h-auto w-full overflow-visible" aria-hidden="true">
        <defs>
          <pattern id={pid} patternUnits="userSpaceOnUse" width="8" height="8">
            <rect width="8" height="8" style={{ fill: 'hsl(var(--card))' }} />
            <path d="M-2 2l4-4M0 8l8-8M6 10l4-4" style={{ stroke: 'var(--fy-hatch)', strokeWidth: 2 }} />
          </pattern>
        </defs>
        <path d={D} pathLength={100} fill="none" strokeWidth={34} strokeLinecap="round" style={{ stroke: 'hsl(var(--muted))' }} />
        {[...segs].reverse().map((s, i) => (
          <motion.path
            key={s.k}
            d={D}
            pathLength={100}
            fill="none"
            strokeWidth={34}
            strokeLinecap="round"
            style={{ stroke: s.stroke }}
            initial={{ strokeDasharray: '0 100', strokeDashoffset: 0, opacity: 0 }}
            animate={{ strokeDasharray: `${s.len} 100`, strokeDashoffset: s.off, opacity: 1 }}
            transition={{
              strokeDasharray: { duration: 1.0, ease: E_INOUT, delay: 0.25 + i * 0.1 },
              opacity: { duration: 0.3, delay: 0.25 },
            }}
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center">
        <p className="text-[38px] sm:text-[44px] font-bold leading-none tracking-[-0.04em] text-foreground tabular-nums">
          {n}%
        </p>
        <p className="mt-1 text-[12.5px] font-medium text-[var(--fy-faint)]">Delivery Rate</p>
      </div>
    </div>
  );
}

export interface FernlyCommerceDashboardProps {
  dashboard: DashboardData;
  user: User | null;
  merchant?: { id: number; name: string; slug?: string } | null;
  fallbackOrders?: Order[];
  onOpenTab: (tab: string) => void;
  onOpenExpenseModal: () => void;
  onOpenPurchaseModal: () => void;
  onRefresh: () => void;
}

export function FernlyCommerceDashboard({
  dashboard,
  user,
  merchant,
  fallbackOrders = [],
  onOpenTab,
  onOpenExpenseModal,
  onOpenPurchaseModal,
  onRefresh,
}: FernlyCommerceDashboardProps) {
  const { formatMoney, formatMajor } = useCurrency();
  const kpis = dashboard.kpis;
  const alerts = dashboard.alerts;
  const cash = dashboard.cash;
  const products = (dashboard.product_performance || []).slice(0, 5);
  const deliveries = (
    dashboard.today_deliveries && dashboard.today_deliveries.length > 0
      ? dashboard.today_deliveries
      : fallbackOrders
  ).slice(0, 5);

  const deliveryPctRaw = kpis.delivery_rate <= 1 ? kpis.delivery_rate * 100 : kpis.delivery_rate;
  const deliveryPct = Math.max(0, Math.min(100, Math.round(deliveryPctRaw || 0)));
  const transitPct =
    kpis.orders_placed > 0 ? Math.round((kpis.orders_in_transit / kpis.orders_placed) * 100) : 0;

  const revenueSeries =
    dashboard.analytics_bento?.revenue?.series || [];

  const totalAlertsCount =
    (alerts?.stuck_parcels || 0) +
    (alerts?.short_settlements || 0) +
    (alerts?.missing_costs || 0) +
    (alerts?.courier_settlements_pending || 0);

  const deliveryBadge = (status: Order['status']) => {
    switch (status) {
      case 'delivered':
        return 'bg-[var(--fy-soft)] text-[var(--fy-text)]';
      case 'in_transit':
        return 'bg-[var(--fy-amber-bg)] text-[var(--fy-amber)]';
      case 'returned':
      case 'cancelled':
        return 'bg-[var(--fy-rose-bg)] text-[var(--fy-rose)]';
      default:
        return 'bg-muted text-muted-foreground';
    }
  };

  const deliveryStatusLabel = (status: Order['status']) => {
    switch (status) {
      case 'delivered':
        return 'Delivered';
      case 'in_transit':
        return 'In Transit';
      case 'returned':
        return 'Returned';
      case 'cancelled':
        return 'Cancelled';
      default:
        return 'Placed';
    }
  };

  const firstName = user?.name ? user.name.split(' ')[0] : merchant?.name || 'Merchant';

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col gap-5">
        {/* Top Hero Heading + Primary Magnetic Pills */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <RiseTitle text={`Welcome back, ${firstName}`} />
            <p className="mt-1.5 text-[14px] sm:text-[15px] text-[var(--fy-faint)]">
              {dashboard.range?.label || 'Current period'} · live double-entry ledger, courier cashflow, and net profitability.
            </p>
          </div>
          <div className="flex w-full sm:w-auto flex-wrap gap-2.5">
            <Magnetic onClick={onOpenExpenseModal} className="fy-primary flex-1 sm:flex-none">
              <Plus className="h-[17px] w-[17px]" strokeWidth={2.2} />
              <span>Add Expense</span>
            </Magnetic>
            <Magnetic onClick={onOpenPurchaseModal} className="fy-ghost flex-1 sm:flex-none">
              <Plus className="h-[17px] w-[17px]" strokeWidth={2} />
              <span>Add Purchase</span>
            </Magnetic>
          </div>
        </div>

        {/* Main Fernly 12-Col Bento Grid */}
        <div className="fy-grid">
          <StatCard
            area="s1"
            hero
            title="Delivered Sales"
            displayText={formatMoney(kpis.delivered_sales)}
            badge={`${deliveryPct}%`}
            note={`${kpis.delivered_orders ?? 0} orders delivered`}
            onOpen={() => onOpenTab('orders')}
          />

          <StatCard
            area="s2"
            title="Gross Profit"
            displayText={formatMoney(kpis.gross_profit ?? 0)}
            badge={kpis.gross_margin_pct !== null && kpis.gross_margin_pct !== undefined ? `${kpis.gross_margin_pct}%` : undefined}
            note="Gross margin after COGS"
            onOpen={() => onOpenTab('reports')}
          />

          <StatCard
            area="s3"
            title="Net Profit"
            displayText={formatMoney(kpis.net_profit ?? 0)}
            badge={kpis.net_margin_pct !== null && kpis.net_margin_pct !== undefined ? `${kpis.net_margin_pct}%` : undefined}
            note="Confirmed bottom line"
            onOpen={() => onOpenTab('reports')}
          />

          <StatCard
            area="s4"
            title="Orders Placed"
            rawValue={kpis.orders_placed}
            note={`${kpis.orders_in_transit} in transit · ${formatMoney(kpis.held_at_couriers)} at courier`}
            onOpen={() => onOpenTab('orders')}
          />

          {/* Analytics Bar Chart */}
          <RevenueBarsCard
            series={revenueSeries}
            delta={dashboard.analytics_bento?.revenue?.delta}
            rangeLabel={dashboard.range?.label || 'Revenue trend'}
            formatMajor={(val) => formatMajor(val)}
          />

          {/* Reminders & Settlements Attention Card */}
          <Card area="re" label="Settlements and Reminders" className="h-full justify-between">
            <div className="flex items-start justify-between gap-2 min-h-[42px]">
              <div>
                <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Settlements &amp; Alerts</h2>
                <p className="text-[12px] text-muted-foreground mt-0.5">Courier remittance &amp; ledger status</p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums shrink-0 ${
                  totalAlertsCount > 0
                    ? 'bg-[var(--fy-amber-bg)] text-[var(--fy-amber)]'
                    : 'bg-[var(--fy-soft)] text-[var(--fy-text)]'
                }`}
              >
                {totalAlertsCount > 0 ? `${totalAlertsCount} Open` : 'Balanced'}
              </span>
            </div>

            <div className="my-auto py-4">
              <p className="text-[20px] sm:text-[22px] font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--fy-strong)]">
                {totalAlertsCount > 0
                  ? `${totalAlertsCount} Action Items Open`
                  : 'Ledger Fully Reconciled'}
              </p>
              <p className="mt-1.5 text-[13px] text-muted-foreground leading-relaxed tabular-nums">
                {formatMoney(kpis.held_at_couriers)} held across {kpis.courier_accounts_count} courier accounts
                {alerts?.stuck_parcels ? ` · ${alerts.stuck_parcels} stuck parcels` : ''}.
              </p>
            </div>

            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenTab(alerts?.courier_settlements_pending ? 'settlements' : 'attention')}
                className="fy-focus fy-primary inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-[12px] px-4 text-[13.5px] font-medium"
              >
                <Truck className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden="true" />
                <span>{alerts?.courier_settlements_pending ? 'Reconcile Couriers' : 'Review Attention'}</span>
              </button>
            </div>
          </Card>

          {/* Right Column: Top Products + Live Cash Swirl */}
          <div className="fy-side">
            <Card area="pr" label="Top Products" className="justify-between">
              <div className="flex items-center justify-between gap-2 min-h-[34px]">
                <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Top Products</h2>
                <button
                  type="button"
                  onClick={() => onOpenTab('products')}
                  className="fy-focus fy-chip inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-card px-2.5 py-1 text-[12px] font-medium text-[var(--fy-strong)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Catalog</span>
                </button>
              </div>
              {products.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center py-6 text-center gap-1">
                  <p className="text-[13px] font-medium text-foreground">No product sales yet</p>
                  <p className="text-[12px] text-muted-foreground">Top SKUs appear as orders deliver.</p>
                </div>
              ) : (
                <ul className="mt-3 flex flex-col gap-3">
                  {products.map((p: ProductPerformanceSummaryItem, idx: number) => (
                    <li key={p.product_id || idx} className="flex items-center gap-3 min-w-0">
                      <span className={`fy-pico fy-pico-${PICO_CLASSES[idx % PICO_CLASSES.length]}`} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-foreground">{p.name}</p>
                        <p className="text-[12px] text-[var(--fy-faint)] tabular-nums">
                          {p.orders_placed} orders · {Math.round(p.delivered_pct || 0)}% delivered
                        </p>
                      </div>
                      <span className="text-[13px] font-semibold text-foreground tabular-nums shrink-0">
                        {formatMoney(p.revenue_poisha)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Dark Swirl Card: Cash In Hand */}
            <section
              aria-label="Cash in hand"
              style={{ gridArea: 'tr' }}
              className="fy-swirl fy-grow min-w-0 rounded-[16px] p-5 sm:p-6 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2 min-h-[34px]">
                <h2 className="text-[17px] font-medium tracking-[-0.02em] text-white/95">Cash &amp; Balances</h2>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white/90">
                  Liquid
                </span>
              </div>

              <div className="my-auto py-4">
                <p className="text-[32px] xl:text-[36px] font-semibold leading-none tracking-[-0.03em] text-white tabular-nums">
                  {formatMoney(cash?.cash_in_hand ?? 0)}
                </p>
                <p className="text-[12.5px] text-white/75 mt-2 tabular-nums">
                  {(cash?.cash_accounts || []).length} liquid {(cash?.cash_accounts || []).length === 1 ? 'account' : 'accounts'} · as of {cash?.as_of || 'today'}
                </p>
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenTab('money')}
                  className="fy-focus fy-on-dark-pill flex-1 min-w-0 h-10 px-3.5 whitespace-nowrap rounded-[12px] font-semibold text-[13px] transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">Money &amp; Cash</span>
                </button>
                <button
                  type="button"
                  onClick={onRefresh}
                  aria-label="Refresh Cash & Ledger"
                  title="Refresh Ledger"
                  className="fy-focus grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-white/15 text-white hover:bg-white/25 transition-colors"
                >
                  <RotateCw className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>

          {/* Recent Deliveries Card */}
          <Card area="tm" label="Recent Deliveries" className="h-full justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2 min-h-[34px]">
              <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Recent Deliveries</h2>
              <button
                type="button"
                onClick={() => onOpenTab('orders')}
                className="fy-focus fy-chip inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-card px-2.5 py-1 text-[12px] font-medium text-[var(--fy-strong)]"
              >
                <span>Kanban Board</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            {deliveries.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-8 text-center gap-2">
                <div className="grid h-10 w-10 place-items-center rounded-full bg-muted text-muted-foreground border border-border/60">
                  <Truck className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="text-[13.5px] font-medium text-foreground">No deliveries recorded in this range</p>
                <p className="text-[12px] text-muted-foreground">Dispatched &amp; delivered orders will stream here.</p>
              </div>
            ) : (
              <ul className="mt-3.5 flex flex-col gap-3">
                {deliveries.map((order: Order, idx: number) => (
                  <li key={order.id} className="flex items-center gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className="grid h-10 w-10 flex-none place-items-center rounded-full text-[12.5px] font-bold text-[#131a15]"
                      style={{ background: AVATAR_TINTS[idx % AVATAR_TINTS.length] }}
                    >
                      {initials(order.customer_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium text-foreground">
                        {order.customer_name || `Order #${order.external_id || order.id}`}
                      </p>
                      <p className="truncate text-[12px] text-[var(--fy-faint)] tabular-nums">
                        {order.courier ? order.courier : 'Counter'} · {formatMoney(order.total)}
                      </p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${deliveryBadge(order.status)}`}>
                      {deliveryStatusLabel(order.status)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Delivery Gauge Card */}
          <Card area="pg" label="Fulfillment Progress" className="h-full justify-between">
            <div className="flex items-center justify-between gap-2 min-h-[34px]">
              <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Fulfillment Progress</h2>
              <span className="text-[12px] font-medium text-muted-foreground tabular-nums">
                {kpis.delivered_orders ?? 0}/{kpis.orders_placed ?? 0}
              </span>
            </div>
            <DeliveryGauge deliveredPct={deliveryPct} transitPct={transitPct} />
            <ul className="mt-3 pt-3 border-t border-border/50 flex flex-wrap justify-between gap-2 text-[12px] font-medium text-[var(--fy-faint)] tabular-nums">
              <li className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-full bg-foreground" aria-hidden="true" />
                Delivered ({deliveryPct}%)
              </li>
              <li className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-full bg-[#6701e6]" aria-hidden="true" />
                In Transit ({transitPct}%)
              </li>
              <li className="flex items-center gap-1.5">
                <i className="fy-sw-hatch h-2.5 w-2.5 rounded-full" aria-hidden="true" />
                Other
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </MotionConfig>
  );
}
