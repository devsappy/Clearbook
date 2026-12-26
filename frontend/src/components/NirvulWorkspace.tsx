'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';
import { FernlyCommerceDashboard } from '@/components/FernlyCommerceDashboard';
import { FernlyCalendarView } from '@/components/FernlyCalendarView';
import { AiAssistantView } from '@/components/AiAssistantView';
import { OrderPipeline } from '@/components/OrderPipeline';
import { WhatsAppActivityCard } from '@/components/WhatsAppActivityCard';
import { PnLTable } from '@/components/PnLTable';
import { DashboardProductPerformance } from '@/components/DashboardProductPerformance';
import { AdsView } from '@/components/AdsView';
import { MiscExpenseCard } from '@/components/MiscExpenseCard';
import { OrdersView } from '@/components/OrdersView';
import { ProductsView } from '@/components/ProductsView';
import { ExpensesView } from '@/components/ExpensesView';
import { SuppliersView } from '@/components/SuppliersView';
import { WhatsAppAssistantView } from '@/components/WhatsAppAssistantView';
import { IntegrationsView } from '@/components/IntegrationsView';
import { SettingsView } from '@/components/SettingsView';
import { PosView } from '@/components/PosView';
import { MoneyView } from '@/components/MoneyView';
import { SettlementsView } from '@/components/SettlementsView';
import { ExceptionsView } from '@/components/ExceptionsView';
import { TeamRolesView } from '@/components/TeamRolesView';
import { ReportsView } from '@/components/ReportsView';
import { IntegrationsModal } from '@/components/IntegrationsModal';
import { ExpenseModal } from '@/components/ExpenseModal';
import { PurchaseModal } from '@/components/PurchaseModal';
import { WhatsAppDrawer } from '@/components/WhatsAppDrawer';
import { DeveloperCockpit } from '@/components/DeveloperCockpit';
import { TenantSwitcherModal } from '@/components/TenantSwitcherModal';
import { AdminConsoleView } from '@/components/AdminConsoleView';
import { User, DashboardData, Order, Product, CashAccount } from '@/types';
import { api, apiSettings } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { realtime } from '@/lib/events';
import { InfoIcon, MenuIcon, PauseIcon, PlayIcon } from '@/components/icons';
import { NirvulAuthScreen } from '@/components/NirvulAuthScreen';

