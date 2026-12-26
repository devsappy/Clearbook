'use strict';
'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { downloadCsvFile } from '@/lib/exportCsv';
import { useEscapeKey } from '@/lib/useEscapeKey';
import { ExceptionQueueItem, ExceptionsSummaryResponse } from '@/types';
import { ErrorCard } from '@/components/ui/toast';

interface ExceptionsViewProps {
  onRefreshParent?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  netProfitPoisha?: number;
}

export function ExceptionsView({ onRefreshParent, showToast, netProfitPoisha = 0 }: ExceptionsViewProps) {
  const { currency, symbol } = useCurrency();
  const sym = symbol.trim();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ExceptionsSummaryResponse>({
    count: 0,
    total_unresolved_poisha: 0,
    total_unresolved_taka: 0,
    oldest_days: 0,
    unresolved_by_type: {},
    items: [],
  });

  // Filters
  const [timeRange, setTimeRange] = useState<'this_month' | 'quarter' | 'year'>('this_month');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  useEscapeKey(expandedId !== null, () => setExpandedId(null));

  // Inline Resolution Form State
  const [selectedReason, setSelectedReason] = useState<'partial_delivery' | 'delivery_discount' | 'courier_short'>('partial_delivery');
  const [customAction, setCustomAction] = useState<string>('resolve');
  const [purchasePriceInput, setPurchasePriceInput] = useState<string>('');
  const [expenseHeadInput, setExpenseHeadInput] = useState<string>('packaging');
  const [resolutionNote, setResolutionNote] = useState('Rider says customer refused 1 of 3 items');
  const [isResolving, setIsResolving] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const fetchExceptions = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await api.get<ExceptionsSummaryResponse>(`/api/exceptions?status=open&sort=oldest&period=${timeRange}`);
      setSummary(data);
    } catch (err: any) {
      const msg = err?.message || 'Error loading exceptions';
      setLoadError(msg);
      if (showToast) showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [timeRange, showToast]);

  useEffect(() => {
    fetchExceptions();
  }, [fetchExceptions]);

  // Discrepancy counts
  const typeCounts = useMemo(() => {
    const byType = summary.unresolved_by_type || {};
    return {
      all: summary.count || 0,
      stuck_parcel: byType['stuck_parcel']?.count || 0,
      short_settlement: byType['short_settlement']?.count || 0,
      zero_settlement: byType['zero_settlement']?.count || 0,
      unsettled_cod: byType['unsettled_cod']?.count || 0,
      unmatched_expense: byType['unmatched_expense']?.count || 0,
      product_without_price: (byType['product_without_price']?.count || 0) + (byType['missing_cost']?.count || 0),
      duplicate_order: byType['duplicate_order']?.count || 0,
      missing_parcel: byType['missing_parcel']?.count || 0,
    };
  }, [summary]);

  // Filtered items
  const filteredItems = useMemo(() => {
    const items = summary.items || [];
    if (selectedTypeFilter === 'all') return items;
    if (selectedTypeFilter === 'product_without_price') {
      return items.filter(it => it.type === 'product_without_price' || it.type === 'missing_cost');
    }
    return items.filter(it => it.type === selectedTypeFilter);
  }, [summary.items, selectedTypeFilter]);

  // Paginated items
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const handleToggleExpand = (item: ExceptionQueueItem) => {
    if (expandedId === item.id) {
      setExpandedId(null);
    } else {
      setExpandedId(item.id);
      setSelectedReason('partial_delivery');
      setPurchasePriceInput('');
      setExpenseHeadInput('packaging');
      if (item.type === 'stuck_parcel') setCustomAction('mark_delivered');
      else if (item.type === 'zero_settlement') setCustomAction('confirm_free_delivery');
      else if (item.type === 'unsettled_cod') setCustomAction('confirm_received');
      else if (item.type === 'duplicate_order') setCustomAction('confirm_duplicate');
      else if (item.type === 'missing_parcel') setCustomAction('confirm_loss');
      else if (item.type === 'product_without_price' || item.type === 'missing_cost') setCustomAction('add_purchase_price');
      else if (item.type === 'unmatched_expense') setCustomAction('assign_category');
      else setCustomAction(item.actions?.[0] || 'partial_delivery');
      setResolutionNote(item.details?.reason || '');
    }
  };

  const handleResolveSubmit = async (item: ExceptionQueueItem) => {
    try {
      setIsResolving(true);
      const payload: any = {
        action: item.type === 'short_settlement' ? selectedReason : customAction,
        note: resolutionNote.trim(),
      };
      if (item.type === 'short_settlement') {
        payload.reason_code = selectedReason;
      }

      if (item.type === 'product_without_price' || item.type === 'missing_cost') {
        const parsed = parseFloat(purchasePriceInput);
        if (!Number.isFinite(parsed) || parsed < 0) {
          if (showToast) showToast(`Enter a valid purchase cost price in ${currency}`, 'error');
          return;
        }
        payload.action = 'add_purchase_price';
        payload.purchase_price = parsed;
      } else if (item.type === 'unmatched_expense') {
        payload.action = 'assign_category';
        payload.head = expenseHeadInput;
      }

      await api.post(`/api/exceptions/${item.id}/resolve`, payload);

      if (showToast) showToast(`Item ${item.order_ref || item.product_sku || item.id} resolved and posted to ledger.`, 'success');
      setExpandedId(null);
      fetchExceptions();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Error resolving item', 'error');
    } finally {
      setIsResolving(false);
    }
  };

  const handleExportList = () => {
    if (!summary.items || summary.items.length === 0) {
      if (showToast) showToast('No items to export', 'info');
      return;
    }
    const headers = ['ID', 'Type', 'Order Ref', 'Customer', `Value (${currency})`, 'Age (Days)', 'Status'];
    const rows = summary.items.map(it => [
      it.id,
      it.type,
      it.order_ref || '',
      it.customer_name || '',
      it.value_taka,
      it.age_days,
      it.status,
    ]);
    downloadCsvFile(`exceptions_queue_${new Date().toISOString().split('T')[0]}.csv`, headers, rows);
  };

  const handleAskCourier = async () => {
    try {
      await api.post('/api/exceptions/scan', {});
      await fetchExceptions();
      if (onRefreshParent) onRefreshParent();
      if (showToast) showToast('Discrepancy scan & courier status check completed.', 'success');
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Courier status check failed', 'error');
    }
  };

  const formatTaka = (amountPoisha?: number | null) => {
    if (amountPoisha === undefined || amountPoisha === null) return '0';
    return (amountPoisha / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  };

  const renderTypePill = (type: string) => {
    switch (type) {
      case 'stuck_parcel':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#D97706] border border-[#FDE68A]">
            Stuck parcel
          </span>
        );
      case 'short_settlement':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]">
            Short settlement
          </span>
        );
      case 'zero_settlement':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]">
            Zero-value delivery
          </span>
        );
      case 'unsettled_cod':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#D97706] border border-[#FDE68A]">
            Unsettled COD
          </span>
        );
      case 'product_without_price':
      case 'missing_cost':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]">
            No cost price
          </span>
        );
      case 'duplicate_order':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]">
            Duplicate order
          </span>
        );
      case 'unmatched_expense':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-800 border border-purple-200">
            Unmatched expense
          </span>
        );
      case 'missing_parcel':
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEF2F2] text-[#991B1B] border border-[#FEE2E2]">
            Lost parcel
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Top Header & Meta Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111827]">Needs attention</h1>
          <p className="text-sm text-[#4B5563] mt-0.5">
            {summary.count} {summary.count === 1 ? 'unresolved item' : 'unresolved items'} · courier data last synced{' '}
            {summary.last_sync_time ? new Date(summary.last_sync_time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'recently'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Period Selector */}
          <div className="inline-flex items-center bg-white border border-[#E5EAE7] rounded-xl p-1 shadow-sm">
            {(['this_month', 'quarter', 'year'] as const).map(p => (
              <button
                key={p}
                type="button"
                onClick={() => setTimeRange(p)}
                className={`px-3 py-1 text-sm font-medium rounded-lg transition-colors ${
                  timeRange === p ? 'bg-[#025033] text-white shadow-sm' : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {p === 'this_month' ? 'This month' : p === 'quarter' ? 'Quarter' : 'Year'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportList}
            className="px-3.5 py-2 text-sm font-semibold text-[#025033] bg-white border border-[#E5EAE7] rounded-xl hover:bg-[#F9FAF8] transition-colors shadow-sm"
          >
            Export list
          </button>

          <button
            type="button"
            onClick={handleAskCourier}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#025033] hover:bg-[#033E28] rounded-xl transition-colors shadow-sm flex items-center gap-1.5"
          >
            Ask courier for status
          </button>
        </div>
      </div>

      {/* Hero Banner: Quarantine Isolation Container */}
      <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-2xl p-6 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Metrics (3 Primary Columns) */}
          <div className="lg:col-span-7 grid grid-cols-3 divide-x divide-[#FCD34D]/60 pr-2">
            <div className="pr-4">
              <div className="text-xs font-bold tracking-wider text-[#92400E] uppercase">UNRESOLVED VALUE</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#78350F] mt-1">
                {sym}{formatTaka(summary.total_unresolved_poisha)}
              </div>
            </div>
            <div className="px-4">
              <div className="text-xs font-bold tracking-wider text-[#92400E] uppercase">ITEMS</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#78350F] mt-1">
                {summary.count}
              </div>
            </div>
            <div className="pl-4">
              <div className="text-xs font-bold tracking-wider text-[#92400E] uppercase">OLDEST</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-[#78350F] mt-1">
                {summary.oldest_days || 0} days
              </div>
            </div>
          </div>

          {/* Right Callout Text */}
          <div className="lg:col-span-5 text-xs text-[#92400E] leading-relaxed border-t lg:border-t-0 lg:border-l lg:border-[#FCD34D]/60 pt-4 lg:pt-0 lg:pl-6">
            None of this money is in your net profit of{' '}
            <span className="font-bold text-[#78350F]">{sym}{formatTaka(netProfitPoisha)}</span>. It stays out until you give
            each item a reason. Resolving an item posts it to the ledger straight away.
          </div>
        </div>
      </div>

      {/* Discrepancy Type Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: 'all', label: 'All', count: typeCounts.all },
          { key: 'stuck_parcel', label: 'Stuck parcels', count: typeCounts.stuck_parcel },
          { key: 'short_settlement', label: 'Short settlement', count: typeCounts.short_settlement },
          { key: 'zero_settlement', label: 'Zero-value delivery', count: typeCounts.zero_settlement },
          { key: 'unsettled_cod', label: 'Unsettled COD', count: typeCounts.unsettled_cod },
          { key: 'unmatched_expense', label: 'Unmatched expense', count: typeCounts.unmatched_expense },
          { key: 'product_without_price', label: 'No cost price', count: typeCounts.product_without_price },
          { key: 'duplicate_order', label: 'Duplicate order', count: typeCounts.duplicate_order },
          { key: 'missing_parcel', label: 'Lost parcel', count: typeCounts.missing_parcel },
        ].map(filter => (
          <button
            key={filter.key}
            type="button"
            onClick={() => {
              setSelectedTypeFilter(filter.key);
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all ${
              selectedTypeFilter === filter.key
                ? 'bg-[#025033] text-white border-[#025033] shadow-sm'
                : 'bg-white text-[#374151] border-[#E5EAE7] hover:bg-[#F9FAF8]'
            }`}
          >
            {filter.label} <span className="opacity-80 font-normal">({filter.count})</span>
          </button>
        ))}
      </div>

      {/* Unresolved Items Table Card */}
      <div className="bg-white rounded-2xl border border-[#E5EAE7] shadow-sm overflow-hidden">
        {/* Table Subheader */}
        <div className="p-5 border-b border-[#E5EAE7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-[#FAFCF9]">
          <div>
            <h2 className="text-base font-bold text-[#111827]">Unresolved items</h2>
            <p className="text-xs text-[#6B7280]">
              Sorted by age, oldest first · showing {paginatedItems.length} of {filteredItems.length}
            </p>
          </div>
          <div className="text-xs text-[#6B7280]">
            Courier API · sheet upload · {new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>

        {/* Table Container */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#FAFCF9] text-xs font-bold text-slate-600 uppercase tracking-wider border-b border-[#E5EAE7]">
              <tr>
                <th scope="col" className="px-6 py-3.5">TYPE</th>
                <th scope="col" className="px-6 py-3.5">ORDER / SKU</th>
                <th scope="col" className="px-6 py-3.5">CUSTOMER</th>
                <th scope="col" className="px-6 py-3.5 text-right">VALUE</th>
                <th scope="col" className="px-6 py-3.5 text-right">AGE</th>
                <th scope="col" className="px-6 py-3.5 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAE7]">
              {loading && paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-xs text-[#6B7280]">
                    Loading unresolved items...
                  </td>
                </tr>
              ) : loadError && paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-6">
                    <ErrorCard compact message={loadError} onDismiss={() => setLoadError(null)} />
                  </td>
                </tr>
              ) : paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-xs text-[#6B7280]">
                    No unresolved discrepancies. All courier deliveries, settlements, and product costs are currently balanced in the ledger.
                  </td>
                </tr>
              ) : (
                paginatedItems.map(item => {
                  const isExpanded = expandedId === item.id;
                  const isOld = item.age_days > 30;

                  return (
                    <React.Fragment key={item.id}>
                      <tr className={`hover:bg-[#FAFCF9] transition-colors ${isExpanded ? 'bg-[#FAFCF9]' : ''}`}>
                        {/* TYPE */}
                        <td className="px-6 py-4">{renderTypePill(item.type)}</td>

                        {/* ORDER / SKU */}
                        <td className="px-6 py-4 font-mono font-medium text-[#111827]">
                          <span className="px-2 py-0.5 rounded-md bg-[#F3F4F6] text-[#374151] border border-[#E5EAE7]">
                            {item.order_ref || item.product_sku || `EXC-${item.id}`}
                          </span>
                        </td>

                        {/* CUSTOMER */}
                        <td className="px-6 py-4 font-medium text-[#111827]">
                          {item.customer_name || '—'}
                        </td>

                        {/* VALUE */}
                        <td className="px-6 py-4 text-right font-semibold text-[#111827] font-mono tabular-nums whitespace-nowrap">
                          {item.value_poisha === 0 && item.details?.expected_taka ? (
                            <div>
                              <span>{sym}0</span>
                              <div className="text-[10px] text-[#6B7280] font-sans font-normal">
                                expected {sym}{item.details.expected_taka}
                              </div>
                            </div>
                          ) : (
                            `${sym}${formatTaka(item.value_poisha)}`
                          )}
                        </td>

                        {/* AGE */}
                        <td className="px-6 py-4 text-right tabular-nums whitespace-nowrap">
                          <span className={isOld ? 'text-[#DC2626] font-bold' : 'text-[#4B5563]'}>
                            {item.age_days} d
                          </span>
                        </td>

                        {/* ACTION */}
                        <td className="px-6 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleToggleExpand(item)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                              isExpanded
                                ? 'bg-[#025033] text-white border-[#025033]'
                                : 'bg-white text-[#025033] border-[#E5EAE7] hover:bg-[#F9FAF8]'
                            }`}
                          >
                            {isExpanded ? 'Close' : 'Give a reason'}
                          </button>
                        </td>
                      </tr>

                      {/* Inline Resolution Drawer (Row Expansion) */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="px-6 py-4 bg-[#F8FAF8] border-b border-[#E5EAE7]">
                            <div className="p-5 bg-white rounded-xl border border-[#E5EAE7] shadow-sm space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 pb-3 border-b border-[#E5EAE7]">
                                <div>
                                  <h4 className="text-sm font-bold text-[#111827]">
                                    {item.type === 'product_without_price' || item.type === 'missing_cost'
                                      ? `Enter purchase cost price for ${item.product_sku || item.order_ref || `Product #${item.product_id}`}`
                                      : item.type === 'unmatched_expense'
                                      ? `Categorize ${sym}${formatTaka(item.value_poisha)} unmatched expense`
                                      : item.type === 'stuck_parcel'
                                      ? `Resolve stuck parcel ${item.order_ref || `Order #${item.order_id}`} (${item.age_days} days in transit)`
                                      : item.type === 'zero_settlement'
                                      ? `Why did ${item.courier || 'courier'} settle ${sym}0 on delivered ${item.order_ref || `Order #${item.order_id}`}?`
                                      : item.type === 'unsettled_cod'
                                      ? `Follow up ${sym}${formatTaka(item.value_poisha)} unsettled COD on ${item.order_ref || `Order #${item.order_id}`}`
                                      : item.type === 'duplicate_order'
                                      ? `Confirm whether ${item.order_ref || `Order #${item.order_id}`} is a duplicate order`
                                      : item.type === 'missing_parcel'
                                      ? `Resolve missing parcel consignment ${item.order_ref || item.id}`
                                      : `Why is ${sym}${formatTaka(item.value_poisha)} missing on ${item.order_ref || `Order #${item.order_id}`}?`}
                                  </h4>
                                    <p className="text-xs text-[#6B7280] tabular-nums">
                                      {item.type === 'short_settlement'
                                        ? `Order value ${sym}${item.order_total_taka ?? '—'} · Settled ${sym}${item.settled_total_taka ?? '—'} · Difference ${sym}${formatTaka(item.value_poisha)}`
                                        : `${item.type.replace(/_/g, ' ')} · At risk ${sym}${formatTaka(item.value_poisha)} · Age ${item.age_days}d`}
                                    </p>
                                </div>
                                <span className="text-[11px] text-[#6B7280] bg-[#F3F4F6] px-2.5 py-1 rounded-full border border-[#E5EAE7] self-start sm:self-auto">
                                  {item.courier || 'system check'}
                                </span>
                              </div>

                              {item.type === 'short_settlement' ? (
                                <div>
                                  <label className="block text-[11px] font-bold text-[#6B7280] uppercase tracking-wider mb-2">
                                    PICK A REASON
                                  </label>
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <label
                                      className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                                        selectedReason === 'partial_delivery'
                                          ? 'bg-[#E6F7EF] border-[#025033] ring-1 ring-[#025033]'
                                          : 'bg-white border-[#E5EAE7] hover:border-[#D1D5DB]'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2">
                                        <input
                                          type="radio"
                                          name={`reason-${item.id}`}
                                          value="partial_delivery"
                                          checked={selectedReason === 'partial_delivery'}
                                          onChange={() => setSelectedReason('partial_delivery')}
                                          className="mt-0.5 text-[#025033] focus:ring-[#025033]"
                                        />
                                        <div>
                                          <div className="font-semibold text-xs text-[#111827]">
                                            Partial delivery — customer took some items
                                          </div>
                                          <div className="text-[11px] text-[#4B5563] mt-1 leading-snug">
                                            Revenue drops to settled amount. COGS is recalculated on the items kept.
                                          </div>
                                        </div>
                                      </div>
                                    </label>

                                    <label
                                      className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                                        selectedReason === 'delivery_discount'
                                          ? 'bg-[#E6F7EF] border-[#025033] ring-1 ring-[#025033]'
                                          : 'bg-white border-[#E5EAE7] hover:border-[#D1D5DB]'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2">
                                        <input
                                          type="radio"
                                          name={`reason-${item.id}`}
                                          value="delivery_discount"
                                          checked={selectedReason === 'delivery_discount'}
                                          onChange={() => setSelectedReason('delivery_discount')}
                                          className="mt-0.5 text-[#025033] focus:ring-[#025033]"
                                        />
                                        <div>
                                          <div className="font-semibold text-xs text-[#111827]">
                                            Discount given at the door
                                          </div>
                                          <div className="text-[11px] text-[#4B5563] mt-1 leading-snug">
                                            {sym}{formatTaka(item.value_poisha)} posts as a sales discount against this order.
                                          </div>
                                        </div>
                                      </div>
                                    </label>

                                    <label
                                      className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                                        selectedReason === 'courier_short'
                                          ? 'bg-[#E6F7EF] border-[#025033] ring-1 ring-[#025033]'
                                          : 'bg-white border-[#E5EAE7] hover:border-[#D1D5DB]'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2">
                                        <input
                                          type="radio"
                                          name={`reason-${item.id}`}
                                          value="courier_short"
                                          checked={selectedReason === 'courier_short'}
                                          onChange={() => setSelectedReason('courier_short')}
                                          className="mt-0.5 text-[#025033] focus:ring-[#025033]"
                                        />
                                        <div>
                                          <div className="font-semibold text-xs text-[#111827]">
                                            Courier settled short — they owe us
                                          </div>
                                          <div className="text-[11px] text-[#4B5563] mt-1 leading-snug">
                                            {sym}{formatTaka(item.value_poisha)} stays receivable from {item.courier || 'courier'} and out of profit.
                                          </div>
                                        </div>
                                      </div>
                                    </label>
                                  </div>
                                </div>
                              ) : (item.type === 'product_without_price' || item.type === 'missing_cost') ? (
                                <div className="max-w-xs space-y-1.5">
                                  <label className="block text-[11px] font-bold text-[#6B7280] uppercase tracking-wider">
                                    Purchase Price ({currency})
                                  </label>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={purchasePriceInput}
                                    onChange={(e) => setPurchasePriceInput(e.target.value)}
                                    placeholder="e.g. 420"
                                    className="w-full px-3 py-2 text-xs bg-[#FAFCF9] border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                                  />
                                </div>
                              ) : item.type === 'unmatched_expense' ? (
                                <div className="max-w-xs space-y-1.5">
                                  <label className="block text-[11px] font-bold text-[#6B7280] uppercase tracking-wider">
                                    Expense Category
                                  </label>
                                  <select
                                    value={expenseHeadInput}
                                    onChange={(e) => setExpenseHeadInput(e.target.value)}
                                    className="w-full px-3 py-2 text-xs bg-[#FAFCF9] border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                                  >
                                    <option value="packaging">Packaging</option>
                                    <option value="rent">Rent</option>
                                    <option value="salary">Salary</option>
                                    <option value="utilities">Internet / Utilities</option>
                                    <option value="software">Software</option>
                                    <option value="transport">Transport</option>
                                    <option value="ad_spend">Ad Spend</option>
                                    <option value="other_expense">Other Expense</option>
                                  </select>
                                </div>
                              ) : (
                                <div>
                                  <label className="block text-[11px] font-bold text-[#6B7280] uppercase tracking-wider mb-2">
                                    CHOOSE RESOLUTION ACTION
                                  </label>
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    {(
                                      item.type === 'stuck_parcel'
                                        ? [
                                            { val: 'mark_delivered', title: 'Mark Delivered', desc: 'Recognize delivery normally from order totals.' },
                                            { val: 'mark_lost', title: 'Mark Lost / Write-off', desc: 'Write off inventory cost against stock loss or courier claim.' },
                                            { val: 'keep_waiting', title: 'Keep Waiting (Snooze 7d)', desc: 'Snooze discrepancy for 7 days while courier completes transit.' },
                                          ]
                                        : item.type === 'zero_settlement'
                                        ? [
                                            { val: 'confirm_free_delivery', title: 'Free Delivery / Gift', desc: 'Void sales & write off goods cost to other expense.' },
                                            { val: 'confirm_exchange', title: 'Product Exchange', desc: 'Return goods to stock with no cash collected.' },
                                            { val: 'courier_error', title: 'Courier Error (Receivable)', desc: 'Convert parked balance into courier receivable.' },
                                            { val: 'file_claim', title: 'File Courier Claim', desc: 'Move balance to courier claims.' },
                                          ]
                                        : item.type === 'unsettled_cod'
                                        ? [
                                            { val: 'confirm_received', title: 'Mark Cash Received', desc: 'Move COD receivable into your default cash account.' },
                                            { val: 'chase', title: 'Flag Overdue & Chase', desc: 'Keep receivable open and mark parcel overdue.' },
                                          ]
                                        : item.type === 'duplicate_order'
                                        ? [
                                            { val: 'confirm_duplicate', title: 'Confirm Duplicate', desc: 'Exclude duplicate order from reporting & reverse advance.' },
                                            { val: 'confirm_genuine', title: 'Genuine Repeat Order', desc: 'Confirm customer placed two separate orders.' },
                                          ]
                                        : [
                                            { val: 'confirm_loss', title: 'Confirm Loss / Record Sale', desc: 'Recognize outside-books delivery from sheet COD.' },
                                            { val: 'file_claim', title: 'File Courier Claim', desc: 'Book firm claim against courier.' },
                                          ]
                                    ).map((opt) => (
                                      <label
                                        key={opt.val}
                                        className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-2 ${
                                          customAction === opt.val
                                            ? 'bg-[#E6F7EF] border-[#025033] ring-1 ring-[#025033]'
                                            : 'bg-white border-[#E5EAE7] hover:border-[#D1D5DB]'
                                        }`}
                                      >
                                        <input
                                          type="radio"
                                          name={`action-${item.id}`}
                                          value={opt.val}
                                          checked={customAction === opt.val}
                                          onChange={() => setCustomAction(opt.val)}
                                          className="mt-0.5 text-[#025033] focus:ring-[#025033]"
                                        />
                                        <div>
                                          <div className="font-semibold text-xs text-[#111827]">{opt.title}</div>
                                          <div className="text-[11px] text-[#4B5563] mt-1 leading-snug">{opt.desc}</div>
                                        </div>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Note Field & Submit Buttons */}
                              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
                                <div className="flex-1 flex items-center gap-2">
                                  <label className="text-xs font-semibold text-[#374151] whitespace-nowrap">Note</label>
                                  <input
                                    type="text"
                                    value={resolutionNote}
                                    onChange={(e) => setResolutionNote(e.target.value)}
                                    placeholder="Rider says customer refused 1 of 3 items"
                                    className="w-full px-3 py-1.5 text-xs bg-[#FAFCF9] border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                                  />
                                </div>
                                <div className="flex items-center gap-2 self-end sm:self-auto">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedId(null)}
                                    className="px-3.5 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827]"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isResolving}
                                    onClick={() => handleResolveSubmit(item)}
                                    className="px-4 py-1.5 text-xs font-semibold text-white bg-[#025033] hover:bg-[#033E28] rounded-xl transition-colors disabled:opacity-50 shadow-sm"
                                  >
                                    {isResolving ? 'Saving...' : 'Save reason'}
                                  </button>
                                </div>
                              </div>

                              <div className="text-[11px] text-[#6B7280] italic">
                                Until a reason is saved, this {sym}{formatTaka(item.value_poisha)} is not revenue, not a loss and not in net profit. Saving posts it tonight and the entry keeps your name against it.
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer & Pagination */}
        <div className="p-4 border-t border-[#E5EAE7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-[#FAFCF9] text-xs">
          <div className="text-[#6B7280] leading-relaxed">
            Nothing on this screen counts in profit. Clearing all {summary.count} items would move{' '}
            <span className="font-semibold text-[#111827]">{sym}{formatTaka(summary.total_unresolved_poisha)}</span> into the ledger — up or down, we do not guess which.
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="px-3 py-1 rounded-lg border border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs font-medium text-[#4B5563]">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded-lg border border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
