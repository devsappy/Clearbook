'use client';

import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { PipelineStage } from '@/types';

interface OrderPipelineProps {
  pipeline: PipelineStage[];
  netMarginPct: number | null;
  onNavigateOrders?: () => void;
}

export function OrderPipeline({ pipeline, netMarginPct, onNavigateOrders }: OrderPipelineProps) {
  const stageDots: Record<string, string> = {
    placed: 'bg-slate-400',
    in_transit: 'bg-sky-500',
    delivered: 'bg-[var(--fy-600)]',
    settled: 'bg-teal-500',
    reconciled: 'bg-[var(--fy-700)]',
  };

  const unitLabel = (key: string) => {
    if (key === 'in_transit') return 'parcels';
    if (key === 'settled') return 'settled';
    if (key === 'reconciled') return 'clean';
    return 'orders';
  };

  return (
    <section
      aria-label="Order and Profit Pipeline"
      className="rounded-[20px] bg-card border border-border/60 p-5 sm:p-6 shadow-[var(--fy-shadow)] flex flex-col gap-4 sm:gap-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">
            Order &amp; Profit Pipeline
          </h2>
          <p className="text-[12.5px] sm:text-[13px] text-[var(--fy-faint)] mt-0.5">
            From order placement to confirmed ledger profit across all couriers
          </p>
        </div>
        {onNavigateOrders ? (
          <button
            type="button"
            onClick={onNavigateOrders}
            className="fy-focus fy-chip inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-card px-3 py-1.5 text-[12px] font-medium text-[var(--fy-strong)] transition-colors"
          >
            <span>Reconciliation Funnel</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-3 py-1.5 text-[12px] font-medium text-muted-foreground border border-border/70">
            Reconciliation Funnel
          </span>
        )}
      </div>

      {/* Balanced 6-stage Funnel Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {pipeline.map((stage) => {
          const dotColor = stageDots[stage.key] || 'bg-slate-400';
          return (
            <div
              key={stage.key}
              className="rounded-[16px] bg-muted/65 border border-border/70 p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px]"
            >
              <div className="flex items-start justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
                  <span className="text-[11.5px] sm:text-[12px] font-medium leading-tight text-muted-foreground">
                    {stage.label}
                  </span>
                </span>
                {stage.pct && (
                  <span className="text-[11px] font-semibold text-foreground tabular-nums shrink-0">{stage.pct}</span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="text-[20px] sm:text-[22px] font-semibold leading-none tracking-[-0.03em] text-foreground tabular-nums">
                  {stage.count}
                </span>
                <span className="text-[12px] font-medium text-[var(--fy-faint)]">{unitLabel(stage.key)}</span>
              </div>
            </div>
          );
        })}

        {/* 6th box: Net Profit indicator aligned on the same card grid */}
        <div className="fy-hero relative rounded-[16px] p-3.5 sm:p-4 flex flex-col justify-between min-h-[104px]">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-300 shrink-0" aria-hidden="true" />
            <span className="text-[11.5px] sm:text-[12px] font-medium leading-tight text-white/85">Net Profit</span>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-[20px] sm:text-[22px] font-semibold leading-none tracking-[-0.03em] text-white tabular-nums">
              {netMarginPct !== null && netMarginPct !== undefined ? `${netMarginPct.toFixed(1)}%` : 'Restricted'}
            </span>
            {netMarginPct !== null && netMarginPct !== undefined && (
              <span className="text-[12px] font-medium text-white/75">margin</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
