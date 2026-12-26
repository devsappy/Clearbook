'use client';

import React from 'react';
import { Truck } from 'lucide-react';
import { CourierReturnItem } from '@/types';
import { useEscapeKey } from '@/lib/useEscapeKey';
import { InputModal, InputModalPrimaryButton, MODAL_SURFACE_CARD_CLASS } from './ui/input-modal';

interface CourierReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  courierData: CourierReturnItem | null;
}

export function CourierReturnModal({ isOpen, onClose, courierData }: CourierReturnModalProps) {
  useEscapeKey(isOpen && Boolean(courierData), onClose);
  if (!isOpen || !courierData) return null;

  const m6 = courierData.months_6;
  const y1 = courierData.year_1;

  return (
    <InputModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-lg"
      icon={<Truck className="w-5 h-5 sm:w-6 sm:h-6" />}
      title={`${courierData.name} Return Analysis`}
      description="Regular Return % vs Paid Return % historical drilldown."
      footer={<InputModalPrimaryButton onClick={onClose}>Close Analysis</InputModalPrimaryButton>}
    >
      <div className="flex flex-col gap-5">
        <div className={`${MODAL_SURFACE_CARD_CLASS} flex items-center justify-between`}>
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Selected Period Return Rate
            </span>
            <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-0.5 tabular-nums">
              {courierData.return_pct.toFixed(1)}%
            </div>
          </div>
          <div className="text-right text-xs text-neutral-700 dark:text-neutral-300 font-semibold">
            <div>{courierData.returned_orders} returned</div>
            <div className="text-neutral-500 dark:text-neutral-400 font-medium">
              {courierData.delivered_orders} delivered
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/50 p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider">
              6 Months Performance
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">
              {m6.total_returns} total returns
            </span>
          </div>
          <div className="w-full h-3.5 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden flex mb-3">
            <div style={{ width: `${m6.regular_return_pct}%` }} className="bg-rose-600 h-full" />
            <div style={{ width: `${m6.paid_return_pct}%` }} className="bg-neutral-900 dark:bg-neutral-100 h-full" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900">
              <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 uppercase block">
                Regular Return %
              </span>
              <span className="text-lg font-bold text-rose-900 dark:text-rose-100 tabular-nums">
                {m6.regular_return_pct.toFixed(1)}%
              </span>
            </div>
            <div className={MODAL_SURFACE_CARD_CLASS}>
              <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 uppercase block">
                Paid Return %
              </span>
              <span className="text-lg font-bold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {m6.paid_return_pct.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/50 p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider">
              1 Year Performance
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">
              {y1.total_returns} total returns
            </span>
          </div>
          <div className="w-full h-3.5 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden flex mb-3">
            <div style={{ width: `${y1.regular_return_pct}%` }} className="bg-rose-600 h-full" />
            <div style={{ width: `${y1.paid_return_pct}%` }} className="bg-neutral-900 dark:bg-neutral-100 h-full" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900">
              <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 uppercase block">
                Regular Return %
              </span>
              <span className="text-lg font-bold text-rose-900 dark:text-rose-100 tabular-nums">
                {y1.regular_return_pct.toFixed(1)}%
              </span>
            </div>
            <div className={MODAL_SURFACE_CARD_CLASS}>
              <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 uppercase block">
                Paid Return %
              </span>
              <span className="text-lg font-bold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {y1.paid_return_pct.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>
      </div>
    </InputModal>
  );
}
