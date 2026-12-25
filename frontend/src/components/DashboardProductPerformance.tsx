'use client';

import React from 'react';
import { ArrowUpRight, Package } from 'lucide-react';
import { ProductPerformanceSummaryItem } from '@/types';
import { useCurrency } from '@/lib/currencyContext';

interface DashboardProductPerformanceProps {
  products: ProductPerformanceSummaryItem[];
  userRole?: string;
  onViewAll?: () => void;
}

export function DashboardProductPerformance({
  products = [],
  userRole,
  onViewAll,
}: DashboardProductPerformanceProps) {
  const { formatMoney } = useCurrency();
  const hideMargins = userRole === 'manager' || userRole === 'accountant';
  // Sort by highest net profit first
  const sorted = [...products].sort((a, b) => (b.net_profit_poisha ?? 0) - (a.net_profit_poisha ?? 0));

  return (
    <section
      aria-label="Product Performance"
      className="rounded-[20px] bg-card border border-border/60 p-5 sm:p-6 shadow-[var(--fy-shadow)] flex flex-col gap-4"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-border/70">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">
              Product Performance
            </h2>
            <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--fy-text)]">
              Highest Profit First
            </span>
          </div>
          <p className="text-[12.5px] sm:text-[13px] text-[var(--fy-faint)] mt-0.5">
            Confirmed ledger net profit per product after deducting unit COGS, courier fees, and ad spend.
          </p>
        </div>

        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="fy-focus fy-chip inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-card px-3 py-1.5 text-[12px] font-medium text-[var(--fy-strong)] transition-colors"
          >
            <span>Full Economics Report</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Products Table */}
      {sorted.length === 0 ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-center">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-muted text-muted-foreground border border-border/60">
            <Package className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[13.5px] font-medium text-foreground">No product performance data in this period</p>
          <p className="text-[12px] text-[var(--fy-faint)]">
            Delivered SKU margins will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="fy-scroll overflow-x-auto rounded-[16px] border border-border/70">
          <table className="w-full text-left text-[12.5px] tabular-nums">
            <thead>
              <tr className="border-b border-border/70 bg-muted/65 text-[11px] font-semibold text-[var(--fy-faint)] uppercase tracking-[0.06em]">
                <th className="py-3 px-3 w-14 text-center">Rank</th>
                <th className="py-3 px-3">Product / Model</th>
                <th className="py-3 px-3 text-center">Delivered</th>
                <th className="py-3 px-3 text-center">Return %</th>
                <th className="py-3 px-3 text-right">Revenue</th>
                <th className="py-3 px-3 text-right">COGS</th>
                <th className="py-3 px-3 text-right">Net Profit</th>
                <th className="py-3 px-3 text-right">Net Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {sorted.slice(0, 7).map((prod, idx) => {
                const netProfit =
                  prod.net_profit_poisha !== null && prod.net_profit_poisha !== undefined
                    ? prod.net_profit_poisha
                    : null;
                const isLoss = netProfit !== null && netProfit < 0;
                const isTop1 = idx === 0;

                return (
                  <tr
                    key={prod.product_id}
                    className={`transition-colors hover:bg-muted/45 ${
                      isTop1 ? 'bg-[var(--fy-soft)]/35' : ''
                    }`}
                  >
                    {/* Rank */}
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-[10px] text-[11.5px] font-bold ${
                          idx === 0
                            ? 'bg-[var(--fy-700)] text-white'
                            : idx === 1
                            ? 'bg-[var(--fy-soft)] text-[var(--fy-strong)]'
                            : idx === 2
                            ? 'bg-[var(--fy-amber-bg)] text-[var(--fy-amber)]'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                    </td>

                    {/* Product / Model */}
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-[11px] bg-muted border border-border/70 flex items-center justify-center text-[11.5px] font-bold text-foreground shrink-0">
                          {prod.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground line-clamp-1">{prod.name}</div>
                          <div className="text-[11px] text-[var(--fy-faint)] font-mono">
                            {prod.sku || `SKU #${prod.product_id}`}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Delivered */}
                    <td className="py-3 px-3 text-center font-semibold text-foreground">
                      {prod.delivered}
                      <span className="text-[11px] text-[var(--fy-faint)] block font-normal">
                        of {prod.orders_placed} placed
                      </span>
                    </td>

                    {/* Return % */}
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          (prod.returned_pct || 0) > 0.2
                            ? 'bg-[var(--fy-rose-bg)] text-[var(--fy-rose)]'
                            : 'bg-[var(--fy-soft)] text-[var(--fy-text)]'
                        }`}
                      >
                        {((prod.returned_pct || 0) * 100).toFixed(1)}%
                      </span>
                    </td>

                    {/* Revenue */}
                    <td className="py-3 px-3 text-right font-semibold text-foreground font-mono">
                      {formatMoney(prod.revenue_poisha)}
                    </td>

                    {/* COGS */}
                    <td className="py-3 px-3 text-right font-medium text-muted-foreground font-mono">
                      {hideMargins ? (
                        <span className="text-muted-foreground/75 font-sans text-[11px]">Restricted</span>
                      ) : prod.cogs_poisha !== null ? (
                        formatMoney(prod.cogs_poisha)
                      ) : (
                        '—'
                      )}
                    </td>

                    {/* Net Profit */}
                    <td className="py-3 px-3 text-right font-mono">
                      {hideMargins ? (
                        <span className="text-muted-foreground/75 font-sans text-[11px]">Restricted</span>
                      ) : netProfit !== null ? (
                        <span
                          className={`text-[13px] font-bold ${
                            isLoss ? 'text-[var(--fy-rose)]' : 'text-[var(--fy-text)]'
                          }`}
                        >
                          {isLoss ? '-' : ''}
                          {formatMoney(Math.abs(netProfit))}
                        </span>
                      ) : (
                        <span className="text-muted-foreground italic text-[11px] font-sans">Pending cost</span>
                      )}
                    </td>

                    {/* Net Margin */}
                    <td className="py-3 px-3 text-right font-semibold font-mono">
                      {hideMargins ? (
                        <span className="text-muted-foreground/75 font-sans font-normal text-[11px]">—</span>
                      ) : prod.net_margin !== null ? (
                        <span className={isLoss ? 'text-[var(--fy-rose)]' : 'text-foreground'}>
                          {(prod.net_margin * 100).toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-muted-foreground font-normal">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