export function NirvulWorkspace() {
  const router = useRouter();
  const { setCurrency } = useCurrency();
  const [user, setUser] = useState<User | null>(null);
  const [merchant, setMerchant] = useState<{ id: number; name: string; currency?: string; status?: 'active' | 'paused'; paused_reason?: string | null } | null>(null);
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [timeRange, setTimeRange] = useState<'month' | 'last30' | 'last7' | 'custom'>('month');
  const [customDates, setCustomDates] = useState<{ from: string; to: string } | null>(null);
  const [globalOrderSearch, setGlobalOrderSearch] = useState<string>('');
  const [liveStatus, setLiveStatus] = useState<'connected' | 'connecting' | 'offline'>('connecting');
  const [toastState, setToastState] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Modals
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);
  const [tenantSwitcherOpen, setTenantSwitcherOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Data
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([]);
  const [recentEntries, setRecentEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastState({ msg, type });
    setTimeout(() => setToastState(null), 5000);
  }, []);

  const rangeFor = useCallback((range: 'month' | 'last30' | 'last7' | 'custom'): { from: string; to: string } => {
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let from: Date;
    if (range === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1);
    else if (range === 'last30') from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    else if (range === 'last7') from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    else if (range === 'custom' && customDates) return customDates;
    else from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return { from: fmt(from), to: fmt(now) };
  }, [customDates]);

  const loadData = useCallback(async () => {
    try {
      const r = rangeFor(timeRange);
      // Fetch dashboard & money first for instant screen render
      const [dashRes, moneyRes] = await Promise.all([
        api.get<DashboardData>(`/api/dashboard?from=${r.from}&to=${r.to}`),
        api.get<{ entries: any[]; cash: CashAccount[] | { cash_accounts?: CashAccount[] } | null }>('/api/money'),
      ]);

      setDashboard(dashRes);
      if (dashRes?.currency) {
        setCurrency(dashRes.currency);
      }
      const rawCash = moneyRes?.cash;
      const resolvedCashAccounts = Array.isArray(rawCash)
        ? rawCash
        : (rawCash && Array.isArray(rawCash.cash_accounts) ? rawCash.cash_accounts : []);
      setCashAccounts(resolvedCashAccounts);
      setRecentEntries(moneyRes?.entries || []);
      setLoading(false);

      // Load orders and products concurrently without blocking dashboard display
      const [ordRes, prodRes] = await Promise.all([
        api.get<any>('/api/orders').catch(() => ({ rows: [] })),
        api.get<any>('/api/products').catch(() => []),
      ]);

      const orderList = Array.isArray(ordRes)
        ? ordRes
        : (ordRes?.rows && Array.isArray(ordRes.rows))
        ? ordRes.rows
        : [];
      const productList = Array.isArray(prodRes)
        ? prodRes
        : (prodRes?.rows && Array.isArray(prodRes.rows))
        ? prodRes.rows
        : [];

      setOrders(orderList);
      setProducts(productList);
    } catch (err: any) {
      if (err.status === 401) {
        setUser(null);
        router.replace('/login');
      }
    } finally {
      setLoading(false);
    }
  }, [router, timeRange, rangeFor, setCurrency]);

  // Check auth session once on mount without triggering 401 console errors
  const syncSession = useCallback(async () => {
    try {
      const res = await api.get<{
        authenticated?: boolean;
        user: User | null;
        merchant: { id: number; name: string; currency?: string; status?: 'active' | 'paused'; paused_reason?: string | null } | null;
      }>('/api/auth/session');
      if (res?.authenticated !== false && res?.user) {
        setUser(res.user);
        if (res?.merchant) {
          setMerchant(res.merchant);
          if (res.merchant.currency) {
            setCurrency(res.merchant.currency);
          }
        }
        if (res.user.role === 'super_admin') {
          setCurrentTab('admin_overview');
          setLoading(false);
        } else if (res?.merchant?.status === 'paused' && res.user.role !== 'admin') {
          setLoading(false);
        }
      } else {
        setUser(null);
        setLoading(false);
      }
    } catch {
      setUser(null);
      setLoading(false);
    }
  }, [setCurrency]);

  useEffect(() => {
    syncSession();
  }, [syncSession]);

  // Global 401 session-expiry handler
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAuthExpired = () => {
      setUser(null);
      router.replace('/login');
    };
    window.addEventListener('nirvul:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('nirvul:auth-expired', handleAuthExpired);
  }, [router]);

  // Refresh merchant dashboard & ledger whenever session is ready or date range changes
  useEffect(() => {
    if (!user) return;
    if (user.role === 'super_admin') return;
    if (merchant?.status === 'paused' && user.role !== 'admin') return;
    loadData();
  }, [user, merchant?.status, loadData]);

  const handleInspectTenant = async (merchantId: number, merchantName: string) => {
    try {
      await api.post('/api/admin/switch-tenant', { merchant_id: merchantId });
      const meRes = await api.get<{ user: User; merchant: { id: number; name: string; status?: 'active' | 'paused'; paused_reason?: string | null } }>('/api/me');
      if (meRes?.merchant) {
        setMerchant(meRes.merchant);
      } else {
        setMerchant({ id: merchantId, name: merchantName });
      }
      await loadData();
      setCurrentTab('dashboard');
      showToast(`Switched developer context to ${merchantName}`);
    } catch (err: any) {
      showToast(err.message || 'Failed to switch merchant');
    }
  };

  const handleResumeCurrentTenant = async () => {
    if (!merchant) return;
    try {
      await api.post(`/api/admin/tenants/${merchant.id}/resume`);
      setMerchant((prev) => (prev ? { ...prev, status: 'active', paused_reason: null } : null));
      showToast(`Tenant "${merchant.name}" access has been resumed successfully.`);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to resume tenant');
    }
  };

  // Realtime SSE connection
  useEffect(() => {
    if (!user) return;

    realtime.connect();
    const unsubStatus = realtime.onStatusChange((s) => setLiveStatus(s));

    // Hot-update data on any ledger or order event!
    const unsubEvents = realtime.subscribe(() => {
      if (user.role !== 'super_admin') {
        loadData();
      }
    });

    return () => {
      unsubStatus();
      unsubEvents();
      realtime.disconnect();
    };
  }, [user, loadData]);

  // Sync active tab with URL query parameter or pending navigation intent
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const pendingTab = sessionStorage.getItem('nirvul_pending_tab');
      const pendingPlan = sessionStorage.getItem('clearbook_pending_plan');
      const params = new URLSearchParams(window.location.search);
      const tabParam = pendingTab || params.get('tab') || (pendingPlan ? 'settings' : null);
      if (tabParam) {
        setCurrentTab(tabParam);
      }
      if (pendingPlan && !sessionStorage.getItem('nirvul_pending_section')) {
        sessionStorage.setItem('nirvul_pending_section', 'billing');
      }
      try {
        if (localStorage.getItem('clearbook_sidebar_collapsed') === 'true') {
          setSidebarCollapsed(true);
        }
      } catch {
        // Ignore storage restrictions
      }
      if (pendingTab) {
        const t = setTimeout(() => sessionStorage.removeItem('nirvul_pending_tab'), 1500);
        return () => clearTimeout(t);
      }
    }
  }, []);

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('clearbook_sidebar_collapsed', next ? 'true' : 'false');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const handleTabChange = (tab: string) => {
    setCurrentTab(tab);
    if (typeof window !== 'undefined') {
      const url = tab === 'dashboard' ? window.location.pathname : `?tab=${tab}`;
      window.history.replaceState(null, '', url);
    }
  };

  const handleSignOut = async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {}
    setUser(null);
    router.replace('/login');
  };

  if (!user) {
    if (loading) {
      return (
        <div className="min-h-screen bg-[#F6F8F7] flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-[#064E3B] animate-spin" />
          <span className="text-sm font-semibold text-slate-600">Loading...</span>
        </div>
      );
    }
    return <NirvulAuthScreen onAuthenticated={syncSession} />;
  }

  // Account Suspended Screen for Tenant Users (Agency Owner / Accountant)
  if (merchant?.status === 'paused' && user.role !== 'super_admin' && user.role !== 'admin') {
    return (
      <div className="min-h-screen bg-[#E6F7EF] flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#FFFFFF] rounded-3xl p-8 sm:p-10 border border-[#E5EAE7] shadow-xl flex flex-col items-center text-center gap-6 animate-in fade-in zoom-in-95 duration-200">
          <div className="w-16 h-16 rounded-2xl bg-[#E6F7EF] text-[#025033] flex items-center justify-center border border-[#CAE4D8]">
            <PauseIcon className="w-8 h-8 text-[#025033]" />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#025033] bg-[#E6F7EF] px-3.5 py-1 rounded-full border border-[#CAE4D8] w-fit mx-auto">
              Account Suspended
            </span>
            <h1 className="text-2xl font-black text-[#025033] mt-1">
              Subscription Payment Overdue
            </h1>
            <p className="text-sm text-[#3A8067]">
              Access to <strong className="text-[#025033]">{merchant.name}</strong> is temporarily paused due to an outstanding subscription invoice.
            </p>
          </div>

          <div className="w-full bg-[#FAFCF9] border border-[#E5EAE7] rounded-2xl p-5 text-left flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[#3A8067] font-medium">Store Account</span>
              <span className="font-bold text-[#025033]">{merchant.name} (#{merchant.id})</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#3A8067] font-medium">Your Role</span>
              <span className="font-semibold text-[#025033]">{user.role_label}</span>
            </div>
            <div className="pt-2.5 border-t border-[#E5EAE7] flex flex-col gap-1.5">
              <span className="text-[#3A8067] font-medium text-xs">Suspension Note:</span>
              <span className="font-semibold text-[#025033] bg-[#E6F7EF] p-3 rounded-xl border border-[#CAE4D8] text-sm leading-relaxed">
                {merchant.paused_reason || 'Subscription payment overdue'}
              </span>
            </div>
          </div>

          <p className="text-sm text-[#3A8067] max-w-sm leading-relaxed">
            Please contact the Clearbook Platform Super Administrator to settle the balance and restore immediate access.
          </p>

          <div className="w-full flex flex-col gap-2.5 pt-2">
            <button
              onClick={() => window.location.reload()}
              className="w-full py-3 rounded-xl bg-[#025033] hover:bg-[#00432C] text-[#FFFFFF] text-sm font-bold transition shadow-sm"
            >
              Check &amp; Refresh Status
            </button>
            <button
              onClick={handleSignOut}
              className="w-full py-3 rounded-xl border border-[#E5EAE7] hover:bg-[#E6F7EF] text-[#3A8067] text-sm font-semibold transition"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const exceptionsCount = dashboard?.alerts
    ? (dashboard.alerts.stuck_parcels || 0) +
      (dashboard.alerts.short_settlements || 0) +
      (dashboard.alerts.missing_costs || 0)
    : 0;

  const openOrdersCount = Math.max(
    0,
    (dashboard?.kpis?.orders_placed ?? 0) -
      (dashboard?.kpis?.delivered_orders ?? 0) -
      (dashboard?.kpis?.returned_orders ?? 0)
  );
  const rawDeliveryRate = dashboard?.kpis?.delivery_rate ?? 0;
  const deliveryPct = rawDeliveryRate <= 1 ? rawDeliveryRate * 100 : rawDeliveryRate;

  return (
    <div className="flex min-h-[100dvh] w-full gap-3 p-2 sm:p-3 lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden bg-background">
      {/* 1. Navigation Sidebar (Desktop + Mobile Drawer + Mobile Pill TabBar) */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={(tab) => {
          handleTabChange(tab);
          setMobileMenuOpen(false);
        }}
        user={user}
        merchantName={merchant?.name}
        attentionCount={exceptionsCount}
        openOrdersCount={openOrdersCount}
        deliveryPct={deliveryPct}
        liveStatus={liveStatus}
        onSignOut={handleSignOut}
        onOpenWhatsApp={() => setWhatsAppOpen(true)}
        onOpenTenantSwitcher={() => setTenantSwitcherOpen(true)}
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
        onMobileOpen={() => setMobileMenuOpen(true)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
      />

      {/* 2. Right Workspace Column: Fernly Top Header + Scrollable Main Canvas */}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-[14px] lg:min-h-0">
        {(user.role !== 'super_admin' || !currentTab.startsWith('admin_')) && (
          <Header
            user={user}
            currentTab={currentTab}
            timeRange={timeRange}
            onTimeRangeChange={(range, custom) => {
              setTimeRange(range);
              if (custom) {
                setCustomDates(custom);
              }
            }}
            customFrom={customDates?.from}
            customTo={customDates?.to}
            exceptionsCount={exceptionsCount}
            onReviewExceptions={() => setCurrentTab('attention')}
            onOpenExpenseModal={() => setExpenseModalOpen(true)}
            onOpenPurchaseModal={() => setPurchaseModalOpen(true)}
            onRefresh={loadData}
            onOpenSettings={() => handleTabChange('settings')}
            onOpenTab={(tab) => handleTabChange(tab)}
            alerts={dashboard?.alerts}
            todayDeliveries={dashboard?.today_deliveries}
            onCurrencyChange={async (nextCurrency) => {
              try {
                await apiSettings.updateSettings({ currency: nextCurrency });
                setCurrency(nextCurrency);
                setMerchant((prev) => (prev ? { ...prev, currency: nextCurrency } : prev));
                await loadData();
                showToast(`Store currency updated to ${nextCurrency}.`, 'success');
              } catch (err: unknown) {
                showToast(err instanceof Error ? err.message : 'Failed to update currency', 'error');
              }
            }}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onSearchSubmit={(q) => {
              setGlobalOrderSearch(q);
              setCurrentTab('orders');
            }}
          />
        )}

        <main className="fy-scroll min-w-0 flex-1 rounded-[22px] sm:rounded-[26px] bg-muted border border-border/60 shadow-[var(--fy-shadow)] p-3.5 sm:p-6 pb-24 lg:pb-6 flex flex-col gap-5 sm:gap-6 overflow-x-hidden lg:min-h-0 lg:overflow-y-auto">
          {/* Mobile Header Bar exclusively for Super Admin views */}
          {user.role === 'super_admin' && currentTab.startsWith('admin_') && (
            <div className="no-print lg:hidden flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold text-[var(--fy-strong)]">Clearbook</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--fy-soft)] text-[var(--fy-text)] font-semibold">
                  {currentTab.replace('_', ' ')}
                </span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="p-2 rounded-full bg-card border border-border text-foreground flex items-center justify-center"
                title="Open Navigation Menu"
                aria-label="Open Navigation Menu"
              >
                <MenuIcon className="w-5 h-5" />
              </button>
            </div>
          )}

        {/* Paused Tenant Warning Banner for Admins */}
        {merchant?.status === 'paused' && user.role === 'admin' && (
          <div className="bg-[#00432C] text-white rounded-2xl p-4.5 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md border border-[#05572F] animate-in fade-in slide-in-from-top-1">
            <div className="flex items-center gap-3.5 text-sm">
              <span className="w-9 h-9 rounded-xl bg-[#05572F] border border-[#3A8067] flex items-center justify-center shrink-0">
                <PauseIcon className="w-5 h-5 text-[#CAE4D8]" />
              </span>
              <div>
                <span className="font-bold block tracking-wide text-sm sm:text-base">
                  TENANT ACCOUNT PAUSED: {merchant.name} (Staff Locked Out)
                </span>
                <span className="text-[#CAE4D8] text-xs">
                  Reason: <strong>{merchant.paused_reason || 'Subscription payment overdue'}</strong>. Staff cannot access the dashboard until resumed.
                </span>
              </div>
            </div>
            <button
              onClick={handleResumeCurrentTenant}
              className="px-4.5 py-2 rounded-xl bg-[#05572F] text-white hover:bg-[#025033] font-bold text-sm transition shrink-0 border border-[#CAE4D8] flex items-center gap-2"
            >
              <span>Resume Tenant Access</span>
              <PlayIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Developer Impersonation Oversight Banner */}
        {(user.role === 'admin' || user.role === 'super_admin') && currentTab === 'dashboard' && (
          <div className="bg-[#00432C] text-white border border-[#05572F] rounded-2xl p-4 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
            <div className="flex items-center gap-3 text-sm">
              <span className="w-2.5 h-2.5 rounded-full bg-[#CAE4D8] animate-pulse shrink-0" />
              <span>
                <strong>Platform Oversight Active:</strong> Currently inspecting live books &amp; dashboard for{' '}
                <strong className="underline text-[#FFFFFF] font-bold">{merchant?.name || 'Artisan Wear Bangladesh'}</strong>.
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                onClick={() => setTenantSwitcherOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-[#05572F] hover:bg-[#025033] text-[#CAE4D8] text-xs font-semibold border border-[#3A8067] transition"
              >
                Switch Tenant ▾
              </button>
              <button
                onClick={() => setCurrentTab('admin_overview')}
                className="px-3.5 py-2 rounded-xl bg-[#025033] hover:bg-[#05572F] text-white text-xs font-bold transition border border-[#CAE4D8]"
              >
                Exit to Super Admin Console
              </button>
            </div>
          </div>
        )}

        {/* Real-time Toast Banner */}
        {toastState && (
          <div
            className={`p-3.5 rounded-2xl flex items-center justify-between text-sm shadow-md border ${
              toastState.type === 'error'
                ? 'bg-rose-700 text-white border-rose-800'
                : toastState.type === 'info'
                ? 'bg-slate-800 text-white border-slate-700'
                : 'bg-[#062E1F] text-white border-[#10533A]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  toastState.type === 'error'
                    ? 'bg-rose-200'
                    : toastState.type === 'info'
                    ? 'bg-sky-300'
                    : 'bg-emerald-300'
                }`}
              />
              <span>{toastState.msg}</span>
            </div>
            <button
              onClick={() => setToastState(null)}
              className="text-white/80 hover:text-white text-sm px-2"
            >
              &times;
            </button>
          </div>
        )}

        {/* Loading state placeholder */}
        {loading && !dashboard && !currentTab.startsWith('admin_') && currentTab !== 'users_overview' && user.role !== 'super_admin' ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3.5 text-slate-600">
            <div className="w-9 h-9 rounded-full border-2 border-slate-200 border-t-[#064E3B] animate-spin" />
            <span className="text-sm font-medium">Loading ledger &amp; cash accounts...</span>
          </div>
        ) : currentTab === 'admin_cockpit' ? (
          <DeveloperCockpit
            onInspectTenant={handleInspectTenant}
            activeMerchantId={merchant?.id}
          />
        ) : (currentTab.startsWith('admin_') || currentTab === 'users_overview' || (user.role === 'super_admin' && !['dashboard', 'attention', 'orders', 'settlements', 'products', 'inventory', 'suppliers', 'expenses', 'reports', 'pos', 'integrations', 'whatsapp', 'team', 'settings', 'money'].includes(currentTab))) ? (
          /* SUPER ADMIN VIEW: Nirvul360 Admin Console matching Nirvul360 Admin Panel.pdf */
          <AdminConsoleView
            currentTab={currentTab === 'users_overview' ? 'admin_users' : currentTab}
            onTabChange={setCurrentTab}
            onInspectTenant={handleInspectTenant}
            showToast={showToast}
          />
        ) : (
          <>
            {/* View: Dashboard (Fernly Bento + Live Accounting Breakdown) */}
            {currentTab === 'dashboard' && dashboard && (
              <div className="flex flex-col gap-6 pb-8">
                <FernlyCommerceDashboard
                  dashboard={dashboard}
                  user={user}
                  merchant={merchant}
                  fallbackOrders={orders}
                  onOpenTab={(tab) => handleTabChange(tab)}
                  onOpenExpenseModal={() => setExpenseModalOpen(true)}
                  onOpenPurchaseModal={() => setPurchaseModalOpen(true)}
                  onRefresh={loadData}
                />

                {/* Numbers You Can Trust Notice */}
                <div className="bg-card border border-border/60 rounded-[20px] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 text-[12.5px] sm:text-[13px] text-muted-foreground shadow-[var(--fy-shadow)]">
                  <div className="flex items-center gap-2.5">
                    <InfoIcon className="w-4 h-4 text-[var(--fy-mark)] shrink-0" />
                    <span>
                      <strong className="font-semibold text-foreground">Numbers you can trust:</strong> Profit only includes delivered orders. Product value is measured at versioned purchase cost.
                    </span>
                  </div>
                  <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--fy-text)] uppercase tracking-[0.06em] shrink-0 self-start sm:self-auto">
                    Double-Entry Guaranteed
                  </span>
                </div>

                {/* Order & Profit Pipeline (5-stage funnel) */}
                {dashboard.pipeline && (
                  <OrderPipeline
                    pipeline={dashboard.pipeline}
                    netMarginPct={dashboard.kpis?.net_margin_pct ?? null}
                    onNavigateOrders={() => handleTabChange('orders')}
                  />
                )}

                {/* Product Performance (Highest Net Profit First) */}
                <DashboardProductPerformance
                  products={dashboard.product_performance || []}
                  userRole={user?.role}
                  onViewAll={() => handleTabChange('reports')}
                />

                {/* Quick Operational Panels: Misc Expense & WhatsApp */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
                  <MiscExpenseCard
                    entries={recentEntries}
                    onRefresh={loadData}
                    onSuccess={showToast}
                  />
                  <WhatsAppActivityCard onOpenSimulator={() => setWhatsAppOpen(true)} />
                </div>

                {/* Double-Entry Profit & Loss Statement Table */}
                {dashboard.pnl && <PnLTable pnl={dashboard.pnl} />}
              </div>
            )}

            {/* View: Calendar (Operations & Recurring Schedule) */}
            {currentTab === 'calendar' && (
              <FernlyCalendarView
                onOpenTab={(tab) => handleTabChange(tab)}
                onOpenExpenseModal={() => setExpenseModalOpen(true)}
              />
            )}

            {/* View: AI Assistant (Cited Answers & Store Intelligence) */}
            {currentTab === 'ai_assistant' && (
              <AiAssistantView
                merchantName={merchant?.name}
                userName={user?.name}
                userRole={user?.role}
                onOpenTab={(tab) => handleTabChange(tab)}
                showToast={showToast}
              />
            )}

            {/* View: Ads (Screen 12 - PDF Requirement 11) */}
            {currentTab === 'ads' && <AdsView />}

            {/* View: Orders (Screen 10) */}
            {currentTab === 'orders' && (
              <OrdersView
                onRefreshParent={loadData}
                showToast={showToast}
                initialSearch={globalOrderSearch}
              />
            )}

            {/* View: Inventory (Screen 6) */}
            {(currentTab === 'products' || currentTab === 'inventory') && (
              <ProductsView
                products={products}
                onRefresh={loadData}
                onOpenPurchaseModal={() => setPurchaseModalOpen(true)}
                onViewOrder={(orderQuery) => {
                  setGlobalOrderSearch(orderQuery);
                  handleTabChange('orders');
                }}
                userRole={user?.role}
                showToast={showToast}
              />
            )}

            {/* View: POS Retail Register (Screen 8) */}
            {currentTab === 'pos' && (
              <PosView
                user={user}
                onRefresh={loadData}
                merchantName={merchant?.name}
                showToast={showToast}
              />
            )}

            {/* View: Money & Cash */}
            {currentTab === 'money' && (
              <MoneyView
                cashAccounts={cashAccounts}
                entries={recentEntries}
                userRole={user?.role}
                onRefresh={loadData}
                onOpenExpenseModal={() => setExpenseModalOpen(true)}
                showToast={showToast}
              />
            )}

            {/* View: Developer Cockpit / SaaS Monitor */}
            {currentTab === 'admin_cockpit' && (
              <DeveloperCockpit
                onInspectTenant={handleInspectTenant}
                activeMerchantId={merchant?.id}
              />
            )}

            {/* View: Courier Settlements (Screen 11) */}
            {currentTab === 'settlements' && (
              <SettlementsView
                onRefreshParent={loadData}
                showToast={showToast}
                onOpenExceptions={() => handleTabChange('attention')}
              />
            )}

            {/* View: Expenses (Screen 1) */}
            {currentTab === 'expenses' && (
              <ExpensesView
                currentUser={user}
                onNavigate={(t) => handleTabChange(t)}
                onOpenAddExpenseModal={() => setExpenseModalOpen(true)}
                showToast={showToast}
              />
            )}

            {/* View: Suppliers & Purchases (Screen 2) */}
            {currentTab === 'suppliers' && (
              <SuppliersView
                products={products}
                userRole={user?.role}
                onOpenNewPurchase={() => setPurchaseModalOpen(true)}
                showToast={showToast}
              />
            )}

            {/* View: WhatsApp Assistant (Screen 3) */}
            {currentTab === 'whatsapp' && (
              <WhatsAppAssistantView
                onOpenDrawer={() => setWhatsAppOpen(true)}
                showToast={showToast}
              />
            )}

            {/* View: Integrations (Screen 4) */}
            {currentTab === 'integrations' && (
              <IntegrationsView
                onOpenSyncLog={() => setIntegrationsOpen(true)}
                onNavigateToSettlements={() => handleTabChange('settlements')}
                onShowToast={showToast}
              />
            )}

            {/* View: Settings (Screen 5) */}
            {currentTab === 'settings' && (
              <SettingsView
                merchant={merchant}
                userRole={user?.role}
                onRefresh={loadData}
                showToast={showToast}
              />
            )}

            {/* View: Needs Attention / Discrepancy Quarantine (Screen 9) */}
            {currentTab === 'attention' && (
              <ExceptionsView
                onRefreshParent={loadData}
                showToast={showToast}
                netProfitPoisha={dashboard?.pnl?.net_profit ?? 0}
              />
            )}

            {/* View: Reports & SKU Economics (Screen 12) */}
            {currentTab === 'reports' && (
              <ReportsView
                userRole={user?.role}
                showToast={showToast}
              />
            )}

            {/* View: Team & Roles (Screen 7) */}
            {currentTab === 'team' && (
              <TeamRolesView
                user={user}
                merchantName={merchant?.name}
                onRefresh={loadData}
                showToast={showToast}
              />
            )}
          </>
        )}
      </main>
      </div>

      {/* 3. Interactive Modals & Drawers */}
      <IntegrationsModal
        isOpen={integrationsOpen}
        onClose={() => setIntegrationsOpen(false)}
        user={user}
        onSuccess={showToast}
      />

      <ExpenseModal
        isOpen={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        onSuccess={(msg) => {
          showToast(msg);
          loadData();
        }}
      />

      <PurchaseModal
        isOpen={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        products={products}
        onSuccess={(msg) => {
          showToast(msg);
          loadData();
        }}
      />

      <WhatsAppDrawer
        isOpen={whatsAppOpen}
        onClose={() => setWhatsAppOpen(false)}
        onSuccess={(msg) => {
          showToast(msg);
          loadData();
        }}
      />

      {/* Tenant Impersonation & Switcher Modal for Developers/Admins */}
      <TenantSwitcherModal
        isOpen={tenantSwitcherOpen}
        onClose={() => setTenantSwitcherOpen(false)}
        onSelectTenant={handleInspectTenant}
        activeMerchantId={merchant?.id}
      />
    </div>
  );
}
