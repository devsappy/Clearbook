'use client';

import React, { useState } from 'react';
import { api } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { PlusIcon } from './icons';

interface JournalEntry {
  id: number;
  entry_date: string;
  kind: string;
  memo: string;
  source: string;
  amount?: number;
  lines?: Array<{ account: string; amount: number }>;
}

interface MiscExpenseCardProps {
  entries?: JournalEntry[];
  onRefresh: () => void;
  onSuccess: (msg: string) => void;
}

/**
 * Quick recorder for miscellaneous / other expenses, right on the dashboard.
 * Posts a balanced double-entry journal (other_expense debit / cash credit) to
 * /api/expenses, so every taka is tracked in the database ledger.
 */
export function MiscExpenseCard({ entries = [], onRefresh, onSuccess }: MiscExpenseCardProps) {
  const { symbol, formatMoney } = useCurrency();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Recent misc/other expense journals (recent ledger entries filtered to other_expense,
  // excluding reversal journals which already net out in the totals)
  const miscEntries = (Array.isArray(entries) ? entries : [])
    .filter((j) => !String(j.kind || '').startsWith('reversal_'))
    .filter((j) => (j.lines || []).some((l) => l.account === 'other_expense'))
    .slice(0, 5);

  const totalMisc = miscEntries.reduce(
    (acc, j) => {
      const s = (j.lines || []).filter((l) => l.account === 'other_expense').reduce((sum, l) => sum + (l.amount || 0), 0);
      return s > 0 ? acc + s : acc; // expense debits are positive, accidental credits ignored
    },
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(amount);
    if (isNaN(val) || val <= 0) {
      setError('Please enter a valid amount');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.post('/api/expenses', {
        head: 'other_expense',
        amount: val,
        date,
        note: note || 'Miscellaneous expense',
      });
      setAmount('');
      setNote('');
      onSuccess(`Miscellaneous expense of ${symbol}${val.toLocaleString('en-US')} recorded in the ledger`);
      onRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to record expense');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Record Miscellaneous Expense"
      className="rounded-[20px] bg-card border border-border/60 p-5 sm:p-6 shadow-[var(--fy-shadow)] flex flex-col gap-4 sm:gap-5 h-full"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-3.5">
        <div>
          <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">
            Record Miscellaneous Expense
          </h3>
          <p className="text-[12.5px] sm:text-[13px] text-[var(--fy-faint)] mt-0.5">
            Small spends outside the standard heads — saved to the ledger instantly.
          </p>
        </div>
        {totalMisc > 0 && (
          <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--fy-text)] whitespace-nowrap shrink-0 tabular-nums">
            Recent: {formatMoney(totalMisc)}
          </span>
        )}
      </div>

      {/* Quick form */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        {error && (
          <div role="alert" className="p-3 bg-[var(--fy-rose-bg)] text-[var(--fy-rose)] text-[13px] rounded-[12px] font-medium">
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="misc-expense-amount" className="block text-[11.5px] font-semibold uppercase text-[var(--fy-faint)] mb-1.5 tracking-[0.06em]">
              Amount ({symbol.trim()})
            </label>
            <input
              id="misc-expense-amount"
              name="miscAmount"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="e.g. 250"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              className="fy-focus-in h-10 w-full bg-muted/65 border border-border rounded-[12px] px-3.5 text-[14px] font-mono tabular-nums text-foreground placeholder:text-[var(--fy-faint)] focus:bg-card focus:border-[var(--fy-600)] transition-colors"
            />
          </div>
          <div>
            <label htmlFor="misc-expense-date" className="block text-[11.5px] font-semibold uppercase text-[var(--fy-faint)] mb-1.5 tracking-[0.06em]">
              Date
            </label>
            <input
              id="misc-expense-date"
              name="miscDate"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="fy-focus-in h-10 w-full bg-muted/65 border border-border rounded-[12px] px-3.5 text-[14px] tabular-nums text-foreground focus:bg-card focus:border-[var(--fy-600)] transition-colors"
            />
          </div>
        </div>
        <div>
          <label htmlFor="misc-expense-note" className="block text-[11.5px] font-semibold uppercase text-[var(--fy-faint)] mb-1.5 tracking-[0.06em]">
            What was it for?
          </label>
          <input
            id="misc-expense-note"
            name="miscNote"
            type="text"
            placeholder="e.g. Courier tip, packaging tape…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            className="fy-focus-in h-10 w-full bg-muted/65 border border-border rounded-[12px] px-3.5 text-[14px] text-foreground placeholder:text-[var(--fy-faint)] focus:bg-card focus:border-[var(--fy-600)] transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="fy-focus fy-primary w-full h-11 rounded-full disabled:opacity-60 font-semibold text-[13.5px] transition-opacity flex items-center justify-center gap-2 mt-1"
        >
          <PlusIcon className="w-4 h-4" />
          <span>{saving ? 'Posting journal…' : 'Record Misc Expense'}</span>
        </button>
      </form>

      {/* Recent misc expenses */}
      <div className="flex flex-col gap-2 pt-2 border-t border-border/60 mt-auto">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fy-faint)]">
          Recent misc expenses
        </span>
        {miscEntries.length === 0 ? (
          <span className="text-[13px] text-muted-foreground py-2">No miscellaneous expenses recorded yet.</span>
        ) : (
          <div className="flex flex-col gap-1">
            {miscEntries.map((j) => {
              const amt = Math.max(0, (j.lines || []).filter((l) => l.account === 'other_expense').reduce((s, l) => s + (l.amount || 0), 0));
              return (
                <div key={j.id} className="flex items-center justify-between gap-2.5 py-2 px-3 rounded-[12px] hover:bg-muted/60 transition-colors">
                  <div className="flex flex-col min-w-0">
                    <span className="text-[13.5px] font-medium text-foreground truncate">{j.memo || 'Misc expense'}</span>
                    <span className="text-[11.5px] text-[var(--fy-faint)] mt-0.5 tabular-nums">{j.entry_date}</span>
                  </div>
                  <span className="text-[13.5px] font-mono font-semibold text-foreground shrink-0 tabular-nums">
                    -{formatMoney(amt)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
