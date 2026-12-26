'use client';

import React, { useState, useEffect } from 'react';
import { api, apiSettings, formatTaka, getApiBaseUrl } from '@/lib/api';
import { formatBillingAmount } from '@/lib/billingFormat';
import { SUPPORTED_CURRENCIES, useCurrency } from '@/lib/currencyContext';
import { FERNLY_ACCENTS, useAppTheme } from '@/lib/themeContext';
import { useEscapeKey } from '@/lib/useEscapeKey';
import {
  BillingPlansResponse,
  CashAccountItem,
  MerchantSettingsResponse,
  SelfHostedCheckoutSession,
} from '@/types';
import { CheckIcon, CloseIcon } from './icons';
import { ClearbookPayCheckout } from './ClearbookPayCheckout';
import { ArrowLeft, Check, CreditCard, Moon, QrCode, Receipt, ShieldCheck, Sun } from 'lucide-react';

interface RazorpayInstance {
  open: () => void;
  on: (event: string, handler: (resp: { error?: { description?: string } }) => void) => void;
}

interface RazorpayWindow extends Window {
  Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  const w = window as RazorpayWindow;
  if (w.Razorpay) return Promise.resolve(true);

  const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
  if (existing) {
    return new Promise((resolve) => {
      existing.addEventListener('load', () => resolve(Boolean((window as RazorpayWindow).Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
    });
  }

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean((window as RazorpayWindow).Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface SettingsViewProps {
  merchant?: { id: number; name: string } | null;
  userRole?: string;
  onRefresh?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function SettingsView({ merchant, userRole, onRefresh, showToast }: SettingsViewProps) {
  const { setCurrency, symbol } = useCurrency();
  const { theme, setTheme, accent, setAccent, weekStart, setWeekStart } = useAppTheme();
  const isOwner = !userRole || userRole === 'owner' || userRole === 'agency_owner' || userRole === 'super_admin' || userRole === 'admin';
  const canManageCash = isOwner || userRole === 'accountant';
  const [activeTab, setActiveTab] = useState<'profile' | 'appearance' | 'tax' | 'fiscal' | 'billing' | 'export' | 'danger'>('profile');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pendingSec = sessionStorage.getItem('nirvul_pending_section');
    const sec = pendingSec || new URLSearchParams(window.location.search).get('section');
    if (sec === 'billing' || sec === 'appearance' || sec === 'tax' || sec === 'fiscal' || sec === 'export' || sec === 'profile') {
      setActiveTab(sec);
    }
    const pendingPlanRaw = sessionStorage.getItem('clearbook_pending_plan');
    if (pendingPlanRaw) {
      try {
        const parsed = JSON.parse(pendingPlanRaw) as { plan?: string; period?: string; level?: number };
        if (parsed.plan && ['basic', 'pro', 'max', 'business'].includes(parsed.plan)) {
          setSelectedPlanId(parsed.plan);
        }
        if (parsed.period === 'yearly' || parsed.period === 'monthly') {
          setBillingInterval(parsed.period);
        }
        if (typeof parsed.level === 'number' && parsed.level >= 0 && parsed.plan) {
          setTierByPlan((prev) => ({ ...prev, [parsed.plan!]: parsed.level! }));
        }
        setActiveTab('billing');
        setUpgradeModalOpen(true);
      } catch {
        // Ignore malformed storage
      }
      sessionStorage.removeItem('clearbook_pending_plan');
    }
    if (pendingSec) {
      const t = setTimeout(() => sessionStorage.removeItem('nirvul_pending_section'), 1500);
      return () => clearTimeout(t);
    }
  }, []);
  const [settings, setSettings] = useState<MerchantSettingsResponse | null>(null);
  const [cashAccounts, setCashAccounts] = useState<CashAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [billingNotice, setBillingNotice] = useState<string | null>(null);
  const [billingData, setBillingData] = useState<BillingPlansResponse | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [invoicesModalOpen, setInvoicesModalOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('pro');
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('monthly');
  const [checkoutCurrency, setCheckoutCurrency] = useState<'INR' | 'USD'>('INR');
  const [tierByPlan, setTierByPlan] = useState<Record<string, number>>({ max: 1, business: 2 });
  const [payingRazorpay, setPayingRazorpay] = useState(false);
  const [gatewayMode, setGatewayMode] = useState<'clearpay' | 'razorpay'>('clearpay');
  const [creatingClearpay, setCreatingClearpay] = useState(false);
  const [clearpaySession, setClearpaySession] = useState<SelfHostedCheckoutSession | null>(null);

  // Editable Form States
  const [businessName, setBusinessName] = useState('');
  const [storeCurrency, setStoreCurrency] = useState('USD');
  const [legalEntity, setLegalEntity] = useState('');
  const [tradeLicense, setTradeLicense] = useState('');
  const [bin, setBin] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [vatNumber, setVatNumber] = useState('');
  const [vatRate, setVatRate] = useState(0);
  const [commissionerate, setCommissionerate] = useState('');

  const [yearStart, setYearStart] = useState('1 July');
  const [timezone, setTimezone] = useState('Asia/Dhaka (UTC+06:00)');
  const [booksClose, setBooksClose] = useState('Last day of each month');
  const [lockedUntil, setLockedUntil] = useState('');

  // Close account danger state
  const [confirmationInput, setConfirmationInput] = useState('');
  const [isClosingAccount, setIsClosingAccount] = useState(false);

  // Add Cash Account State
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [newCashName, setNewCashName] = useState('');
  const [newCashKind, setNewCashKind] = useState<'bank' | 'bkash' | 'nagad' | 'cash'>('bank');
  const [newCashOpening, setNewCashOpening] = useState('');
  const [isAddingCash, setIsAddingCash] = useState(false);

  useEscapeKey(
    cashModalOpen || upgradeModalOpen || invoicesModalOpen || (confirmDeleteOpen && !isClosingAccount),
    () => {
      if (upgradeModalOpen && !payingRazorpay && !creatingClearpay) {
        setUpgradeModalOpen(false);
        setClearpaySession(null);
      } else if (invoicesModalOpen) setInvoicesModalOpen(false);
      else if (cashModalOpen) setCashModalOpen(false);
      else if (confirmDeleteOpen && !isClosingAccount) setConfirmDeleteOpen(false);
    }
  );

  // Account Password Change State
  const [curPassword, setCurPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmNextPassword, setConfirmNextPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPassword || nextPassword.length < 6) {
      if (showToast) showToast('New password must be at least 6 characters.', 'error');
      return;
    }
    if (nextPassword !== confirmNextPassword) {
      if (showToast) showToast('New passwords do not match.', 'error');
      return;
    }
    setChangingPwd(true);
    try {
      await api.post('/api/auth/change-password', {
        current_password: curPassword,
        new_password: nextPassword,
      });
      setCurPassword('');
      setNextPassword('');
      setConfirmNextPassword('');
      if (showToast) showToast('Password updated and other sessions signed out.', 'success');
    } catch (err: unknown) {
      if (showToast) showToast(err instanceof Error ? err.message : 'Failed to update password', 'error');
    } finally {
      setChangingPwd(false);
    }
  };

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [settRes, cashRes] = await Promise.all([
        apiSettings.getSettings(),
        apiSettings.getCashAccounts(),
      ]);
      setSettings(settRes);
      setCashAccounts(cashRes.accounts || []);

      const p = settRes.business_profile;
      const cur = settRes.currency || p?.currency || 'USD';
      setStoreCurrency(cur);
      setCurrency(cur);
      setBusinessName(p?.business_name || merchant?.name || '');
      setLegalEntity(p?.legal_entity || '');
      setTradeLicense(p?.trade_license || '');
      setBin(p?.bin || '');
      setAddress(p?.address || '');
      setPhone(p?.phone || '');
      setEmail(p?.email || '');

      const v = settRes.vat_tax;
      setVatNumber(v.registration_number || '');
      setVatRate(v.sales_rate || 0);
      setCommissionerate(v.commissionerate || '');

      const f = settRes.fiscal;
      setYearStart(f.year_start || '1 July');
      setTimezone(f.timezone || 'Asia/Dhaka (UTC+06:00)');
      setBooksClose(f.books_close || 'Last day of each month');
      setLockedUntil(f.locked_until || '');
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  }, [merchant?.name, showToast, setCurrency]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const loadBillingPlans = React.useCallback(async () => {
    if (!isOwner) return;
    try {
      setBillingLoading(true);
      const res = await api.get<BillingPlansResponse>('/api/billing/plans');
      setBillingData(res);
      if (res.default_checkout_currency === 'USD' || res.default_checkout_currency === 'INR') {
        setCheckoutCurrency((prev) => prev || res.default_checkout_currency);
      }
    } catch {
      // Non-owner or unavailable billing catalog
    } finally {
      setBillingLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    if (activeTab === 'billing' || upgradeModalOpen || invoicesModalOpen) {
      loadBillingPlans();
    }
  }, [activeTab, upgradeModalOpen, invoicesModalOpen, loadBillingPlans]);

  const handlePayWithRazorpay = async () => {
    if (!isOwner || payingRazorpay) return;
    setBillingNotice(null);
    setPayingRazorpay(true);
    try {
      const tierIdx = tierByPlan[selectedPlanId] ?? 0;
      const orderRes = await api.post<{
        ok: boolean;
        key_id: string;
        order_id: string;
        invoice_id: number;
        amount_minor: number;
        currency: string;
        plan_name: string;
        description: string;
        merchant_name: string;
        prefill?: { name?: string; email?: string; contact?: string };
      }>('/api/billing/razorpay/create-order', {
        plan_id: selectedPlanId,
        billing_interval: billingInterval,
        tier_index: tierIdx,
        currency: checkoutCurrency,
      });

      const scriptOk = await loadRazorpayScript();
      const RazorpayCtor = (window as RazorpayWindow).Razorpay;
      if (!scriptOk || !RazorpayCtor) {
        setPayingRazorpay(false);
        setBillingNotice('Could not load Razorpay Checkout script. Check your internet connection or ad-blocker and try again.');
        return;
      }

      const rzp = new RazorpayCtor({
        key: orderRes.key_id,
        amount: orderRes.amount_minor,
        currency: orderRes.currency,
        name: 'Clearbook',
        description: orderRes.description,
        order_id: orderRes.order_id,
        prefill: orderRes.prefill || {},
        notes: {
          invoice_id: String(orderRes.invoice_id),
          plan: selectedPlanId,
        },
        theme: {
          color: '#05572F',
        },
        modal: {
          ondismiss: () => {
            setPayingRazorpay(false);
          },
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          try {
            const verifyRes = await api.post<{ ok?: boolean; message?: string }>('/api/billing/razorpay/verify', {
              razorpay_order_id: response.razorpay_order_id || orderRes.order_id,
              razorpay_payment_id: response.razorpay_payment_id || '',
              razorpay_signature: response.razorpay_signature || '',
              invoice_id: orderRes.invoice_id,
            });
            setUpgradeModalOpen(false);
            setBillingNotice(null);
            await Promise.all([loadData(), loadBillingPlans()]);
            onRefresh?.();
            if (showToast) {
              showToast(verifyRes?.message || `Upgraded to Clearbook ${orderRes.plan_name}!`, 'success');
            }
          } catch (verifyErr: unknown) {
            setBillingNotice(
              verifyErr instanceof Error ? verifyErr.message : 'Payment verification failed. Contact support if charged.'
            );
          } finally {
            setPayingRazorpay(false);
          }
        },
      });

      rzp.on('payment.failed', (failEvent) => {
        setPayingRazorpay(false);
        setBillingNotice(failEvent?.error?.description || 'Razorpay payment failed. Please try again.');
      });

      rzp.open();
    } catch (err: unknown) {
      setPayingRazorpay(false);
      setBillingNotice(err instanceof Error ? err.message : 'Failed to initialize Razorpay checkout.');
    }
  };

  const handleStartClearpayCheckout = async () => {
    if (!isOwner || creatingClearpay || payingRazorpay) return;
    setBillingNotice(null);
    setCreatingClearpay(true);
    try {
      const tierIdx = tierByPlan[selectedPlanId] ?? 0;
      const sessionRes = await api.post<SelfHostedCheckoutSession>('/api/billing/self-hosted/create-session', {
        plan_id: selectedPlanId,
        billing_interval: billingInterval,
        tier_index: tierIdx,
        currency: checkoutCurrency,
      });
      setClearpaySession(sessionRes);
      await loadBillingPlans();
    } catch (err: unknown) {
      setBillingNotice(err instanceof Error ? err.message : 'Unable to start Clearbook Pay session.');
    } finally {
      setCreatingClearpay(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess('');
    try {
      await apiSettings.updateSettings({
        currency: storeCurrency,
        business_profile: {
          business_name: businessName,
          currency: storeCurrency,
          legal_entity: legalEntity,
          trade_license: tradeLicense,
          bin,
          address,
          phone,
          email,
        },
        vat_tax: {
          registration_number: vatNumber,
          sales_rate: vatRate,
          commissionerate,
          active: Boolean(vatNumber.trim()),
        },
        fiscal: {
          year_start: yearStart,
          timezone,
          books_close: booksClose,
          locked_until: lockedUntil.trim(),
        },
      });
      setCurrency(storeCurrency);
      setSaveSuccess('Settings saved successfully.');
      if (showToast) showToast('Settings saved successfully.', 'success');
      setTimeout(() => setSaveSuccess(''), 3000);
      onRefresh?.();
      await loadData();
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to update settings', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    loadData();
  };

  const handleCloseAccount = async () => {
    if (confirmationInput.trim() !== businessName.trim()) return;
    setConfirmDeleteOpen(true);
  };

  const handleConfirmFinalClose = async () => {
    setIsClosingAccount(true);
    try {
      await apiSettings.closeAccount(confirmationInput.trim());
      setConfirmDeleteOpen(false);
      if (showToast) showToast('Your account has been closed.', 'info');
      window.location.href = '/login';
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to close account', 'error');
    } finally {
      setIsClosingAccount(false);
    }
  };

  const handleAddCashAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCashName.trim()) return;
    setIsAddingCash(true);
    try {
      await apiSettings.createCashAccount({
        name: newCashName.trim(),
        kind: newCashKind,
        opening_balance: parseFloat(newCashOpening) || 0,
      });
      setCashModalOpen(false);
      setNewCashName('');
      setNewCashOpening('');
      const cashRes = await apiSettings.getCashAccounts();
      setCashAccounts(cashRes.accounts || []);
      if (showToast) showToast('Cash account added.', 'success');
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to add cash account', 'error');
    } finally {
      setIsAddingCash(false);
    }
  };

  const downloadExport = async (endpoint: string) => {
    try {
      const base = getApiBaseUrl();
      const res = await fetch(`${base}${endpoint}`, { credentials: 'include' });
      if (!res.ok) {
        let msg = `Export failed (HTTP ${res.status})`;
        try {
          const err = await res.json();
          if (err?.detail) msg = err.detail;
        } catch {}
        if (showToast) showToast(msg, 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = endpoint.split('/').pop() || 'export';
      a.download = `${slug}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to download export', 'error');
    }
  };

  const handleDownloadFullArchive = () => {
    const snapshot = {
      exported_at: new Date().toISOString(),
      merchant: { id: merchant?.id, name: businessName || merchant?.name },
      settings,
      cash_accounts: cashAccounts,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clearbook_snapshot_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (showToast) showToast('Downloaded merchant configuration & accounts snapshot JSON.', 'success');
  };

  const lastChanged = settings?.last_changed_at || 'Recently';
  const dataSynced = settings?.data_synced_at || 'Recently';

  if (loading && !settings) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400 text-sm">
        Loading settings...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 gap-4 border-b border-slate-200/80">
        <div className="flex flex-col">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Settings</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {businessName} · settings last changed {lastChanged} · account data synced {dataSynced}
          </p>
        </div>

        {isOwner && (
          <div className="flex items-center gap-3 shrink-0">
            {saveSuccess && (
              <span className="text-xs text-emerald-800 font-bold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 inline-flex items-center gap-1.5">
                <CheckIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{saveSuccess}</span>
              </span>
            )}
            <button
              onClick={handleDiscard}
              className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-semibold shadow-sm transition"
            >
              Discard changes
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="bg-[#062E1F] hover:bg-[#0B3B28] text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-sm transition disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        )}
      </div>

      {/* 2-Column Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Side: Vertical Tabs (~22% width / col-span-3) */}
        <div className="lg:col-span-3 flex flex-col gap-1 bg-white border border-slate-200 rounded-2xl p-2.5 shadow-sm">
          <button
            onClick={() => setActiveTab('profile')}
            className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'profile'
                ? 'bg-[var(--fy-soft)] text-[var(--fy-text)] font-bold border-l-4 border-[var(--fy-700)]'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            Business profile
          </button>
          <button
            onClick={() => setActiveTab('appearance')}
            className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'appearance'
                ? 'bg-[var(--fy-soft)] text-[var(--fy-text)] font-bold border-l-4 border-[var(--fy-700)]'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            Appearance &amp; theme
          </button>
          <button
            onClick={() => setActiveTab('tax')}
            className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'tax'
                ? 'bg-[#E6F7EF] text-[#025033] font-bold border-l-4 border-[#025033]'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            VAT &amp; tax
          </button>
          <button
            onClick={() => setActiveTab('fiscal')}
            className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'fiscal'
                ? 'bg-[#E6F7EF] text-[#025033] font-bold border-l-4 border-[#025033]'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Fiscal year &amp; timezone
          </button>
          <button
            onClick={() => setActiveTab('billing')}
            className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'billing'
                ? 'bg-[#E6F7EF] text-[#025033] font-bold border-l-4 border-[#025033]'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Subscription &amp; billing
          </button>
          <button
            onClick={() => setActiveTab('export')}
            className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
              activeTab === 'export'
                ? 'bg-[#E6F7EF] text-[#025033] font-bold border-l-4 border-[#025033]'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Data export
          </button>
          {isOwner && (
            <button
              onClick={() => setActiveTab('danger')}
              className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                activeTab === 'danger'
                  ? 'bg-rose-50 text-rose-800 font-bold border-l-4 border-rose-600'
                  : 'text-rose-700 hover:bg-rose-50/60'
              }`}
            >
              Close account
            </button>
          )}
        </div>

        {/* Right Side: Tab Content (~78% width / col-span-9) */}
        <div className="lg:col-span-9 flex flex-col gap-6">
          {/* Tab 1: Business Profile */}
          {activeTab === 'profile' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-slate-900">Business profile</span>
                  <span className="text-xs text-slate-500">Shown on exports, invoices, and the tax pack</span>
                </div>
                <span className="text-[10px] font-semibold text-slate-400">Merchant details</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">Business name</label>
                  <input
                    type="text"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">Store currency</label>
                  <select
                    value={storeCurrency}
                    onChange={(e) => setStoreCurrency(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol.trim()}) — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">Legal entity</label>
                  <input
                    type="text"
                    value={legalEntity}
                    onChange={(e) => setLegalEntity(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">Trade licence number</label>
                  <input
                    type="text"
                    value={tradeLicense}
                    onChange={(e) => setTradeLicense(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">BIN (Business Identification Number)</label>
                  <input
                    type="text"
                    value={bin}
                    onChange={(e) => setBin(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1 md:col-span-2">
                  <label className="text-[11px] font-semibold text-slate-600">Registered address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <div className="flex flex-col mb-3">
                  <span className="text-xs font-bold text-slate-900">Account security &amp; password</span>
                  <span className="text-[11px] text-slate-500">Updating your password signs out all other active browser sessions</span>
                </div>
                <form onSubmit={handleChangePassword} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">Current password</label>
                    <input
                      type="password"
                      value={curPassword}
                      onChange={(e) => setCurPassword(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl font-mono"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">New password</label>
                    <input
                      type="password"
                      value={nextPassword}
                      onChange={(e) => setNextPassword(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl font-mono"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">Confirm new password</label>
                    <input
                      type="password"
                      value={confirmNextPassword}
                      onChange={(e) => setConfirmNextPassword(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={changingPwd || !curPassword || nextPassword.length < 6}
                    className="px-3.5 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-40"
                  >
                    {changingPwd ? 'Updating...' : 'Update password'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Tab 2: Appearance & Theme */}
          {activeTab === 'appearance' && (
            <div className="bg-card border border-border rounded-[20px] p-5 sm:p-6 shadow-sm flex flex-col gap-6">
              <div className="pb-3 border-b border-border">
                <span className="text-[16px] font-semibold text-foreground tracking-[-0.02em]">Appearance &amp; theme</span>
                <p className="text-xs text-muted-foreground mt-0.5">Fernly workspace theme, live accent color palette, and calendar preferences</p>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Color mode</span>
                <div className="grid grid-cols-2 gap-3 max-w-md">
                  <button
                    type="button"
                    onClick={() => {
                      setTheme('light');
                      showToast?.('Switched to Light theme', 'info');
                    }}
                    className={`flex items-center gap-3 px-4 py-3 rounded-[14px] text-sm font-medium transition ${
                      theme === 'light'
                        ? 'bg-[var(--fy-soft)] text-foreground shadow-[inset_0_0_0_2px_var(--fy-600)]'
                        : 'bg-muted text-muted-foreground border border-border hover:text-foreground'
                    }`}
                  >
                    <Sun className="h-4 w-4 text-[var(--fy-mark)]" />
                    <div className="text-left">
                      <div className="text-xs font-semibold">Light</div>
                      <div className="text-[11px] text-muted-foreground">Warm paper surfaces</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTheme('dark');
                      showToast?.('Switched to Dark theme', 'info');
                    }}
                    className={`flex items-center gap-3 px-4 py-3 rounded-[14px] text-sm font-medium transition ${
                      theme === 'dark'
                        ? 'bg-[var(--fy-soft)] text-foreground shadow-[inset_0_0_0_2px_var(--fy-600)]'
                        : 'bg-muted text-muted-foreground border border-border hover:text-foreground'
                    }`}
                  >
                    <Moon className="h-4 w-4 text-[var(--fy-mark)]" />
                    <div className="text-left">
                      <div className="text-xs font-semibold">Dark</div>
                      <div className="text-[11px] text-muted-foreground">Deep pine surfaces</div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Accent color</span>
                <div className="flex flex-wrap gap-2.5">
                  {FERNLY_ACCENTS.map((item) => {
                    const active = accent.toLowerCase() === item.hex.toLowerCase();
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setAccent(item.hex);
                          showToast?.(`Accent set to ${item.label}`, 'success');
                        }}
                        className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                          active
                            ? 'bg-[var(--fy-soft)] text-foreground shadow-[inset_0_0_0_2px_var(--fy-600)]'
                            : 'bg-muted text-muted-foreground border border-border hover:text-foreground'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full inline-flex items-center justify-center text-white"
                          style={{ background: item.hex }}
                        >
                          {active && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                        </span>
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Calendar week starts on</span>
                <div className="inline-flex w-fit rounded-full bg-muted p-1 border border-border">
                  {([
                    { value: 0 as const, label: 'Sunday' },
                    { value: 1 as const, label: 'Monday' },
                  ]).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setWeekStart(opt.value);
                        showToast?.(`Calendar weeks now start on ${opt.label}`, 'info');
                      }}
                      className={`px-4 py-1.5 rounded-full text-xs font-semibold transition ${
                        weekStart === opt.value
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: VAT & Tax */}
          {activeTab === 'tax' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-slate-900">VAT &amp; tax</span>
                  <span className="text-xs text-slate-500">These fields exist so the tax pack is ready when you register</span>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                  {vatNumber ? 'Active' : 'Not in use yet'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">VAT registration number</label>
                  <input
                    type="text"
                    placeholder="Not in use yet"
                    value={vatNumber}
                    onChange={(e) => setVatNumber(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">VAT rate applied to sales (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="0"
                    value={vatRate || ''}
                    onChange={(e) => setVatRate(parseFloat(e.target.value) || 0)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-slate-600">VAT circle / commissionerate</label>
                  <input
                    type="text"
                    placeholder="Not in use yet"
                    value={commissionerate}
                    onChange={(e) => setCommissionerate(e.target.value)}
                    className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                No VAT is added to any invoice and no VAT appears in the profit and loss while these are empty. Filling them in changes future entries only — nothing already recorded is recalculated.
              </div>
            </div>
          )}

          {/* Tab 3: Fiscal year & timezone & Cash Accounts */}
          {activeTab === 'fiscal' && (
            <div className="flex flex-col gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-slate-900">Fiscal year &amp; timezone</span>
                    <span className="text-xs text-slate-500">Used by every financial report and the daily WhatsApp digest</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">Fiscal year starts</label>
                    <select
                      value={yearStart}
                      onChange={(e) => setYearStart(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                    >
                      <option value="1 July">1 July</option>
                      <option value="1 January">1 January</option>
                      <option value="1 April">1 April</option>
                      <option value="1 October">1 October</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">Timezone</label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                    >
                      <option value="UTC">UTC (Universal Coordinated Time)</option>
                      <option value="America/New_York">America/New_York (UTC-05:00)</option>
                      <option value="Europe/London">Europe/London (UTC+00:00)</option>
                      <option value="Asia/Dubai">Asia/Dubai (UTC+04:00)</option>
                      <option value="Asia/Kolkata">Asia/Kolkata (UTC+05:30)</option>
                      <option value="Asia/Dhaka (UTC+06:00)">Asia/Dhaka (UTC+06:00)</option>
                      <option value="Asia/Singapore">Asia/Singapore (UTC+08:00)</option>
                      <option value="Asia/Tokyo">Asia/Tokyo (UTC+09:00)</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">Books close on</label>
                    <select
                      value={booksClose}
                      onChange={(e) => setBooksClose(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                    >
                      <option value="Last day of each month">Last day of each month</option>
                      <option value="15th of each month">15th of each month</option>
                      <option value="Never">Never</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-600">Hard lock entries through</label>
                    <input
                      type="date"
                      value={lockedUntil}
                      onChange={(e) => setLockedUntil(e.target.value)}
                      className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                  Active fiscal year begins <span className="font-semibold text-slate-800">{yearStart}</span> ({timezone}).
                  {lockedUntil
                    ? ` Books are hard-locked through ${lockedUntil}; entries on or before that date are rejected.`
                    : ' Entries dated before a closed month need an owner\u0027s approval.'}
                </div>
              </div>

              {/* Cash Accounts List */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-slate-900">Cash &amp; bank accounts</span>
                    <span className="text-xs text-slate-500">Wallets and bank accounts where sales settle and payments originate</span>
                  </div>
                  {canManageCash && (
                    <button
                      type="button"
                      onClick={() => setCashModalOpen(true)}
                      className="bg-[#062E1F] hover:bg-[#0B3B28] text-white px-3 py-1.5 rounded-xl text-xs font-semibold shadow-sm"
                    >
                      + Add account
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400">
                        <th className="py-2 px-3">ACCOUNT NAME</th>
                        <th className="py-2 px-3">KIND</th>
                        <th className="py-2 px-3">DEFAULT</th>
                        <th className="py-2 px-3 text-right">LIVE BALANCE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-normal">
                      {cashAccounts.map((ca) => (
                        <tr key={ca.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{ca.name}</td>
                          <td className="py-2.5 px-3 text-slate-500 capitalize">{ca.kind}</td>
                          <td className="py-2.5 px-3">
                            {ca.is_default && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F7EF] text-[#025033]">
                                Default
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold font-mono tabular-nums text-slate-900">
                            {formatTaka(ca.balance_poisha)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Tab 4: Subscription & Billing */}
          {activeTab === 'billing' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-slate-900">Subscription &amp; billing</span>
                  <span className="text-xs text-slate-500">Plan details, Razorpay checkout, and invoice history</span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                      billingData?.razorpay_configured
                        ? 'bg-[#E6F7EF] text-[#025033] border-[#CAE4D8]'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    {billingData?.razorpay_configured ? 'Razorpay Ready' : 'Razorpay Setup Pending'}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F7EF] text-[#025033] border border-[#CAE4D8]">
                    Active
                  </span>
                </div>
              </div>

              {(() => {
                const defaultAccount = cashAccounts.find((a) => a.is_default) || cashAccounts[0];
                const defaultPaymentMethod = defaultAccount
                  ? `${defaultAccount.kind === 'bkash' ? 'bKash' : defaultAccount.kind.charAt(0).toUpperCase() + defaultAccount.kind.slice(1)} · ending ${defaultAccount.name.slice(-4)}`
                  : 'No payment method on file';
                const rawMethod = settings?.subscription?.payment_method;
                const paymentMethodDisplay = rawMethod || defaultPaymentMethod;
                const subCur = settings?.subscription?.currency;
                const formattedSubPrice =
                  settings?.subscription?.price_taka_month !== undefined
                    ? `${
                        subCur
                          ? formatBillingAmount((settings.subscription.price_taka_month || 0) * 100, subCur)
                          : formatTaka((settings.subscription.price_taka_month || 0) * 100)
                      } / month`
                    : '—';

                const ordersLimit = settings?.subscription?.orders_limit;
                const ordersUsed = settings?.subscription?.orders_used ?? 0;
                const usagePercent = ordersLimit && ordersLimit > 0
                  ? Math.min(100, (ordersUsed / ordersLimit) * 100)
                  : 0;

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="flex justify-between py-1 border-b border-slate-100">
                        <span className="text-slate-500">Plan:</span>
                        <span className="font-bold text-slate-900">{settings?.subscription?.plan_label || '—'}</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-100">
                        <span className="text-slate-500">Price:</span>
                        <span className="font-bold font-mono tabular-nums text-slate-900">{formattedSubPrice}</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-100">
                        <span className="text-slate-500">Next charge:</span>
                        <span className="font-semibold text-slate-800">{settings?.subscription?.next_charge_date || '—'}</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-100">
                        <span className="text-slate-500">Method:</span>
                        <span className="font-semibold text-slate-800">{paymentMethodDisplay}</span>
                      </div>
                    </div>

                    {/* Order usage meter */}
                    <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100">
                      <div className="flex justify-between text-xs font-semibold">
                        <span className="text-slate-700">Orders this month:</span>
                        <span className="font-mono tabular-nums text-slate-900">{ordersUsed} of {ordersLimit !== undefined ? ordersLimit : '—'}</span>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-[#062E1F] h-2 rounded-full transition-all"
                          style={{
                            width: `${usagePercent}%`,
                          }}
                        />
                      </div>
                    </div>
                  </>
                );
              })()}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setInvoicesModalOpen(true)}
                  className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Invoices ({billingData?.invoices?.length ?? 0})</span>
                </button>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      setBillingNotice(null);
                      setClearpaySession(null);
                      setUpgradeModalOpen(true);
                    }}
                    className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Upgrade Plan</span>
                  </button>
                )}
              </div>
              {billingNotice && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-slate-700 flex items-start justify-between gap-3">
                  <span className="leading-relaxed">{billingNotice}</span>
                  <button
                    type="button"
                    onClick={() => setBillingNotice(null)}
                    aria-label="Dismiss billing notice"
                    className="text-slate-400 hover:text-slate-600 p-0.5 shrink-0"
                  >
                    <CloseIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Tab 5: Data Export */}
          {activeTab === 'export' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-slate-900">Data export</span>
                  <span className="text-xs text-slate-500">Yours to take, any time, with immutable provenance tags</span>
                </div>
              </div>

              <div className="flex flex-col divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between py-3">
                  <div className="flex flex-col">
                    <span className="font-semibold text-slate-800">Full ledger, all entries with sources</span>
                    <span className="text-[11px] text-slate-500">Every journal line with origin tags and accounts</span>
                  </div>
                  <button
                    onClick={() => downloadExport('/api/export/ledger')}
                    className="px-3 py-1.5 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 shadow-sm"
                  >
                    CSV
                  </button>
                </div>

                <div className="flex items-center justify-between py-3">
                  <div className="flex flex-col">
                    <span className="font-semibold text-slate-800">Orders, settlements and returns</span>
                    <span className="text-[11px] text-slate-500">Order timeline, parcel delivery status and fees</span>
                  </div>
                  <button
                    onClick={() => downloadExport('/api/export/orders')}
                    className="px-3 py-1.5 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 shadow-sm"
                  >
                    CSV
                  </button>
                </div>

                <div className="flex items-center justify-between py-3">
                  <div className="flex flex-col">
                    <span className="font-semibold text-slate-800">Products with full cost price history</span>
                    <span className="text-[11px] text-slate-500">Versioned dated purchase costs and current stock on hand</span>
                  </div>
                  <button
                    onClick={() => downloadExport('/api/export/products')}
                    className="px-3 py-1.5 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 shadow-sm"
                  >
                    CSV
                  </button>
                </div>

                <div className="flex items-center justify-between py-3">
                  <div className="flex flex-col">
                    <span className="font-semibold text-slate-800">Everything, as a single snapshot</span>
                    <span className="text-[11px] text-slate-500">Merchant settings and cash accounts JSON snapshot</span>
                  </div>
                  <button
                    onClick={handleDownloadFullArchive}
                    className="px-3 py-1.5 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    Download JSON
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                Exports carry the source tag on every row, so another accountant can check where each figure came from.
              </div>
            </div>
          )}

          {/* Tab 6: Close Account Danger Zone */}
          {activeTab === 'danger' && isOwner && (
            <div className="bg-[#FFF5F5] border border-red-300 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between pb-3 border-b border-red-200">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-red-950">Close account</span>
                  <span className="text-xs text-red-700">Permanent data destruction safeguards</span>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-700 text-white">
                  Permanent
                </span>
              </div>

              <p className="text-xs text-red-800 leading-relaxed">
                Closing removes {settings?.subscription?.stores_count && settings.subscription.stores_count > 1 ? `all ${settings.subscription.stores_count} stores` : 'this store'}, all associated ledger entries and every connected source. Download your export first — we cannot restore the data afterwards.
              </p>

              <div className="flex flex-col gap-1.5 pt-1">
                <label className="text-xs font-bold text-red-950">
                  Type the store name <code className="bg-red-100 px-1.5 py-0.5 rounded text-red-900">{businessName}</code> to confirm:
                </label>
                <input
                  type="text"
                  placeholder={businessName}
                  value={confirmationInput}
                  onChange={(e) => setConfirmationInput(e.target.value)}
                  className="text-xs px-3 py-2 border border-red-300 rounded-xl focus:outline-none focus:ring-1 focus:ring-red-600 bg-white"
                />
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  disabled={confirmationInput.trim() !== businessName.trim() || isClosingAccount}
                  onClick={handleCloseAccount}
                  className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-xl text-xs font-bold shadow-sm transition disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  {isClosingAccount ? 'Closing...' : 'Close this account'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add Cash Account Modal */}
      {cashModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCashModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl flex flex-col gap-4 border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Add Cash / Bank Account</h3>
              <button onClick={() => setCashModalOpen(false)} aria-label="Close modal" className="text-slate-400 hover:text-slate-600 p-1"><CloseIcon className="w-4 h-4" /></button>
            </div>

            <form onSubmit={handleAddCashAccount} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Account Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. City Bank Primary / bKash Merchant"
                  value={newCashName}
                  onChange={(e) => setNewCashName(e.target.value)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Kind</label>
                <select
                  value={newCashKind}
                  onChange={(e) => setNewCashKind(e.target.value as any)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="bank">Bank account</option>
                  <option value="bkash">bKash wallet</option>
                  <option value="nagad">Nagad wallet</option>
                  <option value="cash">Cash in hand</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Opening Balance ({symbol.trim()})</label>
                <input
                  type="number"
                  placeholder="0"
                  value={newCashOpening}
                  onChange={(e) => setNewCashOpening(e.target.value)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCashModalOpen(false)}
                  className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingCash}
                  className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold"
                >
                  {isAddingCash ? 'Saving...' : 'Add Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Account Closure Modal */}
      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isClosingAccount && setConfirmDeleteOpen(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl flex flex-col gap-4 border border-red-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-red-100">
              <h3 className="text-base font-bold text-red-950">Confirm Permanent Account Closure</h3>
              <button
                type="button"
                disabled={isClosingAccount}
                onClick={() => setConfirmDeleteOpen(false)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-600 p-1 disabled:opacity-40"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              This will permanently close <span className="font-bold text-slate-900">{businessName}</span> and erase all associated ledger entries and connected data. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClosingAccount}
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClosingAccount}
                onClick={handleConfirmFinalClose}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-xl text-xs font-bold shadow-sm disabled:opacity-50"
              >
                {isClosingAccount ? 'Closing...' : 'Yes, Permanently Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade Plan Modal (Clearbook Pay Self-Hosted + Razorpay) */}
      {upgradeModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!payingRazorpay && !creatingClearpay) {
              setUpgradeModalOpen(false);
              setClearpaySession(null);
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="clearbook-upgrade-title"
        >
          <div
            className="bg-card text-card-foreground border border-border rounded-[24px] max-w-3xl w-full p-6 shadow-[var(--fy-pop)] flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/70">
              <div>
                <div className="flex items-center gap-2">
                  {clearpaySession && (
                    <button
                      type="button"
                      onClick={() => setClearpaySession(null)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg hover:bg-muted transition"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Plans</span>
                    </button>
                  )}
                  <h3 id="clearbook-upgrade-title" className="text-base font-bold text-foreground">
                    {clearpaySession ? 'Clearbook Pay — Self-Hosted Checkout' : 'Upgrade Clearbook Plan'}
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {clearpaySession
                    ? 'Scan the UPI QR code or pay via bank/wallet and submit your UTR reference.'
                    : 'Choose Clearbook Pay (0% fee Direct UPI QR / Bank) or Razorpay.'}
                </p>
              </div>
              <button
                type="button"
                disabled={payingRazorpay || creatingClearpay}
                onClick={() => {
                  setUpgradeModalOpen(false);
                  setClearpaySession(null);
                }}
                aria-label="Close upgrade modal"
                className="text-muted-foreground hover:text-foreground p-1.5 rounded-lg fy-focus"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            {clearpaySession ? (
              <ClearbookPayCheckout
                session={clearpaySession}
                compact
                onSessionUpdate={(next) => {
                  setClearpaySession(next);
                }}
                onPaid={async () => {
                  await Promise.all([loadData(), loadBillingPlans()]);
                  onRefresh?.();
                  if (showToast) {
                    showToast(`Upgraded to Clearbook ${clearpaySession.plan_name} cleanly!`, 'success');
                  }
                }}
                onDoneNavigate={async () => {
                  setClearpaySession(null);
                  setUpgradeModalOpen(false);
                  await Promise.all([loadData(), loadBillingPlans()]);
                  onRefresh?.();
                }}
              />
            ) : (
              <>
                {/* Gateway Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGatewayMode('clearpay');
                      setBillingNotice(null);
                    }}
                    className={`rounded-2xl border p-3 text-left transition flex items-start justify-between gap-2 ${
                      gatewayMode === 'clearpay'
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border bg-background/50 hover:border-foreground/30'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <QrCode className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-foreground">Clearbook Pay (Self-Hosted)</div>
                        <div className="text-[11px] text-muted-foreground">Direct UPI QR · Bank Transfer · 0% Fee</div>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                      {billingData?.self_hosted_gateway?.enabled ? 'Ready' : 'Setup'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setGatewayMode('razorpay');
                      setBillingNotice(null);
                    }}
                    className={`rounded-2xl border p-3 text-left transition flex items-start justify-between gap-2 ${
                      gatewayMode === 'razorpay'
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border bg-background/50 hover:border-foreground/30'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-muted text-foreground flex items-center justify-center shrink-0">
                        <CreditCard className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-foreground">Razorpay Checkout</div>
                        <div className="text-[11px] text-muted-foreground">Instant Cards · Netbanking · Wallets</div>
                      </div>
                    </div>
                    <span className="rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] font-bold">
                      {billingData?.razorpay_configured ? 'Ready' : 'Keys'}
                    </span>
                  </button>
                </div>

                {/* Billing interval + Currency controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-xl bg-muted p-1 border border-border/60">
                    {(['monthly', 'yearly'] as const).map((interval) => (
                      <button
                        key={interval}
                        type="button"
                        onClick={() => setBillingInterval(interval)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                          billingInterval === interval
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {interval === 'yearly' ? 'Yearly (Save up to 60%)' : 'Monthly'}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-xl bg-muted p-1 border border-border/60">
                    {(['INR', 'USD'] as const).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => setCheckoutCurrency(cur)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                          checkoutCurrency === cur
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {cur === 'INR' ? 'INR (₹ · UPI / Card)' : 'USD ($ · Intl)'}
                      </button>
                    ))}
                  </div>
                </div>

            {billingLoading && !billingData ? (
              <div className="py-10 text-center text-xs text-muted-foreground">Loading Clearbook plan catalog…</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(billingData?.plans || []).map((plan) => {
                  const isSelected = selectedPlanId === plan.id;
                  const tIdx = Math.max(0, Math.min(plan.tiers.length - 1, tierByPlan[plan.id] ?? 0));
                  const activeTier = plan.tiers[tIdx];
                  const rate = checkoutCurrency === 'INR' ? billingData?.usd_to_inr_rate || 85 : 1;
                  const monthlyUsd = billingInterval === 'yearly' ? activeTier.yearly_monthly_usd : activeTier.monthly_usd;
                  const totalUsd = monthlyUsd * (billingInterval === 'yearly' ? 12 : 1);
                  const totalMinor = Math.max(100, Math.round(totalUsd * rate * 100));

                  return (
                    <div
                      key={plan.id}
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`cursor-pointer rounded-2xl border p-4 transition flex flex-col justify-between gap-3 ${
                        isSelected
                          ? 'border-primary bg-primary/5 ring-1 ring-primary'
                          : 'border-border bg-background/50 hover:border-foreground/30'
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-foreground">{plan.name}</span>
                          {plan.popular && (
                            <span className="rounded-full bg-[var(--fy-soft)] text-[var(--fy-text)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                              Popular
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground leading-snug">{plan.tagline}</p>

                        {plan.tiers.length > 1 ? (
                          <div onClick={(e) => e.stopPropagation()} className="mt-1">
                            <select
                              aria-label={`${plan.name} monthly volume`}
                              value={tIdx}
                              onChange={(e) => {
                                setSelectedPlanId(plan.id);
                                setTierByPlan((prev) => ({ ...prev, [plan.id]: Number(e.target.value) }));
                              }}
                              className="w-full text-xs px-2.5 py-1.5 rounded-xl border border-input bg-card text-foreground"
                            >
                              {plan.tiers.map((t, i) => (
                                <option key={t.label} value={i}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <span className="text-[11px] font-semibold text-foreground/80">{activeTier.label}</span>
                        )}
                      </div>

                      <div className="pt-2 border-t border-border/60 flex items-baseline justify-between gap-2">
                        <div>
                          <span className="text-lg font-bold font-mono tabular-nums text-foreground">
                            {formatBillingAmount(totalMinor, checkoutCurrency)}
                          </span>
                          <span className="text-[11px] text-muted-foreground ml-1">
                            / {billingInterval === 'yearly' ? 'year' : 'month'}
                          </span>
                        </div>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          (${monthlyUsd}/mo)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {billingNotice && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-300">
                {billingNotice}
              </div>
            )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border/70">
                  <span className="text-[11px] text-muted-foreground">
                    {gatewayMode === 'clearpay'
                      ? billingData?.self_hosted_gateway?.enabled
                        ? 'Zero third-party fees · Direct UPI QR & Bank transfer.'
                        : 'Configure your UPI ID or Bank account in Admin Console -> Billing & Plans.'
                      : billingData?.razorpay_configured
                      ? 'Secured by Razorpay HMAC-SHA256 verification.'
                      : 'Server keys missing: add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel.'}
                  </span>
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      disabled={payingRazorpay || creatingClearpay}
                      onClick={() => {
                        setUpgradeModalOpen(false);
                        setClearpaySession(null);
                      }}
                      className="px-3.5 py-2 border border-border rounded-xl text-xs font-semibold text-foreground hover:bg-muted"
                    >
                      Cancel
                    </button>
                    {gatewayMode === 'clearpay' ? (
                      <button
                        type="button"
                        disabled={creatingClearpay || !billingData}
                        onClick={handleStartClearpayCheckout}
                        className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>{creatingClearpay ? 'Creating Checkout…' : 'Continue with Clearbook Pay'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={payingRazorpay || !billingData}
                        onClick={handlePayWithRazorpay}
                        className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>{payingRazorpay ? 'Opening Razorpay…' : 'Pay with Razorpay'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Billing Invoices Modal */}
      {invoicesModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInvoicesModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="billing-invoices-title"
        >
          <div
            className="bg-card text-card-foreground border border-border rounded-[24px] max-w-2xl w-full p-6 shadow-[var(--fy-pop)] flex flex-col gap-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-border/70">
              <div>
                <h3 id="billing-invoices-title" className="text-base font-bold text-foreground">
                  Billing Invoices
                </h3>
                <p className="text-xs text-muted-foreground">Subscription payments &amp; Razorpay receipts</p>
              </div>
              <button
                type="button"
                onClick={() => setInvoicesModalOpen(false)}
                aria-label="Close invoices modal"
                className="text-muted-foreground hover:text-foreground p-1.5 rounded-lg fy-focus"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            {!billingData?.invoices?.length ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No billing invoices recorded for this workspace yet.
              </div>
            ) : (
              <div className="overflow-x-auto border border-border rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/70 text-[11px] uppercase text-muted-foreground font-bold border-b border-border">
                    <tr>
                      <th className="py-2.5 px-3">Invoice</th>
                      <th className="py-2.5 px-3">Plan</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Payment Details</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {billingData.invoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-muted/40">
                        <td className="py-2.5 px-3 font-mono font-semibold text-foreground">#{inv.id}</td>
                        <td className="py-2.5 px-3 capitalize text-foreground">{inv.plan_id}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold tabular-nums text-foreground">
                          {formatBillingAmount(inv.amount_minor, inv.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground max-w-[220px] truncate" title={inv.payment_details}>
                          {inv.payment_details || inv.billing_period}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${
                              inv.status === 'paid'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : inv.status === 'failed'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
