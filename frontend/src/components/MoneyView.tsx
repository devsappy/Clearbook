'use client';

import React, { useState } from 'react';
import { CashAccount } from '@/types';
import { api } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { PlusIcon, InfoIcon } from './icons';

interface MoneyViewProps {
  cashAccounts?: CashAccount[];
  entries?: any[];
  userRole?: string;
  onRefresh: () => void;
  onOpenExpenseModal: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function MoneyView({
  cashAccounts = [],
  entries = [],
  userRole,
  onRefresh,
  onOpenExpenseModal,
  showToast,
}: MoneyViewProps) {
  const { currency, symbol, formatMoney } = useCurrency();
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const safeCashAccounts = Array.isArray(cashAccounts) ? cashAccounts : [];
  const safeEntries = Array.isArray(entries) ? entries : [];
  const canWithdraw = !userRole || userRole === 'owner' || userRole === 'agency_owner' || userRole === 'super_admin' || userRole === 'admin';
  const hideCash = userRole === 'manager';

  const totalCash = safeCashAccounts.reduce((acc, c) => acc + (c.balance || 0), 0);

  const handleWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(withdrawAmount);
    if (isNaN(amt) || amt <= 0) {
      setWithdrawError('Enter a valid withdrawal amount greater than zero.');
      return;
    }

    setSaving(true);
    setWithdrawError(null);
    try {
      await api.post('/api/withdrawals', {
        amount: amt,
        date: new Date().toISOString().slice(0, 10),
        note: withdrawNote || 'Owner personal withdrawal',
      });
      setWithdrawModalOpen(false);
      setWithdrawAmount('');
      setWithdrawNote('');
      if (showToast) showToast(`Owner withdrawal of ${symbol}${amt.toLocaleString('en-US')} recorded.`, 'success');
      onRefresh();
    } catch (err: any) {
      setWithdrawError(err.message || 'Error recording withdrawal');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Cards: Cash Positions */}
      <div className="bg-white border border-[#DCE5DF] rounded-2xl p-6 shadow-sm flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCE5DF] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#0B291E] tracking-tight">Money &amp; Cash Accounts</h2>
            <p className="text-xs text-slate-600 font-medium mt-0.5">
              Verified physical cash, bank, and mobile wallet liquidity. Profit and cash are never conflated.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {canWithdraw && (
              <button
                onClick={() => {
                  setWithdrawError(null);
                  setWithdrawModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-[#F8FAF9] border border-[#CBD7CF] hover:bg-[#E6F7EF] text-[#0B291E] font-semibold text-xs px-3.5 py-2 rounded-xl transition shadow-sm"
              >
                <span>Owner Withdrawal</span>
              </button>
            )}
            <button
              onClick={onOpenExpenseModal}
              className="flex items-center gap-1.5 bg-[#062E1F] text-white font-semibold text-xs px-3.5 py-2 rounded-xl transition shadow-sm hover:bg-[#0B3B28]"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              <span>Record Expense</span>
            </button>
          </div>
        </div>

        {/* Account Tiles */}
        {hideCash ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 font-medium">
            Cash balances and liquidity accounts are restricted for Manager roles.
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {safeCashAccounts.map((acct) => (
            <div
              key={acct.id}
              className="bg-[#F8FAF9] border border-[#DCE5DF] rounded-xl p-4 flex flex-col justify-between min-h-[110px]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0B291E]">{acct.name}</span>
                <span className="text-[11px] font-bold uppercase text-slate-500">{acct.kind}</span>
              </div>
              <div className="text-xl font-black text-[#0B291E] font-mono tabular-nums mt-2">
                {formatMoney(acct.balance)}
              </div>
              <div className="text-xs text-slate-500 mt-auto pt-2 border-t border-[#DCE5DF]">
                {acct.is_default ? 'Default payout account' : 'Secondary wallet'}
              </div>
            </div>
          ))}

          {/* Total Liquid Cash Box */}
          <div className="bg-[#062E1F] text-white rounded-xl p-4 flex flex-col justify-between min-h-[110px] border border-[#042116]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#CAE4D8]">Total Available Cash</span>
              <span className="w-2 h-2 rounded-full bg-emerald-300" />
            </div>
            <div className="text-2xl font-black text-white font-mono tabular-nums mt-2">
              {formatMoney(totalCash)}
            </div>
            <div className="text-xs text-[#CAE4D8] mt-auto pt-2 border-t border-white/10">
              Double-entry verified balance
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Recent Entries */}
      <div className="bg-white border border-[#DCE5DF] rounded-2xl p-6 shadow-sm flex flex-col gap-4">
        <h3 className="text-sm font-bold text-[#0B291E] tracking-tight">Recent Ledger Journals</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#DCE5DF] text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-3">Journal #</th>
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Transaction Kind</th>
                <th className="py-3 px-3">Memo</th>
                <th className="py-3 px-3">Source</th>
                <th className="py-3 px-3 text-right">Amount ({currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAE7]">
              {safeEntries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-3 text-center text-slate-500">
                    No ledger journals recorded yet.
                  </td>
                </tr>
              ) : (
                safeEntries.slice(0, 12).map((j: any) => {
                  const lines = Array.isArray(j.lines) ? j.lines : [];
                  // Exclude secondary COGS cost pairing from delivery revenue totals so sale total is shown accurately
                  const positiveLineSum = lines
                    .filter((l: any) => !(j.kind === 'delivery' && l.account === 'cogs'))
                    .reduce((s: number, l: any) => s + (typeof l.amount === 'number' && l.amount > 0 ? l.amount : 0), 0);
                  const displayAmount = j.amount ?? (positiveLineSum > 0 ? positiveLineSum : null);
                  return (
                    <tr key={j.id} className="hover:bg-[#F8FAF9] transition">
                      <td className="py-3 px-3 font-mono tabular-nums font-bold text-slate-700 whitespace-nowrap">#{j.id}</td>
                      <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">{j.entry_date}</td>
                      <td className="py-3 px-3 font-semibold text-[#0B291E] capitalize whitespace-nowrap">
                        {j.kind?.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-xs truncate">{j.memo || '—'}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-900 border border-emerald-200">
                          {j.source}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums font-bold text-right text-[#0B291E] whitespace-nowrap">
                        {displayAmount !== null && displayAmount !== undefined ? formatMoney(displayAmount) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Owner Withdrawal Modal */}
      {withdrawModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white border border-[#DCE5DF] rounded-3xl w-full max-w-sm p-6 shadow-2xl flex flex-col gap-4">
            <h3 className="text-sm font-bold text-[#0B291E]">Record Owner Withdrawal</h3>
            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-950 leading-tight flex items-start gap-2">
              <InfoIcon className="w-4 h-4 text-[#062E1F] shrink-0 mt-0.5" />
              <span>
                <strong>Non-negotiable Rule 9:</strong> Owner withdrawals reduce cash assets, but NEVER touch business profit.
              </span>
            </div>
            {withdrawError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-medium">
                {withdrawError}
              </div>
            )}
            <form onSubmit={handleWithdrawal} className="flex flex-col gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0B291E] mb-1">Amount ({symbol.trim()})</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  placeholder="e.g. 25000"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  required
                  className="w-full bg-[#F8FAF9] border border-[#DCE5DF] rounded-xl px-3 py-2 text-xs font-mono tabular-nums text-[#0B291E] focus:outline-none focus:border-[#062E1F]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B291E] mb-1">Note (Optional)</label>
                <input
                  type="text"
                  placeholder="Personal withdrawal for family expenses"
                  value={withdrawNote}
                  onChange={(e) => setWithdrawNote(e.target.value)}
                  className="w-full bg-[#F8FAF9] border border-[#DCE5DF] rounded-xl px-3 py-2 text-xs font-medium text-[#0B291E] placeholder-slate-400 focus:outline-none focus:border-[#062E1F]"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE5DF]">
                <button
                  type="button"
                  onClick={() => setWithdrawModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-[#062E1F] text-white rounded-xl text-xs font-bold hover:bg-[#0B3B28] transition shadow-sm"
                >
                  {saving ? 'Posting...' : 'Record Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
