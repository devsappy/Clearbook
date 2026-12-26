'use strict';
'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { api, newIdempotencyKey } from '@/lib/api';
import { downloadCsvFile, formatMoneyNumber } from '@/lib/exportCsv';
import { useCurrency } from '@/lib/currencyContext';
import { useEscapeKey } from '@/lib/useEscapeKey';
import { Order, OrderDetailExtended } from '@/types';
import { getSourceTag } from '@/lib/sourceTags';
import { ErrorCard } from '@/components/ui/toast';
import {
  ArrowRightLeft,
  Calendar,
  Ellipsis,
  Kanban,
  List,
  Plus,
} from 'lucide-react';

type KanbanStatus = 'placed' | 'in_transit' | 'delivered' | 'returned';

const KANBAN_COLS: Array<{ id: KanbanStatus; label: string; dot: string }> = [
  { id: 'placed', label: 'Placed', dot: 'var(--fy-hatch)' },
  { id: 'in_transit', label: 'In transit', dot: '#e8a317' },
  { id: 'delivered', label: 'Delivered', dot: 'var(--fy-600)' },
  { id: 'returned', label: 'Returned', dot: 'var(--fy-rose)' },
];

interface OrdersViewProps {
  onRefreshParent?: () => void;
  onOpenOrderModal?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  initialSearch?: string;
}

