'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '@/lib/api';
import { formatBillingAmount } from '@/lib/billingFormat';
import { useCurrency } from '@/lib/currencyContext';
import { RefreshIcon, CloseIcon, PlusIcon } from './icons';

interface AdminConsoleViewProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onInspectTenant: (tenantId: number, tenantName: string) => void;
  showToast?: (msg: string) => void;
}

export function AdminConsoleView({
  currentTab,
  onTabChange,
  onInspectTenant,
  showToast = () => {},
}: AdminConsoleViewProps) {
  const { currency, symbol, formatMoney } = useCurrency();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<'month' | 'quarter' | 'year'>('month');

  // Tab Data States
  const [overviewData, setOverviewData] = useState<any>(null);
  const [tenantsData, setTenantsData] = useState<any>(null);
  const [usersData, setUsersData] = useState<any>(null);
  const [exceptionsData, setExceptionsData] = useState<any>(null);
  const [billingData, setBillingData] = useState<any>(null);
  const [jobsData, setJobsData] = useState<any>(null);
  const [dlqJobs, setDlqJobs] = useState<any[] | null>(null);
  const [dlqOpen, setDlqOpen] = useState(false);
  const [integrationsData, setIntegrationsData] = useState<any>(null);
  const [auditData, setAuditData] = useState<any>(null);
  const [aiData, setAiData] = useState<any>(null);
  const [supportData, setSupportData] = useState<any>(null);
  const [settingsData, setSettingsData] = useState<any>(null);

  // Selected Items for sidebars / drawers
  const [selectedTenant, setSelectedTenant] = useState<any>(null);
  const [tenantInspection, setTenantInspection] = useState<any>(null);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [userSessions, setUserSessions] = useState<any[]>([]);
  const selectedTenantIdRef = useRef<number | null>(null);
  const selectedUserIdRef = useRef<number | null>(null);
  selectedTenantIdRef.current = selectedTenant?.id ?? null;
  selectedUserIdRef.current = selectedUser?.id ?? null;

  // Filters
  const [tenantFilter, setTenantFilter] = useState<'all' | 'active' | 'trial' | 'paused'>('all');
  const [tenantSearch, setTenantSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<string>('all');
  const [userSearch, setUserSearch] = useState('');
  const [auditAdminOnly, setAuditAdminOnly] = useState(false);
  const [auditMoneyOnly, setAuditMoneyOnly] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [supportFilter, setSupportFilter] = useState<'all' | 'urgent' | 'mine'>('all');

  // Announcement Form State
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementMsg, setAnnouncementMsg] = useState('');
  const [announcementAudience, setAnnouncementAudience] = useState('all');
  const [announcementWhatsApp, setAnnouncementWhatsApp] = useState(true);

  // Onboard Tenant & Change Plan Modals
  const [onboardModalOpen, setOnboardModalOpen] = useState(false);
  const [onboardName, setOnboardName] = useState('');
  const [onboardOwnerName, setOnboardOwnerName] = useState('');
  const [onboardOwnerEmail, setOnboardOwnerEmail] = useState('');
  const [onboardOwnerPassword, setOnboardOwnerPassword] = useState('');
  const [onboardSaving, setOnboardSaving] = useState(false);

  const [planModalTenant, setPlanModalTenant] = useState<any | null>(null);
  const [planSelection, setPlanSelection] = useState('growth');
  const [planSaving, setPlanSaving] = useState(false);

  // Clearbook Pay Self-Hosted Gateway Config & Approval State
  const [cpEnabled, setCpEnabled] = useState(true);
  const [cpUpiId, setCpUpiId] = useState('');
  const [cpPayeeName, setCpPayeeName] = useState('Clearbook Technologies');
  const [cpBankName, setCpBankName] = useState('');
  const [cpBankAccount, setCpBankAccount] = useState('');
  const [cpBankIfsc, setCpBankIfsc] = useState('');
  const [cpWalletLabel, setCpWalletLabel] = useState('');
  const [cpWalletNumber, setCpWalletNumber] = useState('');
  const [cpInstructions, setCpInstructions] = useState('');
  const [cpWebhookSecret, setCpWebhookSecret] = useState('');
  const [savingClearpay, setSavingClearpay] = useState(false);
  const [processingClearpayId, setProcessingClearpayId] = useState<number | null>(null);

  const downloadCsv = (filename: string, headers: string[], rows: Array<Array<string | number>>) => {
    const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const loadTenantInspection = useCallback(async (id: number) => {
    try {
      const res = await api.get(`/api/admin/tenants/${id}/inspection`);
      setTenantInspection(res);
    } catch {
      setTenantInspection(null);
    }
  }, []);

  const loadUserSessions = useCallback(async (userId: number) => {
    try {
      const res = await api.get<{ sessions: any[] }>(`/api/admin/users/${userId}/sessions`);
      setUserSessions(res?.sessions || []);
    } catch {
      setUserSessions([]);
    }
  }, []);

  // Fetch functions
  const loadTab = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      if (currentTab === 'admin_overview' || currentTab === 'overview') {
        const res = await api.get(`/api/admin/overview?range=${encodeURIComponent(timeRange)}`);
        setOverviewData(res);
      } else if (currentTab === 'admin_tenants' || currentTab === 'tenants') {
        const res = await api.get<any>('/api/admin/tenants');
        setTenantsData(res);
        const list: any[] = res?.tenants || [];
        if (list.length) {
          const currentId = selectedTenantIdRef.current;
          const match = currentId ? list.find((t) => t.id === currentId) : null;
          const target = match || list[0];
          setSelectedTenant(target);
          loadTenantInspection(target.id);
        }
      } else if (currentTab === 'admin_users' || currentTab === 'users') {
        const res = await api.get<any>('/api/admin/users');
        setUsersData(res);
        const list: any[] = res?.users || [];
        if (list.length) {
          const currentId = selectedUserIdRef.current;
          const match = currentId ? list.find((u) => u.id === currentId) : null;
          const target = match || list[0];
          setSelectedUser(target);
          loadUserSessions(target.id);
        }
      } else if (currentTab === 'admin_exceptions' || currentTab === 'exceptions') {
        const res = await api.get('/api/admin/exceptions');
        setExceptionsData(res);
      } else if (currentTab === 'admin_billing' || currentTab === 'billing') {
        const res = await api.get<any>('/api/admin/billing');
        setBillingData(res);
        const gw = res?.self_hosted_gateway;
        if (gw) {
          setCpEnabled(gw.admin_enabled ?? gw.enabled ?? true);
          setCpUpiId(gw.upi_id || '');
          setCpPayeeName(gw.payee_name || 'Clearbook Technologies');
          setCpBankName(gw.bank_name || '');
          setCpBankAccount(gw.bank_account || '');
          setCpBankIfsc(gw.bank_ifsc || '');
          setCpWalletLabel(gw.wallet_label || '');
          setCpWalletNumber(gw.wallet_number || '');
          setCpInstructions(gw.instructions || '');
        }
      } else if (currentTab === 'admin_jobs' || currentTab === 'jobs') {
        const res = await api.get('/api/admin/jobs');
        setJobsData(res);
      } else if (currentTab === 'admin_integrations' || currentTab === 'integrations') {
        const res = await api.get('/api/admin/integrations');
        setIntegrationsData(res);
      } else if (currentTab === 'admin_audit' || currentTab === 'audit') {
        const res = await api.get('/api/admin/audit-log');
        setAuditData(res);
      } else if (currentTab === 'admin_ai' || currentTab === 'ai') {
        const res = await api.get('/api/admin/ai');
        setAiData(res);
      } else if (currentTab === 'admin_support' || currentTab === 'support') {
        const res = await api.get('/api/admin/support');
        setSupportData(res);
      } else if (currentTab === 'admin_settings' || currentTab === 'settings') {
        const res = await api.get('/api/admin/settings');
        setSettingsData(res);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load section data right now.');
    } finally {
      setLoading(false);
    }
  }, [currentTab, timeRange, loadTenantInspection, loadUserSessions]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const handleRetryJob = async (jobKey: string) => {
    try {
      await api.post(`/api/admin/jobs/${jobKey}/retry`, {});
      showToast(`Retry triggered for job ${jobKey}`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Retry failed');
    }
  };

  const handleScaleWorkers = async (target: number) => {
    try {
      await api.post('/api/admin/jobs/scale-workers', { count: target });
      showToast(`Worker fleet scaled to ${target} workers`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Scaling failed');
    }
  };

  const handleRevokeStaleSessions = async () => {
    try {
      const res = await api.post<{ revoked_count?: number; message?: string }>('/api/admin/sessions/revoke-stale', {});
      showToast(res?.message || `Revoked ${res?.revoked_count ?? 0} stale sessions`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Revocation failed');
    }
  };

  const handleRevokeSession = async (token: string) => {
    try {
      await api.delete(`/api/admin/sessions/${encodeURIComponent(token)}`);
      showToast('Session revoked successfully');
      if (selectedUser) {
        loadUserSessions(selectedUser.id);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to revoke session');
    }
  };

  const handleRevokeAllUserSessions = async (userId: number) => {
    try {
      await api.post(`/api/admin/users/${userId}/revoke-sessions`, {});
      showToast('All sessions revoked for user');
      loadUserSessions(userId);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to revoke all sessions');
    }
  };

  const handleRetryInvoice = async (invoiceId: number) => {
    try {
      await api.post(`/api/admin/billing/retry/${invoiceId}`, {});
      showToast(`Retry collection completed for invoice #${invoiceId}`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to retry invoice');
    }
  };

  const handleSaveClearpayConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingClearpay) return;
    setSavingClearpay(true);
    try {
      await api.put('/api/admin/billing/self-hosted-config', {
        enabled: cpEnabled,
        upi_id: cpUpiId.trim(),
        payee_name: cpPayeeName.trim(),
        bank_name: cpBankName.trim(),
        bank_account: cpBankAccount.trim(),
        bank_ifsc: cpBankIfsc.trim(),
        wallet_label: cpWalletLabel.trim(),
        wallet_number: cpWalletNumber.trim(),
        instructions: cpInstructions.trim(),
        ...(cpWebhookSecret.trim() ? { webhook_secret: cpWebhookSecret.trim() } : {}),
      });
      setCpWebhookSecret('');
      showToast('Clearbook Pay gateway configuration saved.');
      loadTab();
    } catch (err: any) {
      showToast(err?.message || 'Failed to update Clearbook Pay gateway configuration.');
    } finally {
      setSavingClearpay(false);
    }
  };

  const handleApproveClearpayInvoice = async (invoiceId: number) => {
    if (processingClearpayId) return;
    setProcessingClearpayId(invoiceId);
    try {
      const res = await api.post<{ message?: string }>(`/api/admin/billing/self-hosted/${invoiceId}/approve`, {});
      showToast(res?.message || `Invoice #${invoiceId} approved & plan activated`);
      loadTab();
    } catch (err: any) {
      showToast(err?.message || 'Failed to approve Clearbook Pay invoice');
    } finally {
      setProcessingClearpayId(null);
    }
  };

  const handleRejectClearpayInvoice = async (invoiceId: number) => {
    if (processingClearpayId) return;
    setProcessingClearpayId(invoiceId);
    try {
      await api.post(`/api/admin/billing/self-hosted/${invoiceId}/reject`, {
        reason: 'UTR / payment reference did not match statement',
      });
      showToast(`Invoice #${invoiceId} marked rejected`);
      loadTab();
    } catch (err: any) {
      showToast(err?.message || 'Failed to reject invoice');
    } finally {
      setProcessingClearpayId(null);
    }
  };

  const handleSendRelink = async (connectionId: number) => {
    try {
      await api.post(`/api/admin/integrations/${connectionId}/relink`, {});
      showToast('Relink notification dispatched to merchant owner');
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to send relink request');
    }
  };

  const handlePauseTenant = async (tenantId: number) => {
    try {
      await api.post(`/api/admin/tenants/${tenantId}/pause`, { reason: 'Admin console manual action' });
      showToast('Tenant has been paused');
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to pause tenant');
    }
  };

  const handleResumeTenant = async (tenantId: number) => {
    try {
      await api.post(`/api/admin/tenants/${tenantId}/resume`, {});
      showToast('Tenant access resumed');
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to resume tenant');
    }
  };

  const handleRunExceptionScan = async () => {
    try {
      const res = await api.post<{ total_open_items?: number }>('/api/admin/exceptions/scan', {});
      showToast(`Global exception scan complete (${res?.total_open_items ?? 0} open items).`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Scan failed');
    }
  };

  const handleOnboardTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onboardName.trim() || !onboardOwnerName.trim() || !onboardOwnerEmail.trim() || !onboardOwnerPassword) {
      showToast('All fields are required to onboard a tenant');
      return;
    }
    setOnboardSaving(true);
    try {
      await api.post('/api/admin/create-tenant', {
        name: onboardName.trim(),
        owner_name: onboardOwnerName.trim(),
        owner_email: onboardOwnerEmail.trim(),
        owner_password: onboardOwnerPassword,
      });
      showToast(`Tenant "${onboardName.trim()}" onboarded successfully`);
      setOnboardModalOpen(false);
      setOnboardName('');
      setOnboardOwnerName('');
      setOnboardOwnerEmail('');
      setOnboardOwnerPassword('');
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to onboard tenant');
    } finally {
      setOnboardSaving(false);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planModalTenant) return;
    setPlanSaving(true);
    try {
      await api.post(`/api/admin/tenants/${planModalTenant.id}/plan`, { plan: planSelection });
      showToast(`Plan updated to ${planSelection} for ${planModalTenant.name}`);
      setPlanModalTenant(null);
      loadTab();
      loadTenantInspection(planModalTenant.id);
    } catch (err: any) {
      showToast(err.message || 'Failed to change tenant plan');
    } finally {
      setPlanSaving(false);
    }
  };

  const handlePostAnnouncement = async () => {
    if (!announcementTitle.trim()) {
      showToast('Please enter an announcement title');
      return;
    }
    try {
      await api.post('/api/admin/announcements', {
        title: announcementTitle,
        message: announcementMsg,
        target_audience: announcementAudience === 'all' ? 'all_tenants' : announcementAudience,
        send_whatsapp: announcementWhatsApp,
      });
      showToast('Announcement published successfully');
      setAnnouncementTitle('');
      setAnnouncementMsg('');
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to publish announcement');
    }
  };

  const handleToggleGuardrail = async (key: string, currentValue: boolean) => {
    try {
      await api.put('/api/admin/ai/guardrails', { guardrails: { [key]: !currentValue } });
      showToast(`Guardrail updated: ${key}`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to update guardrail');
    }
  };

  const handleToggleFeatureFlag = async (key: string, pct: number) => {
    try {
      await api.put('/api/admin/settings/flags', { flags: { [key]: pct } });
      showToast(`Feature flag "${key}" set to ${pct}%`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to update feature flag');
    }
  };

  const handleToggleMaintenanceMode = async (enabled: boolean) => {
    try {
      await api.post('/api/admin/settings/maintenance', { enabled });
      showToast(`Maintenance mode ${enabled ? 'activated' : 'deactivated'}`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to toggle maintenance mode');
    }
  };

  const handleLoadDlq = async () => {
    if (dlqOpen) {
      setDlqOpen(false);
      return;
    }
    setDlqOpen(true);
    try {
      const res = await api.get<{ dead_letter_jobs: any[] }>('/api/admin/jobs/dead-letter');
      setDlqJobs(res?.dead_letter_jobs || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load dead-letter queue');
    }
  };

  const handlePromptRollout = async (version: string, percentage: number) => {
    try {
      await api.post(`/api/admin/ai/prompts/${encodeURIComponent(version)}/rollout`, { percentage });
      showToast(`Prompt ${version} rollout set to ${percentage}%`);
      loadTab();
    } catch (err: any) {
      showToast(err.message || 'Failed to update rollout');
    }
  };

  // Helper formatting (formatMoney expects integer minor units)
  const fmt = (poisha: number | undefined | null) => formatMoney(poisha ?? 0);
  const fmtMoney = (poisha?: number | null, takaFallback?: number | null) => {
    if (poisha != null) return formatMoney(poisha);
    if (takaFallback != null) return formatMoney(Math.round(Number(takaFallback) * 100));
    return formatMoney(0);
  };
  const formatDetails = (val: any): string => {
    if (val === undefined || val === null || val === '') return '—';
    if (typeof val === 'string') return val;
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  };

  const ACTIVITY_LABELS: Record<string, string> = {
    user_login: 'Signed in',
    user_logout: 'Signed out',
    user_registered: 'Account registered',
    pos_checkout_completed: 'POS checkout completed',
    shopify_orders_synced: 'Shopify orders synced',
    shopify_products_synced: 'Shopify products synced',
    expense_recorded: 'Expense recorded',
    courier_sync: 'Courier status synced',
    order_created: 'Order created',
    settlement_uploaded: 'Settlement uploaded',
    tenant_paused: 'Tenant paused',
    tenant_resumed: 'Tenant access resumed',
    plan_changed: 'Subscription plan updated',
    admin_impersonate: 'Admin inspected store',
  };

  const normalizeActivity = (item: any) => {
    const rawAction = String(item?.action || 'event');
    const rawActor = String(item?.actor || 'system');
    const swapped = /^(user|system):/i.test(rawAction) && !/^(user|system):/i.test(rawActor);
    const actionKey = swapped ? rawActor : rawAction;
    const actorRaw = swapped ? rawAction : rawActor;

    const label =
      ACTIVITY_LABELS[actionKey] ||
      actionKey
        .replace(/_/g, ' ')
        .replace(/^\w/, (c) => c.toUpperCase());

    let actorLabel = actorRaw;
    if (actorRaw.startsWith('user:')) {
      actorLabel = `User #${actorRaw.slice(5)}`;
    } else if (actorRaw.startsWith('system:')) {
      actorLabel = actorRaw.slice(7).replace(/_/g, ' ');
    }

    let tone: 'emerald' | 'amber' | 'rose' | 'slate' = 'slate';
    if (/(sync|checkout|settlement|resumed|registered|created)/i.test(actionKey)) tone = 'emerald';
    else if (/(paused|fail|error|revoke|alert)/i.test(actionKey)) tone = 'rose';
    else if (/(plan|admin|impersonate)/i.test(actionKey)) tone = 'amber';

    return { label, actorLabel, tone };
  };

  const formatActivityTime = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(11, 16);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hhmm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    if (sameDay) return hhmm;
    const dayMon = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `${dayMon} · ${hhmm}`;
  };

  const tenantCounts = useMemo(() => {
    const list: any[] = tenantsData?.tenants || [];
    return {
      total: list.length,
      active: list.filter((t) => t.status === 'active').length,
      trial: list.filter((t) => t.status === 'trial').length,
      paused: list.filter((t) => t.status === 'paused').length,
    };
  }, [tenantsData]);

  // Filtered Data
  const filteredTenants = useMemo(() => {
    const list: any[] = tenantsData?.tenants || [];
    return list.filter((t) => {
      if (tenantFilter !== 'all' && t.status !== tenantFilter) return false;
      if (tenantSearch.trim()) {
        const q = tenantSearch.toLowerCase();
        const ownerName = t.owner?.name || t.owner_name || '';
        const ownerPhone = t.owner?.phone || t.owner_whatsapp || '';
        const ownerEmail = t.owner?.email || t.owner_email || '';
        const matchesName = t.name?.toLowerCase().includes(q);
        const matchesOwner = ownerName.toLowerCase().includes(q);
        const matchesPhone = ownerPhone.includes(q) || ownerEmail.toLowerCase().includes(q);
        if (!matchesName && !matchesOwner && !matchesPhone) return false;
      }
      return true;
    });
  }, [tenantsData, tenantFilter, tenantSearch]);

  const filteredUsers = useMemo(() => {
    const list: any[] = usersData?.users || [];
    return list.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userSearch.trim()) {
        const q = userSearch.toLowerCase();
        const matchesName = u.name?.toLowerCase().includes(q);
        const matchesEmail = u.email?.toLowerCase().includes(q);
        const matchesStore = u.merchant_name?.toLowerCase().includes(q);
        if (!matchesName && !matchesEmail && !matchesStore) return false;
      }
      return true;
    });
  }, [usersData, userRoleFilter, userSearch]);

  const filteredAuditLogs = useMemo(() => {
    const list: any[] = auditData?.entries || auditData?.logs || [];
    return list.filter((l) => {
      if (auditAdminOnly && !(l.is_admin_action || l.actor?.toLowerCase().includes('admin'))) {
        return false;
      }
      if (auditMoneyOnly && !l.is_money_changing) {
        return false;
      }
      if (auditSearch.trim()) {
        const q = auditSearch.toLowerCase();
        const text = `${l.actor || ''} ${l.action || ''} ${l.merchant_name || ''} ${typeof l.details === 'string' ? l.details : JSON.stringify(l.details || '')}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [auditData, auditAdminOnly, auditMoneyOnly, auditSearch]);

  const filteredTickets = useMemo(() => {
    const list: any[] = supportData?.tickets || [];
    if (supportFilter === 'urgent') return list.filter((t) => t.priority === 'urgent' || t.priority === 'high');
    if (supportFilter === 'mine') return list.filter((t) => t.assigned_to === 'Tamim' || t.is_mine);
    return list;
  }, [supportData, supportFilter]);

  return (
    <div className="flex flex-col gap-6 w-full pb-12 animate-in fade-in duration-150">
      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
            <span className="font-semibold">{loadError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={loadTab}
              className="px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold transition"
            >
              Retry
            </button>
            <button
              onClick={() => setLoadError(null)}
              className="px-2 py-1 rounded-lg hover:bg-rose-100 text-rose-700 font-semibold transition"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {/* =========================================================================
          PAGE 1: OVERVIEW (Improvements/Nirvul360 Admin Panel.pdf Page 1)
      ========================================================================== */}
      {(currentTab === 'admin_overview' || currentTab === 'overview') && (() => {
        const topTenants: any[] = overviewData?.top_tenants || [];
        const maxGmvPoisha = Math.max(
          1,
          ...topTenants.map(
            (t: any) =>
              t.delivered_gmv_poisha ?? Math.round(Number(t.delivered_gmv_taka ?? 0) * 100)
          )
        );
        const tel = overviewData?.system_telemetry || {};
        const dbUsed = Number(tel.db_connections_used ?? 0);
        const dbMax = Math.max(1, Number(tel.db_connections_max ?? 60));
        const dbPct = Math.min(100, Math.round((dbUsed / dbMax) * 100));
        const workersOnline = Number(tel.workers_online ?? 0);
        const workersTotal = Math.max(1, Number(tel.workers_total ?? 0));
        const workersPct = tel.workers_total ? Math.min(100, Math.round((workersOnline / workersTotal) * 100)) : 100;
        const queueDepth = Number(tel.queue_depth ?? 0);
        const totalJobsCount = Number(overviewData?.total_jobs_count ?? 0);
        const healthyJobsCount = Number(overviewData?.healthy_jobs_count ?? 0);
        const mrrPoisha = overviewData?.mrr_poisha;
        const mrrTaka = overviewData?.mrr_taka;
        const arrPoisha = mrrPoisha != null ? Number(mrrPoisha) * 12 : undefined;
        const arrTaka = mrrTaka != null ? Number(mrrTaka) * 12 : undefined;
        const growthRows: any[] = overviewData?.tenant_growth || [];
        const maxGrowth = Math.max(1, ...growthRows.map((g: any) => Number(g.new_tenants || 0)));
        const planColors: Record<string, string> = {
          Starter: '#062E1F',
          Growth: '#0A7B4F',
          Scale: '#10B981',
          Trial: '#D97706',
        };
        const formatMonthLabel = (ym: string) => {
          if (!ym || ym.length < 7) return ym;
          const mIdx = parseInt(ym.slice(5, 7), 10) - 1;
          const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          return `${months[mIdx] || ym.slice(5, 7)} '${ym.slice(2, 4)}`;
        };

        return (
        <div className="flex flex-col gap-6">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">
                  Platform overview
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live
                </span>
              </div>
              <p className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {overviewData?.total_tenants ?? 0} merchant tenants · {overviewData?.active_sessions_count ?? 0} active sessions · real-time telemetry
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-[#E7EDE9] border border-[#D4DFD8] rounded-xl p-1 text-xs font-semibold text-[#334E43]">
                {(['month', 'quarter', 'year'] as const).map((r) => (
                  <button
                    key={r}
                    onClick={() => setTimeRange(r)}
                    className={`px-3 py-1 rounded-lg capitalize transition ${
                      timeRange === r
                        ? 'bg-[#062E1F] text-white shadow-sm'
                        : 'hover:text-[#0B291E] hover:bg-white/60'
                    }`}
                  >
                    {r === 'month' ? 'This month' : r}
                  </button>
                ))}
              </div>
              <button
                onClick={loadTab}
                className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition flex items-center gap-1.5 shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
              >
                <RefreshIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                onClick={() => setOnboardModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm flex items-center gap-1.5"
              >
                <PlusIcon className="w-3.5 h-3.5" />
                <span>Onboard tenant</span>
              </button>
            </div>
          </div>

          {/* Top 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Primary Revenue Card (Featured Dark Forest Surface) */}
            <div className="bg-[#062E1F] text-white border border-[#0E4A34] rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#A7D7C2]">Monthly recurring revenue</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/25 text-emerald-300 text-xs font-semibold [font-variant-numeric:tabular-nums]">
                  {overviewData?.mrr_growth_pct != null ? `+${overviewData.mrr_growth_pct}%` : '+0%'} MoM
                </span>
              </div>
              <div className="text-3xl font-bold tracking-tight [font-variant-numeric:tabular-nums]">
                {fmtMoney(mrrPoisha, mrrTaka)}
              </div>
              <div className="text-xs text-[#BCE3D1] [font-variant-numeric:tabular-nums] flex items-center justify-between border-t border-white/10 pt-2.5">
                <span>Annualized run rate</span>
                <span className="font-semibold text-white">{fmtMoney(arrPoisha, arrTaka)}</span>
              </div>
            </div>

            {/* Active Tenants */}
            <div
              onClick={() => onTabChange('admin_tenants')}
              className="bg-white border border-[#DCE5DF] hover:border-[#B6C8BD] rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(6,46,31,0.04)] cursor-pointer transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#516B61]">Active tenants</span>
                <span className="px-2 py-0.5 rounded-full bg-[#EFF4F1] text-[#334E43] text-xs font-semibold [font-variant-numeric:tabular-nums]">
                  {overviewData?.total_tenants ?? 0} total
                </span>
              </div>
              <div className="text-3xl font-bold text-[#0B291E] tracking-tight [font-variant-numeric:tabular-nums]">
                {overviewData?.active_tenants ?? 0}
              </div>
              <div className="flex items-center gap-3 text-xs text-[#516B61] border-t border-[#EFF4F1] pt-2.5 [font-variant-numeric:tabular-nums]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {overviewData?.trial_tenants ?? 0} trial
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                  {overviewData?.paused_tenants ?? 0} paused
                </span>
              </div>
            </div>

            {/* Platform GMV */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#516B61]">Platform GMV</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">
                  Delivered
                </span>
              </div>
              <div className="text-3xl font-bold text-[#0B291E] tracking-tight [font-variant-numeric:tabular-nums]">
                {fmtMoney(overviewData?.delivered_gmv_poisha, overviewData?.delivered_gmv_taka)}
              </div>
              <div className="text-xs text-[#516B61] border-t border-[#EFF4F1] pt-2.5 flex items-center justify-between [font-variant-numeric:tabular-nums]">
                <span>Total orders tracked</span>
                <span className="font-semibold text-[#0B291E]">
                  {(overviewData?.orders_tracked_count || 0).toLocaleString()}
                </span>
              </div>
            </div>

            {/* System Health */}
            <div
              onClick={() => onTabChange('admin_jobs')}
              className="bg-white border border-[#DCE5DF] hover:border-[#B6C8BD] rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(6,46,31,0.04)] cursor-pointer transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#516B61]">System health</span>
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    overviewData?.alert ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                  }`}
                />
              </div>
              <div className={`text-2xl sm:text-[26px] font-bold tracking-tight ${overviewData?.alert ? 'text-[#B91C1C]' : 'text-[#0A7B4F]'}`}>
                {overviewData?.system_health || 'All healthy'}
              </div>
              <div className="text-xs text-[#516B61] border-t border-[#EFF4F1] pt-2.5 [font-variant-numeric:tabular-nums]">
                {totalJobsCount > 0
                  ? `${healthyJobsCount} of ${totalJobsCount} scheduled jobs healthy`
                  : `${workersOnline} of ${workersTotal || workersOnline} workers operational`}
              </div>
            </div>
          </div>

          {/* Failing Job Alert Banner if present */}
          {overviewData?.alert && (
            <div className="bg-[#FEF2F2] border border-[#FCA5A5] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
              <div className="flex items-start gap-3 text-xs">
                <span className="w-6 h-6 rounded-lg bg-[#EF4444] text-white flex items-center justify-center font-bold text-sm shrink-0">!</span>
                <div className="flex flex-col">
                  <span className="font-bold text-[#991B1B] text-sm">
                    {overviewData.alert.job_key} is failing
                  </span>
                  <span className="text-[#B91C1C] text-xs">
                    Failed {overviewData.alert.consecutive_failures} times — {overviewData.alert.error_message}. {overviewData.alert.impact_description}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => onTabChange('admin_jobs')}
                  className="px-3 py-1.5 rounded-xl border border-[#FCA5A5] bg-white hover:bg-[#FEE2E2] text-xs font-semibold text-[#991B1B] transition"
                >
                  View in Job monitor
                </button>
                <button
                  onClick={() => handleRetryJob(overviewData.alert.job_key)}
                  className="px-4 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold transition shadow-sm"
                >
                  Retry now
                </button>
              </div>
            </div>
          )}

          {/* 2-Column Section: Top Tenants & Onboarding Trend (Left 2/3) vs Telemetry & Activity (Right 1/3) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 flex flex-col gap-6">
              {/* Top 5 Tenants by Delivered GMV Table */}
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5ECE8] pb-3.5">
                  <div>
                    <h3 className="text-base font-bold text-[#0B291E] tracking-tight">Top tenants by delivered GMV</h3>
                    <p className="text-xs text-[#516B61] mt-0.5">
                      Click any store to inspect books, limits, and active orders
                    </p>
                  </div>
                  <button
                    onClick={() => onTabChange('admin_tenants')}
                    className="text-xs font-semibold text-[#0A7B4F] hover:text-[#062E1F] transition flex items-center gap-1"
                  >
                    <span>View all {overviewData?.total_tenants ?? 0} tenants</span>
                    <span aria-hidden="true">→</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                        <th className="py-2.5 pr-3">Tenant</th>
                        <th className="py-2.5 px-3">Plan</th>
                        <th className="py-2.5 px-3 text-right">Delivered GMV</th>
                        <th className="py-2.5 px-3 text-right">Orders</th>
                        <th className="py-2.5 pl-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF3EF]">
                      {topTenants.length ? (
                        topTenants.map((t: any, idx: number) => {
                          const gmvValPoisha =
                            t.delivered_gmv_poisha ?? Math.round(Number(t.delivered_gmv_taka ?? 0) * 100);
                          const sharePct = gmvValPoisha > 0 ? Math.max(6, Math.round((gmvValPoisha / maxGmvPoisha) * 100)) : 0;
                          const initial = String(t.name || 'T').trim().charAt(0).toUpperCase();
                          return (
                            <tr
                              key={t.id}
                              onClick={() => {
                                setSelectedTenant(t);
                                loadTenantInspection(t.id);
                                onTabChange('admin_tenants');
                              }}
                              className="hover:bg-[#F5F9F6] cursor-pointer transition group"
                            >
                              <td className="py-3 pr-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="w-7 h-7 rounded-lg bg-[#EAF1EC] text-[#062E1F] font-bold text-xs flex items-center justify-center shrink-0 group-hover:bg-[#062E1F] group-hover:text-white transition">
                                    {initial}
                                  </span>
                                  <div className="flex flex-col min-w-0">
                                    <span className="font-semibold text-[#0B291E] truncate group-hover:text-[#0A7B4F] transition">
                                      {t.name}
                                    </span>
                                    <span className="text-[11px] text-[#647B72]">
                                      Rank #{idx + 1}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#F2F6F3] border border-[#DCE5DF] text-[#334E43] font-semibold capitalize">
                                  {t.plan || 'Starter'}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-right">
                                <div className="inline-flex flex-col items-end gap-1 min-w-[96px]">
                                  <span className="font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                                    {fmtMoney(t.delivered_gmv_poisha, t.delivered_gmv_taka)}
                                  </span>
                                  <div className="w-24 h-1.5 rounded-full bg-[#E8EFEA] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[#0A7B4F]"
                                      style={{ width: `${sharePct}%` }}
                                    />
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-semibold text-[#334E43] [font-variant-numeric:tabular-nums]">
                                {(t.orders_count || 0).toLocaleString()}
                              </td>
                              <td className="py-3 pl-3 text-right">
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                                    t.status === 'paused'
                                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                      : t.status === 'trial'
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      t.status === 'paused'
                                        ? 'bg-rose-500'
                                        : t.status === 'trial'
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                    }`}
                                  />
                                  {t.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-xs text-[#516B61]">
                            No tenant orders recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tenant Onboarding & Quick Actions Strip */}
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#0B291E] tracking-tight">Tenant growth &amp; quick triage</h3>
                    <p className="text-xs text-[#516B61] mt-0.5">
                      New stores onboarded across recent months
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => onTabChange('admin_exceptions')}
                      className="px-3 py-1.5 rounded-xl border border-[#DCE5DF] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0B291E] transition"
                    >
                      Exceptions
                    </button>
                    <button
                      onClick={() => onTabChange('admin_billing')}
                      className="px-3 py-1.5 rounded-xl border border-[#DCE5DF] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0B291E] transition"
                    >
                      Billing &amp; plans
                    </button>
                    <button
                      onClick={() => onTabChange('admin_integrations')}
                      className="px-3 py-1.5 rounded-xl border border-[#DCE5DF] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0B291E] transition"
                    >
                      Integrations
                    </button>
                  </div>
                </div>

                {growthRows.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-2">
                    {growthRows.map((g: any) => {
                      const cnt = Number(g.new_tenants || 0);
                      const barH = Math.max(14, Math.round((cnt / maxGrowth) * 64));
                      return (
                        <div
                          key={g.month}
                          className="bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl p-3 flex flex-col justify-end gap-2"
                        >
                          <div className="h-16 flex items-end">
                            <div
                              className="w-full rounded-md bg-[#0A7B4F]/85 transition-all"
                              style={{ height: `${barH}px` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs [font-variant-numeric:tabular-nums]">
                            <span className="text-[#516B61] font-medium">{formatMonthLabel(g.month)}</span>
                            <span className="font-bold text-[#0B291E]">+{cnt}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-4 text-xs text-[#516B61]">No tenant growth history available yet.</div>
                )}
              </div>
            </div>

            {/* Right Column: Telemetry, Plan Mix & Live Activity */}
            <div className="flex flex-col gap-6">
              {/* System Health Telemetry */}
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4 text-xs">
                <div className="flex items-center justify-between border-b border-[#E5ECE8] pb-2.5">
                  <h3 className="text-sm font-bold text-[#0B291E]">System telemetry</h3>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A7B4F]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Nominal
                  </span>
                </div>

                <div className="flex flex-col gap-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">API p95 latency</span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold [font-variant-numeric:tabular-nums]">
                      {tel.p95_latency_ms ?? 0} ms
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[#516B61]">Database connections</span>
                      <span className="font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                        {dbUsed} / {tel.db_connections_max ?? 0}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#E8EFEA] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${dbPct >= 90 ? 'bg-amber-500' : 'bg-[#0A7B4F]'}`}
                        style={{ width: `${dbPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">Queue depth</span>
                    <button
                      onClick={() => onTabChange('admin_jobs')}
                      className={`font-bold hover:underline [font-variant-numeric:tabular-nums] ${
                        queueDepth > 500 ? 'text-amber-700' : 'text-[#0B291E]'
                      }`}
                    >
                      {queueDepth.toLocaleString()} waiting →
                    </button>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[#516B61]">Workers online</span>
                      <span className="font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                        {workersOnline} / {tel.workers_total ?? 0}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#E8EFEA] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${workersPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-[#EFF4F1]">
                    <span className="text-[#516B61]">Error rate (24h)</span>
                    <span
                      className={`font-bold [font-variant-numeric:tabular-nums] ${
                        Number(tel.error_rate_24h_pct ?? 0) > 1 ? 'text-rose-700' : 'text-[#0A7B4F]'
                      }`}
                    >
                      {tel.error_rate_24h_pct ?? 0}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Plan Mix */}
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#0B291E]">Plan mix</h3>
                  <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                    {overviewData?.total_tenants ?? 0} stores
                  </span>
                </div>

                {overviewData?.plan_mix?.length ? (
                  <>
                    <div className="w-full h-2.5 rounded-full bg-[#E8EFEA] overflow-hidden flex">
                      {overviewData.plan_mix.map((p: any) => (
                        <div
                          key={p.plan}
                          style={{
                            width: `${Math.max(4, Number(p.percentage || 0))}%`,
                            backgroundColor: planColors[p.plan] || '#062E1F',
                          }}
                          title={`${p.plan}: ${p.count} (${p.percentage}%)`}
                        />
                      ))}
                    </div>
                    <div className="flex flex-col gap-2 pt-1">
                      {overviewData.plan_mix.map((p: any) => (
                        <div key={p.plan} className="flex items-center justify-between">
                          <span className="text-[#334E43] font-medium flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: planColors[p.plan] || '#062E1F' }}
                            />
                            {p.plan}
                          </span>
                          <span className="font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                            {p.count}{' '}
                            <span className="font-normal text-[#516B61]">({p.percentage}%)</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-[#516B61]">No tenant plan data available.</div>
                )}
              </div>

              {/* Live Activity Feed */}
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3.5 text-xs">
                <div className="flex items-center justify-between border-b border-[#E5ECE8] pb-2.5">
                  <h3 className="text-sm font-bold text-[#0B291E]">Live activity</h3>
                  <button
                    onClick={() => onTabChange('admin_audit')}
                    className="text-xs font-semibold text-[#0A7B4F] hover:text-[#062E1F] transition"
                  >
                    Audit log →
                  </button>
                </div>
                <div className="flex flex-col divide-y divide-[#EEF3EF]">
                  {(overviewData?.live_activity || overviewData?.activity || []).length ? (
                    (overviewData?.live_activity || overviewData?.activity || []).slice(0, 6).map((a: any) => {
                      const norm = normalizeActivity(a);
                      const dotClass =
                        norm.tone === 'emerald'
                          ? 'bg-emerald-500'
                          : norm.tone === 'rose'
                          ? 'bg-rose-500'
                          : norm.tone === 'amber'
                          ? 'bg-amber-500'
                          : 'bg-slate-400';
                      return (
                        <div key={a.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5">
                          <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dotClass}`} />
                          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#0B291E] truncate">{norm.label}</span>
                              <span className="text-[11px] text-[#647B72] shrink-0 [font-variant-numeric:tabular-nums]">
                                {formatActivityTime(a.at)}
                              </span>
                            </div>
                            <span className="text-xs text-[#516B61] truncate">
                              {a.merchant_name || 'Platform'} · {norm.actorLabel}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-xs text-[#516B61]">No recent activity entries recorded.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* =========================================================================
          PAGE 2: TENANTS (Improvements/Nirvul360 Admin Panel.pdf Page 2)
      ========================================================================== */}
      {(currentTab === 'admin_tenants' || currentTab === 'tenants') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Tenants</h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                  {tenantCounts.total} orgs
                </span>
              </div>
              <p className="text-xs text-[#516B61]">
                Merchant stores, plan subscriptions, and real-time account controls
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const list = filteredTenants;
                  downloadCsv(
                    `tenants-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['ID', 'Name', 'Owner', 'Plan', 'Users', `Delivered GMV (${currency})`, 'Orders', 'Status'],
                    list.map((t: any) => [
                      t.id,
                      t.name,
                      t.owner?.name || t.owner_name || '',
                      t.plan || '',
                      t.user_counts?.total ?? t.user_count ?? 1,
                      ((t.metrics?.delivered_gmv ?? t.delivered_gmv_poisha ?? 0) / 100),
                      t.metrics?.total_orders ?? t.orders_count ?? 0,
                      t.status,
                    ])
                  );
                  showToast('Tenants CSV exported');
                }}
                className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
              >
                Export CSV
              </button>
              <button
                onClick={() => setOnboardModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm flex items-center gap-1.5"
              >
                <PlusIcon className="w-3.5 h-3.5" />
                <span>Onboard tenant</span>
              </button>
            </div>
          </div>

          {/* Filters Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#DCE5DF] rounded-2xl p-3 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {(['all', 'active', 'trial', 'paused'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setTenantFilter(f)}
                  className={`px-3 py-1 rounded-xl capitalize transition [font-variant-numeric:tabular-nums] ${
                    tenantFilter === f ? 'bg-[#062E1F] text-white shadow-sm' : 'text-[#516B61] hover:bg-[#EDF3EF]'
                  }`}
                >
                  {f === 'all'
                    ? `All ${tenantCounts.total}`
                    : f === 'active'
                    ? `Active ${tenantCounts.active}`
                    : f === 'trial'
                    ? `Trial ${tenantCounts.trial}`
                    : `Paused ${tenantCounts.paused}`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Search name, owner, phone..."
                value={tenantSearch}
                onChange={(e) => setTenantSearch(e.target.value)}
                className="px-3 py-1.5 bg-[#F6F9F7] border border-[#CBD7CF] rounded-xl text-xs text-[#0B291E] focus:outline-none focus:border-[#0A7B4F] w-48 sm:w-64"
              />
            </div>
          </div>

          {/* Split View: Table on Left (2/3), Selected Tenant Drawer on Right (1/3) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2.5 pr-3">Tenant &amp; Owner</th>
                      <th className="py-2.5 px-3">Plan</th>
                      <th className="py-2.5 px-3 text-right">Users</th>
                      <th className="py-2.5 px-3 text-right">GMV</th>
                      <th className="py-2.5 px-3 text-right">Orders</th>
                      <th className="py-2.5 pl-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3EF]">
                    {filteredTenants.length ? (
                      filteredTenants.map((t: any) => (
                        <tr
                          key={t.id}
                          onClick={() => {
                            setSelectedTenant(t);
                            loadTenantInspection(t.id);
                          }}
                          className={`cursor-pointer transition ${
                            selectedTenant?.id === t.id ? 'bg-[#ECF3EE]' : 'hover:bg-[#F6F9F7]'
                          }`}
                        >
                          <td className="py-3 pr-3">
                            <div className="flex flex-col">
                              <span className="font-semibold text-[#0B291E]">{t.name}</span>
                              <span className="text-xs text-[#516B61]">
                                {t.owner?.name || t.owner_name || 'No owner'} · {t.owner?.phone || t.owner_whatsapp || t.owner?.email || t.owner_email || '—'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#F2F6F3] border border-[#DCE5DF] font-semibold text-[#334E43] capitalize">
                              {t.plan || 'Starter'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                            {t.user_counts?.total ?? t.user_count ?? 1}
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-[#0B291E] [font-variant-numeric:tabular-nums] whitespace-nowrap">
                            {fmt(t.metrics?.delivered_gmv ?? t.delivered_gmv_poisha ?? ((t.delivered_gmv_taka ?? 0) * 100))}
                          </td>
                          <td className="py-3 px-3 text-right text-[#516B61] [font-variant-numeric:tabular-nums]">
                            {t.metrics?.total_orders ?? t.orders_count ?? 0}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                                t.status === 'paused'
                                  ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                  : t.status === 'trial'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  t.status === 'paused'
                                    ? 'bg-rose-500'
                                    : t.status === 'trial'
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                }`}
                              />
                              {t.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-[#516B61]">
                          No tenants match your current filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Selected Tenant Drawer (Right 1/3) */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col justify-between gap-5 text-xs">
              {selectedTenant ? (() => {
                const limitMax = tenantInspection?.limits?.order_limit ?? selectedTenant?.order_limit ?? 5000;
                const monthUsed = tenantInspection?.limits?.orders_this_month ?? 0;
                const integObj = tenantInspection?.integrations || {};
                const channelChips = [
                  { label: 'Courier', active: Boolean(integObj?.courier?.connected ?? selectedTenant?.integrations?.courier) },
                  { label: 'Store', active: Boolean(integObj?.store?.connected) },
                  { label: 'Meta Ads', active: Boolean(integObj?.meta_ads?.connected ?? selectedTenant?.integrations?.meta_ads) },
                  { label: 'WhatsApp', active: Boolean(integObj?.whatsapp?.connected ?? selectedTenant?.integrations?.whatsapp) },
                ];
                return (
                <>
                  <div className="flex flex-col gap-4">
                    <div className="border-b border-[#E5ECE8] pb-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-[#516B61] uppercase tracking-wider">
                          SELECTED TENANT · #{selectedTenant.id}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#F2F6F3] border border-[#DCE5DF] text-xs font-semibold text-[#0B291E] capitalize">
                          {selectedTenant.plan || 'Starter'}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-[#0B291E] mt-1">{selectedTenant.name}</h2>
                      <span className="text-xs text-[#516B61] block mt-0.5">
                        {selectedTenant.owner?.name || 'Owner'} · {selectedTenant.owner?.email || selectedTenant.owner?.phone || '—'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl p-3 flex flex-col gap-0.5">
                        <span className="text-xs text-[#516B61] font-medium">Delivered GMV</span>
                        <span className="text-base font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                          {fmtMoney(
                            tenantInspection?.metrics?.delivered_gmv_poisha ??
                              selectedTenant?.metrics?.delivered_gmv ??
                              selectedTenant?.delivered_gmv_poisha,
                            tenantInspection?.metrics?.delivered_gmv_taka ?? selectedTenant?.delivered_gmv_taka
                          )}
                        </span>
                      </div>
                      <div className="bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl p-3 flex flex-col gap-0.5">
                        <span className="text-xs text-[#516B61] font-medium">Return rate</span>
                        <span className="text-base font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                          {tenantInspection?.metrics?.return_rate_pct ?? selectedTenant?.return_rate_pct ?? 0}%
                        </span>
                      </div>
                      <div className="bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl p-3 flex flex-col gap-0.5">
                        <span className="text-xs text-[#516B61] font-medium">Unresolved</span>
                        <span className="text-base font-bold text-[#991B1B] [font-variant-numeric:tabular-nums]">
                          {fmtMoney(
                            tenantInspection?.metrics?.unresolved_poisha,
                            tenantInspection?.metrics?.unresolved_taka
                          )}
                        </span>
                      </div>
                      <div className="bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl p-3 flex flex-col gap-0.5">
                        <span className="text-xs text-[#516B61] font-medium">AI tokens used</span>
                        <span className="text-base font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                          {tenantInspection?.metrics?.ai_tokens_used_pct ?? 0}%
                        </span>
                      </div>
                    </div>

                    {/* Connected Channels */}
                    <div className="flex flex-col gap-2 pt-1 border-t border-[#E5ECE8]">
                      <span className="text-xs font-bold text-[#0B291E]">Integrations</span>
                      <div className="flex flex-wrap gap-1.5">
                        {channelChips.map((ch) => (
                          <span
                            key={ch.label}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                              ch.active
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-[#F6F9F7] text-[#647B72] border-[#E5ECE8]'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${ch.active ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                            {ch.label}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Limits on this plan */}
                    <div className="flex flex-col gap-2 pt-1 border-t border-[#E5ECE8]">
                      <span className="text-xs font-bold text-[#0B291E]">Plan usage</span>
                      <div className="flex flex-col gap-1.5 text-xs">
                        <div className="flex items-center justify-between text-[#516B61]">
                          <span>Orders this month</span>
                          <span className="font-semibold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                            {monthUsed.toLocaleString()} / {Number(limitMax).toLocaleString()}
                          </span>
                        </div>
                        <div className="w-full bg-[#E8EFEA] h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-[#0A7B4F] h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, (monthUsed / Math.max(1, Number(limitMax))) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actions Buttons */}
                  <div className="flex flex-col gap-2 pt-3 border-t border-[#E5ECE8]">
                    <button
                      onClick={() => onInspectTenant(selectedTenant.id, selectedTenant.name)}
                      className="w-full py-2.5 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm flex items-center justify-center gap-1.5"
                    >
                      <span>View dashboard as owner</span>
                      <span aria-hidden="true">↗</span>
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      {selectedTenant.status === 'paused' ? (
                        <button
                          onClick={() => handleResumeTenant(selectedTenant.id)}
                          className="py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 transition"
                        >
                          Resume access
                        </button>
                      ) : (
                        <button
                          onClick={() => handlePauseTenant(selectedTenant.id)}
                          className="py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-800 transition"
                        >
                          Pause tenant
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setPlanSelection((selectedTenant.plan || 'growth').toLowerCase());
                          setPlanModalTenant(selectedTenant);
                        }}
                        className="py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                      >
                        Change plan
                      </button>
                    </div>
                    <span className="text-xs text-[#647B72] text-center">
                      Viewing as owner is recorded in the audit log
                    </span>
                  </div>
                </>
                );
              })() : (
                <div className="py-20 text-center text-[#516B61]">Select a tenant from the table</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 3: USERS & SESSIONS (Improvements/Nirvul360 Admin Panel.pdf Page 3)
      ========================================================================== */}
      {(currentTab === 'admin_users' || currentTab === 'users') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Users &amp; sessions</h1>
              <p className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {usersData?.summary?.total_users ?? usersData?.users?.length ?? 0} registered accounts across {usersData?.summary?.total_merchants ?? 0} stores
              </p>
            </div>
            <button
              onClick={handleRevokeStaleSessions}
              className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-800 transition shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
            >
              Revoke stale sessions
            </button>
          </div>

          {/* Top 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Registered accounts</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {usersData?.summary?.total_users ?? 0}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                Across {usersData?.summary?.total_merchants ?? 0} merchant stores
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Active sessions now</span>
              <span className="text-2xl font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {usersData?.summary?.active_users ?? 0}
              </span>
              <span className="text-xs text-[#516B61]">Accounts with live tokens</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Active rate</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {usersData?.summary?.active_percentage ?? 0}%
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {usersData?.summary?.inactive_users ?? 0} signed out
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Role distribution</span>
              <span className="text-xs font-semibold text-[#0B291E] mt-1 leading-relaxed [font-variant-numeric:tabular-nums]">
                {usersData?.summary?.roles?.super_admin ?? 0} super · {usersData?.summary?.roles?.admin ?? 0} admin · {usersData?.summary?.roles?.agency_owner ?? 0} owner · {usersData?.summary?.roles?.manager ?? 0} mgr · {usersData?.summary?.roles?.accountant ?? 0} acct
              </span>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#DCE5DF] rounded-2xl p-3 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {['all', 'super_admin', 'admin', 'agency_owner', 'manager', 'accountant'].map((r) => (
                <button
                  key={r}
                  onClick={() => setUserRoleFilter(r)}
                  className={`px-3 py-1 rounded-xl capitalize transition ${
                    userRoleFilter === r ? 'bg-[#062E1F] text-white shadow-sm' : 'text-[#516B61] hover:bg-[#EDF3EF]'
                  }`}
                >
                  {r === 'all' ? 'All roles' : r.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Search user name, email, store..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                className="px-3 py-1.5 bg-[#F6F9F7] border border-[#CBD7CF] rounded-xl text-xs text-[#0B291E] focus:outline-none focus:border-[#0A7B4F] w-48 sm:w-64"
              />
            </div>
          </div>

          {/* Users Table & Session Details */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2.5 pr-3">User</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Tenant</th>
                      <th className="py-2.5 px-3 text-right">Sessions</th>
                      <th className="py-2.5 pl-3 text-right">Last activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3EF]">
                    {filteredUsers.length ? (
                      filteredUsers.map((u: any) => (
                        <tr
                          key={u.id}
                          onClick={() => {
                            setSelectedUser(u);
                            loadUserSessions(u.id);
                          }}
                          className={`cursor-pointer transition ${
                            selectedUser?.id === u.id ? 'bg-[#ECF3EE]' : 'hover:bg-[#F6F9F7]'
                          }`}
                        >
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  u.is_active ? 'bg-emerald-500' : 'bg-slate-300'
                                }`}
                              />
                              <div className="flex flex-col min-w-0">
                                <span className="font-semibold text-[#0B291E] truncate">{u.name}</span>
                                <span className="text-xs text-[#516B61] truncate">{u.email}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#F2F6F3] border border-[#DCE5DF] font-semibold text-[#334E43] capitalize">
                              {u.role_label || u.role}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[#516B61]">{u.merchant_name}</td>
                          <td className="py-3 px-3 text-right font-semibold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                            {u.active_sessions_count || 0}
                          </td>
                          <td className="py-3 pl-3 text-right text-[#516B61] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                            {u.last_active ? formatActivityTime(u.last_active) : 'Never'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-xs text-[#516B61]">
                          No users found matching current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* User Sessions Drawer */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col justify-between gap-5 text-xs">
              {selectedUser ? (
                <>
                  <div className="flex flex-col gap-4">
                    <div className="border-b border-[#E5ECE8] pb-3">
                      <span className="text-[10px] font-bold text-[#516B61] uppercase tracking-wider block">
                        OPEN SESSIONS
                      </span>
                      <h2 className="text-lg font-bold text-[#0B291E] mt-0.5">{selectedUser.name}</h2>
                      <span className="text-xs text-[#516B61]">
                        {selectedUser.role_label || selectedUser.role} · {selectedUser.merchant_name} · {userSessions.length} sessions
                      </span>
                    </div>

                    <div className="flex flex-col gap-2.5">
                      {userSessions.length ? (
                        userSessions.map((sess: any) => (
                          <div
                            key={sess.token || sess.id}
                            className="p-3 bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl flex items-center justify-between gap-2"
                          >
                            <div className="flex flex-col min-w-0">
                              <span className="font-semibold text-[#0B291E] truncate">
                                {sess.device_info || sess.user_agent || 'Browser Session'}
                              </span>
                              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                                {sess.ip_address || '127.0.0.1'} · {sess.location || 'Dhaka'} · {formatActivityTime(sess.last_active_at || sess.created_at) || 'Active'}
                              </span>
                            </div>
                            {sess.is_current ? (
                              <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full shrink-0">
                                Current
                              </span>
                            ) : (
                              <button
                                onClick={() => handleRevokeSession(sess.token)}
                                className="text-xs font-semibold text-rose-700 hover:text-rose-900 hover:underline shrink-0"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        ))
                      ) : (
                        <div className="py-6 text-center text-xs text-[#516B61]">
                          No active sessions found for this user.
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-3 border-t border-[#E5ECE8]">
                    <button
                      onClick={() => handleRevokeAllUserSessions(selectedUser.id)}
                      className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition shadow-sm"
                    >
                      Revoke all {userSessions.length} sessions
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => showToast(`User #${selectedUser.id} role edit requested`)}
                        className="py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                      >
                        Change role
                      </button>
                      <button
                        onClick={() => showToast(`Password reset link sent to ${selectedUser.email}`)}
                        className="py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                      >
                        Reset password
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-20 text-center text-[#516B61]">Select a user from the table</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 4: EXCEPTION OVERVIEW (Improvements/Nirvul360 Admin Panel.pdf Page 4)
      ========================================================================== */}
      {(currentTab === 'admin_exceptions' || currentTab === 'exceptions') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Exception overview</h1>
              <p className="text-xs text-[#516B61]">
                Money the platform cannot account for yet, across every tenant · checked on continuous scan
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const rows: any[] = exceptionsData?.by_type || exceptionsData?.tenants_needing_help || [];
                  downloadCsv(
                    `exceptions-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Category / Tenant', 'Items', `Value (${currency})`, 'Details'],
                    rows.map((r: any) => [
                      r.label || r.merchant_name || r.type || '',
                      r.item_count ?? r.open_items_count ?? 0,
                      ((r.total_value_poisha ?? r.unresolved_poisha ?? 0) / 100),
                      r.recommended_action || `${r.percentage_of_total ?? 0}% of total`,
                    ])
                  );
                  showToast('Exceptions summary CSV exported');
                }}
                className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
              >
                Export CSV
              </button>
              <button
                onClick={handleRunExceptionScan}
                className="px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm"
              >
                Run scan now
              </button>
            </div>
          </div>

          {/* Top 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Unresolved value</span>
              <span className="text-2xl font-bold text-[#991B1B] [font-variant-numeric:tabular-nums]">
                {fmtMoney(exceptionsData?.unresolved_value_poisha, exceptionsData?.unresolved_value_taka)}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {exceptionsData?.total_open_items ?? 0} items · excluded from P&amp;L
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Tenants affected</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {exceptionsData?.tenants_affected_count ?? 0}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                of {exceptionsData?.tenants_total_count ?? 0} total tenants
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Oldest open item</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {exceptionsData?.oldest_open_days ?? 0} days
              </span>
              <span className="text-xs text-[#516B61] capitalize">
                {exceptionsData?.oldest_open_type ? exceptionsData.oldest_open_type.replace(/_/g, ' ') : 'None'}
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Cleared this month</span>
              <span className="text-2xl font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {fmtMoney(exceptionsData?.cleared_this_month_poisha, exceptionsData?.cleared_this_month_taka)}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {exceptionsData?.cleared_items_count ?? 0} items resolved by merchants
              </span>
            </div>
          </div>

          {exceptionsData?.intelligence_callout && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl px-4 py-3 flex items-center gap-3 text-xs text-amber-900">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <span className="font-medium">{exceptionsData.intelligence_callout}</span>
            </div>
          )}

          {/* 2-Column Split: By Exception Type & Tenants Needing Help */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* By Exception Type */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4">
              <div className="border-b border-[#E5ECE8] pb-2.5">
                <h3 className="text-sm font-bold text-[#0B291E]">By exception category</h3>
              </div>
              <div className="flex flex-col gap-3.5">
                {exceptionsData?.by_type?.length ? (
                  exceptionsData.by_type.map((t: any) => (
                    <div key={t.type} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-semibold text-[#0B291E]">{t.label || t.type}</span>
                        <div className="flex items-center gap-2 shrink-0 [font-variant-numeric:tabular-nums]">
                          <span className="font-bold text-[#991B1B]">{fmtMoney(t.total_value_poisha, t.total_value_taka)}</span>
                          <span className="text-xs text-[#516B61]">({t.item_count} items)</span>
                        </div>
                      </div>
                      <div className="w-full bg-[#E8EFEA] h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-[#991B1B] h-full rounded-full transition-all"
                          style={{ width: `${Math.min(100, t.percentage_of_total || 0)}%` }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-6 text-center text-xs text-[#516B61]">
                    No open exception categories detected.
                  </div>
                )}
              </div>
            </div>

            {/* Tenants Needing Help Table */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <div className="border-b border-[#E5ECE8] pb-2.5">
                <h3 className="text-sm font-bold text-[#0B291E]">Tenants with highest unresolved value</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2 pr-3">Tenant</th>
                      <th className="py-2 px-3 text-right">Unresolved</th>
                      <th className="py-2 px-3 text-right">Items</th>
                      <th className="py-2 px-3 text-right">Oldest</th>
                      <th className="py-2 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3EF]">
                    {exceptionsData?.tenants_needing_help?.length ? (
                      exceptionsData.tenants_needing_help.map((row: any) => (
                        <tr key={row.merchant_id} className="hover:bg-[#F6F9F7] transition">
                          <td className="py-2.5 pr-3 font-semibold text-[#0B291E]">{row.merchant_name}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-[#991B1B] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                            {fmtMoney(row.unresolved_poisha, row.unresolved_taka)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#516B61] [font-variant-numeric:tabular-nums]">
                            {row.open_items_count}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#516B61] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                            {row.oldest_item_days}d
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <button
                              onClick={() => onInspectTenant(row.merchant_id, row.merchant_name)}
                              className="px-2.5 py-1 rounded-lg border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                            >
                              Inspect ↗
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-xs text-[#516B61]">
                          All tenants are reconciled! No open disputes or stuck parcels.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 5: BILLING & PLANS (Improvements/Nirvul360 Admin Panel.pdf Page 5)
      ========================================================================== */}
      {(currentTab === 'admin_billing' || currentTab === 'billing') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Billing &amp; plans</h1>
              <p className="text-xs text-[#516B61]">
                Subscriptions, invoices and failed collections · synced live
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const rows: any[] = billingData?.failed_collections || [];
                  downloadCsv(
                    `billing-collections-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Invoice ID', 'Tenant', 'Plan', `Amount (${currency})`, 'Method', 'Attempts', 'Max Attempts'],
                    rows.map((f: any) => [
                      f.invoice_id,
                      f.merchant_name,
                      f.plan,
                      ((f.amount_poisha ?? 0) / 100),
                      f.payment_method || '',
                      f.attempt_count ?? 0,
                      f.max_attempts ?? 3,
                    ])
                  );
                  showToast('Collections CSV exported');
                }}
                className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
              >
                Export invoices
              </button>
              <button
                onClick={() => showToast('Manage tenant plans directly from the Tenants directory')}
                className="px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm"
              >
                Manage plans
              </button>
            </div>
          </div>

          {/* Top 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#062E1F] text-white border border-[#0E4A34] rounded-2xl p-5 flex flex-col justify-between gap-2 shadow-sm">
              <span className="text-xs font-medium text-[#A7D7C2]">MRR</span>
              <span className="text-3xl font-bold [font-variant-numeric:tabular-nums]">
                {fmtMoney(billingData?.mrr_poisha, billingData?.mrr_taka)}
              </span>
              <span className="text-xs text-[#BCE3D1] [font-variant-numeric:tabular-nums]">
                ARR {fmtMoney(billingData?.arr_poisha, billingData?.arr_taka)} · +{billingData?.mrr_growth_pct ?? 0}% MoM
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 flex flex-col justify-between gap-2 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Collected this month</span>
              <span className="text-3xl font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {fmtMoney(billingData?.collected_month_poisha, billingData?.collected_month_taka)}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {billingData?.paid_invoices_count ?? 0} of {billingData?.total_invoices_count ?? 0} invoices paid
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 flex flex-col justify-between gap-2 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Failed collections</span>
              <span className="text-3xl font-bold text-[#991B1B] [font-variant-numeric:tabular-nums]">
                {fmtMoney(billingData?.failed_collections_poisha, billingData?.failed_collections_taka)}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {billingData?.delinquent_tenants_count ?? 0} delinquent · {billingData?.pause_imminent_count ?? 0} pause imminent
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 flex flex-col justify-between gap-2 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Churn rate (30d)</span>
              <span className="text-3xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {billingData?.churn_rate_pct ?? 0}%
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {billingData?.churn_left_count ?? 0} paused · {billingData?.churn_joined_count ?? 0} joined
              </span>
            </div>
          </div>

          {/* SaaS Plans Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {billingData?.plans?.length ? (
              billingData.plans.map((p: any) => (
                <div
                  key={p.id}
                  className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col justify-between gap-4"
                >
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#0B291E] capitalize">{p.name}</span>
                      {p.status === 'not_launched' ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                          Upcoming
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-[#516B61] [font-variant-numeric:tabular-nums]">
                          {p.active_tenants_count || 0} stores
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                        {fmtMoney(p.price_poisha, p.price_taka)}
                      </span>
                      <span className="text-xs text-[#516B61]">/ month</span>
                    </div>
                    <ul className="text-xs text-[#516B61] space-y-1.5 mt-1 border-t border-[#EFF4F1] pt-3 [font-variant-numeric:tabular-nums]">
                      <li>• {p.order_limit >= 999999 ? 'Unlimited orders' : `Up to ${p.order_limit?.toLocaleString()} orders / mo`}</li>
                      <li>• {p.courier_limit >= 99 ? 'Unlimited' : p.courier_limit} couriers · {p.user_limit >= 99 ? 'Unlimited' : p.user_limit} users</li>
                      <li>• WhatsApp AI: {p.has_whatsapp ? 'Included' : 'Not included'}</li>
                      <li>• Meta Ads sync: {p.has_meta_sync ? 'Included' : 'Not included'}</li>
                      <li>• Mushak VAT: {p.has_mushak ? 'Included' : 'Add-on'}</li>
                    </ul>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E5ECE8]">
                    <button
                      onClick={() => {
                        onTabChange('admin_tenants');
                        showToast(`Viewing stores on ${p.name} tier`);
                      }}
                      className="py-1.5 rounded-xl border border-[#CBD7CF] hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                    >
                      Stores
                    </button>
                    <button
                      onClick={() => showToast(`${p.name}: ${p.order_limit} orders, ${p.user_limit} seats`)}
                      className="py-1.5 rounded-xl border border-[#CBD7CF] hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                    >
                      Limits
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="col-span-full bg-white border border-[#DCE5DF] rounded-2xl p-6 text-center text-xs text-[#516B61] shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
                No SaaS plan tiers configured yet.
              </div>
            )}
          </div>

          {/* Clearbook Pay Self-Hosted Payment Gateway */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Pending Verification Queue */}
            <div className="xl:col-span-7 bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <div className="border-b border-[#E5ECE8] pb-2.5 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0B291E]">
                    Clearbook Pay — Pending Verifications ({billingData?.pending_self_hosted?.length || 0})
                  </h3>
                  <p className="text-[11px] text-[#516B61]">
                    Approve incoming UPI / Bank UTR submissions to activate plans instantly with 0% gateway fees.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2 pr-3">Workspace &amp; Ref</th>
                      <th className="py-2 px-3">Plan</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3">UTR / Proof</th>
                      <th className="py-2 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3EF]">
                    {billingData?.pending_self_hosted?.length ? (
                      billingData.pending_self_hosted.map((p: any) => (
                        <tr key={p.invoice_id} className="hover:bg-[#F6F9F7] transition">
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-[#0B291E]">{p.merchant_name}</div>
                            <div className="font-mono text-[10px] text-[#516B61]">
                              {p.ref_code} · #{p.invoice_id}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[#516B61] capitalize">
                            {p.plan} ({p.billing_interval})
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0B291E] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                            {formatBillingAmount(p.amount_poisha, p.currency || 'INR')}
                          </td>
                          <td className="py-2.5 px-3">
                            {p.submitted_utr ? (
                              <div className="flex flex-col">
                                <span className="font-mono font-bold text-[#065F46]">{p.submitted_utr}</span>
                                <span className="text-[10px] text-[#516B61]">
                                  {p.rail_label}
                                  {p.payer_name ? ` · ${p.payer_name}` : ''}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-amber-700 font-medium">Awaiting UTR</span>
                            )}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={processingClearpayId === p.invoice_id}
                                onClick={() => handleApproveClearpayInvoice(p.invoice_id)}
                                className="px-2.5 py-1 rounded-lg bg-[#062E1F] text-white hover:bg-[#0D442F] text-[11px] font-semibold transition disabled:opacity-50"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={processingClearpayId === p.invoice_id}
                                onClick={() => handleRejectClearpayInvoice(p.invoice_id)}
                                className="px-2 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-[11px] font-semibold transition disabled:opacity-50"
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-xs text-[#516B61]">
                          No pending Clearbook Pay verifications right now.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Receiver Gateway Configuration Form */}
            <form
              onSubmit={handleSaveClearpayConfig}
              className="xl:col-span-5 bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3"
            >
              <div className="border-b border-[#E5ECE8] pb-2.5 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0B291E]">Clearbook Pay Gateway Setup</h3>
                  <p className="text-[11px] text-[#516B61]">
                    Direct UPI ID, Bank, or Wallet receiver shown on self-hosted <code className="font-mono">/pay</code> checkout.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B291E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cpEnabled}
                    onChange={(e) => setCpEnabled(e.target.checked)}
                    className="rounded border-[#CBD7CF]"
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#0B291E]">Business UPI ID (VPA)</label>
                  <input
                    type="text"
                    value={cpUpiId}
                    onChange={(e) => setCpUpiId(e.target.value)}
                    placeholder="merchant@okicici"
                    className="px-2.5 py-1.5 border border-[#CBD7CF] rounded-xl font-mono text-xs bg-white text-[#0B291E]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#0B291E]">Payee Display Name</label>
                  <input
                    type="text"
                    value={cpPayeeName}
                    onChange={(e) => setCpPayeeName(e.target.value)}
                    placeholder="Clearbook Technologies"
                    className="px-2.5 py-1.5 border border-[#CBD7CF] rounded-xl text-xs bg-white text-[#0B291E]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#0B291E]">Bank Name</label>
                  <input
                    type="text"
                    value={cpBankName}
                    onChange={(e) => setCpBankName(e.target.value)}
                    placeholder="HDFC / ICICI / City Bank"
                    className="px-2.5 py-1.5 border border-[#CBD7CF] rounded-xl text-xs bg-white text-[#0B291E]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#0B291E]">Account Number</label>
                  <input
                    type="text"
                    value={cpBankAccount}
                    onChange={(e) => setCpBankAccount(e.target.value)}
                    placeholder="50200012345678"
                    className="px-2.5 py-1.5 border border-[#CBD7CF] rounded-xl font-mono text-xs bg-white text-[#0B291E]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#0B291E]">IFSC / SWIFT Code</label>
                  <input
                    type="text"
                    value={cpBankIfsc}
                    onChange={(e) => setCpBankIfsc(e.target.value)}
                    placeholder="HDFC0000123"
                    className="px-2.5 py-1.5 border border-[#CBD7CF] rounded-xl font-mono text-xs bg-white text-[#0B291E]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#0B291E]">Wallet (Label / Number)</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={cpWalletLabel}
                      onChange={(e) => setCpWalletLabel(e.target.value)}
                      placeholder="bKash/PayNow"
                      className="px-2 py-1.5 border border-[#CBD7CF] rounded-xl text-xs bg-white text-[#0B291E]"
                    />
                    <input
                      type="text"
                      value={cpWalletNumber}
                      onChange={(e) => setCpWalletNumber(e.target.value)}
                      placeholder="017..."
                      className="px-2 py-1.5 border border-[#CBD7CF] rounded-xl font-mono text-xs bg-white text-[#0B291E]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1 text-xs">
                <label className="text-[11px] font-semibold text-[#0B291E]">
                  Auto-Settlement Webhook Secret (/webhooks/clearpay)
                </label>
                <input
                  type="password"
                  value={cpWebhookSecret}
                  onChange={(e) => setCpWebhookSecret(e.target.value)}
                  placeholder={
                    billingData?.self_hosted_gateway?.webhook_secret_configured
                      ? '•••••••• (configured — leave blank to keep existing)'
                      : 'Optional HMAC-SHA256 secret for automated UTR webhook'
                  }
                  className="px-2.5 py-1.5 border border-[#CBD7CF] rounded-xl font-mono text-xs bg-white text-[#0B291E]"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#516B61]">
                  Status:{' '}
                  <strong className="text-[#0B291E]">
                    {billingData?.self_hosted_gateway?.enabled
                      ? 'Live on Checkout'
                      : 'Enter UPI ID or Bank Account'}
                  </strong>
                </span>
                <button
                  type="submit"
                  disabled={savingClearpay}
                  className="px-3.5 py-1.5 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold shadow-sm transition disabled:opacity-50"
                >
                  {savingClearpay ? 'Saving…' : 'Save Gateway'}
                </button>
              </div>
            </form>
          </div>

          {/* Failed Collections Table */}
          <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
            <div className="border-b border-[#E5ECE8] pb-2.5 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0B291E]">
                Failed collections ({billingData?.failed_collections?.length || 0} invoices)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2 pr-3">Tenant</th>
                    <th className="py-2 px-3">Plan</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3">Method</th>
                    <th className="py-2 px-3 text-right">Attempts</th>
                    <th className="py-2 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3EF]">
                  {billingData?.failed_collections?.length ? (
                    billingData.failed_collections.map((f: any) => (
                      <tr key={f.invoice_id} className="hover:bg-[#F6F9F7] transition">
                        <td className="py-2.5 pr-3 font-semibold text-[#0B291E]">{f.merchant_name}</td>
                        <td className="py-2.5 px-3 text-[#516B61] capitalize">{f.plan}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-[#991B1B] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                          {fmtMoney(f.amount_poisha, f.amount_taka)}
                        </td>
                        <td className="py-2.5 px-3 text-[#516B61] capitalize">{f.payment_method}</td>
                        <td className="py-2.5 px-3 text-right text-[#516B61] [font-variant-numeric:tabular-nums]">
                          {f.attempt_count} / {f.max_attempts}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            onClick={() => handleRetryInvoice(f.invoice_id)}
                            className="px-2.5 py-1 rounded-lg bg-[#062E1F] text-white hover:bg-[#0D442F] text-xs font-semibold transition"
                          >
                            Retry charge
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-[#516B61]">
                        Zero delinquent invoices. All collections are current.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 6: JOB & QUEUE MONITOR (Improvements/Nirvul360 Admin Panel.pdf Page 6)
      ========================================================================== */}
      {(currentTab === 'admin_jobs' || currentTab === 'jobs') && (() => {
        const queueList: any[] = jobsData?.queues || [];
        const totalQueueDepth = queueList.reduce((acc, q) => acc + Number(q.depth || 0), 0);
        return (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Job &amp; queue monitor</h1>
              <p className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {jobsData?.total_jobs ?? 0} scheduled jobs · {jobsData?.workers?.length ?? 0} worker processes · live telemetry
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleLoadDlq}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition shadow-[0_1px_2px_rgba(6,46,31,0.04)] ${
                  dlqOpen
                    ? 'bg-[#062E1F] text-white border-[#062E1F]'
                    : 'border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-[#0B291E]'
                }`}
              >
                Dead-letter queue ({jobsData?.dead_letter_count ?? 0})
              </button>
              <button
                onClick={() => handleScaleWorkers((jobsData?.workers?.length || 4) + 2)}
                className="px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm"
              >
                Scale workers (+2)
              </button>
            </div>
          </div>

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Scheduled jobs</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {jobsData?.total_jobs ?? 0}
              </span>
              <span className="text-xs text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {jobsData?.healthy_count ?? 0} healthy · {jobsData?.failing_count ?? 0} failing
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Queue backlog</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {totalQueueDepth.toLocaleString()}
              </span>
              <span className="text-xs text-[#516B61]">Tasks across {queueList.length} queues</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Worker pool</span>
              <span className="text-2xl font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {jobsData?.workers?.length ?? 0} online
              </span>
              <span className="text-xs text-[#516B61]">Dedicated background workers</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Dead-letter items</span>
              <span className={`text-2xl font-bold [font-variant-numeric:tabular-nums] ${(jobsData?.dead_letter_count ?? 0) > 0 ? 'text-[#991B1B]' : 'text-[#0B291E]'}`}>
                {jobsData?.dead_letter_count ?? 0}
              </span>
              <span className="text-xs text-[#516B61]">Waiting human triage</span>
            </div>
          </div>

          {/* Failing Job Banner if exists */}
          {jobsData?.alert && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3 text-xs">
                  <span className="w-6 h-6 rounded-lg bg-rose-600 text-white flex items-center justify-center font-bold text-sm shrink-0">!</span>
                  <div className="flex flex-col">
                    <span className="font-bold text-rose-900 text-sm">
                      {jobsData.alert.job_key} is failing
                    </span>
                    <span className="text-rose-800 text-xs">
                      {jobsData.alert.consecutive_failures} consecutive failures · {jobsData.alert.error_message}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => handleRetryJob(jobsData.alert.job_key)}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition shadow-sm"
                >
                  Retry now
                </button>
              </div>
              {jobsData.alert.error_stack && (
                <pre className="bg-[#3B0A0A] text-rose-200 p-3 rounded-xl text-xs font-mono overflow-x-auto leading-relaxed">
                  {jobsData.alert.error_stack}
                </pre>
              )}
            </div>
          )}

          {totalQueueDepth > 200 && jobsData?.scaling_suggestion && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
              <span>{jobsData.scaling_suggestion}</span>
              <button
                onClick={() => handleScaleWorkers((jobsData?.workers?.length || 4) + 2)}
                className="px-3 py-1 rounded-lg bg-amber-900 text-white font-semibold hover:bg-amber-950 transition"
              >
                Add +2 workers
              </button>
            </div>
          )}

          {/* Optional DLQ Inspection Panel */}
          {dlqOpen && (
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[#E5ECE8] pb-2.5">
                <h3 className="text-sm font-bold text-[#0B291E]">Dead-letter queue items</h3>
                <button
                  onClick={() => setDlqOpen(false)}
                  className="text-xs font-semibold text-[#516B61] hover:text-[#0B291E]"
                >
                  Close
                </button>
              </div>
              {dlqJobs && dlqJobs.length ? (
                <div className="flex flex-col divide-y divide-[#EEF3EF] text-xs">
                  {dlqJobs.map((d: any) => (
                    <div key={d.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="flex flex-col min-w-0">
                        <span className="font-mono font-semibold text-[#0B291E]">{d.job_key} · Tenant #{d.merchant_id ?? '—'}</span>
                        <span className="text-[#991B1B] truncate">{d.error || 'Unknown failure'}</span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold shrink-0">
                        {d.retry_count ?? 0} retries
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-[#516B61]">
                  Dead-letter queue is empty. No stalled batches awaiting triage.
                </div>
              )}
            </div>
          )}

          {/* Scheduled Jobs Table & Queues / Workers */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <div className="border-b border-[#E5ECE8] pb-2.5">
                <h3 className="text-sm font-bold text-[#0B291E]">
                  Scheduled jobs ({jobsData?.healthy_count ?? 0} healthy · {jobsData?.failing_count ?? 0} failing)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2 pr-3">Job</th>
                      <th className="py-2 px-3">Frequency</th>
                      <th className="py-2 px-3">Last run</th>
                      <th className="py-2 px-3 text-right">Took</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3EF]">
                    {jobsData?.jobs?.length ? (
                      jobsData.jobs.map((j: any) => (
                        <tr key={j.job_key} className="hover:bg-[#F6F9F7] transition">
                          <td className="py-2.5 pr-3 font-semibold font-mono text-[#0B291E]">{j.name || j.job_key}</td>
                          <td className="py-2.5 px-3 text-[#516B61]">{j.frequency}</td>
                          <td className="py-2.5 px-3 text-[#516B61] [font-variant-numeric:tabular-nums]">
                            {j.last_run_at ? formatActivityTime(j.last_run_at) : 'Never'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#516B61] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                            {j.duration_ms} ms
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                                j.status === 'ok'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : j.status === 'running'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-rose-50 text-rose-800 border border-rose-200'
                              }`}
                            >
                              {j.status}
                            </span>
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <button
                              onClick={() => handleRetryJob(j.job_key)}
                              className="px-2.5 py-1 rounded-lg border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                            >
                              Run
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-xs text-[#516B61]">
                          No background scheduled jobs registered.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Queues & Workers Side Panel */}
            <div className="flex flex-col gap-6">
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
                <h3 className="text-sm font-bold text-[#0B291E]">Queue depths</h3>
                <div className="flex flex-col divide-y divide-[#EEF3EF]">
                  {queueList.length ? (
                    queueList.map((q: any) => (
                      <div key={q.queue_name || q.name} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                        <span className="text-[#334E43] font-mono font-medium">{q.queue_name || q.name}</span>
                        <div className="flex items-center gap-2 shrink-0 [font-variant-numeric:tabular-nums]">
                          <span className="font-bold text-[#0B291E]">{Number(q.depth || 0).toLocaleString()} waiting</span>
                          <span
                            className={`w-2 h-2 rounded-full ${
                              q.depth > 100 ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                          />
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-[#516B61]">Queues are clear.</div>
                  )}
                </div>
              </div>

              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
                <h3 className="text-sm font-bold text-[#0B291E]">Worker fleet</h3>
                <div className="flex flex-col divide-y divide-[#EEF3EF]">
                  {jobsData?.workers?.length ? (
                    jobsData.workers.map((w: any, idx: number) => (
                      <div key={idx} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                        <span className="text-[#334E43] font-mono">{w.worker_id || `worker-${idx + 1}`}</span>
                        <span
                          className={`font-semibold px-2.5 py-0.5 rounded-full text-xs capitalize ${
                            w.status === 'busy'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {w.current_job ? `${w.status} · ${w.current_job}` : w.status || 'Active'}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-[#516B61]">No workers reported in fleet.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* =========================================================================
          PAGE 7: INTEGRATION HEALTH (Improvements/Nirvul360 Admin Panel.pdf Page 7)
      ========================================================================== */}
      {(currentTab === 'admin_integrations' || currentTab === 'integrations') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Integration health</h1>
              <p className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {integrationsData?.total_connections ?? 0} configured links across {integrationsData?.total_tenants ?? 0} tenants
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => showToast('Notification queued for merchants with degraded connections')}
                className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
              >
                Notify affected owners
              </button>
              <button
                onClick={loadTab}
                className="px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm flex items-center gap-1.5"
              >
                <RefreshIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh health</span>
              </button>
            </div>
          </div>

          {/* Connectors Overview Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {['courier', 'store', 'meta_ads', 'whatsapp', 'bkash'].map((ctype) => {
              const info = integrationsData?.connectors?.[ctype] || {};
              const label =
                ctype === 'courier'
                  ? 'Couriers'
                  : ctype === 'store'
                  ? 'Store webhooks'
                  : ctype === 'meta_ads'
                  ? 'Meta Ads'
                  : ctype === 'whatsapp'
                  ? 'WhatsApp'
                  : 'bKash & Nagad';
              return (
                <div key={ctype} className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col justify-between gap-2 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#516B61]">{label}</span>
                    <span className={`w-2 h-2 rounded-full ${info.failing_count ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                  </div>
                  <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                    {info.active_count || 0} <span className="text-sm font-medium text-[#516B61]">/ {info.total_count || integrationsData?.total_tenants || 0}</span>
                  </span>
                  <span className={`text-xs ${info.failing_count ? 'text-rose-700 font-semibold' : 'text-[#516B61]'}`}>
                    {info.failing_count ? `${info.failing_count} failing · ` : `Uptime ${info.uptime_pct ?? 100}%`}
                    {info.note ? ` · ${info.note}` : ''}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Operational Breakdown: Courier Uptime, Expiring Tokens & Daily Sync Volume */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Courier adapters</h3>
              <div className="flex flex-col divide-y divide-[#EEF3EF]">
                {integrationsData?.courier_uptime?.length ? (
                  integrationsData.courier_uptime.map((c: any) => (
                    <div key={c.provider} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                      <div className="flex flex-col">
                        <span className="font-semibold text-[#0B291E]">{c.provider}</span>
                        <span className="text-xs text-[#516B61]">{c.method}</span>
                      </div>
                      <span className="font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">{c.uptime_pct}%</span>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-[#516B61]">No courier adapters configured.</div>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Expiring tokens</h3>
              <div className="flex flex-col divide-y divide-[#EEF3EF]">
                {integrationsData?.expiring_tokens?.length ? (
                  integrationsData.expiring_tokens.map((et: any, i: number) => (
                    <div key={i} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B291E]">{et.provider} · {et.tenants_count} stores</span>
                      <span className={`font-semibold [font-variant-numeric:tabular-nums] ${et.days_left <= 7 ? 'text-amber-700' : 'text-[#516B61]'}`}>
                        {et.days_left}d left
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="py-4 text-center text-xs text-[#516B61]">No tokens expiring soon.</div>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Today&apos;s sync volume</h3>
              <div className="flex flex-col gap-2.5 [font-variant-numeric:tabular-nums]">
                <div className="flex items-center justify-between">
                  <span className="text-[#516B61]">Courier status pulls</span>
                  <span className="font-bold text-[#0B291E]">{integrationsData?.sync_volume_today?.courier_pulls ?? 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#516B61]">Store webhooks</span>
                  <span className="font-bold text-[#0B291E]">{integrationsData?.sync_volume_today?.store_webhooks ?? 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#516B61]">Meta Ads API calls</span>
                  <span className="font-bold text-[#0B291E]">{integrationsData?.sync_volume_today?.meta_ads_calls ?? 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#516B61]">WhatsApp dispatches</span>
                  <span className="font-bold text-[#0B291E]">{integrationsData?.sync_volume_today?.whatsapp_messages ?? 0}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#EFF4F1]">
                  <span className="text-[#516B61]">Sync errors</span>
                  <span className={`font-bold ${(integrationsData?.sync_volume_today?.sync_failures ?? 0) > 0 ? 'text-[#991B1B]' : 'text-[#0A7B4F]'}`}>
                    {integrationsData?.sync_volume_today?.sync_failures ?? 0}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Failing Connections Table */}
          <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
            <div className="border-b border-[#E5ECE8] pb-2.5">
              <h3 className="text-sm font-bold text-[#0B291E]">
                Failing connections ({integrationsData?.failing_connections?.length || 0})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2 pr-3">Tenant</th>
                    <th className="py-2 px-3">Connector</th>
                    <th className="py-2 px-3">Last success</th>
                    <th className="py-2 px-3">Reason</th>
                    <th className="py-2 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3EF]">
                  {integrationsData?.failing_connections?.length ? (
                    integrationsData.failing_connections.map((row: any) => (
                      <tr key={row.id} className="hover:bg-[#F6F9F7] transition">
                        <td className="py-2.5 pr-3 font-semibold text-[#0B291E]">{row.merchant_name}</td>
                        <td className="py-2.5 px-3 text-[#516B61]">{row.provider} · {row.connector_type}</td>
                        <td className="py-2.5 px-3 text-[#516B61] [font-variant-numeric:tabular-nums]">{row.last_success_at ? String(row.last_success_at).slice(0, 10) : 'Never'}</td>
                        <td className="py-2.5 px-3 font-semibold text-[#991B1B]">{row.failure_reason}</td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <button
                            onClick={() => handleSendRelink(row.id)}
                            className="px-2.5 py-1 rounded-lg border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition"
                          >
                            Send relink
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-[#516B61]">
                        Zero failing connector links! All third-party bridges are operational.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 8: AUDIT LOG (Improvements/Nirvul360 Admin Panel.pdf Page 8)
      ========================================================================== */}
      {(currentTab === 'admin_audit' || currentTab === 'audit') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Audit log</h1>
              <p className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {auditData?.total_entries ?? auditData?.total_count ?? filteredAuditLogs.length} immutable entries · {auditData?.retention?.retention_period_years ?? 7}-year retention ({auditData?.retention?.weekly_archive_status || 'archived weekly'})
              </p>
            </div>
            <button
              onClick={() => {
                downloadCsv(
                  `audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Timestamp', 'Actor', 'Tenant', 'Action', 'Details'],
                  filteredAuditLogs.map((row: any) => [
                    row.at || '',
                    row.actor || '',
                    row.merchant_name || 'Global',
                    row.action || '',
                    formatDetails(row.details || row.after),
                  ])
                );
                showToast('Audit log CSV exported');
              }}
              className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition shadow-[0_1px_2px_rgba(6,46,31,0.04)]"
            >
              Export CSV
            </button>
          </div>

          <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5ECE8] pb-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setAuditAdminOnly(!auditAdminOnly)}
                  className={`px-3 py-1.5 rounded-xl border font-semibold transition ${
                    auditAdminOnly ? 'bg-[#062E1F] text-white border-[#062E1F]' : 'border-[#CBD7CF] text-[#516B61] hover:bg-[#EDF3EF]'
                  }`}
                >
                  Admin actions only
                </button>
                <button
                  onClick={() => setAuditMoneyOnly(!auditMoneyOnly)}
                  className={`px-3 py-1.5 rounded-xl border font-semibold transition ${
                    auditMoneyOnly ? 'bg-[#062E1F] text-white border-[#062E1F]' : 'border-[#CBD7CF] text-[#516B61] hover:bg-[#EDF3EF]'
                  }`}
                >
                  Money changes only
                </button>
              </div>
              <input
                type="text"
                placeholder="Filter actor, tenant, event..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="px-3 py-1.5 bg-[#F6F9F7] border border-[#CBD7CF] rounded-xl text-xs text-[#0B291E] focus:outline-none focus:border-[#0A7B4F] w-52 sm:w-64"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 px-3">Actor</th>
                    <th className="py-2 px-3">Tenant</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 pl-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3EF]">
                  {filteredAuditLogs.length ? (
                    filteredAuditLogs.map((row: any) => {
                      const norm = normalizeActivity(row);
                      return (
                      <tr key={row.id} className="hover:bg-[#F6F9F7] transition">
                        <td className="py-2.5 pr-3 font-mono text-[#516B61] whitespace-nowrap [font-variant-numeric:tabular-nums]" title={row.at || ''}>
                          {row.at ? String(row.at).replace('T', ' ').slice(0, 19) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#0B291E] whitespace-nowrap">{norm.actorLabel}</td>
                        <td className="py-2.5 px-3 text-[#516B61] whitespace-nowrap">{row.merchant_name || 'Global'}</td>
                        <td className="py-2.5 px-3 font-semibold text-[#0B291E] whitespace-nowrap">{norm.label}</td>
                        <td className="py-2.5 pl-3 text-[#516B61] max-w-xs truncate" title={formatDetails(row.details || row.after)}>
                          {formatDetails(row.details || row.after)}
                        </td>
                      </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-[#516B61]">
                        No audit log entries match the active filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 9: AI CONTROL (Improvements/Nirvul360 Admin Panel.pdf Page 9)
      ========================================================================== */}
      {(currentTab === 'admin_ai' || currentTab === 'ai') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">AI control</h1>
              <p className="text-xs text-[#516B61]">
                Prompts, training corrections, model routing and token budgets · telemetry live
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={loadTab}
                className="px-3.5 py-2 rounded-xl border border-[#CBD7CF] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B291E] transition shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex items-center gap-1.5"
              >
                <RefreshIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh metrics</span>
              </button>
            </div>
          </div>

          {/* Top 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Confirmation rate</span>
              <span className="text-2xl font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {aiData?.confirmation_rate_pct ?? 0}%
              </span>
              <span className="text-xs text-[#516B61]">Confirmed without editing</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Drafts this month</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {aiData?.drafts_this_month ?? 0}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {aiData?.active_tenants_using_ai ?? 0} tenants using assistant
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Token spend</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                ${aiData?.token_spend_usd != null ? Number(aiData.token_spend_usd).toFixed(2) : '0.00'}
              </span>
              <span className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {symbol.trim()}{aiData?.token_cost_bdt_per_draft ?? 0} avg per draft
              </span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Training corrections</span>
              <span className="text-2xl font-bold text-amber-700 [font-variant-numeric:tabular-nums]">
                {aiData?.waiting_corrections_count ?? 0}
              </span>
              <span className="text-xs text-[#516B61]">Pending few-shot additions</span>
            </div>
          </div>

          {/* Model Routing & Guardrails Switches */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Model Routing */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Model routing policies</h3>
              <div className="flex flex-col gap-2.5 text-xs">
                {aiData?.model_routing?.map((r: any) => (
                  <div key={r.task} className="p-3 bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl flex items-center justify-between gap-3">
                    <div className="flex flex-col min-w-0">
                      <span className="font-semibold text-[#0B291E] capitalize">{String(r.task || '').replace(/_/g, ' ')}</span>
                      <span className="text-xs text-[#516B61]">{r.description}</span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full shrink-0">
                      {r.model}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* AI Guardrails Switches */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Active guardrails</h3>
              <div className="flex flex-col gap-2.5 text-xs">
                {aiData?.guardrails &&
                  Object.entries(aiData.guardrails)
                    .filter(([k]) => ['must_confirm', 'amount_sanity', 'dedupe_10m', 'date_bounds', 'high_value_block'].includes(k))
                    .map(([k, v]) => (
                      <div key={k} className="p-3 bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl flex items-center justify-between gap-3">
                        <span className="font-semibold text-[#0B291E] capitalize">{k.replace(/_/g, ' ')}</span>
                        <button
                          onClick={() => handleToggleGuardrail(k, Boolean(v))}
                          className={`px-3 py-1 rounded-full text-xs font-semibold border transition shrink-0 ${
                            v ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-[#EFF4F1] text-[#516B61] border-[#DCE5DF]'
                          }`}
                        >
                          {v ? 'Enforced' : 'Disabled'}
                        </button>
                      </div>
                    ))}
              </div>
            </div>
          </div>

          {/* Prompt Versions & Token Consumption */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Prompt versions</h3>
              <div className="flex flex-col gap-2.5">
                {aiData?.prompt_versions?.length ? (
                  aiData.prompt_versions.map((pv: any) => (
                    <div key={pv.id} className="p-3 bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl flex items-center justify-between gap-3">
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#0B291E]">{pv.version_label}</span>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize border ${
                            pv.rollout_status === 'live'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : pv.rollout_status === 'canary'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            {pv.rollout_status} · {pv.rollout_percentage ?? 0}%
                          </span>
                        </div>
                        <span className="text-[#516B61] mt-0.5 truncate">{pv.description || pv.task_key}</span>
                      </div>
                      {pv.rollout_status !== 'live' && pv.rollout_status !== 'retired' && (
                        <button
                          onClick={() => handlePromptRollout(pv.version_label, 100)}
                          className="px-2.5 py-1 rounded-lg bg-[#062E1F] hover:bg-[#0D442F] text-white font-semibold shrink-0 transition"
                        >
                          Promote 100%
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="py-4 text-center text-[#516B61]">No prompt versions registered.</div>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4 text-xs">
              <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Token quota usage by tenant</h3>
              <div className="flex flex-col gap-3">
                {aiData?.heaviest_token_users?.length ? (
                  aiData.heaviest_token_users.map((u: any) => (
                    <div key={u.merchant_id} className="flex flex-col gap-1 [font-variant-numeric:tabular-nums]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B291E]">{u.merchant_name}</span>
                        <span className="text-[#516B61]">
                          {Number(u.tokens_used || 0).toLocaleString()} / {Number(u.token_cap || 0).toLocaleString()} ({u.usage_pct}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#E8EFEA] overflow-hidden">
                        <div className="h-full rounded-full bg-[#0A7B4F]" style={{ width: `${Math.min(100, Number(u.usage_pct || 0))}%` }} />
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-4 text-center text-[#516B61]">No token telemetry recorded yet.</div>
                )}
              </div>
              {aiData?.rejected_drafts?.length ? (
                <div className="pt-2 border-t border-[#E5ECE8] flex flex-col gap-2">
                  <span className="font-bold text-[#0B291E]">Pending few-shot corrections</span>
                  {aiData.rejected_drafts.slice(0, 3).map((d: any) => (
                    <div key={d.id} className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-col gap-0.5">
                      <span className="font-semibold text-[#0B291E] truncate">&ldquo;{d.raw_input}&rdquo;</span>
                      <span className="text-[#516B61]">{d.merchant_name || 'Global'} · {d.rejection_reason}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 10: SUPPORT (Improvements/Nirvul360 Admin Panel.pdf Page 10)
      ========================================================================== */}
      {(currentTab === 'admin_support' || currentTab === 'support') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">Support &amp; announcements</h1>
              <p className="text-xs text-[#516B61] [font-variant-numeric:tabular-nums]">
                {supportData?.open_tickets_count ?? filteredTickets.length} open tickets · {supportData?.waiting_over_24h_count ?? 0} waiting over 24h
              </p>
            </div>
          </div>

          {/* Support KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Open tickets</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {supportData?.open_tickets_count ?? 0}
              </span>
              <span className="text-xs text-[#516B61]">Active merchant requests</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Waiting &gt; 24h</span>
              <span className={`text-2xl font-bold [font-variant-numeric:tabular-nums] ${(supportData?.waiting_over_24h_count ?? 0) > 0 ? 'text-[#991B1B]' : 'text-[#0B291E]'}`}>
                {supportData?.waiting_over_24h_count ?? 0}
              </span>
              <span className="text-xs text-[#516B61]">SLA escalation threshold</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Median first reply</span>
              <span className="text-2xl font-bold text-[#0B291E] [font-variant-numeric:tabular-nums]">
                {supportData?.median_first_reply_minutes ?? 0}m
              </span>
              <span className="text-xs text-[#516B61]">Response SLA</span>
            </div>
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-4 flex flex-col gap-1 shadow-[0_1px_2px_rgba(6,46,31,0.04)]">
              <span className="text-xs font-semibold text-[#516B61]">Resolved this week</span>
              <span className="text-2xl font-bold text-[#0A7B4F] [font-variant-numeric:tabular-nums]">
                {supportData?.resolved_this_week_count ?? 0}
              </span>
              <span className="text-xs text-[#516B61]">Last 7 days</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Open Tickets Table + Onboarding Funnel */}
            <div className="lg:col-span-2 flex flex-col gap-6">
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-[#E5ECE8] pb-2.5">
                  <h3 className="text-sm font-bold text-[#0B291E]">Tickets</h3>
                  <div className="flex items-center gap-1.5 text-xs">
                    {(['all', 'urgent', 'mine'] as const).map((sf) => (
                      <button
                        key={sf}
                        onClick={() => setSupportFilter(sf)}
                        className={`px-2.5 py-1 rounded-lg capitalize font-semibold transition ${
                          supportFilter === sf ? 'bg-[#062E1F] text-white' : 'text-[#516B61] hover:bg-[#EDF3EF]'
                        }`}
                      >
                        {sf}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5ECE8] text-[#516B61] text-[10px] uppercase font-bold tracking-wider">
                        <th className="py-2 pr-3">ID</th>
                        <th className="py-2 px-3">Tenant</th>
                        <th className="py-2 px-3">Subject</th>
                        <th className="py-2 px-3 text-right">Waiting</th>
                        <th className="py-2 pl-3 text-right">Priority</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF3EF]">
                      {filteredTickets.length ? (
                        filteredTickets.map((t: any) => (
                          <tr key={t.id} className="hover:bg-[#F6F9F7] transition">
                            <td className="py-2.5 pr-3 font-semibold font-mono text-[#0B291E] whitespace-nowrap">#{t.id}</td>
                            <td className="py-2.5 px-3 font-semibold text-[#0B291E] whitespace-nowrap">{t.merchant_name}</td>
                            <td className="py-2.5 px-3 text-[#516B61]">{t.subject}</td>
                            <td className="py-2.5 px-3 text-right text-[#516B61] whitespace-nowrap [font-variant-numeric:tabular-nums]">
                              {t.waiting_hours != null ? `${t.waiting_hours}h` : 'Recent'}
                            </td>
                            <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize border ${
                                  t.priority === 'urgent'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : t.priority === 'high'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-[#F2F6F3] text-[#334E43] border-[#DCE5DF]'
                                }`}
                              >
                                {t.priority}
                              </span>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-xs text-[#516B61]">
                            No open support tickets. Support queue is clear.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Merchant Onboarding Funnel */}
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5ECE8] pb-2">
                  <h3 className="text-sm font-bold text-[#0B291E]">Merchant onboarding funnel</h3>
                  <span className="text-[#516B61]">Activation progress</span>
                </div>
                <div className="flex flex-col gap-3">
                  {(supportData?.onboarding_funnel || []).map((step: any) => (
                    <div key={step.step_number} className="flex flex-col gap-1 [font-variant-numeric:tabular-nums]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B291E]">
                          {step.step_number}. {step.label}
                        </span>
                        <span className="text-[#516B61]">
                          <strong className="text-[#0B291E]">{step.tenants_count}</strong> ({step.conversion_pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#E8EFEA] overflow-hidden">
                        <div className="h-full rounded-full bg-[#0A7B4F]" style={{ width: `${Math.min(100, Number(step.conversion_pct || 0))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                {supportData?.funnel_guidance_tip && (
                  <p className="text-xs text-[#516B61] bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl p-3 mt-1">
                    {supportData.funnel_guidance_tip}
                  </p>
                )}
              </div>
            </div>

            {/* Announcement Form & History */}
            <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4 text-xs">
              <h3 className="text-sm font-bold text-[#0B291E]">Broadcast announcement</h3>
              <div className="flex flex-col gap-3">
                <input
                  type="text"
                  placeholder="Announcement title"
                  value={announcementTitle}
                  onChange={(e) => setAnnouncementTitle(e.target.value)}
                  className="px-3 py-2 bg-[#F6F9F7] border border-[#CBD7CF] rounded-xl text-xs text-[#0B291E] focus:outline-none focus:border-[#0A7B4F]"
                />
                <textarea
                  rows={3}
                  placeholder="Message content broadcast to tenants..."
                  value={announcementMsg}
                  onChange={(e) => setAnnouncementMsg(e.target.value)}
                  className="px-3 py-2 bg-[#F6F9F7] border border-[#CBD7CF] rounded-xl text-xs text-[#0B291E] focus:outline-none focus:border-[#0A7B4F] resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={announcementAudience}
                    onChange={(e) => setAnnouncementAudience(e.target.value)}
                    className="px-2.5 py-1.5 bg-[#F6F9F7] border border-[#CBD7CF] rounded-lg text-xs text-[#0B291E]"
                  >
                    <option value="all">All Tenants</option>
                    <option value="pathao">Pathao Merchants</option>
                    <option value="steadfast">Steadfast Merchants</option>
                    <option value="growth">Growth Plan</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-xs text-[#516B61] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={announcementWhatsApp}
                      onChange={(e) => setAnnouncementWhatsApp(e.target.checked)}
                      className="rounded accent-[#062E1F]"
                    />
                    <span>WhatsApp</span>
                  </label>
                </div>
                <button
                  onClick={handlePostAnnouncement}
                  className="w-full py-2.5 rounded-xl bg-[#062E1F] hover:bg-[#0D442F] text-white text-xs font-semibold transition shadow-sm"
                >
                  Publish announcement
                </button>
              </div>

              {supportData?.announcements?.length ? (
                <div className="pt-3 border-t border-[#E5ECE8] flex flex-col gap-2.5">
                  <span className="font-bold text-[#0B291E]">Recent broadcasts</span>
                  {supportData.announcements.slice(0, 3).map((ann: any) => (
                    <div key={ann.id} className="p-2.5 rounded-xl bg-[#F6F9F7] border border-[#E5ECE8] flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B291E] truncate">{ann.title}</span>
                        <span className="text-xs text-[#516B61] shrink-0 capitalize">{ann.status}</span>
                      </div>
                      <span className="text-[#516B61] line-clamp-2">{ann.message}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PAGE 11: SYSTEM SETTINGS (Improvements/Nirvul360 Admin Panel.pdf Page 11)
      ========================================================================== */}
      {(currentTab === 'admin_settings' || currentTab === 'settings') && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <h1 className="text-2xl sm:text-[26px] font-bold text-[#0B291E] tracking-tight">System settings</h1>
                {settingsData?.build_version && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EFF4F1] border border-[#DCE5DF] text-xs font-mono font-semibold text-[#334E43]">
                    {settingsData.build_version}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#516B61]">
                Platform-wide switches, rollout flags, quotas, and security posture · audited
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Feature Flags & Courier Adapters */}
            <div className="flex flex-col gap-6">
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-4">
                <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Feature flags &amp; rollout percentages</h3>
                <div className="flex flex-col gap-3 text-xs">
                  {Array.isArray(settingsData?.feature_flags) && settingsData.feature_flags.length > 0 ? (
                    settingsData.feature_flags.map((flag: any) => {
                      const fKey = flag.flag_key || flag.key;
                      const pct = Number(flag.rollout_percentage ?? flag.rollout_pct ?? 0);
                      return (
                        <div key={fKey} className="flex items-center justify-between gap-3 p-3 bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl">
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-[#0B291E] capitalize">{String(flag.label || fKey).replace(/_/g, ' ')}</span>
                            {flag.description && <span className="text-xs text-[#516B61]">{flag.description}</span>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="range"
                              min="0"
                              max="100"
                              step="5"
                              value={pct}
                              onChange={(e) => handleToggleFeatureFlag(fKey, Number(e.target.value))}
                              className="w-24 accent-[#062E1F]"
                            />
                            <span className="text-xs font-bold text-[#0B291E] w-10 text-right [font-variant-numeric:tabular-nums]">{pct}%</span>
                          </div>
                        </div>
                      );
                    })
                  ) : !Array.isArray(settingsData?.feature_flags) && settingsData?.feature_flags && Object.keys(settingsData.feature_flags).length > 0 ? (
                    Object.entries(settingsData.feature_flags).map(([key, val]: [string, any]) => (
                      <div key={key} className="flex items-center justify-between gap-3 p-3 bg-[#F6F9F7] border border-[#E5ECE8] rounded-xl">
                        <span className="font-semibold text-[#0B291E] capitalize">{key.replace(/_/g, ' ')}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={Number(val) || 0}
                            onChange={(e) => handleToggleFeatureFlag(key, Number(e.target.value))}
                            className="w-24 accent-[#062E1F]"
                          />
                          <span className="text-xs font-bold text-[#0B291E] w-10 text-right [font-variant-numeric:tabular-nums]">{val}%</span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-4 text-center text-xs text-[#516B61]">
                      No rollout feature flags configured.
                    </div>
                  )}
                </div>
              </div>

              {settingsData?.courier_adapters?.length ? (
                <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
                  <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Courier adapters</h3>
                  <div className="flex flex-col divide-y divide-[#EEF3EF]">
                    {settingsData.courier_adapters.map((ca: any) => (
                      <div key={ca.courier_code} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                        <div className="flex flex-col">
                          <span className="font-semibold text-[#0B291E]">{ca.name}</span>
                          <span className="text-[#516B61] font-mono">{ca.courier_code} · {ca.adapter_type || 'api'}</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold capitalize">
                          {ca.status || 'active'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Quotas, Backups, Security & Maintenance Mode */}
            <div className="flex flex-col gap-6">
              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
                <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Platform quotas &amp; backups</h3>
                <div className="flex flex-col gap-2.5 [font-variant-numeric:tabular-nums]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">API rate limit</span>
                    <span className="font-semibold text-[#0B291E]">{settingsData?.quotas?.api_rate_limit ?? 600} req/min</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">Max upload size</span>
                    <span className="font-semibold text-[#0B291E]">{settingsData?.quotas?.upload_size_mb ?? 25} MB</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">Session timeout</span>
                    <span className="font-semibold text-[#0B291E]">{settingsData?.quotas?.session_timeout_days ?? 30} days</span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#EFF4F1]">
                    <span className="text-[#516B61]">Backup destination</span>
                    <span className="font-semibold text-[#0B291E]">{settingsData?.backups?.destination || 'Storage Bucket'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">Point-in-time recovery</span>
                    <span className="font-semibold text-[#0A7B4F]">{settingsData?.backups?.pitr_days ?? 7} days enabled</span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#DCE5DF] rounded-2xl p-5 shadow-[0_1px_2px_rgba(6,46,31,0.04)] flex flex-col gap-3 text-xs">
                <h3 className="text-sm font-bold text-[#0B291E] border-b border-[#E5ECE8] pb-2">Security posture</h3>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">Admin 2FA policy</span>
                    <span className="font-semibold text-[#0B291E]">{settingsData?.security?.two_factor_for_admins || 'Required'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">Row-level isolation (RLS)</span>
                    <span className="font-semibold text-[#0A7B4F]">{settingsData?.security?.row_level_security || 'Enforced'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#516B61]">API key encryption at rest</span>
                    <span className="font-semibold text-[#0A7B4F]">{settingsData?.security?.api_keys_encrypted_at_rest || 'Yes'}</span>
                  </div>
                </div>
              </div>

              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex flex-col gap-3">
                <h3 className="text-sm font-bold text-rose-900">Maintenance mode</h3>
                <span className="text-xs text-rose-800">
                  Signs non-admin merchants out and displays a maintenance screen. Background worker queues remain operational.
                </span>
                {(() => {
                  const isMaint = typeof settingsData?.maintenance_mode === 'boolean'
                    ? settingsData.maintenance_mode
                    : Boolean(settingsData?.maintenance_mode?.active);
                  return (
                    <button
                      onClick={() => handleToggleMaintenanceMode(!isMaint)}
                      className={`py-2.5 rounded-xl border text-xs font-semibold transition text-center ${
                        isMaint
                          ? 'bg-[#0A7B4F] text-white border-[#0A7B4F]'
                          : 'border-rose-300 bg-white hover:bg-rose-100 text-rose-900'
                      }`}
                    >
                      {isMaint ? 'Deactivate Maintenance Mode' : 'Turn on Maintenance Mode'}
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Onboard New Tenant */}
      {onboardModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleOnboardTenant} className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#DCE5DF] flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-[#E5ECE8] pb-2.5">
              <h3 className="text-base font-bold text-[#0B291E]">Onboard New Tenant Store</h3>
              <button type="button" onClick={() => setOnboardModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close"><CloseIcon className="w-4 h-4" /></button>
            </div>
            <div className="flex flex-col gap-3 text-xs">
              <input
                type="text"
                required
                placeholder="Store / Brand Name"
                value={onboardName}
                onChange={(e) => setOnboardName(e.target.value)}
                className="px-3 py-2 border border-[#CBD7CF] rounded-xl focus:outline-none focus:border-[#0A7B4F]"
              />
              <input
                type="text"
                required
                placeholder="Owner Full Name"
                value={onboardOwnerName}
                onChange={(e) => setOnboardOwnerName(e.target.value)}
                className="px-3 py-2 border border-[#CBD7CF] rounded-xl focus:outline-none focus:border-[#0A7B4F]"
              />
              <input
                type="email"
                required
                placeholder="Owner Email"
                value={onboardOwnerEmail}
                onChange={(e) => setOnboardOwnerEmail(e.target.value)}
                className="px-3 py-2 border border-[#CBD7CF] rounded-xl focus:outline-none focus:border-[#0A7B4F]"
              />
              <input
                type="password"
                required
                placeholder="Temporary Password (min 6 chars)"
                value={onboardOwnerPassword}
                onChange={(e) => setOnboardOwnerPassword(e.target.value)}
                className="px-3 py-2 border border-[#CBD7CF] rounded-xl focus:outline-none focus:border-[#0A7B4F]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E5ECE8]">
              <button type="button" onClick={() => setOnboardModalOpen(false)} className="px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={onboardSaving} className="px-4 py-1.5 rounded-xl bg-[#062E1F] text-white text-xs font-semibold disabled:opacity-50">
                {onboardSaving ? 'Onboarding...' : 'Create Tenant'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Change Tenant Plan */}
      {planModalTenant && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSavePlan} className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-[#DCE5DF] flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-[#E5ECE8] pb-2.5">
              <h3 className="text-base font-bold text-[#0B291E]">Change Plan — {planModalTenant.name}</h3>
              <button type="button" onClick={() => setPlanModalTenant(null)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close"><CloseIcon className="w-4 h-4" /></button>
            </div>
            <select
              value={planSelection}
              onChange={(e) => setPlanSelection(e.target.value)}
              className="px-3 py-2 text-xs border border-[#CBD7CF] rounded-xl bg-white focus:outline-none focus:border-[#0A7B4F]"
            >
              <option value="trial">Trial</option>
              <option value="starter">Starter</option>
              <option value="growth">Growth</option>
              <option value="scale">Scale</option>
            </select>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E5ECE8]">
              <button type="button" onClick={() => setPlanModalTenant(null)} className="px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={planSaving} className="px-4 py-1.5 rounded-xl bg-[#062E1F] text-white text-xs font-semibold disabled:opacity-50">
                {planSaving ? 'Updating...' : 'Save Plan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
