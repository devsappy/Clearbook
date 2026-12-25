'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Clock, Plus } from 'lucide-react';
import { api, apiExpenses } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { useAppTheme } from '@/lib/themeContext';
import type { Order, RecurringExpenseItem } from '@/types';

const E_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

type EventKind = 'meeting' | 'team' | 'review' | 'deadline' | 'social';

interface CalendarEvent {
  id: string;
  dateKey: string;
  timeLabel: string;
  title: string;
  subtitle: string;
  amountMinor?: number;
  kind: EventKind;
  badge: string;
  sourceTab: 'orders' | 'expenses';
}

const fmtMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const fmtDow = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const fmtDowShort = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const fmtDayLong = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });
const fmtFull = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const fmtMon = new Intl.DateTimeFormat('en-US', { month: 'short' });

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseIsoDate(s: string): Date {
  return new Date(`${s}T12:00:00`);
}

function shiftDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}

export interface FernlyCalendarViewProps {
  onOpenTab?: (tab: string) => void;
  onOpenExpenseModal?: () => void;
}

export function FernlyCalendarView({ onOpenTab, onOpenExpenseModal }: FernlyCalendarViewProps) {
  const { weekStart } = useAppTheme();
  const { formatMoney } = useCurrency();

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    return d;
  }, []);
  const todayKey = useMemo(() => toIsoDate(today), [today]);

  const [monthCursor, setMonthCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1, 12));
  const [selectedKey, setSelectedKey] = useState(todayKey);
  const [orders, setOrders] = useState<Order[]>([]);
  const [recurring, setRecurring] = useState<RecurringExpenseItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadMonthData = useCallback(async () => {
    try {
      setLoading(true);
      const y = monthCursor.getFullYear();
      const m = monthCursor.getMonth();
      const from = toIsoDate(new Date(y, m, -6, 12));
      const to = toIsoDate(new Date(y, m + 1, 7, 12));

      const [ordRes, recRes] = await Promise.all([
        api.get<{ rows?: Order[] }>(`/api/orders?from=${from}&to=${to}`).catch(() => ({ rows: [] })),
        apiExpenses.getRecurring().catch(() => ({ recurring: [] as RecurringExpenseItem[] })),
      ]);

      setOrders(Array.isArray(ordRes?.rows) ? ordRes.rows : []);
      setRecurring(Array.isArray((recRes as any)?.recurring) ? (recRes as any).recurring : []);
    } finally {
      setLoading(false);
    }
  }, [monthCursor]);

  useEffect(() => {
    loadMonthData();
  }, [loadMonthData]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const pushEvt = (ev: CalendarEvent) => {
      const list = map.get(ev.dateKey) || [];
      list.push(ev);
      map.set(ev.dateKey, list);
    };

    for (const o of orders) {
      const dateStr = (o.delivered_date || o.order_date || '').slice(0, 10);
      if (!dateStr) continue;
      const kind: EventKind =
        o.status === 'delivered'
          ? 'meeting'
          : o.status === 'in_transit'
          ? 'team'
          : o.status === 'returned' || o.status === 'cancelled'
          ? 'deadline'
          : 'review';
      const badge =
        o.status === 'delivered'
          ? 'Delivered'
          : o.status === 'in_transit'
          ? 'In Transit'
          : o.status === 'returned'
          ? 'Returned'
          : o.status === 'cancelled'
          ? 'Cancelled'
          : 'Placed';

      pushEvt({
        id: `ord-${o.id}`,
        dateKey: dateStr,
        timeLabel: o.courier ? o.courier.toUpperCase() : 'COUNTER',
        title: `${o.external_id || `ORD-${o.id}`} · ${o.customer_name || 'Customer'}`,
        subtitle: `Status: ${badge}`,
        amountMinor: o.total,
        kind,
        badge,
        sourceTab: 'orders',
      });
    }

    const y = monthCursor.getFullYear();
    const m = monthCursor.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();

    for (const r of recurring) {
      if (!r.is_active) continue;
      const dayNum = Math.min(Math.max(1, r.posts_on_day || 1), daysInMonth);
      const dateKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      pushEvt({
        id: `rec-${r.id}`,
        dateKey,
        timeLabel: 'RECURRING',
        title: r.title || r.name || r.head,
        subtitle: `Scheduled ${r.head} expense`,
        amountMinor: r.amount_poisha || (r.amount_taka ? r.amount_taka * 100 : 0),
        kind: 'social',
        badge: 'Bill Due',
        sourceTab: 'expenses',
      });
    }

    return map;
  }, [orders, recurring, monthCursor]);

  const dows = useMemo(
    () => (weekStart === 1 ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
    [weekStart]
  );

  const gridCells = useMemo(() => {
    const start = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), 1, 12);
    const pad = (start.getDay() - weekStart + 7) % 7;
    const first = shiftDays(start, -pad);
    const count = pad + new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 0).getDate() > 35 ? 42 : 35;
    return Array.from({ length: count }, (_, i) => {
      const d = shiftDays(first, i);
      const k = toIsoDate(d);
      return {
        k,
        n: d.getDate(),
        inMonth: d.getMonth() === monthCursor.getMonth(),
        isToday: k === todayKey,
        evts: eventsByDay.get(k) || [],
      };
    });
  }, [monthCursor, weekStart, todayKey, eventsByDay]);

  const selectedDate = useMemo(() => parseIsoDate(selectedKey), [selectedKey]);
  const selectedEvents = eventsByDay.get(selectedKey) || [];

  const upcomingEvents = useMemo(() => {
    const list: Array<CalendarEvent & { date: Date }> = [];
    for (const [k, evts] of eventsByDay.entries()) {
      const d = parseIsoDate(k);
      if (k >= todayKey) {
        for (const ev of evts) {
          list.push({ ...ev, date: d });
        }
      }
    }
    return list
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .slice(0, 6);
  }, [eventsByDay, todayKey]);

  const jumpToday = () => {
    setMonthCursor(new Date(today.getFullYear(), today.getMonth(), 1, 12));
    setSelectedKey(todayKey);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col gap-5 pb-12">
        {/* Top Heading + Month Actions */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-[34px] text-foreground">
              Calendar
            </h1>
            <p className="mt-1.5 text-[14px] sm:text-[15px] text-[var(--fy-faint)]">
              Order dispatch schedule, delivery dates, and recurring operating bills.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {onOpenExpenseModal && (
              <button
                type="button"
                onClick={onOpenExpenseModal}
                className="fy-focus fy-primary inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold"
              >
                <Plus className="h-4 w-4" />
                <span>Log Expense</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenTab?.('orders')}
              className="fy-focus fy-ghost inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold"
            >
              <span>Orders Board</span>
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Fernly Two-Column Calendar Layout */}
        <div className="fy-cal">
          {/* Left: Interactive Month Grid */}
          <section
            style={{ gridArea: 'month' }}
            aria-label="Monthly operations calendar"
            className="rounded-[20px] bg-card p-3.5 sm:p-5 shadow-[var(--fy-shadow)] border border-border/50 flex flex-col"
          >
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground">
                  {fmtMonth.format(monthCursor)}
                </h2>
                {loading && (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    Syncing...
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={jumpToday}
                  className="fy-focus fy-chip h-[34px] rounded-full bg-card px-3 text-[13px] font-semibold text-foreground"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1, 12))}
                  aria-label="Previous month"
                  className="fy-focus grid h-[34px] w-[34px] place-items-center rounded-full border border-border bg-card text-foreground hover:bg-muted transition"
                >
                  <ChevronLeft className="h-[17px] w-[17px]" />
                </button>
                <button
                  type="button"
                  onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1, 12))}
                  aria-label="Next month"
                  className="fy-focus grid h-[34px] w-[34px] place-items-center rounded-full border border-border bg-card text-foreground hover:bg-muted transition"
                >
                  <ChevronRight className="h-[17px] w-[17px]" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11.5px] font-semibold text-[var(--fy-faint)] mb-1">
              {dows.map((d) => (
                <div key={d} className="py-1.5">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid flex-1 grid-cols-7 gap-1 sm:gap-1.5">
              {gridCells.map((cell) => {
                const selected = cell.k === selectedKey;
                return (
                  <button
                    key={cell.k}
                    type="button"
                    onClick={() => setSelectedKey(cell.k)}
                    aria-label={`${fmtFull.format(parseIsoDate(cell.k))}${cell.evts.length ? `, ${cell.evts.length} items` : ''}`}
                    aria-pressed={selected}
                    className={`fy-focus relative flex min-h-[54px] sm:min-h-[82px] flex-col items-center sm:items-stretch gap-1 rounded-[10px] sm:rounded-[12px] border p-1 sm:p-1.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--fy-600)] bg-[var(--fy-soft)] shadow-[inset_0_0_0_1px_var(--fy-600)]'
                        : cell.isToday
                        ? 'border-[var(--fy-600)]/45 bg-card hover:bg-muted/60'
                        : cell.inMonth
                        ? 'border-border/70 bg-card hover:bg-muted/60'
                        : 'border-transparent bg-muted/45 text-muted-foreground opacity-70 hover:opacity-100'
                    }`}
                  >
                    <span
                      className={`inline-grid h-6 w-6 place-items-center rounded-full text-[12px] font-semibold ${
                        cell.isToday
                          ? 'bg-[var(--fy-700)] text-white'
                          : selected
                          ? 'text-[var(--fy-strong)]'
                          : 'text-foreground'
                      }`}
                    >
                      {cell.n}
                    </span>

                    {cell.evts.length > 0 && (
                      <span className="flex sm:hidden items-center justify-center gap-0.5 flex-wrap px-0.5">
                        {cell.evts.slice(0, 3).map((ev) => (
                          <span
                            key={ev.id}
                            aria-hidden="true"
                            className={`fy-evt fy-k-${ev.kind} h-1.5 w-1.5 rounded-full`}
                            style={{ backgroundColor: 'currentColor' }}
                          />
                        ))}
                      </span>
                    )}

                    <span className="hidden sm:flex w-full flex-col gap-1">
                      {cell.evts.slice(0, 2).map((ev) => (
                        <span
                          key={ev.id}
                          className={`fy-evt fy-k-${ev.kind} block truncate rounded-[5px] px-1.5 py-[1px] text-[10.5px] font-semibold`}
                        >
                          {ev.title}
                        </span>
                      ))}
                      {cell.evts.length > 2 && (
                        <span className="pl-1 text-[10px] font-medium text-[var(--fy-faint)]">
                          +{cell.evts.length - 2} more
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right Top: Selected Day Agenda */}
          <section
            style={{ gridArea: 'agenda' }}
            aria-label="Selected day agenda"
            className="rounded-[20px] bg-card p-4 sm:p-5 shadow-[var(--fy-shadow)] border border-border/50"
          >
            <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Daily Ledger Agenda</h2>
            <p className="mt-1 flex items-center justify-between text-[13px] font-medium text-[var(--fy-text)]">
              <span>{`${fmtDow.format(selectedDate)}, ${fmtDayLong.format(selectedDate)}`}</span>
              <span className="text-[12px] text-[var(--fy-faint)]">{selectedEvents.length} items</span>
            </p>

            <AnimatePresence mode="wait">
              <motion.ul
                key={selectedKey}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.28, ease: E_OUT }}
                className="mt-3 flex flex-col gap-2.5 max-h-[280px] overflow-y-auto fy-scroll pr-0.5"
              >
                {selectedEvents.length === 0 ? (
                  <li className="rounded-[14px] border border-dashed border-border p-6 text-center text-[13px] text-[var(--fy-faint)]">
                    No orders or recurring bills scheduled on this day.
                  </li>
                ) : (
                  selectedEvents.map((ev) => (
                    <li
                      key={ev.id}
                      onClick={() => onOpenTab?.(ev.sourceTab)}
                      className={`fy-agenda fy-k-${ev.kind} cursor-pointer rounded-[12px] bg-muted/65 hover:bg-muted p-3 pl-3.5 transition`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--fy-faint)]">
                          <Clock className="w-3 h-3" />
                          {ev.timeLabel}
                        </span>
                        <span className={`fy-evt fy-k-${ev.kind} rounded-[6px] px-2 py-[1px] text-[10.5px] font-semibold`}>
                          {ev.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-[13.5px] font-semibold text-foreground truncate">{ev.title}</p>
                      <div className="mt-1 flex items-center justify-between text-[12px] text-muted-foreground">
                        <span>{ev.subtitle}</span>
                        {ev.amountMinor !== undefined && (
                          <span className="font-mono font-semibold text-foreground">{formatMoney(ev.amountMinor)}</span>
                        )}
                      </div>
                    </li>
                  ))
                )}
              </motion.ul>
            </AnimatePresence>
          </section>

          {/* Right Bottom: Upcoming */}
          <section
            style={{ gridArea: 'next' }}
            aria-label="Upcoming schedule"
            className="rounded-[20px] bg-card p-5 shadow-[var(--fy-shadow)] border border-border/50"
          >
            <h2 className="text-[17px] font-medium tracking-[-0.02em] text-foreground">Up Next</h2>
            <ul className="mt-3 flex flex-col gap-2">
              {upcomingEvents.length === 0 ? (
                <li className="py-5 text-center text-[13px] text-[var(--fy-faint)]">No upcoming orders or bills ahead.</li>
              ) : (
                upcomingEvents.map((ev) => (
                  <li key={ev.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedKey(ev.dateKey)}
                      className="fy-focus flex w-full items-center gap-3 rounded-[12px] border border-transparent px-2.5 py-2 text-left transition-colors hover:border-border hover:bg-muted/60"
                    >
                      <span className="grid w-11 flex-none place-items-center rounded-[10px] bg-[var(--fy-soft)] py-1.5 text-center leading-tight">
                        <strong className="text-[15px] font-semibold text-[var(--fy-strong)]">{ev.date.getDate()}</strong>
                        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--fy-faint)]">
                          {fmtMon.format(ev.date)}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-foreground">{ev.title}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[var(--fy-faint)]">
                          <span>{fmtDowShort.format(ev.date)}</span>
                          <span>·</span>
                          <span>{ev.badge}</span>
                        </span>
                      </span>
                      {ev.amountMinor !== undefined && (
                        <span className="text-[12px] font-semibold font-mono text-foreground shrink-0">
                          {formatMoney(ev.amountMinor)}
                        </span>
                      )}
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
      </div>
    </MotionConfig>
  );
}
