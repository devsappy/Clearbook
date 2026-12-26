'use client';

import React, { useEffect, useState } from 'react';
import { apiIntegrations } from '../lib/api';
import { UniversalConnectorSpec } from '../types';
import { CloseIcon } from './icons';
import { ErrorCard } from './ui/toast';

interface UniversalConnectorModalProps {
  connector: UniversalConnectorSpec | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: (message: string) => void;
}

export function UniversalConnectorModal({
  connector,
  isOpen,
  onClose,
  onUpdated,
}: UniversalConnectorModalProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [autoCreateAccount, setAutoCreateAccount] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  useEffect(() => {
    if (!connector || !isOpen) return;
    const initVals: Record<string, string> = {};
    const existingVals = connector.state?.values || {};
    for (const f of connector.fields) {
      if (f.secret) {
        initVals[f.key] = '';
      } else {
        initVals[f.key] = existingVals[f.key] ?? f.default ?? '';
      }
    }
    setValues(initVals);
    setRevealed({});
    setAutoCreateAccount(false);
    setConfirmDisconnect(false);
    setFeedback(null);
    setCopiedWebhook(false);
  }, [connector, isOpen]);

  if (!isOpen || !connector) return null;

  const isConnected = Boolean(connector.state?.connected);
  const hasSecrets = connector.state?.has_secrets || {};
  const webhookPath = connector.state?.webhook_path || (connector.supports_webhooks ? `/webhooks/universal/${connector.key}` : null);
  const fullWebhookUrl =
    typeof window !== 'undefined' && webhookPath
      ? `${window.location.origin}${webhookPath}`
      : webhookPath || '';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSaving(true);
    try {
      const payload: Record<string, string> = {};
      for (const f of connector.fields) {
        const val = (values[f.key] || '').trim();
        if (f.secret) {
          if (val) {
            payload[f.key] = val;
          } else if (f.required && !hasSecrets[f.key]) {
            setFeedback({ kind: 'error', text: `${f.label} is required.` });
            setIsSaving(false);
            return;
          }
        } else {
          if (f.required && !val) {
            setFeedback({ kind: 'error', text: `${f.label} is required.` });
            setIsSaving(false);
            return;
          }
          if (val) payload[f.key] = val;
        }
      }
      const res = await apiIntegrations.connectUniversal(connector.key, payload, autoCreateAccount);
      const extra = res.created_account ? ` Created ledger account “${res.created_account}”.` : '';
      onUpdated(`${res.message || `${connector.name} connected.`}${extra}`);
      onClose();
    } catch (err: any) {
      setFeedback({ kind: 'error', text: err?.message || `Failed to save ${connector.name} configuration.` });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    setFeedback(null);
    setIsTesting(true);
    try {
      const shouldPing = connector.key === 'slack' || connector.key === 'zapier_webhook';
      const res = await apiIntegrations.testUniversal(connector.key, shouldPing);
      setFeedback({ kind: 'ok', text: res.message || `${connector.name} connection validated.` });
    } catch (err: any) {
      setFeedback({ kind: 'error', text: err?.message || `Connection check failed for ${connector.name}.` });
    } finally {
      setIsTesting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!confirmDisconnect) {
      setConfirmDisconnect(true);
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await apiIntegrations.disconnectUniversal(connector.key);
      onUpdated(res.message || `${connector.name} disconnected.`);
      onClose();
    } catch (err: any) {
      setFeedback({ kind: 'error', text: err?.message || 'Failed to disconnect integration.' });
    } finally {
      setIsSaving(false);
      setConfirmDisconnect(false);
    }
  };

  const handleExportAccounting = async () => {
    setIsExporting(true);
    setFeedback(null);
    try {
      const batch = await apiIntegrations.exportUniversalBatch(connector.key, 200);
      const blob = new Blob([JSON.stringify(batch, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `clearbook-${connector.key}-journals.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ kind: 'ok', text: `Exported ${batch.lines_count} balanced journal lines for ${connector.name}.` });
    } catch (err: any) {
      setFeedback({ kind: 'error', text: err?.message || 'Failed to export journal batch.' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!fullWebhookUrl || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(fullWebhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // Fallback ignored cleanly if clipboard permission denied
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="universal-modal-title"
    >
      <div className="bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-800 rounded-3xl max-w-xl w-full p-5 sm:p-7 shadow-2xl flex flex-col gap-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center font-bold text-xs text-white shrink-0"
              style={{ backgroundColor: connector.accent || '#171717' }}
            >
              {connector.badge}
            </div>
            <div className="min-w-0">
              <h3 id="universal-modal-title" className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                {connector.name}
              </h3>
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 truncate mt-0.5">
                {connector.category_label} · {connector.region}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0 transition"
            aria-label="Close modal"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">{connector.tagline}</p>

        {feedback &&
          (feedback.kind === 'error' ? (
            <ErrorCard compact message={feedback.text} onDismiss={() => setFeedback(null)} />
          ) : (
            <div
              aria-live="polite"
              className="p-3 rounded-xl border text-xs font-medium bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
            >
              {feedback.text}
            </div>
          ))}

        <form onSubmit={handleSave} className="flex flex-col gap-3.5">
          {connector.fields.map((field) => {
            const inputId = `uni-${connector.key}-${field.key}`;
            const hasSavedSecret = field.secret && hasSecrets[field.key];
            const isRevealed = Boolean(revealed[field.key]);

            return (
              <div key={field.key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={inputId} className="text-xs font-semibold text-foreground">
                    {field.label}
                    {field.required && !hasSavedSecret ? <span className="text-rose-500 ml-0.5">*</span> : null}
                  </label>
                  {hasSavedSecret && (
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Saved securely (leave blank to keep)
                    </span>
                  )}
                </div>

                {field.type === 'select' ? (
                    <select
                    id={inputId}
                    name={field.key}
                    value={values[field.key] || field.default || ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="w-full h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                  >
                    {(field.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="relative flex items-center">
                    <input
                      id={inputId}
                      name={field.key}
                      type={field.type === 'password' && !isRevealed ? 'password' : field.type === 'url' ? 'url' : 'text'}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={hasSavedSecret ? '•••••••• (saved)' : field.placeholder}
                      value={values[field.key] ?? ''}
                      onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className="w-full h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3.5 pr-16 text-sm font-mono text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                    />
                    {field.type === 'password' && (
                      <button
                        type="button"
                        onClick={() => setRevealed((prev) => ({ ...prev, [field.key]: !prev[field.key] }))}
                        className="absolute right-2.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded fy-focus"
                      >
                        {isRevealed ? 'Hide' : 'Show'}
                      </button>
                    )}
                  </div>
                )}

                {field.helper && <span className="text-[11px] text-muted-foreground">{field.helper}</span>}
              </div>
            );
          })}

          {connector.category === 'payments' && !isConnected && (
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-muted/50 border border-border/70 text-xs text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoCreateAccount}
                onChange={(e) => setAutoCreateAccount(e.target.checked)}
                className="rounded border-input accent-primary"
              />
              <span>Create “{connector.name} Payouts” bank ledger account automatically</span>
            </label>
          )}

          {webhookPath && (
            <div className="p-3 rounded-xl bg-muted/50 border border-border/70 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-foreground">Inbound Webhook URL</span>
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="text-[11px] font-semibold text-primary hover:underline fy-focus"
                >
                  {copiedWebhook ? 'Copied' : 'Copy URL'}
                </button>
              </div>
              <code className="text-[11px] font-mono text-muted-foreground break-all">{fullWebhookUrl}</code>
              <span className="text-[11px] text-muted-foreground">
                Verified via <code className="font-mono">X-Webhook-Secret</code>,{' '}
                <code className="font-mono">X-Hmac-Sha256</code>,{' '}
                <code className="font-mono">Stripe-Signature</code>, or{' '}
                <code className="font-mono">X-Razorpay-Signature</code>.
              </span>
            </div>
          )}

          {(connector.key === 'quickbooks' || connector.key === 'xero') && isConnected && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border/70 gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">Balanced Journal Batch</p>
                <p className="text-[11px] text-muted-foreground">Download Clearbook double-entry lines for {connector.name}.</p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportAccounting}
                className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground shrink-0 fy-focus"
              >
                {isExporting ? 'Exporting…' : 'Export JSON'}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/70">
            <div className="flex items-center gap-2">
              {isConnected && (
                <>
                  <button
                    type="button"
                    disabled={isSaving || isTesting}
                    onClick={handleTest}
                    className="px-3 py-2 border border-border rounded-xl text-xs font-semibold text-foreground hover:bg-muted fy-focus disabled:opacity-50"
                  >
                    {isTesting ? 'Testing…' : 'Test connection'}
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleDisconnect}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold fy-focus ${
                      confirmDisconnect
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                    }`}
                  >
                    {confirmDisconnect ? 'Confirm disconnect' : 'Disconnect'}
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-3 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-5 h-11 border border-neutral-300 dark:border-neutral-700 bg-transparent hover:bg-neutral-100 dark:hover:bg-neutral-800 text-sm font-medium text-neutral-800 dark:text-neutral-200 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 dark:text-neutral-900 text-white rounded-xl px-6 h-11 text-sm font-medium transition disabled:opacity-50"
              >
                {isSaving ? 'Saving…' : isConnected ? 'Save changes' : 'Save & connect'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
