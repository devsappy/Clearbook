'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { PlayIcon, MusicIcon } from './icons';

interface ChannelStat {
  key: 'facebook' | 'google' | 'youtube' | 'tiktok';
  name: string;
  subtitle: string;
  badge: string;
  badgeClass: string;
  spendUsd: number;
  spendBdtPoisha: number;
  connected: boolean;
  ordersCount: number;
  roas: number;
}

export function AdsView() {
  const { currency, symbol, formatMoney } = useCurrency();
  const [fxRate, setFxRate] = useState<number>(122.50);
  const [activeChannel, setActiveChannel] = useState<'all' | 'facebook' | 'google' | 'youtube' | 'tiktok'>('all');
  const [datePeriod, setDatePeriod] = useState<'this_month' | 'last30' | 'last7'>('this_month');
  const [loading, setLoading] = useState(true);
  const [ledgerAdPoisha, setLedgerAdPoisha] = useState(0);
  const [ordersPlaced, setOrdersPlaced] = useState(0);
  const [deliveredRevenuePoisha, setDeliveredRevenuePoisha] = useState(0);
  const [metaConnected, setMetaConnected] = useState(false);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const fromDate =
      datePeriod === 'this_month'
        ? new Date(now.getFullYear(), now.getMonth(), 1)
        : datePeriod === 'last30'
        ? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    setLoading(true);
    Promise.all([
      api.get<any>(`/api/dashboard?from=${fmt(fromDate)}&to=${fmt(now)}`).catch(() => null),
      api.get<any>('/api/integrations/overview').catch(() => null),
    ]).then(([dash, integ]) => {
      if (!active) return;
      if (dash?.kpis) {
        const bdt = dash.kpis.ad_spend_bdt ?? 0;
        setLedgerAdPoisha(Math.round(bdt * 100));
        if (dash.kpis.fx_rate) setFxRate(dash.kpis.fx_rate);
        setOrdersPlaced(dash.kpis.delivered_orders ?? dash.kpis.orders_placed ?? 0);
        setDeliveredRevenuePoisha(dash.kpis.delivered_sales ?? 0);
      }
      const metaCard = integ?.cards?.find((c: any) => c.key === 'meta_ads');
      setMetaConnected(metaCard?.status === 'connected');
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [datePeriod]);

  const totalLedgerUsd = fxRate > 0 ? ledgerAdPoisha / 100 / fxRate : 0;
  const blendedRoas = ledgerAdPoisha > 0 ? (deliveredRevenuePoisha / ledgerAdPoisha).toFixed(1) : '0.0';

  const channels: ChannelStat[] = [
    {
      key: 'facebook',
      name: 'Facebook & Meta Ads',
      subtitle: metaConnected ? 'Meta Business connected' : 'Meta Business (not connected)',
      badge: 'f',
      badgeClass: 'bg-blue-600 text-white',
      spendUsd: totalLedgerUsd,
      spendBdtPoisha: ledgerAdPoisha,
      connected: metaConnected,
      ordersCount: ordersPlaced,
      roas: parseFloat(blendedRoas) || 0,
    },
    {
      key: 'google',
      name: 'Google Ads',
      subtitle: 'Search & Shopping',
      badge: 'G',
      badgeClass: 'bg-amber-500 text-white',
      spendUsd: 0,
      spendBdtPoisha: 0,
      connected: false,
      ordersCount: 0,
      roas: 0,
    },
    {
      key: 'youtube',
      name: 'YouTube Ads',
      subtitle: 'In-Feed & Shorts',
      badge: 'YT',
      badgeClass: 'bg-red-600 text-white',
      spendUsd: 0,
      spendBdtPoisha: 0,
      connected: false,
      ordersCount: 0,
      roas: 0,
    },
    {
      key: 'tiktok',
      name: 'TikTok Ads',
      subtitle: 'Spark Ads & Feed',
      badge: 'TT',
      badgeClass: 'bg-slate-900 text-white',
      spendUsd: 0,
      spendBdtPoisha: 0,
      connected: false,
      ordersCount: 0,
      roas: 0,
    },
  ];

  const filtered = channels.filter((c) => activeChannel === 'all' || c.key === activeChannel);
  const totalSpendUsd = filtered.reduce((sum, c) => sum + c.spendUsd, 0);
  const totalSpendBdtPoisha = Math.round(totalSpendUsd * fxRate * 100);
  const totalAttributedOrders = filtered.reduce((sum, c) => sum + c.ordersCount, 0);
  const filteredRoas = totalSpendBdtPoisha > 0
    ? (deliveredRevenuePoisha / totalSpendBdtPoisha).toFixed(1)
    : '0.0';

  return (
    <div className="flex flex-col gap-6 w-full pb-12 font-sans antialiased text-[#0B291E]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#DCE5DF]">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B291E]">
              Advertising
            </h1>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-900 border border-emerald-200">
              {metaConnected ? 'Meta Ads Live Ledger' : '4 Channels Configured'}
            </span>
          </div>
          <p className="text-sm text-slate-600 font-medium mt-1">
            Ledger ad spend converted to {currency} and debited automatically against operating profit.
          </p>
        </div>

        {/* Currency Conversion Config & Period */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-[#DCE5DF] shadow-sm">
            <span className="text-sm font-semibold text-slate-600 whitespace-nowrap">FX Rate:</span>
            <span className="text-sm font-bold text-[#0B291E] tabular-nums">$1 = {symbol.trim()}</span>
            <input
              type="number"
              step="0.1"
              min="1"
              value={fxRate}
              onChange={(e) => setFxRate(parseFloat(e.target.value) || 122.5)}
              className="w-20 text-sm font-bold text-[#0B291E] bg-[#F8FAF9] border border-[#DCE5DF] rounded-lg px-2 py-1 text-center tabular-nums focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
            />
          </div>

          <div className="bg-white p-1 rounded-xl flex items-center gap-1 border border-[#DCE5DF] shadow-sm">
            {(['this_month', 'last30', 'last7'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setDatePeriod(p)}
                className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition ${
                  datePeriod === p
                    ? 'bg-[#062E1F] text-white shadow-sm'
                    : 'text-slate-600 hover:text-[#0B291E] hover:bg-slate-50'
                }`}
              >
                {p === 'this_month' ? 'This Month' : p === 'last30' ? 'Last 30 Days' : 'Last 7 Days'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top 4 KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-[#DCE5DF] shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Ad Spend</span>
          <div className="my-2.5">
            <div className="text-2xl sm:text-3xl font-black text-[#0B291E] tracking-tight tabular-nums">
              {loading ? '...' : `$${totalSpendUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
            <div className="text-sm sm:text-base font-bold text-slate-700 mt-1 tabular-nums">
              ≈ {formatMoney(totalSpendBdtPoisha)}
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500 border-t border-[#E5EAE7] pt-2.5 tabular-nums">
            Converted at {symbol}{fxRate.toFixed(2)} / USD
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-[#DCE5DF] shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Blended ROAS</span>
          <div className="my-2.5">
            <div className="text-2xl sm:text-3xl font-black text-[#0B291E] tracking-tight tabular-nums">
              {loading ? '...' : `${filteredRoas}x`}
            </div>
            <div className="text-sm font-bold text-emerald-700 mt-1">
              {parseFloat(filteredRoas) > 0 ? 'Delivered revenue / ad spend' : 'No ad spend recorded in period'}
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500 border-t border-[#E5EAE7] pt-2.5">
            Delivered sales: {formatMoney(deliveredRevenuePoisha)}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-[#DCE5DF] shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Ledger Sources</span>
          <div className="my-2.5">
            <div className="text-2xl sm:text-3xl font-black text-[#0B291E] tracking-tight tabular-nums">
              {metaConnected ? '1 Active' : 'Manual'}
            </div>
            <div className="text-sm font-bold text-slate-600 mt-1">
              {metaConnected ? 'Meta Business API synced' : 'Record via Expenses or Connect Meta'}
            </div>
          </div>
          <span className="text-xs font-medium text-slate-500 border-t border-[#E5EAE7] pt-2.5">
            Double-entry ad_spend account
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-[#062E1F] text-white border border-[#042116] shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-[#CAE4D8]">Delivered Orders</span>
          <div className="my-2.5">
            <div className="text-2xl sm:text-3xl font-black tracking-tight text-white tabular-nums">
              {loading ? '...' : totalAttributedOrders}
            </div>
            <div className="text-sm font-bold text-[#CAE4D8] mt-1 tabular-nums">
              Ad Cost / Order: {totalAttributedOrders > 0 ? formatMoney(Math.round(totalSpendBdtPoisha / totalAttributedOrders)) : formatMoney(0)}
            </div>
          </div>
          <span className="text-xs font-semibold text-[#CAE4D8] border-t border-white/10 pt-2.5">
            Confirmed delivered in pipeline
          </span>
        </div>
      </div>

      {/* Channel Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {channels.map((ch) => {
          const isSelected = activeChannel === ch.key;
          return (
            <button
              key={ch.key}
              type="button"
              onClick={() => setActiveChannel(isSelected ? 'all' : ch.key)}
              className={`text-left p-5 rounded-2xl border transition shadow-sm flex flex-col justify-between gap-4 ${
                isSelected
                  ? 'bg-emerald-50 border-[#062E1F] ring-2 ring-[#062E1F]'
                  : 'bg-white border-[#DCE5DF] hover:border-[#062E1F]/50'
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-3">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-base shrink-0 ${ch.badgeClass}`}>
                    {ch.key === 'youtube' ? <PlayIcon className="w-4 h-4" /> : ch.key === 'tiktok' ? <MusicIcon className="w-4 h-4" /> : ch.badge}
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold text-[#0B291E] leading-snug">{ch.name}</h3>
                    <span className="text-xs font-semibold text-slate-500 leading-snug block">{ch.subtitle}</span>
                  </div>
                </div>
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${ch.connected ? 'bg-emerald-500' : 'bg-slate-300'}`} />
              </div>
              <div>
                <div className="text-2xl font-black text-[#0B291E] tabular-nums">
                  ${ch.spendUsd.toFixed(2)}
                </div>
                <div className="text-sm font-bold text-slate-600 mt-1 tabular-nums">
                  ≈ {formatMoney(Math.round(ch.spendUsd * fxRate * 100))}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Channel Spend Table */}
      <div className="bg-white rounded-2xl border border-[#DCE5DF] p-5 sm:p-6 shadow-sm flex flex-col gap-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#DCE5DF]">
          <div>
            <h2 className="text-lg font-extrabold text-[#0B291E]">Channel Ad Spend Ledger</h2>
            <p className="text-sm text-slate-600 font-medium mt-0.5">
              Showing {filtered.length} channel{filtered.length === 1 ? '' : 's'} synced from the merchant ledger.
            </p>
          </div>
          {activeChannel !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveChannel('all')}
              className="text-sm font-bold text-[#062E1F] hover:underline"
            >
              Clear Filter (Show All)
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#DCE5DF] text-xs font-bold text-slate-500 uppercase tracking-wider bg-[#F8FAF9]">
                <th className="py-3.5 px-3">CHANNEL</th>
                <th className="py-3.5 px-3">STATUS</th>
                <th className="py-3.5 px-3 text-right">SPEND (USD)</th>
                <th className="py-3.5 px-3 text-right">SPEND ({currency})</th>
                <th className="py-3.5 px-3 text-right">DELIVERED ORDERS</th>
                <th className="py-3.5 px-3 text-right">BLENDED ROAS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAE7]">
              {filtered.map((ch) => (
                <tr key={ch.key} className="hover:bg-[#F8FAF9] transition">
                  <td className="py-3.5 px-3 font-bold text-[#0B291E]">
                    {ch.name}
                    <span className="block text-xs font-normal text-slate-500">{ch.subtitle}</span>
                  </td>
                  <td className="py-3.5 px-3">
                    {ch.connected ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        Connected
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                        Not connected
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-bold text-[#0B291E] font-mono tabular-nums">
                    ${ch.spendUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-semibold text-slate-700 font-mono tabular-nums">
                    {formatMoney(Math.round(ch.spendUsd * fxRate * 100))}
                  </td>
                  <td className="py-3.5 px-3 text-right font-bold text-[#0B291E] tabular-nums">
                    {ch.ordersCount}
                  </td>
                  <td className="py-3.5 px-3 text-right tabular-nums">
                    <span className="inline-block px-2.5 py-0.5 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-900 border border-emerald-200">
                      {ch.roas.toFixed(1)}x
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
