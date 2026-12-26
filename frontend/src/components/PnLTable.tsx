'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { PnLReport, PnLSection } from '@/types';
import { useCurrency } from '@/lib/currencyContext';

interface PnLTableProps {
  pnl: PnLReport;
}

const SECTION_META: Array<{
  key: 'gross_sales' | 'cogs' | 'courier' | 'ads' | 'fixed' | 'packaging' | 'other';
  isExpense: boolean;
  dotColor: string;
}> = [
  { key: 'gross_sales', isExpense: false, dotColor: 'hsl(var(--chart-1))' },
  { key: 'cogs', isExpense: true, dotColor: 'hsl(var(--chart-2))' },
  { key: 'courier', isExpense: true, dotColor: 'hsl(var(--chart-3))' },
  { key: 'ads', isExpense: true, dotColor: '#6701e6' },
  { key: 'fixed', isExpense: true, dotColor: 'hsl(var(--chart-4))' },
  { key: 'packaging', isExpense: true, dotColor: 'hsl(var(--chart-5))' },
  { key: 'other', isExpense: true, dotColor: 'var(--fy-rose)' },
];

export function PnLTable({ pnl }: PnLTableProps) {
  const { formatMoney, symbol } = useCurrency();
  const sections = useMemo(() => pnl.sections || {}, [pnl.sections]);

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    gross_sales: true,
    cogs: true,
    courier: true,
    ads: true,
    fixed: false,
    packaging: false,
    other: false,
  });
  const [hideZeroLines, setHideZeroLines] = useState(false);

  const toggle = (key: string) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allExpanded = useMemo(
    () =>
      SECTION_META.filter((m) => sections[m.key] && (sections[m.key]?.lines?.length || 0) > 0).every(
        (m) => expandedSections[m.key]
      ),
    [sections, expandedSections]
  );

  const toggleAllSections = () => {
    const next = !allExpanded;
    setExpandedSections({
      gross_sales: next,
      cogs: next,
      courier: next,
      ads: next,
      fixed: next,
      packaging: next,
      other: next,
    });
  };

  const fmtSigned = (amountMinor: number | undefined | null, isExpense = false): string => {
    const val = amountMinor ?? 0;
    if (val === 0) return formatMoney(0);
    if (isExpense) {
      return `-${formatMoney(Math.abs(val))}`;
    }
    return val < 0 ? `-${formatMoney(Math.abs(val))}` : formatMoney(val);
  };

  const netSales = pnl.net_sales ?? 0;
  const grossSales = pnl.gross_sales ?? 0;
  const cogs = Math.abs(pnl.cogs ?? 0);
  const grossProfit = pnl.gross_profit ?? 0;
  const netProfit = pnl.net_profit ?? 0;

  const courierAmt = Math.abs(sections.courier?.amount ?? 0);
  const adsAmt = Math.abs(sections.ads?.amount ?? 0);
  const fixedAmt = Math.abs(sections.fixed?.amount ?? 0);
  const packagingAmt = Math.abs(sections.packaging?.amount ?? 0);
  const otherAmt = Math.abs(sections.other?.amount ?? 0);
  const totalOpex = courierAmt + adsAmt + fixedAmt + packagingAmt + otherAmt;

  const grossMarginPct =
    pnl.gross_margin !== null && pnl.gross_margin !== undefined
      ? (pnl.gross_margin * 100).toFixed(1)
      : netSales > 0
      ? ((grossProfit / netSales) * 100).toFixed(1)
      : '0.0';

  const netMarginPct =
    pnl.margin !== null && pnl.margin !== undefined
      ? (pnl.margin * 100).toFixed(1)
      : netSales > 0
      ? ((netProfit / netSales) * 100).toFixed(1)
      : '0.0';

  const waterfallRows = [
    { label: 'Gross Sales (Delivered)', amount: grossSales, color: 'hsl(var(--chart-1))', isExpense: false },
    { label: 'Cost of Goods Sold', amount: cogs, color: 'hsl(var(--chart-2))', isExpense: true },
    { label: 'Courier & Fulfillment', amount: courierAmt + packagingAmt, color: 'hsl(var(--chart-3))', isExpense: true },
    { label: 'Marketing & Ad Spend', amount: adsAmt, color: '#6701e6', isExpense: true },
    { label: 'Operating & Fixed Costs', amount: fixedAmt + otherAmt, color: 'var(--fy-rose)', isExpense: true },
  ];

  const scaleBase = Math.max(grossSales, netSales, cogs, totalOpex, Math.abs(netProfit), 1);

  const renderLedgerSection = (
    key: string,
    section: PnLSection | undefined,
    isExpense: boolean,
    dotColor: string
  ) => {
    if (!section) return null;
    if (hideZeroLines && (section.amount ?? 0) === 0 && !(section.lines || []).some((l) => (l.amount ?? 0) !== 0)) {
      return null;
    }

    const lines = hideZeroLines
      ? (section.lines || []).filter((l) => (l.amount ?? 0) !== 0)
      : section.lines || [];
    const hasLines = lines.length > 0;
    const isExpanded = Boolean(expandedSections[key]);
    const isZero = (section.amount ?? 0) === 0;

    return (
      <div
        key={key}
        className="rounded-[16px] bg-card border border-border/70 px-4 py-3 shadow-[0_1px_2px_rgb(19_26_21/0.03)] transition-colors"
      >
        <button
          type="button"
          onClick={() => hasLines && toggle(key)}
          className={`flex w-full items-center justify-between gap-3 text-left ${
            hasLines ? 'cursor-pointer' : 'cursor-default'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {hasLines ? (
              isExpanded ? (
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              )
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ background: dotColor }}
            />
            <span className="text-[14px] font-semibold text-foreground truncate">{section.label}</span>
          </span>

          <span
            className={`font-mono text-[14.5px] font-bold shrink-0 ${
              isZero
                ? 'text-muted-foreground'
                : isExpense
                ? 'text-foreground'
                : 'text-[var(--fy-text)]'
            }`}
          >
            {fmtSigned(section.amount, isExpense)}
          </span>
        </button>

        {isExpanded && hasLines && (
          <ul className="mt-2.5 pt-2.5 border-t border-border/60 pl-7 space-y-1.5">
            {lines.map((line, i) => {
              const lineZero = (line.amount ?? 0) === 0;
              return (
                <li
                  key={`${key}-${line.account || i}`}
                  className="flex items-center justify-between gap-3 text-[13px]"
                >
                  <span className="text-muted-foreground truncate">{line.label}</span>
                  <span
                    className={`font-mono font-medium shrink-0 ${
                      lineZero ? 'text-muted-foreground/75' : 'text-foreground'
                    }`}
                  >
                    {fmtSigned(line.amount, isExpense)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="Profit and Loss Statement"
      className="rounded-[16px] bg-card border border-border p-5 sm:p-6 shadow-[var(--fy-shadow)] flex flex-col gap-5"
    >
      {/* Top Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/70">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[19px] sm:text-[21px] font-semibold tracking-[-0.025em] text-foreground">
              Profit &amp; Loss Statement
            </h2>
            <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--fy-text)]">
              {pnl.from} to {pnl.to}
            </span>
          </div>
          <p className="text-[13px] text-[var(--fy-faint)] mt-1">
            Revenue recognised on delivery only. All numbers derive strictly from balanced double-entry journals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHideZeroLines((v) => !v)}
            className={`fy-focus inline-flex items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12px] font-semibold border transition ${
              hideZeroLines
                ? 'bg-[var(--fy-soft)] border-[var(--fy-600)] text-[var(--fy-strong)]'
                : 'bg-muted/70 border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            {hideZeroLines ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{hideZeroLines ? 'Showing active only' : `Hide ${symbol.trim()}0 rows`}</span>
          </button>

          <button
            type="button"
            onClick={toggleAllSections}
            className="fy-focus fy-ghost inline-flex items-center gap-1.5 rounded-[12px] px-3.5 py-1.5 text-[12px] font-semibold"
          >
            {allExpanded ? (
              <>
                <ChevronsDownUp className="w-3.5 h-3.5" />
                <span>Collapse all</span>
              </>
            ) : (
              <>
                <ChevronsUpDown className="w-3.5 h-3.5" />
                <span>Expand all</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 4-Card P&L Highlights Strip */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-[16px] bg-muted/65 border border-border/70 p-3.5 sm:p-4">
          <span className="text-[12px] font-medium text-muted-foreground">Net Sales</span>
          <p className="mt-1 text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-foreground font-mono">
            {formatMoney(netSales)}
          </p>
        </div>

        <div className="rounded-[16px] bg-muted/65 border border-border/70 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-muted-foreground">Gross Profit</span>
            <span className="rounded-full bg-[var(--fy-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--fy-text)]">
              {grossMarginPct}%
            </span>
          </div>
          <p className="mt-1 text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-foreground font-mono">
            {fmtSigned(grossProfit)}
          </p>
        </div>

        <div className="rounded-[16px] bg-muted/65 border border-border/70 p-3.5 sm:p-4">
          <span className="text-[12px] font-medium text-muted-foreground">Courier, Ads &amp; OpEx</span>
          <p className="mt-1 text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-foreground font-mono">
            {fmtSigned(totalOpex, true)}
          </p>
        </div>

        <div className="fy-hero rounded-[16px] p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-white/85">Net Confirmed Profit</span>
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10.5px] font-semibold text-white">
              {netMarginPct}%
            </span>
          </div>
          <p className="mt-1 text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-white font-mono">
            {fmtSigned(netProfit)}
          </p>
        </div>
      </div>

      {/* Two-Column Fernly Bento Body: Visual Waterfall + Detailed Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Cost Structure & Waterfall + Rule 9 Card */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          <div className="rounded-[18px] bg-muted/50 border border-border/70 p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold tracking-[-0.02em] text-foreground">
                Margin &amp; Cost Waterfall
              </h3>
              <span className="text-[11.5px] font-medium text-muted-foreground">Share of revenue</span>
            </div>

            <div className="flex flex-col gap-3.5">
              {waterfallRows.map((row) => {
                const widthPct = row.amount > 0 ? Math.max(4, Math.min(100, Math.round((row.amount / scaleBase) * 100))) : 0;
                const salesPct = netSales > 0 ? ((row.amount / netSales) * 100).toFixed(1) : '0.0';
                return (
                  <div key={row.label} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="inline-flex items-center gap-2 font-medium text-foreground">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ background: row.color }}
                        />
                        {row.label}
                      </span>
                      <span className="font-mono font-semibold text-foreground shrink-0">
                        {fmtSigned(row.amount, row.isExpense)}{' '}
                        <span className="text-[11px] font-normal text-muted-foreground">({salesPct}%)</span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-card border border-border/60">
                      {widthPct > 0 ? (
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${widthPct}%` }}
                          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full"
                          style={{ background: row.color }}
                        />
                      ) : (
                        <div className="fy-hatch h-full w-full opacity-40" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Rule 9 Owner Withdrawals Card */}
          <div className="fy-swirl rounded-[18px] p-5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/75">
                <ShieldCheck className="w-4 h-4 text-[#9be2bc]" />
                Rule 9 Compliant
              </span>
              <span className="font-mono text-[16px] font-bold text-white">
                {formatMoney(pnl.owner_withdrawals)}
              </span>
            </div>
            <p className="text-[14px] font-semibold text-white">Owner Withdrawals Memo</p>
            <p className="text-[12.5px] text-white/75 leading-relaxed">
              Withdrawals reduce liquid cash balance and are strictly excluded from net operating profit &amp; loss.
            </p>
          </div>
        </div>

        {/* Right: Structured Double-Entry Statement Sections */}
        <div className="xl:col-span-7 flex flex-col gap-2.5 rounded-[18px] bg-muted/45 border border-border/70 p-3.5 sm:p-4">
          {renderLedgerSection('gross_sales', sections.gross_sales, false, 'var(--fy-600)')}

          {sections.returns && sections.returns.amount !== 0 && (
            <div className="rounded-[14px] bg-card border border-border/70 px-4 py-2.5 flex items-center justify-between text-[13.5px]">
              <span className="text-muted-foreground font-medium">{sections.returns.label}</span>
              <span className="font-mono font-semibold text-foreground">{fmtSigned(sections.returns.amount, true)}</span>
            </div>
          )}

          {sections.held && sections.held.amount !== 0 && (
            <div className="rounded-[14px] bg-card border border-border/70 px-4 py-2.5 flex items-center justify-between text-[13.5px]">
              <span className="text-muted-foreground font-medium">{sections.held.label}</span>
              <span className="font-mono font-semibold text-foreground">{fmtSigned(sections.held.amount, true)}</span>
            </div>
          )}

          {/* Net Sales Subtotal */}
          <div className="rounded-[14px] bg-[var(--fy-soft)] border border-[color-mix(in_srgb,var(--fy-600)_35%,transparent)] px-4 py-3 flex items-center justify-between">
            <span className="text-[14px] font-bold text-[var(--fy-strong)]">Net Sales</span>
            <span className="font-mono text-[15.5px] font-bold text-[var(--fy-strong)]">
              {formatMoney(netSales)}
            </span>
          </div>

          {renderLedgerSection('cogs', sections.cogs, true, '#3b5bdb')}

          {/* Gross Profit Subtotal */}
          <div className="rounded-[14px] bg-[var(--fy-soft)] border border-[color-mix(in_srgb,var(--fy-600)_35%,transparent)] px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-bold text-[var(--fy-strong)]">Gross Profit</span>
              <span className="text-[11.5px] font-semibold text-[var(--fy-text)]">({grossMarginPct}%)</span>
            </div>
            <span className="font-mono text-[15.5px] font-bold text-[var(--fy-strong)]">
              {fmtSigned(grossProfit)}
            </span>
          </div>

          {renderLedgerSection('courier', sections.courier, true, '#e8a317')}
          {renderLedgerSection('ads', sections.ads, true, '#7a4bc9')}
          {renderLedgerSection('fixed', sections.fixed, true, '#b06d0a')}
          {renderLedgerSection('packaging', sections.packaging, true, '#0f766e')}
          {renderLedgerSection('other', sections.other, true, 'var(--fy-rose)')}

          {/* Final Confirmed Net Profit Footer */}
          <div className="fy-hero rounded-[16px] px-4 py-4 mt-1 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[15.5px] font-bold text-white">Confirmed Net Profit / (Loss)</span>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-white">
                {netMarginPct}% net margin
              </span>
            </div>
            <span className="font-mono text-[19px] sm:text-[21px] font-bold text-white">
              {fmtSigned(netProfit)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
