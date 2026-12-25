'use client';

import React from 'react';
import { Order } from '@/types';
import { formatTaka } from '@/lib/api';
import { PlusIcon } from './icons';

interface DeliveriesListProps {
  deliveries?: Order[];
  onViewAllOrders: () => void;
  onOpenOrderModal: () => void;
  onOpenExpenseModal: () => void;
}

export function DeliveriesList({
  deliveries = [],
  onViewAllOrders,
  onOpenOrderModal,
  onOpenExpenseModal,
}: DeliveriesListProps) {
  const deliveryList: Order[] = Array.isArray(deliveries)
    ? deliveries
    : (Array.isArray((deliveries as any)?.rows) ? (deliveries as any).rows : []);

  const statusStyles: Record<string, string> = {
    placed: 'bg-slate-100 text-slate-700 border-slate-200',
    in_transit: 'bg-sky-50 text-sky-800 border-sky-200',
    delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    returned: 'bg-rose-50 text-rose-800 border-rose-200',
  };

  const formatOrderDate = (dateStr?: string) => {
    if (!dateStr || dateStr.length < 10) return '—';
    const monthIdx = parseInt(dateStr.slice(5, 7), 10) - 1;
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return `${dateStr.slice(8, 10)} ${months[monthIdx] || ''}`;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-4 sm:gap-5 h-full">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
        <h3 className="text-base font-bold text-slate-900 tracking-tight">Today&apos;s deliveries</h3>
        <button
          onClick={onViewAllOrders}
          className="text-xs sm:text-sm font-semibold text-emerald-700 hover:text-emerald-900 transition"
        >
          All orders &gt;
        </button>
      </div>

      {/* Deliveries Rows */}
      <div className="flex flex-col gap-2.5 overflow-y-auto max-h-[320px]">
        {deliveryList.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-600 font-medium">No deliveries recorded today</div>
        ) : (
          deliveryList.slice(0, 5).map((d: Order) => (
            <div
              key={d.id}
              className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-slate-50 transition border border-transparent hover:border-slate-200"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="text-xs font-semibold text-slate-500 w-14 shrink-0">
                  {formatOrderDate(d.order_date || d.delivered_date)}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-semibold text-slate-900 leading-tight truncate">
                    {d.customer_name || 'Customer'}
                  </span>
                  <span className="text-xs font-medium text-slate-600 capitalize mt-0.5">
                    {d.courier || 'courier'} · {formatTaka(d.total)}
                  </span>
                </div>
              </div>

              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${
                  statusStyles[d.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {d.status === 'in_transit' ? 'In transit' : d.status.charAt(0).toUpperCase() + d.status.slice(1).replace(/_/g, ' ')}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Quick Action Buttons */}
      <div className="flex items-center gap-2.5 pt-3.5 border-t border-slate-200">
        <button
          onClick={onOpenOrderModal}
          className="flex-1 flex items-center justify-center gap-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-sm font-semibold py-2.5 px-3 rounded-xl transition whitespace-nowrap"
        >
          <PlusIcon className="w-4 h-4 text-slate-700" />
          <span>Order</span>
        </button>
        <button
          onClick={onOpenExpenseModal}
          className="flex-1 flex items-center justify-center gap-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-sm font-semibold py-2.5 px-3 rounded-xl transition whitespace-nowrap"
        >
          <PlusIcon className="w-4 h-4 text-slate-700" />
          <span>Expense</span>
        </button>
        <button
          onClick={onViewAllOrders}
          className="flex-1 flex items-center justify-center gap-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-sm font-semibold py-2.5 px-3 rounded-xl transition whitespace-nowrap"
        >
          <span>Sheet</span>
        </button>
      </div>
    </div>
  );
}