export function OrdersView({ onRefreshParent, onOpenOrderModal, showToast, initialSearch = '' }: OrdersViewProps) {
  const { currency, symbol } = useCurrency();
  const sym = symbol.trim();
  const formatTaka = (val?: number | null) => formatMoneyNumber(val, currency);
  const [orders, setOrders] = useState<Order[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // View mode & filters
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedCourier, setSelectedCourier] = useState<string>('all');
  const [timeRange, setTimeRange] = useState<'this_month' | 'quarter' | 'year'>('this_month');
  const [dragOrderId, setDragOrderId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<KanbanStatus | null>(null);
  const [menuOrderId, setMenuOrderId] = useState<number | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);

  // Selected Order for Slide-Over Drawer
  const [selectedOrder, setSelectedOrder] = useState<OrderDetailExtended | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Offline Order Creation Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  useEscapeKey(Boolean(selectedOrder) || isAddModalOpen, () => {
    setSelectedOrder(null);
    setIsAddModalOpen(false);
  });
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newCourier, setNewCourier] = useState('pathao');
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState(1);
  const [newItemPrice, setNewItemPrice] = useState(1000);
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);
  const orderIdemKeyRef = useRef<string>('');

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.append('q', searchQuery.trim());
      if (selectedStatus !== 'all') params.append('status', selectedStatus);
      if (selectedCourier !== 'all') params.append('courier', selectedCourier);

      const now = new Date();
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (timeRange === 'this_month') {
        params.append('from', fmt(new Date(now.getFullYear(), now.getMonth(), 1)));
      } else if (timeRange === 'quarter') {
        const qStart = Math.floor(now.getMonth() / 3) * 3;
        params.append('from', fmt(new Date(now.getFullYear(), qStart, 1)));
      } else if (timeRange === 'year') {
        params.append('from', `${now.getFullYear()}-01-01`);
      }
      params.append('to', fmt(now));

      const data = await api.get<{ rows?: Order[]; pagination?: { total?: number } }>(`/api/orders?${params.toString()}`);
      setOrders(data.rows || []);
      setTotalCount(data.pagination?.total || (data.rows ? data.rows.length : 0));
    } catch (err: any) {
      const msg = err?.message || 'Error loading orders';
      setLoadError(msg);
      if (showToast) showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedStatus, selectedCourier, timeRange, showToast]);

  const fetchOrderDetail = async (orderId: number) => {
    try {
      setLoadingDetail(true);
      const data = await api.get<OrderDetailExtended>(`/api/orders/${orderId}`);
      setSelectedOrder(data);
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to load order details', 'error');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    setSearchQuery(initialSearch || '');
  }, [initialSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchOrders();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchOrders]);

  const inTransitCount = useMemo(() => {
    return orders.filter(o => o.status === 'in_transit').length;
  }, [orders]);

  const handleRowClick = (order: Order) => {
    if (selectedOrder?.id === order.id) {
      setSelectedOrder(null);
    } else {
      fetchOrderDetail(order.id);
    }
  };

  const handleMoveStatus = async (order: Order, nextStatus: KanbanStatus) => {
    setMenuOrderId(null);
    if (order.status === nextStatus || updatingOrderId === order.id) return;
    const prevOrders = orders;
    setUpdatingOrderId(order.id);
    setOrders((list) => list.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)));
    try {
      await api.put(`/api/orders/${order.id}/status`, { status: nextStatus });
      showToast?.(`Order ${order.external_id || `#${order.id}`} moved to ${nextStatus.replace('_', ' ')}`, 'success');
      await fetchOrders();
      onRefreshParent?.();
    } catch (err: unknown) {
      setOrders(prevOrders);
      showToast?.(err instanceof Error ? err.message : 'Failed to update order status', 'error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleCreateOfflineOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmittingNew(true);
      const payload = {
        customer_name: newCustomerName.trim() || 'Offline Customer',
        customer_phone: newCustomerPhone.trim(),
        address: newAddress.trim() || 'Dhaka',
        courier: newCourier,
        items: [
          {
            name: newItemName.trim() || 'Custom Order Item',
            qty: Number(newItemQty),
            unit_price: Number(newItemPrice),
          },
        ],
      };

      const idemKey = orderIdemKeyRef.current || newIdempotencyKey('ord');
      orderIdemKeyRef.current = idemKey;
      await api.post('/api/orders', payload, { idempotencyKey: idemKey });
      orderIdemKeyRef.current = '';
      if (showToast) showToast('Order created successfully', 'success');
      setIsAddModalOpen(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setNewAddress('');
      setNewItemName('');
      fetchOrders();
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Error creating order', 'error');
    } finally {
      setIsSubmittingNew(false);
    }
  };

  const handleExport = () => {
    if (orders.length === 0) {
      if (showToast) showToast('No orders to export', 'info');
      return;
    }
    const headers = ['Order ID', 'Date', 'Customer', 'Courier', `Total (${currency})`, 'Status', `Profit (${currency})`];
    const rows = orders.map(o => [
      o.external_id || `ORD-${o.id}`,
      o.order_date,
      o.customer_name || '',
      o.courier || '',
      o.total ? (o.total / 100).toFixed(2) : '0',
      o.status,
      (o as any).profit_taka ?? (o.status === 'delivered' ? 'Restricted' : 'not a sale yet'),
    ]);
    downloadCsvFile(`orders_export_${new Date().toISOString().split('T')[0]}.csv`, headers, rows);
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'delivered':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0]">
            Delivered
          </span>
        );
      case 'returned':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]">
            Returned
          </span>
        );
      case 'in_transit':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]">
            In transit
          </span>
        );
      case 'placed':
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#D97706] border border-[#FDE68A]">
            Placed
          </span>
        );
    }
  };

  const renderProfitBadge = (order: Order) => {
    const profitTaka = (order as any).profit_taka;
    const status = order.status;

    if (status === 'delivered') {
      if (profitTaka === null || profitTaka === undefined) {
        return <span className="text-slate-400 italic text-xs">Restricted</span>;
      }
      return (
        <span className={`font-mono tabular-nums font-semibold ${profitTaka >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
          {profitTaka >= 0 ? `+${sym}${formatTaka(profitTaka)}` : `-${sym}${formatTaka(Math.abs(profitTaka))}`}
        </span>
      );
    }

    if (status === 'returned') {
      if (profitTaka === null || profitTaka === undefined) {
        return <span className="text-slate-400 italic text-xs">Restricted</span>;
      }
      const val = profitTaka ? Math.abs(profitTaka) : 0;
      return (
        <span className="font-mono tabular-nums font-semibold text-[#B91C1C]">
          -{sym}{formatTaka(val)}
        </span>
      );
    }

    return (
      <span className="text-[#64748B] italic text-xs">
        not a sale yet
      </span>
    );
  };

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header & Meta Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111827]">Orders</h1>
          <p className="text-sm text-[#4B5563] mt-0.5">
            {totalCount} placed{timeRange === 'this_month' ? ' this month' : timeRange === 'quarter' ? ' this quarter' : timeRange === 'year' ? ' this year' : ''} · courier status last synced{' '}
            {new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Fernly Segmented View Switcher: Board | Table */}
          <div className="inline-flex items-center rounded-full bg-card border border-border p-1 shadow-sm">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                viewMode === 'board' ? 'fy-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                viewMode === 'table' ? 'fy-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
          </div>

          {/* Period Selector */}
          <div className="inline-flex items-center bg-card border border-border rounded-full p-1 shadow-sm">
            {(['this_month', 'quarter', 'year'] as const).map(p => (
              <button
                key={p}
                type="button"
                onClick={() => setTimeRange(p)}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                  timeRange === p ? 'fy-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {p === 'this_month' ? 'This month' : p === 'quarter' ? 'Quarter' : 'Year'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="fy-ghost px-3.5 py-2 text-xs font-semibold rounded-full transition-colors shadow-sm"
          >
            Export
          </button>

          <button
            type="button"
            onClick={() => (onOpenOrderModal ? onOpenOrderModal() : setIsAddModalOpen(true))}
            className="fy-primary px-4 py-2 text-xs font-semibold rounded-full transition-colors shadow-sm flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Add offline order
          </button>
        </div>
      </div>

      {/* Main Container: Kanban Board / Orders Table + Slide-Over Drawer */}
      <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className={`${selectedOrder ? 'lg:col-span-8' : 'lg:col-span-12'} transition-all duration-200 flex flex-col gap-4`}>
          {/* Multi-Filter Bar */}
          <div className="bg-card rounded-[20px] border border-border/70 shadow-[var(--fy-shadow)] p-3.5 grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search order ID or customer"
                className="w-full text-sm px-4 py-2 border border-border rounded-full bg-muted text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--fy-600)]"
              />
            </div>

            <div>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-muted border border-border rounded-full text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--fy-600)]"
              >
                <option value="all">Status: All statuses</option>
                <option value="delivered">Delivered</option>
                <option value="in_transit">In transit</option>
                <option value="returned">Returned</option>
                <option value="placed">Placed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            <div>
              <select
                value={selectedCourier}
                onChange={(e) => setSelectedCourier(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-muted border border-border rounded-full text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--fy-600)]"
              >
                <option value="all">Courier: All couriers</option>
                <option value="pathao">Pathao</option>
                <option value="steadfast">Steadfast</option>
                <option value="redx">RedX</option>
                <option value="cash_others">Cash / Others</option>
              </select>
            </div>
          </div>

          {viewMode === 'board' ? (
            <div className="fy-kanban fy-noscroll">
              {KANBAN_COLS.map((col) => {
                const colOrders = orders.filter((o) =>
                  col.id === 'returned' ? o.status === 'returned' || o.status === 'cancelled' : o.status === col.id
                );
                const isOver = overCol === col.id;
                return (
                  <section
                    key={col.id}
                    aria-label={col.label}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOverCol(col.id);
                    }}
                    onDragLeave={() => setOverCol((cur) => (cur === col.id ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOverCol(null);
                      const dropped = orders.find((o) => o.id === dragOrderId);
                      setDragOrderId(null);
                      if (dropped) handleMoveStatus(dropped, col.id);
                    }}
                    className={`rounded-[20px] p-3.5 transition-colors ${
                      isOver
                        ? 'bg-[var(--fy-soft)] shadow-[inset_0_0_0_2px_var(--fy-400)]'
                        : 'bg-[color-mix(in_srgb,hsl(var(--card))_72%,transparent)] shadow-[inset_0_0_0_1px_hsl(var(--border))]'
                    }`}
                  >
                    <header className="mb-3 flex items-center gap-2 px-1">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ background: col.dot }}
                      />
                      <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-foreground">
                        {col.label}
                      </h2>
                      <span className="ml-auto min-w-7 rounded-full bg-card px-2 py-0.5 text-center text-[12px] font-semibold text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]">
                        {colOrders.length}
                      </span>
                    </header>

                    <div className="flex flex-col gap-2.5">
                      {loading && orders.length === 0 ? (
                        <div className="rounded-[14px] px-3 py-6 text-center text-xs text-muted-foreground">
                          Loading orders...
                        </div>
                      ) : colOrders.length === 0 ? (
                        <p className="rounded-[14px] px-3 py-6 text-center text-[12.5px] text-[var(--fy-faint)] shadow-[inset_0_0_0_1.5px_hsl(var(--border))]">
                          {searchQuery ? 'No matches here' : 'Drop an order here'}
                        </p>
                      ) : (
                        colOrders.map((order) => {
                          const srcTag = getSourceTag(order.source, order.courier);
                          const isSelected = selectedOrder?.id === order.id;
                          return (
                            <article
                              key={order.id}
                              draggable
                              onDragStart={() => setDragOrderId(order.id)}
                              onDragEnd={() => {
                                setDragOrderId(null);
                                setOverCol(null);
                              }}
                              onClick={() => handleRowClick(order)}
                              className={`relative cursor-pointer rounded-[16px] bg-card p-3.5 transition-shadow hover:shadow-[var(--fy-pop)] ${
                                isSelected
                                  ? 'ring-2 ring-[var(--fy-600)] shadow-[var(--fy-pop)]'
                                  : 'shadow-[var(--fy-shadow)]'
                              } ${dragOrderId === order.id ? 'opacity-60' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold border ${srcTag.className}`}
                                >
                                  {srcTag.label}
                                </span>
                                <div className="relative" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => setMenuOrderId((cur) => (cur === order.id ? null : order.id))}
                                    aria-label="Move order status"
                                    className="fy-focus grid h-7 w-7 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition"
                                  >
                                    <Ellipsis className="w-4 h-4" />
                                  </button>
                                  {menuOrderId === order.id && (
                                    <div className="absolute right-0 top-full mt-1 z-40 w-40 rounded-[14px] bg-card p-1.5 shadow-[var(--fy-pop)]">
                                      <p className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                                        <ArrowRightLeft className="w-3 h-3" /> Move to
                                      </p>
                                      {KANBAN_COLS.map((target) => (
                                        <button
                                          key={target.id}
                                          type="button"
                                          disabled={order.status === target.id}
                                          onClick={() => handleMoveStatus(order, target.id)}
                                          className={`flex w-full items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-[12.5px] font-medium transition ${
                                            order.status === target.id
                                              ? 'bg-[var(--fy-soft)] text-[var(--fy-strong)]'
                                              : 'text-foreground hover:bg-muted'
                                          }`}
                                        >
                                          <span
                                            className="h-2 w-2 rounded-full"
                                            style={{ background: target.dot }}
                                          />
                                          <span>{target.label}</span>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <h3 className="mt-2 text-[14.5px] font-semibold leading-snug text-foreground truncate">
                                {order.customer_name || 'Walk-in Customer'}
                              </h3>
                              <p className="text-[11.5px] font-mono text-[var(--fy-text)] mt-0.5">
                                {order.external_id || `ORD-${order.id}`}
                              </p>

                              <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center justify-between gap-2 text-[12px]">
                                <span className="inline-flex items-center gap-1 text-muted-foreground">
                                  <Calendar className="w-3 h-3" />
                                  {order.order_date}
                                </span>
                                <span className="font-mono font-bold text-foreground">
                                  {sym}{formatTaka(order.total / 100)}
                                </span>
                              </div>
                            </article>
                          );
                        })
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="bg-card rounded-[20px] border border-border/70 shadow-[var(--fy-shadow)] overflow-hidden">
              {/* Orders Table */}
              <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#FAFCF9] text-xs font-bold text-slate-600 uppercase tracking-wider border-b border-[#E5EAE7]">
                  <tr>
                    <th scope="col" className="px-5 py-3.5">ORDER ID</th>
                    <th scope="col" className="px-5 py-3.5">DATE</th>
                    <th scope="col" className="px-5 py-3.5">CUSTOMER</th>
                    <th scope="col" className="px-5 py-3.5">COURIER</th>
                    <th scope="col" className="px-5 py-3.5 text-right">VALUE</th>
                    <th scope="col" className="px-5 py-3.5">STATUS</th>
                    <th scope="col" className="px-5 py-3.5 text-right">PROFIT ON ORDER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EAE7]">
                  {loading && orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-xs text-[#6B7280]">
                        Loading orders...
                      </td>
                    </tr>
                  ) : loadError && orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-6">
                        <ErrorCard compact message={loadError} onDismiss={() => setLoadError(null)} />
                      </td>
                    </tr>
                  ) : orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-12 text-center text-xs text-[#6B7280]">
                        No orders match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    orders.map(order => {
                      const isSelected = selectedOrder?.id === order.id;
                      const srcTag = getSourceTag(order.source, order.courier);

                      return (
                        <tr
                          key={order.id}
                          onClick={() => handleRowClick(order)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#E6F7EF] hover:bg-[#D8F2E5]'
                              : 'hover:bg-[#FAFCF9]'
                          }`}
                        >
                          {/* ORDER ID */}
                          <td className="px-5 py-3.5 font-mono font-bold text-[#025033]">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span>{order.external_id || `ORD-${order.id}`}</span>
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-full font-sans text-[10px] font-bold border ${srcTag.className}`}
                              >
                                {srcTag.label}
                              </span>
                            </div>
                          </td>

                          {/* DATE */}
                          <td className="px-5 py-3.5 text-[#4B5563]">
                            {order.order_date}
                          </td>

                          {/* CUSTOMER */}
                          <td className="px-5 py-3.5 font-medium text-[#111827]">
                            {order.customer_name || 'Walk-in'}
                          </td>

                          {/* COURIER */}
                          <td className="px-5 py-3.5 text-[#4B5563]">
                            {order.courier ? order.courier.charAt(0).toUpperCase() + order.courier.slice(1) : 'Over Counter'}
                          </td>

                          {/* VALUE */}
                          <td className="px-5 py-3.5 text-right font-semibold text-[#111827] font-mono tabular-nums whitespace-nowrap">
                            {sym}{formatTaka(order.total / 100)}
                          </td>

                          {/* STATUS */}
                          <td className="px-5 py-3.5">{renderStatusBadge(order.status)}</td>

                          {/* PROFIT ON ORDER */}
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">{renderProfitBadge(order)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Bar */}
            <div className="p-4 border-t border-[#E5EAE7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-[#FAFCF9] text-xs">
              <div className="text-[#6B7280]">
                Profit appears only after delivery. Returned orders carry their return charge as a loss.{' '}
                {inTransitCount} {inTransitCount === 1 ? 'order' : 'orders'} in transit are not in revenue.
              </div>
              <div className="text-[#4B5563] font-medium self-end sm:self-auto">
                {orders.length} of {totalCount}
              </div>
            </div>
          </div>
          )}
        </div>

        {/* Slide-Over Order Detail Drawer (4 of 12 columns on lg) */}
        {(selectedOrder || loadingDetail) && (
          <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E5EAE7] shadow-xl overflow-hidden sticky top-6">
            {loadingDetail ? (
              <div className="p-8 text-center text-xs text-[#6B7280]">
                Loading order details...
              </div>
            ) : selectedOrder ? (
              <>
                {/* Drawer Header */}
                <div className="p-4 border-b border-[#E5EAE7] flex items-center justify-between bg-[#FAFCF9]">
                  <div>
                    <h3 className="font-mono font-bold text-sm text-[#025033]">
                      {selectedOrder.external_id || `ORD-${selectedOrder.id}`}
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      {selectedOrder.customer_name || 'Customer'} · {selectedOrder.courier || 'Counter'} · {selectedOrder.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="px-2.5 py-1 text-xs font-medium text-[#4B5563] hover:text-[#111827] border border-[#E5EAE7] rounded-lg bg-white"
                  >
                    Close
                  </button>
                </div>

                <div className="p-4 space-y-5 text-xs max-h-[calc(100vh-220px)] overflow-y-auto">
              {/* Section 1: LINE ITEMS */}
              <div>
                <div className="text-[11px] font-bold text-[#6B7280] uppercase tracking-wider mb-2">
                  LINE ITEMS
                </div>
                <div className="space-y-2">
                  {(selectedOrder.line_items || []).map((it, idx) => (
                    <div key={idx} className="p-2.5 bg-[#FAFCF9] rounded-xl border border-[#E5EAE7]">
                      <div className="flex justify-between items-start">
                        <div className="font-semibold text-[#111827]">{it.product_name}</div>
                        <div className="font-bold text-[#111827]">{sym}{it.line_total.toLocaleString()}</div>
                      </div>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-mono text-[#4B5563] border border-[#D1D5DB]">
                          {it.sku || 'SKU'}
                        </span>
                        {it.product_source && (() => {
                          const pTag = getSourceTag(it.product_source, selectedOrder.courier);
                          return (
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${pTag.className}`}>
                              {pTag.label}
                            </span>
                          );
                        })()}
                        <span className="text-[11px] text-[#6B7280] tabular-nums">
                          {it.qty} × {sym}{it.unit_price}
                          {it.unit_cost !== null && it.unit_cost !== undefined
                            ? ` · cost ${sym}${it.unit_cost} (${it.cost_date_label || 'dated price'})`
                            : ' · cost restricted'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 2: STATUS TIMELINE */}
              <div>
                <div className="text-[11px] font-bold text-[#6B7280] uppercase tracking-wider mb-2">
                  STATUS TIMELINE
                </div>
                <div className="relative pl-5 space-y-3 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-[#CAE4D8]">
                  {(selectedOrder.timeline || []).map((step, idx) => (
                    <div key={idx} className="relative">
                      <div
                        className={`absolute -left-5 top-1 w-2.5 h-2.5 rounded-full ${
                          step.completed ? 'bg-[#025033]' : 'bg-[#D1D5DB]'
                        }`}
                      ></div>
                      <div className="font-semibold text-[#111827]">{step.label}</div>
                      <div className="text-[11px] text-[#6B7280]">{step.timestamp || 'Pending'}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 3: COURIER CHARGES */}
              <div>
                <div className="text-[11px] font-bold text-[#6B7280] uppercase tracking-wider mb-2">
                  COURIER CHARGES
                </div>
                <div className="space-y-1.5 p-3 bg-[#FAFCF9] rounded-xl border border-[#E5EAE7]">
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Delivery charge</span>
                    <span className="text-[#DC2626] font-medium">
                      -{sym}{selectedOrder.courier_charges_breakdown?.delivery_charge ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">COD fee</span>
                    <span className="text-[#DC2626] font-medium">
                      -{sym}{selectedOrder.courier_charges_breakdown?.cod_fee || 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Return charge</span>
                    <span className={selectedOrder.status === 'returned' ? 'text-[#DC2626] font-medium' : 'text-[#6B7280] italic'}>
                      {selectedOrder.status === 'returned'
                        ? `-${sym}${selectedOrder.courier_charges_breakdown?.return_fee ?? 0}`
                        : 'no return leg on this order'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Section 4: PROFIT ON THIS ORDER (Waterfall) */}
              <div>
                <div className="text-[11px] font-bold text-[#6B7280] uppercase tracking-wider mb-2">
                  PROFIT ON THIS ORDER
                </div>
                <div className="space-y-1.5 p-3 bg-[#FAFCF9] rounded-xl border border-[#E5EAE7]">
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Delivered value</span>
                    <span className="text-[#10B981] font-semibold font-mono tabular-nums">
                      {sym}{selectedOrder.waterfall?.delivered_value || 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Cost of goods sold</span>
                    <span className="text-[#DC2626] font-medium font-mono tabular-nums">
                      {selectedOrder.waterfall?.cogs === null || selectedOrder.waterfall?.cogs === undefined
                        ? 'Restricted'
                        : `-${sym}${selectedOrder.waterfall.cogs}`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Courier charges</span>
                    <span className="text-[#DC2626] font-medium font-mono tabular-nums">
                      -{sym}{selectedOrder.waterfall?.courier_charges || 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Packaging</span>
                    <span className="text-[#DC2626] font-medium font-mono tabular-nums">
                      -{sym}{selectedOrder.waterfall?.packaging || 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#4B5563]">Ad spend mapped to these SKUs</span>
                    <span className="text-[#DC2626] font-medium font-mono tabular-nums">
                      -{sym}{selectedOrder.waterfall?.ad_spend || 0}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Pinned Bottom Banner */}
            <div className="p-4 bg-[#0B3B24] text-white flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider">NET ON THIS ORDER</span>
              <span className="font-extrabold text-base font-mono tabular-nums">
                {selectedOrder.waterfall?.net_profit !== null && selectedOrder.waterfall?.net_profit !== undefined ? (
                  selectedOrder.waterfall.net_profit >= 0
                    ? `+${sym}${selectedOrder.waterfall.net_profit.toLocaleString()}`
                    : `-${sym}${Math.abs(selectedOrder.waterfall.net_profit).toLocaleString()}`
                ) : selectedOrder.status === 'delivered' || selectedOrder.status === 'returned' ? (
                  'Restricted'
                ) : (
                  'not a sale yet'
                )}
              </span>
            </div>
          </>
          ) : null}
        </div>
      )}
    </div>

      {/* Add Offline Order Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-[#E5EAE7]">
            <h3 className="text-base font-bold text-[#111827] mb-1">Add Offline Order</h3>
            <p className="text-xs text-[#6B7280] mb-4">
              Enter customer and product details for offline / phone orders.
            </p>

            <form onSubmit={handleCreateOfflineOrder} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-[#374151] mb-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="e.g. Alex Rivera"
                  className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={newCustomerPhone}
                    onChange={(e) => setNewCustomerPhone(e.target.value)}
                    placeholder="+1 555-014-8820"
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Courier</label>
                  <select
                    value={newCourier}
                    onChange={(e) => setNewCourier(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033] bg-white"
                  >
                    <option value="pathao">Pathao</option>
                    <option value="steadfast">Steadfast</option>
                    <option value="redx">RedX</option>
                    <option value="cash_others">Cash / Others</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1">Shipping Address</label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="e.g. Mirpur, Dhaka"
                  className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                />
              </div>

              <div className="pt-2 border-t border-[#E5EAE7]">
                <label className="block font-semibold text-[#374151] mb-1">Item Description</label>
                <input
                  type="text"
                  required
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="e.g. Cotton Kurti — Blue"
                  className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    value={newItemQty}
                    onChange={(e) => setNewItemQty(Number(e.target.value))}
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Price ({sym})</label>
                  <input
                    type="number"
                    min={0}
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(Number(e.target.value))}
                    className="w-full px-3 py-1.5 border border-[#D1D5DB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#025033]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EAE7]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs text-[#4B5563] hover:text-[#111827]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingNew}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#025033] hover:bg-[#033E28] rounded-xl transition-colors disabled:opacity-50"
                >
                  {isSubmittingNew ? 'Creating...' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
