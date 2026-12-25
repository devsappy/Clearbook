/**
 * Resolves the backend base URL dynamically:
 * - On the server (Next.js server-side functions / SSR): uses process.env.BACKEND_URL (injected by Vercel service binding)
 *   or falls back to NEXT_PUBLIC_API_URL / localhost.
 * - In the browser: uses process.env.NEXT_PUBLIC_API_URL if configured, otherwise returns '' (relative path)
 *   so requests are routed to the same origin and handled by Vercel's top-level rewrites.
 */
export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') {
    // Server runtime: Vercel service binding injects BACKEND_URL
    if (process.env.BACKEND_URL) {
      return process.env.BACKEND_URL.replace(/\/+$/, '');
    }
    return (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/+$/, '');
  }

  // Client runtime (browser)
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  return '';
}

export interface ActiveApiRequest {
  id: number;
  label: string;
  endpoint: string;
  method: string;
  startedAt: number;
}

export interface RequestProgressState {
  active: ActiveApiRequest[];
  lastCompleted: {
    label: string;
    status: 'success' | 'error';
    finishedAt: number;
  } | null;
}

type RequestProgressListener = (state: RequestProgressState) => void;

const _progressListeners = new Set<RequestProgressListener>();
let _activeRequests: ActiveApiRequest[] = [];
let _lastCompleted: RequestProgressState['lastCompleted'] = null;
let _nextReqId = 1;

function _emitProgress() {
  const snapshot: RequestProgressState = {
    active: [..._activeRequests],
    lastCompleted: _lastCompleted,
  };
  _progressListeners.forEach((cb) => cb(snapshot));
}

export function subscribeRequestProgress(listener: RequestProgressListener): () => void {
  _progressListeners.add(listener);
  listener({ active: [..._activeRequests], lastCompleted: _lastCompleted });
  return () => {
    _progressListeners.delete(listener);
  };
}

function describeApiRequest(endpoint: string, method: string): string {
  const clean = endpoint.split('?')[0].toLowerCase();
  const m = method.toUpperCase();
  if (clean.includes('/integrations/shopify/sync')) return 'Syncing Shopify products & orders...';
  if (clean.includes('/integrations/') && (clean.endsWith('/sync') || clean.includes('pull-inventory'))) {
    return 'Syncing integration data...';
  }
  if (clean.includes('/integrations/overview')) return 'Loading integrations...';
  if (clean.includes('/settlements/upload') || clean.includes('/orders/import')) {
    return 'Importing sheet & updating ledger...';
  }
  if (clean.includes('/products') && m !== 'GET') return 'Updating inventory catalog...';
  if (clean.includes('/products')) return 'Loading inventory catalog...';
  if (clean.includes('/orders') && m !== 'GET') return 'Updating order status...';
  if (clean.includes('/orders')) return 'Loading orders...';
  if (clean.includes('/dashboard')) return 'Loading dashboard & ledger...';
  if (clean.includes('/reports') || clean.includes('/money')) return 'Loading financial reports...';
  if (clean.includes('/auth/')) return 'Signing in...';
  if (clean.includes('/whatsapp')) return 'Syncing WhatsApp assistant...';
  return m === 'GET' ? 'Loading data...' : 'Processing request...';
}

function shouldTrackEndpoint(endpoint: string): boolean {
  const clean = endpoint.split('?')[0].toLowerCase();
  return (
    !clean.endsWith('/api/events') &&
    !clean.endsWith('/health') &&
    !clean.endsWith('/api/me') &&
    !clean.endsWith('/api/auth/session')
  );
}

export async function trackApiProgress<T>(label: string, fn: () => Promise<T>, endpoint = '', method = 'POST'): Promise<T> {
  if (typeof window === 'undefined') return fn();
  const id = _nextReqId++;
  _activeRequests = [..._activeRequests, { id, label, endpoint, method, startedAt: Date.now() }];
  _emitProgress();
  try {
    const out = await fn();
    _activeRequests = _activeRequests.filter((r) => r.id !== id);
    _lastCompleted = { label, status: 'success', finishedAt: Date.now() };
    _emitProgress();
    return out;
  } catch (err) {
    _activeRequests = _activeRequests.filter((r) => r.id !== id);
    _lastCompleted = { label, status: 'error', finishedAt: Date.now() };
    _emitProgress();
    throw err;
  }
}

