'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { api, apiIntegrations } from '@/lib/api';
import { SUPPORTED_CURRENCIES, useCurrency } from '@/lib/currencyContext';
import { IntegrationsHubData, IntegrationSourceCard, UniversalConnectorSpec } from '@/types';
import { CheckIcon, CloseIcon, ChevronUpIcon, ChevronDownIcon } from './icons';
import { UniversalConnectorModal } from './UniversalConnectorModal';

interface IntegrationsViewProps {
  onOpenSyncLog?: () => void;
  onNavigateToSettlements?: () => void;
  onShowToast?: (msg: string) => void;
}

export function IntegrationsView({
  onOpenSyncLog,
  onNavigateToSettlements,
  onShowToast,
}: IntegrationsViewProps) {
  const { symbol } = useCurrency();
  const sym = symbol.trim();
  const [data, setData] = useState<IntegrationsHubData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncAllFeedback, setSyncAllFeedback] = useState('');
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncingCardKey, setSyncingCardKey] = useState<string | null>(null);

  // RedX Token Modal
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [newTokenValue, setNewTokenValue] = useState('');
  const [isSavingToken, setIsSavingToken] = useState(false);
  const [tokenFeedback, setTokenFeedback] = useState<string | null>(null);

  // Meta Ads Modal
  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [metaAccountId, setMetaAccountId] = useState('');
  const [metaAccessToken, setMetaAccessToken] = useState('');
  const [metaCurrency, setMetaCurrency] = useState('USD');
  const [isSavingMeta, setIsSavingMeta] = useState(false);
  const [metaFeedback, setMetaFeedback] = useState<string | null>(null);

  // Courier Modal (Pathao / Steadfast)
  const [courierModalOpen, setCourierModalOpen] = useState(false);
  const [courierProvider, setCourierProvider] = useState<'pathao' | 'steadfast' | 'redx'>('pathao');
  const [courierApiKey, setCourierApiKey] = useState('');
  const [courierSecret, setCourierSecret] = useState('');
  const [courierUsername, setCourierUsername] = useState('');
  const [courierPassword, setCourierPassword] = useState('');
  const [courierBaseUrl, setCourierBaseUrl] = useState('');
  const [courierHasApiKey, setCourierHasApiKey] = useState(false);
  const [courierHasSecret, setCourierHasSecret] = useState(false);
  const [courierHasPassword, setCourierHasPassword] = useState(false);
  const [isSavingCourier, setIsSavingCourier] = useState(false);
  const [courierFeedback, setCourierFeedback] = useState<string | null>(null);

  // Store Modal
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [storePlatform, setStorePlatform] = useState('wordpress');
  const [storeUrl, setStoreUrl] = useState('');
  const [storeApiKey, setStoreApiKey] = useState('');
  const [storeSecret, setStoreSecret] = useState('');
  const [isSavingStore, setIsSavingStore] = useState(false);
  const [storeFeedback, setStoreFeedback] = useState<string | null>(null);

  // MFS Modal
  const [mfsModalOpen, setMfsModalOpen] = useState(false);
  const [mfsProvider, setMfsProvider] = useState<'bKash' | 'Nagad'>('bKash');

  // Daraz Modal (PDF Requirement 15)
  const [darazModalOpen, setDarazModalOpen] = useState(false);
  const [darazSellerId, setDarazSellerId] = useState('');
  const [darazApiKey, setDarazApiKey] = useState('');
  const [darazApiSecret, setDarazApiSecret] = useState('');
  const [isSavingDaraz, setIsSavingDaraz] = useState(false);
  const [darazFeedback, setDarazFeedback] = useState<string | null>(null);

  // Shopify Modal
  const [shopifyModalOpen, setShopifyModalOpen] = useState(false);
  const [shopifyMyshopifyDomain, setShopifyMyshopifyDomain] = useState('');
  const [shopifyDomain, setShopifyDomain] = useState('');
  const [shopifyAccessToken, setShopifyAccessToken] = useState('');
  const [shopifyWebhookSecret, setShopifyWebhookSecret] = useState('');
  const [shopifyShowLegacy, setShopifyShowLegacy] = useState(false);
  const [shopifyOAuthLoading, setShopifyOAuthLoading] = useState(false);
  const [isSavingShopify, setIsSavingShopify] = useState(false);
  const [shopifyFeedback, setShopifyFeedback] = useState<string | null>(null);

  // Custom Website Modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customTab, setCustomTab] = useState<'config' | 'docs'>('config');
  const [customUrl, setCustomUrl] = useState('');
  const [customPlatform, setCustomPlatform] = useState('custom_rest_api');
  const [customApiKey, setCustomApiKey] = useState('');
  const [customSecret, setCustomSecret] = useState('');
  const [customWebhookSecret, setCustomWebhookSecret] = useState('');
  const [isSavingCustom, setIsSavingCustom] = useState(false);
  const [customFeedback, setCustomFeedback] = useState<string | null>(null);

  // WooCommerce Modal
  const [wooModalOpen, setWooModalOpen] = useState(false);
  const [wooUrl, setWooUrl] = useState('');
  const [wooConsumerKey, setWooConsumerKey] = useState('');
  const [wooConsumerSecret, setWooConsumerSecret] = useState('');
  const [isSavingWoo, setIsSavingWoo] = useState(false);
  const [wooFeedback, setWooFeedback] = useState<string | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);

  const notify = React.useCallback((msg: string) => {
    if (onShowToast) onShowToast(msg);
  }, [onShowToast]);

  // Copy feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyToClipboard = (text: string, keyName: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedKey(keyName);
      notify('Copied to clipboard!');
      setTimeout(() => setCopiedKey(null), 2500);
    }
  };

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await apiIntegrations.getOverview();
      setData(res);
    } catch (err: any) {
      const msg = err?.message || 'Failed to load integrations overview';
      setLoadError(msg);
      notify(msg);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auto-run initial Shopify sync when returning from Shopify OAuth callback
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('shopify') === 'connected') {
      params.delete('shopify');
      const nextQs = params.toString();
      window.history.replaceState(null, '', nextQs ? `?${nextQs}` : window.location.pathname);
      setSyncingCardKey('shopify');
      api
        .post<{ message?: string; notice?: string }>('/api/integrations/shopify/sync', {})
        .then((res) => {
          notify(res.notice ? `${res.message || 'Shopify synced.'} (${res.notice})` : (res.message || 'Shopify connected & synced!'));
          loadData();
        })
        .catch((err: any) => {
          notify(err?.message || 'Shopify connected! Click Sync now to pull products & orders.');
          loadData();
        })
        .finally(() => setSyncingCardKey(null));
    }
  }, [loadData, notify]);

  // Sync All
  const handleSyncAll = async () => {
    setIsSyncingAll(true);
    setSyncAllFeedback('Syncing active sources...');
    const targets: Array<{ name: string; run: () => Promise<unknown> }> = [
      { name: 'Pathao', run: () => api.post('/api/integrations/courier/sync', { provider: 'pathao' }) },
      { name: 'Steadfast', run: () => api.post('/api/integrations/courier/sync', { provider: 'steadfast' }) },
      { name: 'RedX', run: () => api.post('/api/integrations/courier/sync', { provider: 'redx' }) },
      { name: 'Meta Ads', run: () => api.post('/api/integrations/meta-ads/sync', {}) },
      { name: 'Shopify', run: () => api.post('/api/integrations/shopify/sync', {}) },
      { name: 'Website', run: () => api.post('/api/integrations/custom-website/sync', {}) },
      { name: 'WooCommerce', run: () => api.post('/api/integrations/woocommerce/sync', {}) },
      { name: 'Daraz', run: () => api.post('/api/integrations/daraz/sync', {}) },
      ...((data?.cards || [])
        .filter((c) => c.is_universal && c.status === 'connected')
        .map((c) => ({ name: c.name, run: () => apiIntegrations.syncUniversal(c.key) }))),
    ];
    let okCount = 0;
    const failedNames: string[] = [];
    for (const target of targets) {
      try {
        await target.run();
        okCount += 1;
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        // Ignore unconfigured sources that return clean 400 "not connected"
        if (err?.status !== 400 && !msg.includes('not connected') && !msg.includes('no credentials')) {
          failedNames.push(target.name);
        }
      }
    }
    try {
      await loadData();
    } catch {}
    let summary = '';
    if (failedNames.length > 0 && okCount > 0) {
      summary = `Synced ${okCount} source(s); ${failedNames.length} failed (${failedNames.join(', ')}).`;
    } else if (failedNames.length > 0) {
      summary = `Sync failed for ${failedNames.join(', ')}.`;
    } else if (okCount > 0) {
      summary = `Synced ${okCount} active source${okCount > 1 ? 's' : ''} successfully.`;
    } else {
      summary = 'No connected integration sources ready to sync.';
    }
    setSyncAllFeedback(summary);
    notify(summary);
    setTimeout(() => setSyncAllFeedback(''), 5000);
    setIsSyncingAll(false);
  };

  // Fix RedX Token
  const handleFixRedxToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTokenValue.trim()) {
      setTokenFeedback('RedX API token is required.');
      return;
    }

    setIsSavingToken(true);
    setTokenFeedback(null);
    try {
      await api.post('/api/integrations/courier', {
        courier: 'redx',
        apiKey: newTokenValue.trim(),
      });
      setTokenModalOpen(false);
      setNewTokenValue('');
      await loadData();
      notify('RedX token saved and verified successfully.');
    } catch (err: any) {
      setTokenFeedback(err.message || 'Failed to save RedX token');
    } finally {
      setIsSavingToken(false);
    }
  };

  const handleDisconnectRedx = async () => {
    setIsSavingToken(true);
    setTokenFeedback(null);
    try {
      await api.post('/api/integrations/disconnect', { type: 'redx' });
      setTokenModalOpen(false);
      await loadData();
      notify('RedX disconnected.');
    } catch (err: any) {
      setTokenFeedback(err.message || 'Failed to disconnect RedX');
    } finally {
      setIsSavingToken(false);
    }
  };

  // Save Meta Ads Credentials
  const handleSaveMetaAds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metaAccountId.trim() || !metaAccessToken.trim()) {
      setMetaFeedback('Both Ad Account ID and Access Token are required.');
      return;
    }
    setIsSavingMeta(true);
    setMetaFeedback(null);
    try {
      await api.post('/api/integrations/meta-ads', {
        ad_account_id: metaAccountId.trim(),
        access_token: metaAccessToken.trim(),
        currency: metaCurrency,
      });
      setMetaModalOpen(false);
      setMetaAccountId('');
      setMetaAccessToken('');
      await loadData();
      notify('Meta Ads account connected successfully!');
    } catch (err: any) {
      setMetaFeedback(err.message || 'Failed to connect Meta Ads account');
    } finally {
      setIsSavingMeta(false);
    }
  };

  // Disconnect Meta Ads
  const handleDisconnectMetaAds = async () => {
    setIsSavingMeta(true);
    try {
      await api.post('/api/integrations/disconnect', { type: 'meta' });
      setMetaModalOpen(false);
      await loadData();
      notify('Meta Ads disconnected.');
    } catch (err: any) {
      setMetaFeedback(err.message || 'Failed to disconnect');
    } finally {
      setIsSavingMeta(false);
    }
  };

  // Save Courier Credentials
  const handleSaveCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courierApiKey.trim() && !courierHasApiKey) {
      setCourierFeedback(courierProvider === 'pathao' ? 'Pathao Client ID (API Key) is required.' : 'API Key is required.');
      return;
    }
    setIsSavingCourier(true);
    setCourierFeedback(null);
    try {
      await api.post('/api/integrations/courier', {
        courier: courierProvider,
        apiKey: courierApiKey.trim() || undefined,
        secretKey: courierSecret.trim() || undefined,
        username: courierUsername.trim() || undefined,
        password: courierPassword || undefined,
        base_url: courierBaseUrl.trim() || undefined,
      });
      setCourierModalOpen(false);
      setCourierApiKey('');
      setCourierSecret('');
      setCourierPassword('');
      await loadData();
      notify(`${courierProvider.toUpperCase()} Courier settings saved!`);
    } catch (err: any) {
      setCourierFeedback(err.message || 'Failed to connect courier');
    } finally {
      setIsSavingCourier(false);
    }
  };

  // Disconnect Courier
  const handleDisconnectCourier = async () => {
    setIsSavingCourier(true);
    try {
      await api.post('/api/integrations/disconnect', { type: courierProvider });
      setCourierModalOpen(false);
      await loadData();
      notify(`${courierProvider.toUpperCase()} Courier disconnected.`);
    } catch (err: any) {
      setCourierFeedback(err.message || 'Failed to disconnect courier');
    } finally {
      setIsSavingCourier(false);
    }
  };

  // Disconnect Store (Facebook Shop)
  const handleDisconnectStore = async () => {
    setIsSavingStore(true);
    try {
      await api.post('/api/integrations/disconnect', { type: 'facebook_shop' });
      setStoreModalOpen(false);
      await loadData();
      notify('Store disconnected.');
    } catch (err: any) {
      setStoreFeedback(err.message || 'Failed to disconnect store');
    } finally {
      setIsSavingStore(false);
    }
  };

  // Save Store Credentials
  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingStore(true);
    setStoreFeedback(null);
    try {
      await api.post('/api/integrations/store', {
        platform: storePlatform,
        store_url: storeUrl.trim(),
        api_key: storeApiKey.trim(),
        api_secret: storeSecret.trim(),
      });
      setStoreModalOpen(false);
      await loadData();
      notify('Store connected successfully!');
    } catch (err: any) {
      setStoreFeedback(err.message || 'Failed to connect store');
    } finally {
      setIsSavingStore(false);
    }
  };

  // Start Shopify OAuth 2.0 Flow
  const handleStartShopifyOAuth = async () => {
    const rawShop = (shopifyMyshopifyDomain || shopifyDomain).trim();
    if (!rawShop) {
      setShopifyFeedback('Enter your store .myshopify.com domain (e.g. your-store.myshopify.com) to connect via OAuth.');
      return;
    }
    setShopifyOAuthLoading(true);
    setShopifyFeedback(null);
    try {
      const qs = new URLSearchParams({ shop: rawShop });
      if (shopifyDomain.trim()) qs.set('store_url', shopifyDomain.trim());
      const res = await api.get<{ authorize_url: string }>(`/api/integrations/shopify/oauth/start?${qs.toString()}`);
      if (res.authorize_url && typeof window !== 'undefined') {
        window.location.href = res.authorize_url;
      }
    } catch (err: any) {
      setShopifyFeedback(err.message || 'Could not start Shopify OAuth flow');
    } finally {
      setShopifyOAuthLoading(false);
    }
  };

  // Save Shopify Settings / Legacy Custom App Token
  const handleSaveShopify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopifyMyshopifyDomain.trim() && !shopifyDomain.trim()) {
      setShopifyFeedback('MyShopify domain or custom Store URL is required.');
      return;
    }
    setIsSavingShopify(true);
    setShopifyFeedback(null);
    try {
      await api.post('/api/integrations/shopify', {
        myshopify_domain: shopifyMyshopifyDomain.trim() || undefined,
        store_url: shopifyDomain.trim() || shopifyMyshopifyDomain.trim(),
        access_token: shopifyAccessToken.trim() || undefined,
        webhook_secret: shopifyWebhookSecret.trim() || undefined,
      });
      setShopifyModalOpen(false);
      await loadData();
      notify('Shopify store settings saved.');
    } catch (err: any) {
      setShopifyFeedback(err.message || 'Failed to save Shopify configuration');
    } finally {
      setIsSavingShopify(false);
    }
  };

  const handleDisconnectShopify = async () => {
    setIsSavingShopify(true);
    try {
      await api.post('/api/integrations/disconnect', { type: 'shopify' });
      setShopifyModalOpen(false);
      await loadData();
      notify('Shopify disconnected.');
    } catch (err: any) {
      setShopifyFeedback(err.message || 'Failed to disconnect');
    } finally {
      setIsSavingShopify(false);
    }
  };

  // Save Custom Website Credentials
  const handleSaveCustomWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customUrl.trim()) {
      setCustomFeedback('Website URL is required');
      return;
    }
    setIsSavingCustom(true);
    setCustomFeedback(null);
    try {
      await api.post('/api/integrations/custom-website', {
        store_url: customUrl.trim(),
        platform: customPlatform,
        api_key: customApiKey.trim(),
        api_secret: customSecret.trim(),
        webhook_secret: customWebhookSecret.trim(),
      });
      setCustomModalOpen(false);
      await loadData();
      notify('Custom Website connected successfully!');
    } catch (err: any) {
      setCustomFeedback(err.message || 'Failed to connect Custom Website');
    } finally {
      setIsSavingCustom(false);
    }
  };

  const handleDisconnectCustomWebsite = async () => {
    setIsSavingCustom(true);
    try {
      await api.post('/api/integrations/disconnect', { type: 'custom_website' });
      setCustomModalOpen(false);
      await loadData();
      notify('Custom Website disconnected.');
    } catch (err: any) {
      setCustomFeedback(err.message || 'Failed to disconnect');
    } finally {
      setIsSavingCustom(false);
    }
  };

  // Save WooCommerce Credentials
  const handleSaveWooCommerce = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wooUrl.trim()) {
      setWooFeedback('Store URL is required');
      return;
    }
    setIsSavingWoo(true);
    setWooFeedback(null);
    try {
      await api.post('/api/integrations/woocommerce', {
        store_url: wooUrl.trim(),
        consumer_key: wooConsumerKey.trim(),
        consumer_secret: wooConsumerSecret.trim(),
      });
      setWooModalOpen(false);
      await loadData();
      notify('WooCommerce store connected successfully!');
    } catch (err: any) {
      setWooFeedback(err.message || 'Failed to connect WooCommerce');
    } finally {
      setIsSavingWoo(false);
    }
  };

  const handleDisconnectWooCommerce = async () => {
    setIsSavingWoo(true);
    try {
      await api.post('/api/integrations/disconnect', { type: 'woocommerce' });
      setWooModalOpen(false);
      await loadData();
      notify('WooCommerce disconnected.');
    } catch (err: any) {
      setWooFeedback(err.message || 'Failed to disconnect');
    } finally {
      setIsSavingWoo(false);
    }
  };

  const prefillFromSettings = async () => {
    try {
      const cfg = await api.get<any>('/api/integrations');
      if (cfg?.shopify) {
        if (cfg.shopify.myshopify_domain) setShopifyMyshopifyDomain(cfg.shopify.myshopify_domain);
        if (cfg.shopify.store_url) setShopifyDomain(cfg.shopify.store_url);
      }
      if (cfg?.custom_website) {
        if (cfg.custom_website.store_url) setCustomUrl(cfg.custom_website.store_url);
        if (cfg.custom_website.platform) setCustomPlatform(cfg.custom_website.platform);
      }
      if (cfg?.woocommerce?.store_url) setWooUrl(cfg.woocommerce.store_url);
      if (cfg?.daraz?.seller_id) setDarazSellerId(cfg.daraz.seller_id);
      if (cfg?.meta_ads) {
        if (cfg.meta_ads.ad_account_id) setMetaAccountId(cfg.meta_ads.ad_account_id);
        if (cfg.meta_ads.currency) setMetaCurrency(cfg.meta_ads.currency);
      }
      if (cfg?.store_website) {
        if (cfg.store_website.store_url) setStoreUrl(cfg.store_website.store_url);
        if (cfg.store_website.platform) setStorePlatform(cfg.store_website.platform);
      }
      if (cfg?.couriers) {
        const c = cfg.couriers[courierProvider];
        if (c) {
          setCourierUsername(c.username || '');
          setCourierBaseUrl(c.base_url || '');
          setCourierHasApiKey(Boolean(c.has_api_key));
          setCourierHasSecret(Boolean(c.has_secret));
          setCourierHasPassword(Boolean(c.has_password));
        }
      }
    } catch {}
  };

  const openCourierSettings = async (provider: 'pathao' | 'steadfast' | 'redx') => {
    setCourierProvider(provider);
    setCourierFeedback(null);
    setCourierApiKey('');
    setCourierSecret('');
    setCourierPassword('');
    setCourierUsername('');
    setCourierBaseUrl('');
    setCourierHasApiKey(false);
    setCourierHasSecret(false);
    setCourierHasPassword(false);
    setCourierModalOpen(true);
    try {
      const cfg = await api.get<any>('/api/integrations');
      const c = cfg?.couriers?.[provider];
      if (c) {
        setCourierUsername(c.username || '');
        setCourierBaseUrl(c.base_url || '');
        setCourierHasApiKey(Boolean(c.has_api_key));
        setCourierHasSecret(Boolean(c.has_secret));
        setCourierHasPassword(Boolean(c.has_password));
      }
    } catch {}
  };

  const [universalCatalog, setUniversalCatalog] = useState<UniversalConnectorSpec[]>([]);
  const [activeUniversal, setActiveUniversal] = useState<UniversalConnectorSpec | null>(null);
  const [universalModalOpen, setUniversalModalOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'store_orders' | 'payments' | 'courier' | 'advertising' | 'accounting'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'connected'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadCatalog = async () => {
    try {
      const res = await apiIntegrations.getUniversalCatalog();
      setUniversalCatalog(res.connectors || []);
      return res.connectors || [];
    } catch {
      return [];
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const openUniversalConfig = async (providerKey: string) => {
    let catalog = universalCatalog;
    if (!catalog.length) {
      catalog = await loadCatalog();
    } else {
      loadCatalog().then((fresh) => {
        if (fresh.length) {
          const updated = fresh.find((item) => item.key === providerKey);
          if (updated) setActiveUniversal(updated);
        }
      });
    }
    const spec = catalog.find((item) => item.key === providerKey);
    if (spec) {
      setActiveUniversal(spec);
      setUniversalModalOpen(true);
    } else {
      notify(`Configuration for ${providerKey} could not be loaded.`);
    }
  };

  // Generic Card Action Router
  const handleCardAction = async (card: IntegrationSourceCard, act: { label: string; action: string }) => {
    const action = act.action;
    const key = card.key;

    if (action === 'open_log') {
      if (onOpenSyncLog) {
        onOpenSyncLog();
      } else {
        notify('Open Settings → Audit log to view sync history.');
      }
      return;
    }

    // Sync now
    if (action === 'sync') {
      try {
        setSyncingCardKey(key);
        if (card.is_universal) {
          const uRes = await apiIntegrations.syncUniversal(key);
          const msg = uRes?.message || `${card.name} synced successfully.`;
          setSyncAllFeedback(msg);
          notify(msg);
          await Promise.all([loadData(), loadCatalog()]);
          return;
        }
        if (key === 'meta_ads') {
          const mRes = await api.post<{ message?: string }>('/api/integrations/meta-ads/sync', {});
          notify(mRes?.message || 'Meta Ads spend synced successfully.');
        } else if (key === 'pathao' || key === 'steadfast' || key === 'redx') {
          const cRes = await api.post<{ message?: string; needs_credentials?: boolean }>('/api/integrations/courier/sync', { provider: key });
          const msg = cRes?.message || `${key.toUpperCase()} parcel statuses synced successfully.`;
          setSyncAllFeedback(msg);
          notify(msg);
          if (cRes?.needs_credentials && key === 'pathao') {
            openCourierSettings('pathao');
          }
        } else if (key === 'shopify') {
          const syncRes = await api.post<{ message?: string; notice?: string; data_quality?: string }>('/api/integrations/shopify/sync', {});
          notify(syncRes.notice ? `${syncRes.message || 'Shopify synced.'} (${syncRes.notice})` : (syncRes.message || 'Shopify products & orders synced successfully.'));
        } else if (key === 'custom_website') {
          const cwRes = await api.post<{ message?: string }>('/api/integrations/custom-website/sync', {});
          notify(cwRes?.message || 'Custom Website orders and catalog synced successfully.');
        } else if (key === 'woocommerce') {
          const wcRes = await api.post<{ message?: string }>('/api/integrations/woocommerce/sync', {});
          notify(wcRes?.message || 'WooCommerce orders and catalog synced successfully.');
        } else if (key === 'facebook_shop') {
          const fbRes = await api.post<{ message?: string }>('/api/integrations/store/pull-inventory', {});
          notify(fbRes?.message || 'Store orders and products synced successfully.');
        } else if (key === 'daraz') {
          const dzRes = await api.post<{ message?: string }>('/api/integrations/daraz/sync', {});
          notify(dzRes?.message || 'Daraz Open Platform catalog synced successfully.');
        }
        await loadData();
      } catch (err: any) {
        notify(err.message || 'Sync failed');
      } finally {
        setSyncingCardKey(null);
      }
      return;
    }

    // Shopify Actions
    if (key === 'shopify' || action === 'connect_shopify') {
      setShopifyFeedback(null);
      if (card.myshopify_domain) setShopifyMyshopifyDomain(card.myshopify_domain);
      if (card.store_url) setShopifyDomain(card.store_url);
      setShopifyModalOpen(true);
      prefillFromSettings();
      return;
    }

    // Custom Website Actions
    if (key === 'custom_website' || action === 'connect_custom_website' || action === 'api_docs') {
      setCustomFeedback(null);
      setCustomTab(action === 'api_docs' ? 'docs' : 'config');
      setCustomModalOpen(true);
      prefillFromSettings();
      return;
    }

    // WooCommerce Actions
    if (key === 'woocommerce' || action === 'connect_woocommerce') {
      setWooFeedback(null);
      setWooModalOpen(true);
      prefillFromSettings();
      return;
    }

    // Meta Ads Actions
    if (key === 'meta_ads' || action === 'connect_meta' || action === 'map_campaigns') {
      setMetaFeedback(null);
      setMetaModalOpen(true);
      prefillFromSettings();
      return;
    }

    // Courier Actions
    if (key === 'pathao' || action === 'connect_pathao') {
      openCourierSettings('pathao');
      return;
    }
    if (key === 'steadfast' || action === 'connect_steadfast') {
      if (action === 'upload') {
        if (onNavigateToSettlements) {
          onNavigateToSettlements();
        } else {
          notify('Navigate to Courier Settlements tab to upload statements.');
        }
        return;
      }
      if (action === 'request_key') {
        notify('Contact Steadfast Support at portal.steadfast.com.bd to request an API key.');
        return;
      }
      openCourierSettings('steadfast');
      return;
    }
    if (key === 'redx' || action === 'connect_redx' || action === 'paste_token') {
      setTokenFeedback(null);
      setTokenModalOpen(true);
      return;
    }

    // Store Actions
    if (key === 'facebook_shop' || action === 'connect_store') {
      setStoreFeedback(null);
      setStoreModalOpen(true);
      prefillFromSettings();
      return;
    }

    // bKash / Nagad Actions
    if (key === 'bkash_nagad' || action === 'connect_bkash' || action === 'connect_nagad') {
      setMfsProvider(action.includes('nagad') ? 'Nagad' : 'bKash');
      setMfsModalOpen(true);
      return;
    }

    // Daraz Actions (PDF Requirement 15)
    if (key === 'daraz' || action === 'configure_daraz' || action === 'sync_daraz' || action === 'connect_daraz') {
      if (action === 'sync_daraz') {
        try {
          setSyncingCardKey('daraz');
          await api.post('/api/integrations/daraz/sync', {});
          await loadData();
          notify('Daraz Open Platform orders and catalog synced successfully.');
        } catch (err: any) {
          notify(err.message || 'Daraz sync failed');
        } finally {
          setSyncingCardKey(null);
        }
        return;
      }
      setDarazFeedback(null);
      setDarazModalOpen(true);
      prefillFromSettings();
      return;
    }

    if (card.is_universal || action === 'configure_universal') {
      await openUniversalConfig(key);
      return;
    }

    notify(`${act.label} clicked`);
  };

  const allCards = useMemo(() => data?.cards || [], [data?.cards]);
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: allCards.length,
      store_orders: 0,
      payments: 0,
      courier: 0,
      advertising: 0,
      accounting: 0,
    };
    for (const c of allCards) {
      if (counts[c.category] !== undefined) counts[c.category] += 1;
    }
    return counts;
  }, [allCards]);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCards.filter((card) => {
      if (categoryFilter !== 'all' && card.category !== categoryFilter) return false;
      if (statusFilter === 'connected' && card.status !== 'connected' && card.status !== 'sheet_upload') return false;
      if (q) {
        const hay = `${card.name} ${card.key} ${card.category_label || card.category} ${card.region || ''} ${card.tagline || ''} ${card.brings_in || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allCards, categoryFilter, statusFilter, searchQuery]);

  const healthyCount = data?.healthy_count ?? 0;
  const totalCount = data?.total_count ?? allCards.length;
  const fullSyncTime = data?.full_sync_last_completed || 'Recently';

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
        Loading integrations…
      </div>
    );
  }

  const categoryTabs: Array<{ id: typeof categoryFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'store_orders', label: 'Storefronts' },
    { id: 'payments', label: 'Payments' },
    { id: 'courier', label: 'Shipping & 3PL' },
    { id: 'advertising', label: 'Ads' },
    { id: 'accounting', label: 'Accounting & Ops' },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 gap-4 border-b border-border/80">
        <div className="flex flex-col min-w-0">
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Integrations</h1>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {healthyCount} of {totalCount} universal sources connected · last sync {fullSyncTime}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {syncAllFeedback && (
            <span
              aria-live="polite"
              className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/30 inline-flex items-center gap-1.5"
            >
              <CheckIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[260px]">{syncAllFeedback}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenSyncLog?.() || notify('Open Settings → Audit log to view sync history.')}
            className="border border-border bg-card hover:bg-muted text-foreground px-3.5 py-2 rounded-xl text-xs font-semibold shadow-sm transition-colors fy-focus"
          >
            Quick setup & log
          </button>
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={isSyncingAll}
            className="bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground px-4 py-2 rounded-xl text-xs font-semibold shadow-sm transition-colors fy-focus"
          >
            {isSyncingAll ? 'Syncing…' : 'Sync all now'}
          </button>
        </div>
      </div>

      {loadError && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 flex items-center justify-between gap-3">
          <span className="text-xs text-rose-700 dark:text-rose-300 font-medium">{loadError}</span>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1.5 bg-card border border-border rounded-xl text-xs font-semibold text-foreground hover:bg-muted fy-focus"
          >
            Retry
          </button>
        </div>
      )}

      {/* Critical Degraded/Expired Token Alert Banner */}
      {data?.alert && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-bold text-rose-700 dark:text-rose-300">{data.alert.title}</span>
            <span className="text-xs text-rose-600/90 dark:text-rose-200/80 mt-0.5 max-w-2xl leading-relaxed">
              {data.alert.description}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const titleLower = (data.alert?.title || '').toLowerCase();
              const labelLower = (data.alert?.action_label || '').toLowerCase();
              if (titleLower.includes('meta') || labelLower.includes('meta')) {
                setMetaFeedback(null);
                setMetaModalOpen(true);
                prefillFromSettings();
              } else if (titleLower.includes('pathao')) {
                openCourierSettings('pathao');
              } else if (titleLower.includes('steadfast')) {
                openCourierSettings('steadfast');
              } else if (titleLower.includes('shopify')) {
                setShopifyFeedback(null);
                setShopifyModalOpen(true);
                prefillFromSettings();
              } else if (titleLower.includes('daraz')) {
                setDarazFeedback(null);
                setDarazModalOpen(true);
                prefillFromSettings();
              } else {
                setTokenFeedback(null);
                setTokenModalOpen(true);
              }
            }}
            className="bg-card hover:bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/40 font-semibold px-4 py-2 rounded-xl text-xs shadow-sm shrink-0 self-start sm:self-auto transition-colors fy-focus"
          >
            {data.alert.action_label}
          </button>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="rounded-[20px] border border-border/80 bg-card p-3 shadow-[var(--fy-shadow)] flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Integration categories"
          className="flex items-center gap-1.5 overflow-x-auto sm:overflow-visible sm:flex-wrap pb-1 sm:pb-0 min-w-0"
        >
          {categoryTabs.map((tab) => {
            const active = categoryFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors fy-focus inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-[11px] tabular-nums ${active ? 'opacity-85' : 'opacity-65'}`}>
                  {categoryCounts[tab.id] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={statusFilter === 'connected'}
            onClick={() => setStatusFilter((prev) => (prev === 'connected' ? 'all' : 'connected'))}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors fy-focus whitespace-nowrap ${
              statusFilter === 'connected'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-background border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            Connected ({healthyCount})
          </button>

          <div className="relative flex-1 sm:w-64 min-w-0">
            <input
              type="search"
              aria-label="Search integrations"
              name="integrations-search"
              autoComplete="off"
              spellCheck={false}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Stripe, Amazon, DHL…"
              className="w-full px-3.5 py-1.5 rounded-xl border border-input bg-background text-xs text-foreground placeholder:text-muted-foreground fy-focus"
            />
          </div>
        </div>
      </div>

      {/* Connector Cards Grid */}
      {filteredCards.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-border bg-card/60 p-10 flex flex-col items-center justify-center text-center gap-3">
          <p className="text-sm font-semibold text-foreground">No matching integrations found</p>
          <p className="text-xs text-muted-foreground max-w-md">
            Try clearing your category filter or searching by connector name such as Stripe, Amazon, DHL, or QuickBooks.
          </p>
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setStatusFilter('all');
              setSearchQuery('');
            }}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold fy-focus"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredCards.map((card) => {
            const isRedxFailed = card.key === 'redx' && card.status === 'failed';
            const isSyncingThis = syncingCardKey === card.key;
            const customBadgeStyle = card.accent && !isRedxFailed ? { backgroundColor: card.accent } : undefined;
            const nativeBadgeBg = isRedxFailed
              ? 'bg-red-900 text-white'
              : card.key === 'pathao'
              ? 'bg-[#025033] text-white'
              : card.key === 'facebook_shop'
              ? 'bg-blue-600 text-white'
              : card.key === 'shopify'
              ? 'bg-[#008060] text-white'
              : card.key === 'custom_website'
              ? 'bg-[#4F46E5] text-white'
              : card.key === 'woocommerce'
              ? 'bg-[#7F54B3] text-white'
              : card.key === 'daraz'
              ? 'bg-[#FF6B00] text-white'
              : card.key === 'meta_ads'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-800 text-white';

            return (
              <div
                key={card.key}
                className={`rounded-[20px] p-5 flex flex-col justify-between gap-4 border transition-colors shadow-[var(--fy-shadow)] ${
                  isRedxFailed || card.status === 'failed'
                    ? 'bg-rose-500/5 border-rose-500/40'
                    : 'bg-card border-border/80'
                }`}
              >
                {/* Card Top: Badge & Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      style={customBadgeStyle}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 text-white ${
                        customBadgeStyle ? '' : nativeBadgeBg
                      }`}
                    >
                      {card.badge}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-bold text-foreground leading-tight truncate">{card.name}</span>
                      <span className="text-xs text-muted-foreground font-medium leading-tight truncate">
                        {card.category_label || card.category?.replace('_', ' ')}
                        {card.region ? ` · ${card.region}` : ''}
                      </span>
                    </div>
                  </div>

                  {renderConnectorStatusPill(card.status, card.status_label)}
                </div>

                {/* Card Body: Key-Value Metric Rows */}
                <div className="flex flex-col gap-1.5 text-xs">
                  {card.last_sync !== undefined && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Last sync</span>
                      <span className="font-semibold text-foreground tabular-nums truncate">
                        {card.last_sync || 'Never'}
                      </span>
                    </div>
                  )}
                  {card.failures_label && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">{card.failures_label.split(':')[0]}</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          isRedxFailed || card.status === 'failed'
                            ? 'text-rose-600 dark:text-rose-400 font-bold'
                            : 'text-foreground'
                        }`}
                      >
                        {card.failures_label.split(':')[1] || card.failures_count}
                      </span>
                    </div>
                  )}
                  {card.brings_in && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Scope</span>
                      <span className="font-medium text-foreground truncate text-right max-w-[200px]" title={card.brings_in}>
                        {card.brings_in}
                      </span>
                    </div>
                  )}
                  {card.key === 'shopify' && card.data_quality === 'public_no_stock' && (
                    <div className="mt-1 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      Public storefront fallback — published products only, no inventory stock numbers. Connect via OAuth for live stock.
                    </div>
                  )}
                  {card.orders_pulled_month !== undefined && card.orders_pulled_month !== null && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Orders this month</span>
                      <span className="font-semibold text-foreground tabular-nums">{card.orders_pulled_month}</span>
                    </div>
                  )}
                  {card.page_name && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Account</span>
                      <span className="font-semibold text-foreground truncate max-w-[180px]">{card.page_name}</span>
                    </div>
                  )}
                  {card.spend_usd !== undefined && card.spend_usd !== null && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Spend this month</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        ${card.spend_usd.toFixed(2)} · {sym}{card.spend_taka?.toLocaleString() ?? 0}
                      </span>
                    </div>
                  )}
                  {card.rate_used && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Rate used</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {card.rate_used}{card.rate_date ? ` on ${card.rate_date}` : ''}
                      </span>
                    </div>
                  )}
                  {card.secondary_label && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">{card.secondary_label.split(':')[0]}</span>
                      <span className="font-semibold text-foreground truncate">
                        {card.secondary_label.split(':')[1]}
                      </span>
                    </div>
                  )}
                  {card.supports_webhooks && card.status === 'connected' && (
                    <div className="flex justify-between gap-2 py-1 border-b border-border/50">
                      <span className="text-muted-foreground shrink-0">Webhook</span>
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 truncate">
                        {card.webhook_path || 'Ready'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Internal Callout Box for Error State */}
                {card.error_reason && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs flex flex-col gap-1">
                    <span className="font-bold text-rose-700 dark:text-rose-300">Reason: {card.error_reason}</span>
                    {card.fix_hint && (
                      <span className="text-[11px] text-rose-600/90 dark:text-rose-200/80 leading-relaxed">
                        {card.fix_hint}
                      </span>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex items-center gap-2 pt-2 border-t border-border/60">
                  {card.actions.map((act) => {
                    if (act.variant === 'danger') {
                      return (
                        <button
                          key={act.action}
                          type="button"
                          onClick={() => handleCardAction(card, act)}
                          className="flex-1 bg-rose-700 hover:bg-rose-800 text-white py-2 px-3 rounded-xl text-xs font-semibold shadow-sm transition-colors fy-focus"
                        >
                          {act.label}
                        </button>
                      );
                    }
                    if (act.primary) {
                      return (
                        <button
                          key={act.action}
                          type="button"
                          disabled={isSyncingThis}
                          onClick={() => handleCardAction(card, act)}
                          className="flex-1 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground py-2 px-3 rounded-xl text-xs font-semibold shadow-sm transition-colors fy-focus"
                        >
                          {isSyncingThis ? 'Syncing…' : act.label}
                        </button>
                      );
                    }
                    return (
                      <button
                        key={act.action}
                        type="button"
                        disabled={isSyncingThis}
                        onClick={() => handleCardAction(card, act)}
                        className="flex-1 border border-border bg-background hover:bg-muted text-foreground py-2 px-3 rounded-xl text-xs font-semibold shadow-sm transition-colors fy-focus"
                      >
                        {isSyncingThis ? 'Working…' : act.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom Specification Table: What each source is allowed to write */}
      <div className="bg-card border border-border/80 rounded-[20px] p-5 shadow-[var(--fy-shadow)] flex flex-col gap-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2.5 border-b border-border/60 gap-1">
          <div className="flex flex-col">
            <span className="text-sm font-bold text-foreground">What each source is allowed to write</span>
            <span className="text-xs text-muted-foreground">
              Every connector writes only to its scoped fields. Unmatched records route to Needs attention for review.
            </span>
          </div>
          <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">Synced {fullSyncTime}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {(data?.write_permissions || []).map((perm) => (
            <div key={perm.source} className="p-3 rounded-xl bg-muted/40 border border-border/60 flex flex-col gap-1">
              <span className="text-xs font-bold text-foreground">{perm.source}</span>
              <span className="text-[11px] text-muted-foreground leading-relaxed font-normal">
                {perm.writes}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Unified Universal Connector Modal */}
      <UniversalConnectorModal
        connector={activeUniversal}
        isOpen={universalModalOpen}
        onClose={() => {
          setUniversalModalOpen(false);
          setActiveUniversal(null);
        }}
        onUpdated={async (msg) => {
          notify(msg);
          await Promise.all([loadData(), loadCatalog()]);
        }}
      />

      {/* 1. Modal: Meta Ads Connect & Settings */}
      {metaModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <h3 className="text-base font-bold text-slate-900">Connect Meta Ads</h3>
                <p className="text-xs text-slate-500">Link your Facebook / Instagram advertising account</p>
              </div>
              <button onClick={() => setMetaModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {metaFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {metaFeedback}
              </div>
            )}

            <form onSubmit={handleSaveMetaAds} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Meta Ad Account ID</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. act_123456789012345"
                  value={metaAccountId}
                  onChange={(e) => setMetaAccountId(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
                <span className="text-[11px] text-slate-400">Found in Meta Ads Manager top-left corner under your account name.</span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">System User Access Token</label>
                <textarea
                  rows={3}
                  required
                  placeholder="EAAB..."
                  value={metaAccessToken}
                  onChange={(e) => setMetaAccessToken(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
                <span className="text-[11px] text-slate-400">Requires `ads_read` and `read_insights` permissions from Meta Business Manager.</span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Billing Currency</label>
                <select
                  value={metaCurrency}
                  onChange={(e) => setMetaCurrency(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.code} ({c.symbol.trim()})</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDisconnectMetaAds}
                  disabled={isSavingMeta}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMetaModalOpen(false)}
                    className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingMeta}
                    className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                  >
                    {isSavingMeta ? 'Connecting...' : 'Save and verify'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Modal: Courier Connect (Pathao / Steadfast) */}
      {courierModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <h3 className="text-base font-bold text-slate-900">Connect {courierProvider.toUpperCase()} Courier</h3>
                <p className="text-xs text-slate-500">Live parcel tracking, COD reconciliation & charges</p>
              </div>
              <button onClick={() => setCourierModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {courierFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {courierFeedback}
              </div>
            )}

            <form onSubmit={handleSaveCourier} className="flex flex-col gap-3.5">
              {courierProvider === 'pathao' && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  Pathao Merchant API (Aladdin v1) requires Client ID, Client Secret, and your Pathao Merchant Email &amp; Password to track consignment IDs. Leave saved fields blank to keep existing credentials.
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">
                  {courierProvider === 'pathao' ? 'Client ID (API Key)' : 'API Key'}
                </label>
                <input
                  type="text"
                  required={!courierHasApiKey}
                  placeholder={courierHasApiKey ? 'Saved (leave blank to keep existing)' : (courierProvider === 'pathao' ? 'Enter Pathao Client ID' : 'Enter courier API key')}
                  value={courierApiKey}
                  onChange={(e) => setCourierApiKey(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">
                  {courierProvider === 'pathao' ? 'Client Secret' : 'Secret / Token (Optional)'}
                </label>
                <input
                  type="password"
                  placeholder={courierHasSecret ? 'Saved (leave blank to keep existing)' : (courierProvider === 'pathao' ? 'Enter Pathao Client Secret' : 'Enter API secret')}
                  value={courierSecret}
                  onChange={(e) => setCourierSecret(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
              </div>

              {courierProvider === 'pathao' && (
                <>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-slate-700">Pathao Merchant Email (Username)</label>
                    <input
                      type="email"
                      placeholder="merchant@example.com"
                      value={courierUsername}
                      onChange={(e) => setCourierUsername(e.target.value)}
                      className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-slate-700">Pathao Account Password</label>
                    <input
                      type="password"
                      placeholder={courierHasPassword ? 'Saved (leave blank to keep existing)' : 'Enter Pathao merchant password'}
                      value={courierPassword}
                      onChange={(e) => setCourierPassword(e.target.value)}
                      className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDisconnectCourier}
                  disabled={isSavingCourier}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCourierModalOpen(false)}
                    className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCourier}
                    className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                  >
                    {isSavingCourier ? 'Saving...' : 'Save and connect'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Modal: Store Orders Connect */}
      {storeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <h3 className="text-base font-bold text-slate-900">Connect Store Orders</h3>
                <p className="text-xs text-slate-500">Auto-pull orders, line items & customer details</p>
              </div>
              <button onClick={() => setStoreModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {storeFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {storeFeedback}
              </div>
            )}

            <form onSubmit={handleSaveStore} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Platform</label>
                <select
                  value={storePlatform}
                  onChange={(e) => setStorePlatform(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                >
                  <option value="wordpress">WooCommerce / WordPress</option>
                  <option value="shopify">Shopify</option>
                  <option value="custom">Custom Store / Facebook Shop</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Store Website URL</label>
                <input
                  type="url"
                  placeholder="https://yourstore.com"
                  value={storeUrl}
                  onChange={(e) => setStoreUrl(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Consumer Key / API Key</label>
                <input
                  type="text"
                  placeholder="ck_..."
                  value={storeApiKey}
                  onChange={(e) => setStoreApiKey(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Consumer Secret / App Secret</label>
                <input
                  type="password"
                  placeholder="cs_... or secret token"
                  value={storeSecret}
                  onChange={(e) => setStoreSecret(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDisconnectStore}
                  disabled={isSavingStore}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStoreModalOpen(false)}
                    className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingStore}
                    className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                  >
                    {isSavingStore ? 'Saving...' : 'Save and connect'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Modal: Paste New RedX API Token */}
      {tokenModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Connect RedX API Token</h3>
              <button onClick={() => setTokenModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Open your RedX merchant panel under Settings → API, generate a new token, and paste it below. This will resume tracking for parcels currently in transit.
            </p>

            {tokenFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {tokenFeedback}
              </div>
            )}

            <form onSubmit={handleFixRedxToken} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">API Token</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6..."
                  value={newTokenValue}
                  onChange={(e) => setNewTokenValue(e.target.value)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#062E1F] font-mono"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDisconnectRedx}
                  disabled={isSavingToken}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTokenModalOpen(false)}
                    className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingToken}
                    className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                  >
                    {isSavingToken ? 'Verifying token...' : 'Save and verify'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Modal: MFS (bKash & Nagad) Information */}
      {mfsModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <h3 className="text-base font-bold text-slate-900">{mfsProvider} Merchant API</h3>
                <p className="text-xs text-slate-500">Automated mobile financial service reconciliation</p>
              </div>
              <button onClick={() => setMfsModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed flex flex-col gap-2">
              <span className="font-bold text-slate-900">{mfsProvider} Direct Gateway Status: Not Connected</span>
              <p>
                To enable automated real-time statement pulls for {mfsProvider}, contact your corporate account manager to request API credentials (App Key, App Secret, and Merchant Username).
              </p>
              <p className="text-slate-500">
                In the meantime, your {mfsProvider} cash movements and supplier disbursements are recorded manually through your Double-Entry Cash Accounts.
              </p>
            </div>

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                onClick={() => setMfsModalOpen(false)}
                className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Modal: Daraz Open Platform (PDF Requirement 15) */}
      {darazModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-[#FF6B00] text-white font-bold text-xs flex items-center justify-center">
                    DZ
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Daraz Seller Center Integration</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Sync orders, commission deductions, and weekly payout statements</p>
              </div>
              <button onClick={() => setDarazModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {darazFeedback && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                {darazFeedback}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsSavingDaraz(true);
                setDarazFeedback(null);
                try {
                  await api.post('/api/integrations/daraz', {
                    seller_id: darazSellerId.trim(),
                    api_key: darazApiKey.trim(),
                    api_secret: darazApiSecret.trim(),
                  });
                  setDarazModalOpen(false);
                  await loadData();
                  notify('Daraz Open Platform connected successfully!');
                } catch (err: any) {
                  setDarazFeedback(err.message || 'Failed to connect Daraz');
                } finally {
                  setIsSavingDaraz(false);
                }
              }}
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Daraz Seller ID / Shortcode</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. BD123456"
                  value={darazSellerId}
                  onChange={(e) => setDarazSellerId(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#FF6B00]"
                />
                <span className="text-[11px] text-slate-400">Found in Daraz Seller Center profile settings.</span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Open Platform App Key</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 500123"
                  value={darazApiKey}
                  onChange={(e) => setDarazApiKey(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#FF6B00] font-mono"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">App Secret Key</label>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••••••••••••••••••••••"
                  value={darazApiSecret}
                  onChange={(e) => setDarazApiSecret(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#FF6B00] font-mono"
                />
              </div>

              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 leading-relaxed">
                Daraz payouts arrive weekly on Mondays. Commission, payment fees, and Daraz Express shipping deductions will automatically flow into your double-entry P&amp;L ledger.
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={async () => {
                    setIsSavingDaraz(true);
                    try {
                      await api.post('/api/integrations/disconnect', { type: 'daraz' });
                      setDarazModalOpen(false);
                      await loadData();
                      notify('Daraz disconnected.');
                    } catch (err: any) {
                      setDarazFeedback(err.message || 'Failed to disconnect Daraz');
                    } finally {
                      setIsSavingDaraz(false);
                    }
                  }}
                  disabled={isSavingDaraz}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDarazModalOpen(false)}
                    className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingDaraz}
                    className="px-4 py-2 bg-[#FF6B00] hover:bg-[#E55A00] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                  >
                    {isSavingDaraz ? 'Saving...' : 'Save Daraz Credentials'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. Modal: Shopify Integration */}
      {shopifyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-[#008060] text-white font-bold text-xs flex items-center justify-center">
                    SP
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Connect Shopify Store</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Live order pulling, inventory syncing & customer fulfillment</p>
              </div>
              <button onClick={() => setShopifyModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {shopifyFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {shopifyFeedback}
              </div>
            )}

            <form onSubmit={handleSaveShopify} className="flex flex-col gap-3.5 max-h-[78vh] overflow-y-auto pr-1">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">MyShopify Domain (*.myshopify.com)</label>
                <input
                  type="text"
                  placeholder="e.g. your-store.myshopify.com"
                  value={shopifyMyshopifyDomain}
                  onChange={(e) => setShopifyMyshopifyDomain(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#008060] font-mono"
                />
                <span className="text-[11px] text-slate-400">
                  Required for Shopify OAuth and Admin GraphQL (2026-01) full catalog, variant &amp; stock sync.
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Primary Storefront URL (Optional Custom Domain)</label>
                <input
                  type="text"
                  placeholder="e.g. https://mystore.com.bd"
                  value={shopifyDomain}
                  onChange={(e) => setShopifyDomain(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#008060]"
                />
                <span className="text-[11px] text-slate-400">
                  Used for public storefront fallback if OAuth is not connected (public data only, no stock).
                </span>
              </div>

              {/* Primary OAuth Button */}
              <button
                type="button"
                onClick={handleStartShopifyOAuth}
                disabled={shopifyOAuthLoading}
                className="w-full py-2.5 bg-[#008060] hover:bg-[#006e52] text-white rounded-xl text-xs font-bold shadow-sm disabled:opacity-50 transition"
              >
                {shopifyOAuthLoading ? 'Redirecting to Shopify...' : 'Connect Shopify via OAuth (Recommended)'}
              </button>

              {/* Legacy Custom App Token Toggle */}
              <div className="border border-slate-200 rounded-2xl p-3 bg-slate-50/70 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => setShopifyShowLegacy((v) => !v)}
                  className="flex items-center justify-between text-xs font-semibold text-slate-700"
                >
                  <span>Legacy Custom App Token (pre-Jan 2026 stores)</span>
                  <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                    {shopifyShowLegacy ? (
                      <>
                        <ChevronUpIcon className="w-3.5 h-3.5" />
                        <span>Hide</span>
                      </>
                    ) : (
                      <>
                        <ChevronDownIcon className="w-3.5 h-3.5" />
                        <span>Show</span>
                      </>
                    )}
                  </span>
                </button>
                {shopifyShowLegacy && (
                  <div className="flex flex-col gap-2.5 pt-1 border-t border-slate-200">
                    <span className="text-[11px] text-slate-500 leading-snug">
                      Only for legacy custom apps created before Jan 1, 2026. Dev Dashboard apps use OAuth above and sign webhooks with the app client secret. Tokens are encrypted at rest.
                    </span>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-slate-700">Admin API Access Token</label>
                      <input
                        type="password"
                        placeholder="shpat_••••••••••••••••••••••••"
                        value={shopifyAccessToken}
                        onChange={(e) => setShopifyAccessToken(e.target.value)}
                        className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-1 focus:ring-[#008060] font-mono"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-slate-700">Manual Webhook Secret (Optional)</label>
                      <input
                        type="password"
                        placeholder="shpss_••••••••••••••••••••••••"
                        value={shopifyWebhookSecret}
                        onChange={(e) => setShopifyWebhookSecret(e.target.value)}
                        className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-1 focus:ring-[#008060] font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Webhook Endpoint Callout */}
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl flex flex-col gap-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-950">Shopify Webhook URL</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(
                      `${typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/shopify`,
                      'shopify_webhook'
                    )}
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 bg-emerald-100/80 px-2 py-0.5 rounded-md transition"
                  >
                    {copiedKey === 'shopify_webhook' ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckIcon className="w-3 h-3" />
                        <span>Copied</span>
                      </span>
                    ) : (
                      'Copy URL'
                    )}
                  </button>
                </div>
                <code className="text-[11px] text-emerald-900 font-mono break-all select-all">
                  {typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/shopify
                </code>
                <span className="text-[11px] text-emerald-800 leading-relaxed mt-0.5">
                  Automatically subscribes via OAuth (or configure manually for <strong>orders/create</strong>, <strong>orders/updated</strong>, <strong>products/update</strong>, <strong>products/delete</strong>).
                </span>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDisconnectShopify}
                  disabled={isSavingShopify}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShopifyModalOpen(false)}
                    className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingShopify}
                    className="px-4 py-2 border border-[#008060] text-[#008060] hover:bg-emerald-50 rounded-xl text-xs font-semibold disabled:opacity-50 transition"
                  >
                    {isSavingShopify ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 8. Modal: Custom Website Integration */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-[#4F46E5] text-white font-bold text-xs flex items-center justify-center">
                    CW
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Custom Website Integration</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">REST Webhooks &amp; API for Next.js, Headless, Laravel, or bespoke e-commerce carts</p>
              </div>
              <button onClick={() => setCustomModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {/* Sub-tab navigation */}
            <div className="flex border-b border-slate-100 gap-4">
              <button
                type="button"
                onClick={() => setCustomTab('config')}
                className={`pb-2 text-xs font-semibold border-b-2 transition ${
                  customTab === 'config'
                    ? 'border-[#4F46E5] text-[#4F46E5]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Connection Settings
              </button>
              <button
                type="button"
                onClick={() => setCustomTab('docs')}
                className={`pb-2 text-xs font-semibold border-b-2 transition ${
                  customTab === 'docs'
                    ? 'border-[#4F46E5] text-[#4F46E5]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Developer API &amp; Webhook Guide
              </button>
            </div>

            {customFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {customFeedback}
              </div>
            )}

            {customTab === 'config' ? (
              <form onSubmit={handleSaveCustomWebsite} className="flex flex-col gap-3.5">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-slate-700">Website URL / API Domain</label>
                  <input
                    type="url"
                    required
                    placeholder="https://yourcustomstore.com"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#4F46E5]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-slate-700">Platform / Framework</label>
                  <select
                    value={customPlatform}
                    onChange={(e) => setCustomPlatform(e.target.value)}
                    className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#4F46E5]"
                  >
                    <option value="custom_rest_api">Custom REST API (JSON Endpoints)</option>
                    <option value="nextjs">Next.js / React (Headless Commerce)</option>
                    <option value="laravel">Laravel / PHP Storefront</option>
                    <option value="django">Python / Django / FastAPI Backend</option>
                    <option value="webhook_push">Webhook Push Only (Direct Cart Dispatch)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-slate-700">API Key</label>
                  <input
                    type="text"
                    placeholder="e.g. cst_live_••••••••••••••••"
                    value={customApiKey}
                    onChange={(e) => setCustomApiKey(e.target.value)}
                    className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#4F46E5] font-mono"
                  />
                  <span className="text-[11px] text-slate-400">Used for Bearer authorization on incoming order webhooks or outgoing catalog requests.</span>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-slate-700">API Secret / Token</label>
                  <input
                    type="password"
                    placeholder="e.g. cst_sec_••••••••••••••••"
                    value={customSecret}
                    onChange={(e) => setCustomSecret(e.target.value)}
                    className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#4F46E5] font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-slate-700">Webhook Secret (Optional)</label>
                  <input
                    type="password"
                    placeholder="e.g. whsec_••••••••••••••••"
                    value={customWebhookSecret}
                    onChange={(e) => setCustomWebhookSecret(e.target.value)}
                    className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#4F46E5] font-mono"
                  />
                </div>

                {/* Webhook Endpoint Callout */}
                <div className="p-3.5 bg-indigo-50/70 border border-indigo-200/80 rounded-2xl flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-indigo-950">Inbound Order Webhook URL</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(
                        `${typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/custom-website`,
                        'custom_webhook'
                      )}
                      className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-100/80 px-2 py-0.5 rounded-md transition"
                    >
                      {copiedKey === 'custom_webhook' ? (
                        <span className="inline-flex items-center gap-1">
                          <CheckIcon className="w-3 h-3" />
                          <span>Copied</span>
                        </span>
                      ) : (
                        'Copy URL'
                      )}
                    </button>
                  </div>
                  <code className="text-[11px] text-indigo-900 font-mono break-all select-all">
                    {typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/custom-website
                  </code>
                  <span className="text-[11px] text-indigo-800 leading-relaxed mt-0.5">
                    Your custom website cart can POST order records to this endpoint whenever a checkout completes.
                  </span>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleDisconnectCustomWebsite}
                    disabled={isSavingCustom}
                    className="text-xs text-red-600 hover:text-red-700 font-semibold"
                  >
                    Disconnect
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCustomModalOpen(false)}
                      className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingCustom}
                      className="px-4 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50 transition"
                    >
                      {isSavingCustom ? 'Connecting...' : 'Save & Connect Website'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-3.5 text-xs text-slate-700">
                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-900">HTTP POST Target</span>
                    <span className="text-[11px] font-mono text-slate-600">
                      {typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/custom-website
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(
                      `${typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/custom-website`,
                      'custom_webhook_doc'
                    )}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                  >
                    {copiedKey === 'custom_webhook_doc' ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckIcon className="w-3 h-3" />
                        <span>Copied</span>
                      </span>
                    ) : (
                      'Copy'
                    )}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Sample JSON Payload (Sent by your custom checkout)</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(
                        JSON.stringify({
                          external_id: "ORD-99824",
                          customer_name: "Tanvir Rahman",
                          customer_phone: "01712345678",
                          address: "House 12, Road 4, Dhanmondi, Dhaka",
                          discount: 100,
                          shipping_charge: 60,
                          advance_paid: 0,
                          courier: "pathao",
                          items: [
                            {
                              sku: "SHIRT-SLIM-01",
                              name: "Oxford Cotton Slim Shirt (M)",
                              qty: 1,
                              unit_price: 1450
                            }
                          ]
                        }, null, 2),
                        'sample_json'
                      )}
                      className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold"
                    >
                      {copiedKey === 'sample_json' ? (
                        <span className="inline-flex items-center gap-1">
                          <CheckIcon className="w-3 h-3" />
                          <span>Copied Payload</span>
                        </span>
                      ) : (
                        'Copy JSON'
                      )}
                    </button>
                  </div>
                  <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-2xl font-mono text-[11px] overflow-x-auto leading-relaxed">
{`POST /webhooks/custom-website HTTP/1.1
Content-Type: application/json
X-API-Key: your_custom_api_key

{
  "external_id": "ORD-99824",
  "customer_name": "Tanvir Rahman",
  "customer_phone": "01712345678",
  "address": "House 12, Road 4, Dhanmondi, Dhaka",
  "discount": 100,
  "shipping_charge": 60,
  "advance_paid": 0,
  "courier": "pathao",
  "items": [
    {
      "sku": "SHIRT-SLIM-01",
      "name": "Oxford Cotton Slim Shirt (M)",
      "qty": 1,
      "unit_price": 1450
    }
  ]
}`}
                  </pre>
                </div>

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 leading-relaxed">
                  <strong>Automatic Ledger Posting:</strong> Each order webhook creates a live sales record, adjusts your inventory stock, and automatically matches with courier tracking codes for COD clearing.
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setCustomTab('config')}
                    className="px-4 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-xl text-xs font-semibold shadow-sm transition"
                  >
                    Back to Settings
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 9. Modal: WooCommerce Integration */}
      {wooModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-[#7F54B3] text-white font-bold text-xs flex items-center justify-center">
                    WC
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Connect WooCommerce Store</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Automated REST order pull &amp; product catalog synchronization</p>
              </div>
              <button onClick={() => setWooModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1" aria-label="Close modal"><CloseIcon className="w-4 h-4" /></button>
            </div>

            {wooFeedback && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {wooFeedback}
              </div>
            )}

            <form onSubmit={handleSaveWooCommerce} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">WooCommerce Website URL</label>
                <input
                  type="url"
                  required
                  placeholder="https://yourstore.com"
                  value={wooUrl}
                  onChange={(e) => setWooUrl(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#7F54B3]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Consumer Key (ck_...)</label>
                <input
                  type="text"
                  required
                  placeholder="ck_••••••••••••••••••••••••••••••••••••••••"
                  value={wooConsumerKey}
                  onChange={(e) => setWooConsumerKey(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#7F54B3] font-mono"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Consumer Secret (cs_...)</label>
                <input
                  type="password"
                  required
                  placeholder="cs_••••••••••••••••••••••••••••••••••••••••"
                  value={wooConsumerSecret}
                  onChange={(e) => setWooConsumerSecret(e.target.value)}
                  className="text-xs px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#7F54B3] font-mono"
                />
              </div>

              {/* Webhook Endpoint Callout */}
              <div className="p-3 bg-purple-50/70 border border-purple-200/80 rounded-2xl flex flex-col gap-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-950">WooCommerce Webhook URL</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(
                      `${typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/woocommerce`,
                      'woo_webhook'
                    )}
                    className="text-[11px] font-semibold text-purple-700 hover:text-purple-900 bg-purple-100/80 px-2 py-0.5 rounded-md transition"
                  >
                    {copiedKey === 'woo_webhook' ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckIcon className="w-3 h-3" />
                        <span>Copied</span>
                      </span>
                    ) : (
                      'Copy URL'
                    )}
                  </button>
                </div>
                <code className="text-[11px] text-purple-900 font-mono break-all select-all">
                  {typeof window !== 'undefined' ? window.location.origin : 'https://api.clearbook.app'}/webhooks/woocommerce
                </code>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDisconnectWooCommerce}
                  disabled={isSavingWoo}
                  className="text-xs text-red-600 hover:text-red-700 font-semibold"
                >
                  Disconnect
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWooModalOpen(false)}
                    className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingWoo}
                    className="px-4 py-2 bg-[#7F54B3] hover:bg-[#6c449c] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50 transition"
                  >
                    {isSavingWoo ? 'Connecting...' : 'Save & Connect WooCommerce'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function renderConnectorStatusPill(status: string, label: string) {
  if (status === 'connected') {
    return (
      <span className="inline-flex shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
        {label}
      </span>
    );
  }
  if (status === 'sheet_upload') {
    return (
      <span className="inline-flex shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
        {label}
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground border border-border">
      {label}
    </span>
  );
}
