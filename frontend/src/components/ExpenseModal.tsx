'use client';

import React, { useState } from 'react';
import { FolderOpen, Plus, Receipt, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { useEscapeKey } from '@/lib/useEscapeKey';
import {
  InputModal,
  InputModalField,
  InputModalPrimaryButton,
  InputModalSecondaryButton,
  InputModalTabs,
  MODAL_INPUT_CLASS,
  MODAL_SELECT_CLASS,
} from './ui/input-modal';

interface ExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

const EXPENSE_PRESETS = [
  { id: 'pkg', head: 'packaging', label: 'Packaging & Poly Bags', note: 'Mailer & poly bag batch', badge: 'Operations' },
  { id: 'cou', head: 'courier', label: 'Courier Delivery Settlement', note: 'Cash paid for parcel dispatch', badge: 'Fulfillment' },
  { id: 'sal', head: 'salary', label: 'Staff Salary & Wages', note: 'Monthly team payroll', badge: 'Payroll' },
  { id: 'ads', head: 'ad_spend', label: 'Meta / Social Ads', note: 'Campaign top-up', badge: 'Marketing' },
];

export function ExpenseModal({ isOpen, onClose, onSuccess }: ExpenseModalProps) {
  useEscapeKey(isOpen, onClose);
  const { symbol } = useCurrency();
  const [tab, setTab] = useState<'entry' | 'presets'>('entry');
  const [head, setHead] = useState('packaging');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(amount);
    if (isNaN(val) || val <= 0) {
      setError('Please enter a valid positive amount.');
      setTab('entry');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await api.post('/api/expenses', {
        head,
        amount: val,
        date,
        note: note || 'Offline expense recorded',
      });
      onSuccess(`Successfully recorded ${symbol}${val} for ${head}!`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to record expense');
    } finally {
      setLoading(false);
    }
  };

  return (
    <InputModal
      isOpen={isOpen}
      onClose={onClose}
      icon={<Receipt className="w-5 h-5 sm:w-6 sm:h-6" />}
      title="Record Offline Expense"
      description="Create a balanced double-entry journal for packaging, courier charges, payroll, rent, or ad spend."
      footer={
        <>
          <InputModalSecondaryButton onClick={onClose} disabled={loading}>
            Cancel
          </InputModalSecondaryButton>
          <InputModalPrimaryButton type="submit" form="clearbook-expense-form" disabled={loading}>
            <Plus className="w-4 h-4" />
            <span>{loading ? 'Posting Journal…' : 'Post Balanced Entry'}</span>
          </InputModalPrimaryButton>
        </>
      }
    >
      <InputModalTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'entry', label: 'Expense Details', shortLabel: 'Details', icon: <Receipt className="w-4 h-4" /> },
          { id: 'presets', label: 'Quick Presets', shortLabel: 'Presets', icon: <Sparkles className="w-4 h-4" /> },
        ]}
      />

      {error && (
        <div className="mb-4 p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-medium">
          {error}
        </div>
      )}

      <form id="clearbook-expense-form" onSubmit={handleSubmit} className="space-y-5">
        {tab === 'presets' ? (
          <div className="space-y-3">
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Select a common expense template to prefill your journal entry:
            </p>
            <div className="space-y-2">
              {EXPENSE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setHead(preset.head);
                    setNote(preset.note);
                    setTab('entry');
                  }}
                  className={`w-full p-4 rounded-xl border text-left flex items-center justify-between gap-3 transition ${
                    head === preset.head
                      ? 'border-neutral-400 dark:border-neutral-600 bg-neutral-100 dark:bg-neutral-800'
                      : 'border-neutral-200 dark:border-neutral-700 hover:border-neutral-300 dark:hover:border-neutral-600 bg-white dark:bg-neutral-900/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 bg-neutral-200 dark:bg-neutral-800 rounded-lg flex items-center justify-center shrink-0 text-neutral-700 dark:text-neutral-300">
                      <FolderOpen className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {preset.label}
                      </p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 truncate">
                        Default note: {preset.note}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-medium shrink-0">
                    {preset.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <InputModalField label="Expense Category" htmlFor="expense-head" badge="Double-Entry">
              <select
                id="expense-head"
                value={head}
                onChange={(e) => setHead(e.target.value)}
                className={MODAL_SELECT_CLASS}
              >
                <option value="packaging">Packaging &amp; Poly Bags</option>
                <option value="courier">Courier Charges &amp; Delivery</option>
                <option value="salary">Staff Salary &amp; Wages</option>
                <option value="rent">Office / Showroom Rent</option>
                <option value="utilities">Utilities &amp; Electric Bills</option>
                <option value="transport">Van Freight &amp; Transport</option>
                <option value="software">Software &amp; Domain/Hosting</option>
                <option value="ad_spend">Ad Spend (Meta / Facebook / Instagram)</option>
                <option value="other_expense">Other Miscellaneous Expense</option>
              </select>
            </InputModalField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
              <InputModalField label={`Amount (${symbol.trim()})`} htmlFor="expense-amount">
                <input
                  id="expense-amount"
                  type="number"
                  step="any"
                  min="0.01"
                  placeholder="e.g. 500"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className={MODAL_INPUT_CLASS}
                />
              </InputModalField>

              <InputModalField label="Expense Date" htmlFor="expense-date">
                <input
                  id="expense-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className={MODAL_INPUT_CLASS}
                />
              </InputModalField>
            </div>

            <InputModalField label="Memo / Note" htmlFor="expense-note" badge="Optional">
              <input
                id="expense-note"
                type="text"
                placeholder="e.g. 100 packaging boxes for dispatch"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={MODAL_INPUT_CLASS}
              />
            </InputModalField>
          </>
        )}
      </form>
    </InputModal>
  );
}