export async function apiRequest<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  let url: string;
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    url = endpoint;
  } else {
    const base = getApiBaseUrl();
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    url = base ? `${base}${cleanEndpoint}` : cleanEndpoint;
  }

  const method = (options.method || 'GET').toUpperCase();
  const isLongRunning =
    endpoint.includes('/sync') ||
    endpoint.includes('/import') ||
    endpoint.includes('/upload') ||
    endpoint.includes('/bulk');
  const timeoutMs = isLongRunning ? 120000 : 35000;

  const executeFetch = async (): Promise<T> => {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

    let res: Response;
    try {
      res = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
        signal: options.signal || controller?.signal,
      });
    } catch (fetchErr: any) {
      if (fetchErr?.name === 'AbortError') {
        throw new Error('Request timed out waiting for server response.');
      }
      throw fetchErr;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    if (!res.ok) {
      let errDetail = 'Request failed';
      try {
        const data = await res.json();
        errDetail = data.detail || data.message || errDetail;
      } catch {}
      if (
        res.status === 401 &&
        typeof window !== 'undefined' &&
        !endpoint.includes('/api/me') &&
        !endpoint.includes('/api/auth/')
      ) {
        window.dispatchEvent(new CustomEvent('nirvul:auth-expired', { detail: { endpoint } }));
      }
      const err: Error & { status?: number } = new Error(errDetail);
      err.status = res.status;
      throw err;
    }

    return res.json();
  };

  if (typeof window !== 'undefined' && shouldTrackEndpoint(endpoint)) {
    return trackApiProgress(describeApiRequest(endpoint, method), executeFetch, endpoint, method);
  }
  return executeFetch();
}

const IDEMPOTENT_POST_PREFIXES = [
  '/api/pos/checkout',
  '/api/orders',
  '/api/settlements/commit',
  '/api/expenses',
  '/api/purchases',
  '/api/supplier-payments',
  '/api/transfers',
  '/api/withdrawals',
];

export interface PostRequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
}

