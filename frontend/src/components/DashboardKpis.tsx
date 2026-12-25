'use client';

import React, { useState } from 'react';
import { BarChartIcon } from './icons';
import { useCurrency } from '@/lib/currencyContext';
import { CourierReturnItem } from '@/types';
import { CourierReturnModal } from './CourierReturnModal';

interface DashboardKpisProps {
  kpis: {
    delivered_sales: number;
    gross_profit?: number | null;
    net_profit?: number | null;
    orders_placed: number;
    delivery_rate: number;
    return_rate?: number;
    held_at_couriers: number;
    net_margin_pct?: number | null;
    orders_in_transit: number;
    returned_orders: number;
    courier_accounts_count: number;
    delivered_orders?: number;
    gross_margin_pct?: number | null;
    settled_orders?: number;
    reconciled_orders?: number;
    misc_expenses?: number;
    ad_spend_usd?: number;
    ad_spend_bdt?: number;
    fx_rate?: number;
    courier_returns?: CourierReturnItem[];
  };
}

export function DashboardKpis({ kpis }: DashboardKpisProps) {
  const { symbol, formatMoney, formatMajor } = useCurrency();
  const [selectedCourier, setSelectedCourier] = useState<CourierReturnItem | null>(null);
  const [courierModalOpen, setCourierModalOpen] = useState(false);

  const delivered = kpis.delivered_orders ?? 0;
  const grossMarginPct = kpis.gross_margin_pct;
  const courierList = Array.isArray(kpis.courier_returns) ? kpis.courier_returns : [];

  const handleOpenCourier = (c: CourierReturnItem) => {
    setSelectedCourier(c);
    setCourierModalOpen(true);
  };

  const adSpendBdt = kpis.ad_spend_bdt ?? 0;
  const fxRate = kpis.fx_rate ?? 122.5;
  const adSpendUsd = kpis.ad_spend_usd ?? (adSpendBdt > 0 ? (adSpendBdt / fxRate) : 0);

  const returnPctFormatted = kpis.return_rate !== undefined
    ? `${kpis.return_rate.toFixed(1)}%`
    : kpis.orders_placed > 0
    ? `${((kpis.returned_orders / kpis.orders_placed) * 100).toFixed(1)}%`
    : '0.0%';

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {/* Card 1: Delivered Sales */}
        <div className="min-h-[156px] p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-600 tracking-tight">Delivered sales</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
              {(kpis.delivery_rate * 100).toFixed(1)}% delivered
            </span>
          </div>
          <div className="my-2.5">
            <div className="text-2xl sm:text-[1.65rem] font-extrabold text-slate-900 tracking-tight">
              {formatMoney(kpis.delivered_sales)}
            </div>
          </div>
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium leading-snug">{delivered} orders delivered</span>
            <BarChartIcon className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition shrink-0" />
          </div>
        </div>

        {/* Card 2: Gross Profit */}
        <div className="min-h-[156px] p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-600 tracking-tight">Gross profit</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
              {grossMarginPct !== null && grossMarginPct !== undefined ? `${grossMarginPct.toFixed(1)}% margin` : 'Restricted'}
            </span>
          </div>
          <div className="my-2.5">
            <div className="text-2xl sm:text-[1.65rem] font-extrabold text-slate-900 tracking-tight">
              {kpis.gross_profit !== null && kpis.gross_profit !== undefined ? formatMoney(kpis.gross_profit) : 'Restricted'}
            </div>
          </div>
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium leading-snug">Revenue minus COGS</span>
            <BarChartIcon className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition shrink-0" />
          </div>
        </div>

        {/* Card 3: Net Profit */}
        <div className="min-h-[156px] p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-600 tracking-tight">Net profit</span>
            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
              kpis.net_profit !== null && kpis.net_profit !== undefined && kpis.net_profit < 0
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}>
              {kpis.net_profit !== null && kpis.net_profit !== undefined ? (kpis.net_profit < 0 ? 'Net loss' : 'Net profit') : 'Restricted'}
            </span>
          </div>
          <div className="my-2.5">
            <div className={`text-2xl sm:text-[1.65rem] font-extrabold tracking-tight ${
              kpis.net_profit !== null && kpis.net_profit !== undefined && kpis.net_profit < 0 ? 'text-rose-700' : 'text-slate-900'
            }`}>
              {kpis.net_profit !== null && kpis.net_profit !== undefined ? formatMoney(kpis.net_profit) : 'Restricted'}
            </div>
          </div>
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium leading-snug">After ads, rent &amp; freight</span>
            <BarChartIcon className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition shrink-0" />
          </div>
        </div>

        {/* Card 4: Orders placed & Return % */}
        <div className="min-h-[156px] p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-600 tracking-tight">Orders placed</span>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap">
              {returnPctFormatted} return
            </span>
          </div>
          <div className="my-2.5">
            <div className="text-2xl sm:text-[1.65rem] font-extrabold text-slate-900 tracking-tight">
              {kpis.orders_placed}
            </div>
          </div>
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium leading-snug">{kpis.orders_in_transit} in transit · {kpis.returned_orders} returned</span>
            <BarChartIcon className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition shrink-0" />
          </div>
        </div>

        {/* Card 5: Courier return % */}
        <div
          className={`min-h-[156px] p-5 rounded-2xl border border-slate-200 bg-white transition shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between ${
            courierList.length > 0 ? 'hover:border-emerald-700 hover:shadow-sm group cursor-pointer' : ''
          }`}
          onClick={() => {
            if (courierList.length > 0) handleOpenCourier(courierList[0]);
          }}
          title={courierList.length > 0 ? 'Click to view 6-month & 1-year Regular vs Paid return %' : 'No courier return breakdown available yet'}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-900 tracking-tight">Courier return %</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-900 text-white whitespace-nowrap">
              Drilldown ↗
            </span>
          </div>
          <div className="my-2 flex flex-col gap-1.5">
            {courierList.length === 0 ? (
              <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 font-medium">
                No courier orders recorded yet
              </div>
            ) : (
              courierList.slice(0, 2).map((c) => (
                <div
                  key={c.courier}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenCourier(c);
                  }}
                  className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:border-emerald-700 transition"
                >
                  <span className="text-xs font-semibold text-slate-800">{c.name}</span>
                  <span className={`text-xs font-bold font-mono ${c.return_pct > 0 ? 'text-rose-700' : 'text-slate-600'}`}>
                    {c.return_pct.toFixed(1)}%
                  </span>
                </div>
              ))
            )}
          </div>
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium leading-snug">Click courier for 6m/1y analysis</span>
            <span className="font-semibold text-slate-700">↗</span>
          </div>
        </div>

        {/* Card 6: Total ad spend */}
        <div className="min-h-[156px] p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm transition shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-600 tracking-tight">Total ad spend</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
              {symbol.trim()}{fxRate.toFixed(1)} / $
            </span>
          </div>
          <div className="my-2">
            <div className="text-2xl sm:text-[1.65rem] font-extrabold text-slate-900 tracking-tight">
              ${adSpendUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-xs font-semibold text-slate-600 mt-0.5 font-mono">
              ≈ {formatMajor(adSpendBdt)}
            </div>
          </div>
          <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium leading-snug">Meta &amp; Google ad spend</span>
            <BarChartIcon className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition shrink-0" />
          </div>
        </div>

        {/* Card 7: Net Margin (Hero - spans 2 columns to balance 4+3 grid cleanly) */}
        <div className="sm:col-span-2 min-h-[156px] p-5 rounded-2xl border border-[#072018] bg-[#0B2920] text-white transition shadow-sm flex flex-col justify-between relative group">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-slate-200 tracking-tight">Net margin</span>
            <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
              kpis.net_margin_pct !== null && kpis.net_margin_pct !== undefined && kpis.net_margin_pct < 0
                ? 'bg-rose-500/20 text-rose-100 border-rose-400/35'
                : 'bg-emerald-500/20 text-emerald-100 border-emerald-400/35'
            }`}>
              {kpis.net_margin_pct !== null && kpis.net_margin_pct !== undefined ? (kpis.net_margin_pct < 0 ? 'Loss' : 'Profit') : 'Restricted'}
            </span>
          </div>
          <div className="my-2.5">
            <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {kpis.net_margin_pct !== null && kpis.net_margin_pct !== undefined ? `${kpis.net_margin_pct.toFixed(1)}%` : 'Restricted'}
            </div>
          </div>
          <div className="mt-auto pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-xs text-slate-200">
            <span className="font-medium leading-snug">
              {kpis.net_margin_pct !== null && kpis.net_margin_pct !== undefined ? (kpis.net_margin_pct < 0 ? 'Operating at loss — review return % & ad spend' : 'Healthy profitability after all expenses') : 'Masked for staff'}
            </span>
            <BarChartIcon className="w-4 h-4 text-slate-300 group-hover:text-white transition shrink-0" />
          </div>
        </div>
      </div>

      {/* Courier Return Drilldown Modal */}
      <CourierReturnModal
        isOpen={courierModalOpen}
        onClose={() => setCourierModalOpen(false)}
        courierData={selectedCourier}
      />
    </>
  );
}
