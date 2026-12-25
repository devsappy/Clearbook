'use client';

import React from 'react';
import { AlertIcon, CourierIcon, SettingsIcon, ChevronRightIcon } from './icons';
import { ActionAlerts } from '@/types';
import { useCurrency } from '@/lib/currencyContext';

interface ActionItemsCardProps {
  alerts: ActionAlerts;
  onOpenExceptions: () => void;
  onOpenSettlements: () => void;
  onOpenProducts: () => void;
}

export function ActionItemsCard({
  alerts,
  onOpenExceptions,
  onOpenSettlements,
  onOpenProducts,
}: ActionItemsCardProps) {
  const { formatMoney } = useCurrency();
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-4 sm:gap-5 h-full">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
        <h3 className="text-base font-bold text-slate-900 tracking-tight">Action items &amp; alerts</h3>
        <span className="text-xs font-semibold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full border border-slate-200">
          Automated checks
        </span>
      </div>

      <div className="flex flex-col gap-3.5">
        {/* Section 1: Parcels needing attention */}
        <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 flex flex-col gap-2.5">
          <div
            onClick={onOpenExceptions}
            className="flex items-center justify-between cursor-pointer group"
          >
            <div className="flex items-center gap-2.5">
              <AlertIcon className="w-4 h-4 text-slate-700" />
              <span className="text-sm font-bold text-slate-900 group-hover:text-emerald-800 transition">
                Parcels needing attention
              </span>
            </div>
            <div className="flex items-center gap-1 text-sm font-bold text-slate-700">
              <span>{alerts.stuck_parcels + alerts.short_settlements}</span>
              <ChevronRightIcon className="w-4 h-4 text-slate-500" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-200">
            <span className="text-slate-700 font-medium">Stuck parcels ({alerts.stuck_parcels})</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
              Courier delay
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-700 font-medium">Short settlements ({alerts.short_settlements})</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap">
              COD mismatch
            </span>
          </div>
        </div>

        {/* Section 2: Courier settlements */}
        <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 flex flex-col gap-2.5">
          <div
            onClick={onOpenSettlements}
            className="flex items-center justify-between cursor-pointer group"
          >
            <div className="flex items-center gap-2.5">
              <CourierIcon className="w-4 h-4 text-slate-700" />
              <span className="text-sm font-bold text-slate-900 group-hover:text-emerald-800 transition">
                Courier settlements
              </span>
            </div>
            <div className="flex items-center gap-1 text-sm font-bold text-slate-700">
              <span>{alerts.courier_settlements_pending}</span>
              <ChevronRightIcon className="w-4 h-4 text-slate-500" />
            </div>
          </div>

          {alerts.courier_balances && alerts.courier_balances.length > 0 ? (
            alerts.courier_balances.slice(0, 3).map((cb) => (
              <div key={cb.courier} className="flex items-center justify-between text-xs pt-2 border-t border-slate-200">
                <span className="text-slate-700 font-medium capitalize">{cb.courier}</span>
                <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                  {formatMoney(cb.amount)}
                </span>
              </div>
            ))
          ) : (
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200">
              <span className="text-slate-600 font-medium">No pending courier receivables</span>
              <span className="text-sm font-bold text-slate-700 font-mono">{formatMoney(0)}</span>
            </div>
          )}
        </div>

        {/* Section 3: Accounting checks */}
        <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 flex flex-col gap-2.5">
          <div
            onClick={onOpenProducts}
            className="flex items-center justify-between cursor-pointer group"
          >
            <div className="flex items-center gap-2.5">
              <SettingsIcon className="w-4 h-4 text-slate-700" />
              <span className="text-sm font-bold text-slate-900 group-hover:text-emerald-800 transition">
                Accounting checks
              </span>
            </div>
            <div className="flex items-center gap-1 text-sm font-semibold text-slate-700">
              <span>{alerts.missing_costs} pending</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-200">
            <span className="text-slate-700 font-medium">Products missing purchase price</span>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-200/70 text-slate-800 border border-slate-300 whitespace-nowrap">
              {alerts.missing_costs} SKU
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