export function newIdempotencyKey(prefix = 'idem'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function shouldAttachIdempotencyKey(endpoint: string): boolean {
  const path = endpoint.split('?')[0];
  return IDEMPOTENT_POST_PREFIXES.some((prefix) => path === prefix);
}

export const api = {
  get: <T = unknown>(endpoint: string) => apiRequest<T>(endpoint, { method: 'GET' }),
  post: <T = unknown>(endpoint: string, data?: unknown, extra?: PostRequestOptions) => {
    const headers: Record<string, string> = { ...(extra?.headers || {}) };
    if (extra?.idempotencyKey) {
      headers['Idempotency-Key'] = extra.idempotencyKey;
    } else if (shouldAttachIdempotencyKey(endpoint) && !headers['Idempotency-Key']) {
      headers['Idempotency-Key'] = newIdempotencyKey('post');
    }
    return apiRequest<T>(endpoint, {
      method: 'POST',
      headers,
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
  },
  put: <T = unknown>(endpoint: string, data?: unknown) => apiRequest<T>(endpoint, {
    method: 'PUT',
    body: data !== undefined ? JSON.stringify(data) : undefined,
  }),
  patch: <T = unknown>(endpoint: string, data?: unknown) => apiRequest<T>(endpoint, {
    method: 'PATCH',
    body: data !== undefined ? JSON.stringify(data) : undefined,
  }),
  delete: <T = unknown>(endpoint: string) => apiRequest<T>(endpoint, { method: 'DELETE' }),
};

import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  formatMoney,
  formatMajorMoney,
  getActiveCurrency,
  setActiveCurrency,
  getCurrencyMeta,
  getCurrencySymbol,
  normalizeCurrency,
} from './currency';

export {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  formatMoney,
  formatMajorMoney,
  getActiveCurrency,
  setActiveCurrency,
  getCurrencyMeta,
  getCurrencySymbol,
  normalizeCurrency,
};

/** Format integer minor units into the active store currency (defaults to USD; supports explicit override). */
export function formatTaka(minorUnits: number | undefined | null, currencyCode?: string | null): string {
  return formatMoney(minorUnits, currencyCode);
}

export function formatPct(ratio: number | undefined | null): string {
  if (ratio === undefined || ratio === null || isNaN(ratio)) return '0%';
  return `${(ratio * 100).toFixed(1)}%`;
}

// --- Screen-Specific Typed API Clients ---
import type {
  ExpensesSummaryResponse,
  RecurringExpensesResponse,
  RecurringExpenseItem,
  SupplierItem,
  SupplierStatementData,
  WhatsAppStatusData,
  WhatsAppChatMessage,
  IntegrationsHubData,
  UniversalConnectorSpec,
  MerchantSettingsResponse,
  CashAccountItem,
  DatedCostPrice,
  BulkPricePreviewRow,
  StockAdjustmentResult,
} from '../types';

export const apiExpenses = {
  getSummary: (period: string = 'this_month') =>
    api.get<ExpensesSummaryResponse>(`/api/expenses/summary?period=${period}`),
  getRecurring: () =>
    api.get<RecurringExpensesResponse>('/api/expenses/recurring'),
  createRecurring: (data: Partial<RecurringExpenseItem>, options?: PostRequestOptions) =>
    api.post('/api/expenses/recurring', data, options),
  updateRecurring: (id: number, data: Partial<RecurringExpenseItem>) =>
    api.put(`/api/expenses/recurring/${id}`, data),
  createExpense: (data: { head: string; amount: number; date?: string; cash_account_id?: number; note?: string }, options?: PostRequestOptions) =>
    api.post('/api/expenses', data, options),
  createWithdrawal: (data: { amount: number; date?: string; cash_account_id?: number; note?: string }, options?: PostRequestOptions) =>
    api.post('/api/withdrawals', data, options),
};

export const apiSuppliers = {
  list: () =>
    api.get<{ suppliers: SupplierItem[]; total_payable_taka?: number; total_advance_taka?: number }>('/api/suppliers'),
  getStatement: (id: number) =>
    api.get<SupplierStatementData>(`/api/suppliers/${id}/statement`),
  create: (data: Partial<SupplierItem>) =>
    api.post<{ id: number }>('/api/suppliers', data),
  createPurchase: (
    data: { productId: number; qty: number; unitCost: number; supplierId?: number; date?: string; paidAmount?: number; cashAccountId?: number; batchNo?: string },
    options?: PostRequestOptions,
  ) =>
    api.post('/api/purchases', {
      product_id: data.productId,
      qty: data.qty,
      unit_cost: data.unitCost,
      supplier_id: data.supplierId,
      date: data.date,
      paid_amount: data.paidAmount,
      cash_account_id: data.cashAccountId,
      batch_no: data.batchNo,
    }, options),
  paySupplier: (
    data: { supplierId: number; amount: number; date?: string; cashAccountId?: number; note?: string },
    options?: PostRequestOptions,
  ) =>
    api.post('/api/supplier-payments', {
      supplier_id: data.supplierId,
      amount: data.amount,
      date: data.date,
      cash_account_id: data.cashAccountId,
      note: data.note,
    }, options),
};

export const apiWhatsApp = {
  getOverview: () =>
    api.get<WhatsAppStatusData>('/api/whatsapp/overview'),
  getConversation: () =>
    api.get<{ messages: WhatsAppChatMessage[] }>('/api/whatsapp/conversation'),
  simulate: (text: string, phone?: string) =>
    api.post<{ ok: boolean; replies: string[]; pending_draft?: any }>('/api/whatsapp/simulate', { text, phone }),
  confirm: () =>
    api.post<{ ok: boolean; reply: string }>('/api/whatsapp/confirm'),
  reject: () =>
    api.post<{ ok: boolean; reply: string }>('/api/whatsapp/reject'),
};

export const apiIntegrations = {
  getOverview: () =>
    api.get<IntegrationsHubData>('/api/integrations/overview'),
  getUniversalCatalog: () =>
    api.get<{
      can_manage: boolean;
      categories: Array<{ id: string; label: string }>;
      connectors: UniversalConnectorSpec[];
    }>('/api/integrations/universal/catalog'),
  connectUniversal: (provider: string, values: Record<string, string>, autoCreateAccount = false) =>
    api.post<{
      ok: boolean;
      status: string;
      provider: string;
      message: string;
      created_account?: string | null;
      connector: UniversalConnectorSpec['state'];
    }>(`/api/integrations/universal/${encodeURIComponent(provider)}/connect`, {
      values,
      auto_create_account: autoCreateAccount,
    }),
  testUniversal: (provider: string, sendPing = false) =>
    api.post<{ ok: boolean; message: string; webhook_path?: string | null }>(
      `/api/integrations/universal/${encodeURIComponent(provider)}/test`,
      { send_ping: sendPing },
    ),
  syncUniversal: (provider: string) =>
    api.post<{ ok: boolean; message: string; synced_at?: string; details?: Record<string, unknown> }>(
      `/api/integrations/universal/${encodeURIComponent(provider)}/sync`,
      {},
    ),
  disconnectUniversal: (provider: string) =>
    api.post<{ ok: boolean; message: string }>(
      `/api/integrations/universal/${encodeURIComponent(provider)}/disconnect`,
      {},
    ),
  exportUniversalBatch: (provider: string, limit = 100) =>
    api.get<{ ok: boolean; provider: string; format: string; lines_count: number; lines: any[] }>(
      `/api/integrations/universal/${encodeURIComponent(provider)}/export?limit=${limit}`,
    ),
};

export const apiSettings = {
  getSettings: () =>
    api.get<MerchantSettingsResponse>('/api/merchants/settings'),
  updateSettings: (data: Partial<MerchantSettingsResponse>) =>
    api.put('/api/merchants/settings', data),
  getCashAccounts: () =>
    api.get<{ accounts: CashAccountItem[]; total_cash_taka: number }>('/api/cash-accounts'),
  createCashAccount: (data: { name: string; kind: string; opening_balance?: number; is_default?: boolean }) =>
    api.post('/api/cash-accounts', data),
  closeAccount: (confirmationName: string) =>
    api.post('/api/merchants/close', { confirmation_name: confirmationName }),
};

export const apiProducts = {
  getPriceHistory: (productId: number) =>
    api.get<{ product_id: number; history: DatedCostPrice[] }>(`/api/products/${productId}/history`),
  previewBulkPrices: (rows: Array<{ product_id?: number; sku?: string; purchase_price: number }>) =>
    api.post<{ valid: BulkPricePreviewRow[]; skipped: Array<{ product_id?: number; sku?: string; reason: string }> }>('/api/products/prices/bulk-preview', { rows }),
  commitBulkPrices: (rows: Array<{ product_id?: number; sku?: string; purchase_price: number }>) =>
    api.post<{ ok: boolean; applied: number; skipped: any[]; records: any[] }>('/api/products/prices/bulk-commit', { rows }),
  adjustStockCount: (productId: number, countedQty: number, reason?: string) =>
    api.post<StockAdjustmentResult>(`/api/products/${productId}/stock-adjustment`, { counted_qty: countedQty, reason }),
};

export const apiTenants = {
  switchTenant: (merchantId: number) =>
    api.post<{ ok: boolean; active_merchant_id: number; merchant_name: string }>('/api/admin/switch-tenant', {
      merchant_id: merchantId,
    }),
  listTenants: () =>
    api.get<{ tenants: any[] }>('/api/admin/tenants'),
};

export interface AssistantAskResponse {
  prompt: string;
  sources: Array<{
    id: string;
    title: string;
    domain?: string;
    tab?: string;
    tone?: 1 | 2 | 3 | 4 | 5;
    excerpt?: string;
  }>;
  answer: Array<{ text: string; cite?: string[] }>;
  answer_note?: string;
  mode?: 'deterministic' | 'llm';
  currency?: string;
  period?: { from: string; to: string };
}

export const apiAssistant = {
  getPrompts: () =>
    api.get<{ prompts: string[] }>('/api/assistant/prompts'),
  ask: (payload: { question: string; from_date?: string; to_date?: string; history?: Array<{ role: string; content: string }> }) =>
    api.post<AssistantAskResponse>('/api/assistant/ask', payload),
};

