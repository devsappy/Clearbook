'use client';

import React, { useState } from 'react';
import { User } from '@/types';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bot,
  BotMessageSquare,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  CreditCard,
  FileCheck,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Receipt,
  ScanBarcode,
  Settings,
  Shield,
  Sliders,
  SquareCheckBig,
  Store,
  Truck,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';

interface StoreOption {
  id: number;
  name: string;
  plan?: string;
  is_active?: boolean;
}

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  user: User | null;
  merchantName?: string;
  stores?: StoreOption[];
  storesCount?: number;
  planLabel?: string;
  attentionCount: number;
  openOrdersCount?: number;
  deliveryPct?: number;
  liveStatus: 'connected' | 'connecting' | 'offline';
  onSignOut: () => void;
  onOpenWhatsApp?: () => void;
  onOpenTenantSwitcher?: () => void;
  onSwitchStore?: (storeId: number) => void;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  onMobileOpen?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface NavItemConfig {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: number | null;
  dot?: boolean;
}

function FernlyLeafLogo({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={3.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="3.5" width="25" height="25" rx="8.5" />
      <path d="M16 23.5v-9" />
      <path d="M16 16c0-4.2 2.9-6.9 7-6.9 0 4.2-2.9 6.9-7 6.9Z" />
      <path d="M16 19c0-3.3-2.3-5.4-5.6-5.4 0 3.3 2.3 5.4 5.6 5.4Z" />
    </svg>
  );
}

const CLIENT_TABS = [
  'dashboard',
  'ads',
  'attention',
  'orders',
  'calendar',
  'ai_assistant',
  'settlements',
  'products',
  'inventory',
  'suppliers',
  'expenses',
  'money',
  'reports',
  'pos',
  'integrations',
  'whatsapp',
  'team',
  'settings',
];

export function Sidebar({
  currentTab,
  onTabChange,
  user,
  merchantName,
  stores = [],
  storesCount,
  planLabel,
  attentionCount,
  openOrdersCount = 0,
  deliveryPct = 0,
  liveStatus,
  onSignOut,
  onOpenTenantSwitcher,
  onSwitchStore,
  mobileOpen = false,
  onMobileClose,
  onMobileOpen,
  collapsed,
  onToggleCollapse,
}: SidebarProps) {
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [localCollapsed, setLocalCollapsed] = useState(false);
  const isCollapsed = collapsed ?? localCollapsed;
  const isCompact = isCollapsed && !mobileOpen;
  const handleToggleCollapse = () => {
    if (onToggleCollapse) onToggleCollapse();
    else setLocalCollapsed((prev) => !prev);
  };
  const role = user?.role || 'agency_owner';
  const isAdminOrSuper = role === 'super_admin' || role === 'admin';
  const isAdminConsole =
    currentTab.startsWith('admin_') ||
    currentTab === 'users_overview' ||
    (role === 'super_admin' && !CLIENT_TABS.includes(currentTab));

  const activeStoreName = merchantName || 'Store Account';
  const displayPlan = planLabel || (role === 'agency_owner' || role === 'owner' ? 'OWNER' : role.toUpperCase());
  const countOfStores = storesCount || (stores.length > 0 ? stores.length : 1);

  const navItemsMenu: NavItemConfig[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'orders', label: 'Orders', icon: SquareCheckBig, badge: openOrdersCount > 0 ? openOrdersCount : null },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'ai_assistant', label: 'AI Assistant', icon: BotMessageSquare },
    { id: 'attention', label: 'Needs attention', icon: AlertTriangle, badge: attentionCount > 0 ? attentionCount : null },
    { id: 'reports', label: 'Analytics', icon: BarChart3 },
    { id: 'settlements', label: 'Settlements', icon: Truck },
    { id: 'products', label: 'Inventory', icon: Package },
    { id: 'suppliers', label: 'Suppliers', icon: Store },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'money', label: 'Money & cash', icon: Wallet },
    { id: 'ads', label: 'Ads spend', icon: Megaphone },
    { id: 'pos', label: 'POS / offline', icon: ScanBarcode },
  ];

  const navItemsGeneral: NavItemConfig[] = [
    { id: 'integrations', label: 'Integrations', icon: Plug },
    { id: 'whatsapp', label: 'WhatsApp AI', icon: MessageSquare },
    { id: 'team', label: 'Team & roles', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const navSectionsAdmin: { title: string; items: NavItemConfig[] }[] = [
    {
      title: 'Platform',
      items: [
        { id: 'admin_overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'admin_tenants', label: 'Tenants', icon: Building2 },
        { id: 'admin_users', label: 'Users & sessions', icon: Users },
        { id: 'admin_exceptions', label: 'Exception overview', icon: AlertTriangle, badge: attentionCount > 0 ? attentionCount : null },
      ],
    },
    {
      title: 'Revenue',
      items: [{ id: 'admin_billing', label: 'Billing & plans', icon: CreditCard }],
    },
    {
      title: 'Operations',
      items: [
        { id: 'admin_jobs', label: 'Job & queue monitor', icon: Activity, dot: true },
        { id: 'admin_integrations', label: 'Integration health', icon: Plug },
        { id: 'admin_audit', label: 'Audit log', icon: FileCheck },
      ],
    },
    {
      title: 'Control',
      items: [
        { id: 'admin_ai', label: 'AI control', icon: Bot },
        { id: 'admin_support', label: 'Support', icon: LifeBuoy },
        { id: 'admin_settings', label: 'System settings', icon: Sliders },
      ],
    },
  ];

  const initials = user?.name
    ? user.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((n) => n[0].toUpperCase())
        .join('')
    : 'U';

  const defaultStoresList: StoreOption[] =
    stores.length > 0 ? stores : [{ id: 1, name: activeStoreName, plan: displayPlan, is_active: true }];

  const clampedDeliveryPct = Math.max(0, Math.min(100, Math.round(deliveryPct)));

  const renderNavItem = (item: NavItemConfig, activeOverride?: boolean) => {
    const isActive = activeOverride ?? currentTab === item.id;
    const Icon = item.icon;
    const badgeTone =
      item.id === 'attention' || item.id === 'admin_exceptions'
        ? 'bg-[var(--fy-amber-bg)] text-[var(--fy-amber)]'
        : 'bg-[var(--fy-soft)] text-[var(--fy-strong)]';

    return (
      <li key={item.id} className="relative">
        {isActive && (
          <span
            aria-hidden="true"
            className={`absolute top-1/2 -translate-y-1/2 rounded-r-[5px] bg-[var(--fy-700)] ${
              isCompact ? '-left-2 h-6 w-[4px]' : '-left-5 h-7 w-[5px]'
            }`}
          />
        )}
        <button
          type="button"
          onClick={() => onTabChange(item.id)}
          aria-current={isActive ? 'page' : undefined}
          aria-label={item.label}
          title={item.badge ? `${item.label} (${item.badge})` : item.label}
          className={`fy-focus relative flex items-center transition-colors ${
            isCompact
              ? 'mx-auto h-10 w-11 justify-center rounded-[12px] px-0'
              : 'w-full gap-2.5 rounded-[12px] px-2.5 py-1.5 text-[13.5px]'
          } ${
            isActive
              ? 'font-semibold text-foreground bg-card border border-border/50 shadow-[0_1px_2px_rgb(19_26_21/0.04)]'
              : 'font-medium text-muted-foreground border border-transparent hover:text-foreground hover:bg-card/65'
          }`}
        >
          <Icon
            className={`h-[18px] w-[18px] shrink-0 transition-colors ${
              isActive ? 'text-[var(--fy-mark)]' : 'text-[var(--fy-hatch)]'
            }`}
            strokeWidth={isActive ? 2.1 : 1.75}
            aria-hidden="true"
          />
          {!isCompact && <span className="truncate">{item.label}</span>}
          {!isCompact ? (
            item.badge ? (
              <span className={`ml-auto rounded-full px-2 py-[1px] text-[11px] font-semibold ${badgeTone}`}>
                {item.badge}
              </span>
            ) : item.dot ? (
              <span className="ml-auto h-2 w-2 rounded-full bg-[var(--fy-rose)] shrink-0" />
            ) : null
          ) : item.badge ? (
            <span
              className={`absolute -right-1 -top-1 min-w-[16px] h-[16px] rounded-full px-1 text-[9.5px] font-bold leading-[16px] text-center shadow-sm ${badgeTone}`}
            >
              {item.badge > 99 ? '99+' : item.badge}
            </span>
          ) : item.dot ? (
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--fy-rose)] shrink-0" />
          ) : null}
        </button>
      </li>
    );
  };

  return (
    <>
      {mobileOpen && (
        <div
          onClick={onMobileClose}
          className="no-print fixed inset-0 z-40 bg-black/45 backdrop-blur-sm lg:hidden transition-opacity"
        />
      )}

      <aside
        aria-label="Primary navigation"
        className={`no-print fixed lg:static top-2.5 bottom-2.5 left-2.5 lg:top-auto lg:bottom-auto lg:left-auto z-50 flex w-[264px] shrink-0 select-none flex-col rounded-[16px] bg-[#f8f9fa] dark:bg-[#1a1a1a] border border-border shadow-[var(--fy-shadow)] transition-[transform,visibility,width] duration-300 ease-in-out lg:h-full ${
          isCompact ? 'lg:w-[76px]' : 'lg:w-[264px]'
        } ${
          mobileOpen
            ? 'translate-x-0 visible pointer-events-auto'
            : '-translate-x-[120%] invisible pointer-events-none lg:translate-x-0 lg:visible lg:pointer-events-auto'
        }`}
      >
        {/* Brand Header */}
        <div
          className={
            isCompact
              ? 'flex flex-col items-center gap-2.5 px-2 pt-4 pb-2'
              : 'flex items-center justify-between px-5 pt-5 pb-3'
          }
        >
          <button
            type="button"
            onClick={() => onTabChange(isAdminConsole ? 'admin_overview' : 'dashboard')}
            title="Clearbook"
            aria-label="Clearbook Home"
            className="fy-focus flex items-center gap-2.5 rounded-xl text-left min-w-0"
          >
            <FernlyLeafLogo
              className={`${isCompact ? 'h-[32px] w-[32px]' : 'h-[34px] w-[34px]'} text-[var(--fy-mark)] shrink-0`}
            />
            {!isCompact && (
              <div className="flex flex-col min-w-0">
                <span className="text-[21px] font-bold leading-none tracking-[-0.03em] text-foreground">
                  Clearbook
                </span>
                <span className="text-[11.5px] font-medium text-muted-foreground mt-0.5 truncate">
                  {isAdminConsole ? 'Super admin console' : 'Commerce & books'}
                </span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleCollapse}
            className="fy-focus hidden lg:inline-flex h-8 w-8 rounded-full bg-card border border-border text-muted-foreground hover:text-foreground hover:border-[var(--fy-line)] items-center justify-center transition shrink-0"
            title={isCompact ? 'Expand sidebar' : 'Minimize sidebar'}
            aria-label={isCompact ? 'Expand sidebar' : 'Minimize sidebar'}
            aria-expanded={!isCompact}
          >
            {isCompact ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onMobileClose}
            className="fy-focus lg:hidden h-9 w-9 rounded-full bg-card border border-border text-foreground flex items-center justify-center shrink-0"
            title="Close menu"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Store / Platform Card */}
        <div className={isCompact ? 'px-2 pb-2' : 'px-4 pb-3'}>
          {isAdminConsole ? (
            isCompact ? (
              <div
                title="Clearbook Platform — Super Admin"
                className="relative mx-auto flex h-11 w-11 items-center justify-center rounded-[16px] bg-card border border-border shadow-sm"
              >
                <Shield className="w-4 h-4 text-[var(--fy-amber)]" />
                <span className="absolute right-1.5 top-1.5 w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>
            ) : (
              <div className="rounded-[18px] bg-card border border-border p-3 flex flex-col gap-1 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    Live control
                  </span>
                  <span className="rounded-full bg-[var(--fy-amber-bg)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fy-amber)] flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    Super Admin
                  </span>
                </div>
                <span className="text-[14.5px] font-semibold text-foreground tracking-tight">
                  Clearbook Platform
                </span>
                <span className="text-[11.5px] text-muted-foreground">Multi-tenant accounting &amp; ops</span>
              </div>
            )
          ) : (
            <div className="relative">
              {isCompact ? (
                <button
                  type="button"
                  onClick={() => setStoreMenuOpen((o) => !o)}
                  title={`${activeStoreName} (${displayPlan}) • ${liveStatus}`}
                  aria-label={`${activeStoreName} store switcher`}
                  className="fy-focus relative mx-auto flex h-11 w-11 items-center justify-center rounded-[16px] bg-card border border-border hover:border-[var(--fy-line)] text-sm font-bold text-foreground shadow-sm transition"
                >
                  <span>{activeStoreName.slice(0, 1).toUpperCase()}</span>
                  <span
                    className={`absolute right-1.5 top-1.5 w-2 h-2 rounded-full ${
                      liveStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground'
                    }`}
                  />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStoreMenuOpen((o) => !o)}
                  className="fy-focus w-full text-left rounded-[18px] bg-card border border-border p-3 hover:border-[var(--fy-line)] transition flex flex-col gap-1.5 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14.5px] font-semibold text-foreground truncate">{activeStoreName}</span>
                    <span className="rounded-full bg-[var(--fy-soft)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fy-text)] shrink-0">
                      {displayPlan}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-medium">
                      {countOfStores} {countOfStores === 1 ? 'store' : 'stores'}
                      <ChevronDown className="w-3.5 h-3.5" />
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium capitalize">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          liveStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground'
                        }`}
                      />
                      {liveStatus}
                    </span>
                  </div>
                </button>
              )}

              {storeMenuOpen && (
                <div
                  className={`absolute z-50 rounded-[18px] bg-card p-2 shadow-[var(--fy-pop)] flex flex-col gap-1 ${
                    isCompact ? 'left-[calc(100%+10px)] top-0 w-[228px]' : 'top-full left-0 right-0 mt-1.5'
                  }`}
                >
                  <span className="text-[10.5px] uppercase font-bold text-muted-foreground tracking-wider px-2.5 py-1">
                    Your stores ({defaultStoresList.length})
                  </span>
                  {defaultStoresList.map((st) => (
                    <button
                      type="button"
                      key={st.id}
                      onClick={() => {
                        setStoreMenuOpen(false);
                        onSwitchStore?.(st.id);
                      }}
                      className={`flex items-center justify-between w-full px-3 py-2 rounded-[12px] text-[13px] transition ${
                        st.name === activeStoreName
                          ? 'bg-[var(--fy-soft)] text-[var(--fy-strong)] font-semibold'
                          : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      <span className="truncate">{st.name}</span>
                      {st.name === activeStoreName ? (
                        <Check className="w-4 h-4 text-[var(--fy-mark)] shrink-0" />
                      ) : (
                        <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {st.plan || 'STORE'}
                        </span>
                      )}
                    </button>
                  ))}
                  {isAdminOrSuper && onOpenTenantSwitcher && (
                    <button
                      type="button"
                      onClick={() => {
                        setStoreMenuOpen(false);
                        onOpenTenantSwitcher();
                      }}
                      className="mt-1 pt-2 border-t border-border text-[12px] font-semibold text-[var(--fy-text)] hover:underline px-2.5 py-1 text-left flex items-center justify-between"
                    >
                      <span>Switch tenant (Admin)</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Navigation Sections */}
        <div
          className={`fy-scroll flex-1 overflow-y-auto py-1 flex flex-col ${
            isCompact ? 'px-2 gap-2' : 'px-5 gap-4'
          }`}
        >
          {isAdminConsole ? (
            navSectionsAdmin.map((sec, idx) => (
              <div key={sec.title}>
                {!isCompact ? (
                  <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fy-faint)]">
                    {sec.title}
                  </p>
                ) : idx > 0 ? (
                  <div className="my-1.5 mx-2 h-px bg-border/70" aria-hidden="true" />
                ) : null}
                <ul className={isCompact ? 'space-y-1' : 'space-y-0.5'}>
                  {sec.items.map((item) =>
                    renderNavItem(
                      item,
                      currentTab === item.id ||
                        (item.id === 'admin_overview' && currentTab === 'admin_cockpit') ||
                        (item.id === 'admin_users' && currentTab === 'users_overview')
                    )
                  )}
                </ul>
              </div>
            ))
          ) : (
            <>
              <div>
                {!isCompact && (
                  <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fy-faint)]">
                    Menu
                  </p>
                )}
                <ul className={isCompact ? 'space-y-1' : 'space-y-0.5'}>
                  {navItemsMenu.map((item) => renderNavItem(item))}
                </ul>
              </div>

              <div>
                {!isCompact ? (
                  <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--fy-faint)]">
                    General
                  </p>
                ) : (
                  <div className="my-1.5 mx-2 h-px bg-border/70" aria-hidden="true" />
                )}
                <ul className={isCompact ? 'space-y-1' : 'space-y-0.5'}>
                  {navItemsGeneral.map((item) => renderNavItem(item))}
                </ul>
              </div>
            </>
          )}
        </div>

        {/* Fernly Organic Swirl Summary Card + Account Footer */}
        <div className={isCompact ? 'px-2 pb-3 pt-2 flex flex-col items-center gap-2.5' : 'p-4 pt-2 flex flex-col gap-3'}>
          {!isAdminConsole &&
            (isCompact ? (
              <button
                type="button"
                onClick={() => onTabChange('orders')}
                title={`Fulfillment: ${clampedDeliveryPct}% Delivery Rate (${openOrdersCount} active) — Open Orders Board`}
                aria-label="Open Orders Board"
                className="fy-focus fy-swirl hidden sm:flex h-11 w-11 flex-col items-center justify-center rounded-[16px] text-white shadow-sm hover:opacity-95 transition"
              >
                <span className="text-[10.5px] font-bold leading-none">{clampedDeliveryPct}%</span>
                <span className="mt-1 h-1 w-6 overflow-hidden rounded-full bg-white/25">
                  <span
                    className="block h-full rounded-full bg-[#9be2bc]"
                    style={{ width: `${clampedDeliveryPct}%` }}
                  />
                </span>
              </button>
            ) : (
              <div className="fy-swirl rounded-[16px] p-4 hidden sm:block">
                <div className="flex items-center justify-between text-[10.5px] uppercase tracking-[0.09em] text-white/70 font-semibold">
                  <span>Fulfillment</span>
                  <span>{openOrdersCount} active</span>
                </div>
                <p className="mt-1.5 text-[15px] font-semibold leading-snug text-white">
                  {clampedDeliveryPct}% Delivery Rate
                </p>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/20">
                  <span
                    className="block h-full rounded-full bg-[#6701e6] transition-all duration-700"
                    style={{ width: `${clampedDeliveryPct}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onTabChange('orders')}
                  className="fy-focus fy-on-dark-pill mt-3 w-full rounded-[12px] py-2 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition"
                >
                  <span>Open Orders Board</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

          {isAdminOrSuper &&
            (isCompact ? (
              <button
                type="button"
                onClick={() => onTabChange(isAdminConsole ? 'dashboard' : 'admin_overview')}
                title={isAdminConsole ? 'Store Dashboard' : 'Super Admin Console'}
                aria-label={isAdminConsole ? 'Store Dashboard' : 'Super Admin Console'}
                className="fy-focus fy-ghost flex h-10 w-11 items-center justify-center rounded-[14px] transition"
              >
                {isAdminConsole ? <LayoutDashboard className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onTabChange(isAdminConsole ? 'dashboard' : 'admin_overview')}
                className="fy-focus fy-ghost w-full rounded-[12px] py-2 px-3.5 text-[12.5px] font-semibold flex items-center justify-between transition"
              >
                <span>{isAdminConsole ? 'Store Dashboard' : 'Super Admin Console'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            ))}

          {isCompact ? (
            <div className="flex w-11 flex-col items-center gap-2 rounded-[16px] bg-card border border-border py-2">
              <div
                title={`${user?.name || 'User'} — ${
                  isAdminConsole ? 'Super admin' : user?.role_label || (role === 'agency_owner' ? 'Owner' : role)
                }`}
                className="h-7 w-7 rounded-full flex items-center justify-center text-[10.5px] font-bold text-[#131a15] shrink-0"
                style={{ background: '#f4c9b4' }}
              >
                {initials}
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="fy-focus h-7 w-7 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-[16px] bg-card border border-border px-2.5 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="h-8 w-8 rounded-full flex items-center justify-center text-[11px] font-bold text-[#131a15] shrink-0"
                  style={{ background: '#f4c9b4' }}
                >
                  {initials}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-[12.5px] font-semibold text-foreground truncate leading-tight">
                    {user?.name || (isAdminConsole ? 'Platform Admin' : 'User')}
                  </span>
                  <span className="text-[11px] text-muted-foreground capitalize truncate leading-tight mt-0.5">
                    {isAdminConsole ? 'Super admin' : user?.role_label || (role === 'agency_owner' ? 'Owner' : role)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="fy-focus h-8 w-8 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Floating Pill TabBar (Fernly signature) */}
      {!isAdminConsole && (
        <nav
          aria-label="Mobile quick tabs"
          className="no-print pointer-events-none fixed inset-x-0 bottom-3 z-40 flex justify-center px-3 lg:hidden"
        >
          <ul className="pointer-events-auto grid w-full max-w-[360px] grid-cols-4 gap-1 rounded-full bg-card p-1.5 shadow-[0_0_0_1px_hsl(var(--border)),0_18px_40px_-14px_rgb(19_26_21/0.35)]">
            {[
              { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
              { id: 'orders', label: 'Orders', icon: SquareCheckBig, badge: openOrdersCount },
              { id: 'calendar', label: 'Calendar', icon: CalendarDays },
              { id: '__menu__', label: 'More', icon: Menu, badge: attentionCount },
            ].map((item) => {
              const Icon = item.icon;
              const active = item.id !== '__menu__' && currentTab === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => (item.id === '__menu__' ? onMobileOpen?.() : onTabChange(item.id))}
                    className={`fy-focus relative flex w-full flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[11px] transition-colors ${
                      active ? 'font-semibold text-[var(--fy-strong)]' : 'font-medium text-muted-foreground'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full bg-[var(--fy-soft)]"
                      />
                    )}
                    <span className="relative z-10 inline-grid">
                      <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.1 : 1.75} />
                      {item.badge && item.badge > 0 ? (
                        <span className="absolute -right-3 -top-1 rounded-full bg-[var(--fy-950)] px-1 text-[9px] font-bold leading-[14px] text-white">
                          {item.badge}
                        </span>
                      ) : null}
                    </span>
                    <span className="relative z-10">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </>
  );
}
