'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import QRCode from 'qrcode';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import { formatBillingAmount } from '@/lib/billingFormat';
import { SelfHostedCheckoutSession } from '@/types';
import { ErrorCard } from './ui/toast';

interface ClearbookPayCheckoutProps {
  session: SelfHostedCheckoutSession;
  onSessionUpdate?: (next: SelfHostedCheckoutSession) => void;
  onPaid?: (next: SelfHostedCheckoutSession) => void;
  compact?: boolean;
  onDoneNavigate?: () => void;
}

type PayRail = 'upi' | 'bank' | 'wallet';

function apiEndpoint(path: string): string {
  const base = getApiBaseUrl();
  return base ? `${base}${path}` : path;
}

export function ClearbookPayCheckout({
  session,
  onSessionUpdate,
  onPaid,
  compact = false,
  onDoneNavigate,
}: ClearbookPayCheckoutProps) {
  const gw = session.gateway;
  const initialRail: PayRail = gw.supports_upi ? 'upi' : gw.supports_bank ? 'bank' : 'wallet';

  const [activeRail, setActiveRail] = useState<PayRail>(initialRail);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [utrInput, setUtrInput] = useState<string>(session.submitted_utr || '');
  const [payerName, setPayerName] = useState<string>('');
  const [payerNote, setPayerNote] = useState<string>('');
  const [editingProof, setEditingProof] = useState<boolean>(!session.proof_submitted);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [checkingStatus, setCheckingStatus] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setActiveRail((prev) => {
      if (prev === 'upi' && gw.supports_upi) return 'upi';
      if (prev === 'bank' && gw.supports_bank) return 'bank';
      if (prev === 'wallet' && gw.supports_wallet) return 'wallet';
      return gw.supports_upi ? 'upi' : gw.supports_bank ? 'bank' : 'wallet';
    });
  }, [gw.supports_upi, gw.supports_bank, gw.supports_wallet]);

  useEffect(() => {
    if (session.submitted_utr) {
      setUtrInput(session.submitted_utr);
    }
    setEditingProof(!session.proof_submitted);
  }, [session.invoice_id, session.proof_submitted, session.submitted_utr]);

  useEffect(() => {
    let cancelled = false;
    if (!session.upi_uri) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(session.upi_uri, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#242424', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [session.upi_uri]);

  const pollSessionStatus = async (manual = false) => {
    if (session.status === 'paid') return;
    if (manual) setCheckingStatus(true);
    try {
      const qs = new URLSearchParams({
        invoice_id: String(session.invoice_id),
        token: session.session_token,
      });
      const res = await fetch(apiEndpoint(`/api/billing/self-hosted/session?${qs.toString()}`), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const latest = (await res.json()) as SelfHostedCheckoutSession;
      onSessionUpdate?.(latest);
      if (latest.status === 'paid') {
        setFeedback({ type: 'success', text: `Clearbook ${latest.plan_name} is now active.` });
        onPaid?.(latest);
      } else if (manual) {
        setFeedback({
          type: 'info',
          text:
            latest.status === 'failed'
              ? 'Verification was rejected. Double-check your UTR and resubmit below.'
              : 'Still awaiting settlement verification. Most confirmations complete shortly.',
        });
      }
    } catch {
      if (manual) {
        setFeedback({ type: 'error', text: 'Unable to check invoice status right now.' });
      }
    } finally {
      if (manual) setCheckingStatus(false);
    }
  };

  useEffect(() => {
    if (session.status !== 'pending' || !session.proof_submitted) return;
    const timer = setInterval(() => {
      void pollSessionStatus(false);
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.invoice_id, session.session_token, session.status, session.proof_submitted]);

  const copyValue = async (key: string, val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      setFeedback({ type: 'error', text: 'Clipboard permission denied by browser.' });
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || session.status === 'paid') return;
    const trimmedUtr = utrInput.trim();
    if (trimmedUtr.length < 6) {
      setFeedback({ type: 'error', text: 'Enter the full UTR or bank/wallet transaction reference (min 6 characters).' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(apiEndpoint('/api/billing/self-hosted/submit-proof'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          invoice_id: session.invoice_id,
          token: session.session_token,
          rail: activeRail,
          utr: trimmedUtr,
          payer_name: payerName.trim() || undefined,
          payer_note: payerNote.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.detail || 'Could not submit payment reference.' });
        return;
      }
      const nextSession = { ...session, ...data } as SelfHostedCheckoutSession;
      setEditingProof(false);
      setFeedback({
        type: nextSession.status === 'paid' ? 'success' : 'info',
        text: data.message || 'Payment reference saved cleanly.',
      });
      onSessionUpdate?.(nextSession);
      if (nextSession.status === 'paid') {
        onPaid?.(nextSession);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error while submitting payment proof.' });
    } finally {
      setSubmitting(false);
    }
  };

  const hostedPath =
    typeof window !== 'undefined'
      ? `${window.location.origin}${session.checkout_url}`
      : session.checkout_url;

  const availableRails: Array<{ id: PayRail; label: string; icon: React.ReactNode }> = [];
  if (gw.supports_upi) availableRails.push({ id: 'upi', label: 'UPI QR & App', icon: <QrCode className="w-3.5 h-3.5" /> });
  if (gw.supports_bank) availableRails.push({ id: 'bank', label: 'Bank / IMPS', icon: <Building2 className="w-3.5 h-3.5" /> });
  if (gw.supports_wallet) {
    availableRails.push({ id: 'wallet', label: gw.wallet_label || 'Mobile Wallet', icon: <Wallet className="w-3.5 h-3.5" /> });
  }

  if (session.status === 'paid') {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="text-base font-bold text-foreground">
              Payment Verified — Clearbook {session.plan_name} Active
            </h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              Workspace <span className="font-semibold text-foreground">{session.merchant_name}</span> is upgraded to{' '}
              <span className="font-mono font-semibold text-foreground">{session.order_limit.toLocaleString()}</span> orders / month.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-card border border-border p-3.5 text-xs">
          <div>
            <span className="text-[11px] text-muted-foreground block">Reference</span>
            <span className="font-mono font-semibold text-foreground">{session.ref_code}</span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Amount Paid</span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {formatBillingAmount(session.amount_minor, session.currency)}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">UTR / Txn Ref</span>
            <span className="font-mono font-semibold text-foreground truncate block" title={session.submitted_utr || ''}>
              {session.submitted_utr || 'Verified'}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Gateway Fee</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">Zero (Self-Hosted)</span>
          </div>
        </div>

        {onDoneNavigate && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onDoneNavigate}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition"
            >
              Return to Billing Settings
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Order Summary Strip */}
      <div className="rounded-2xl border border-border bg-muted/40 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Clearbook Pay · Direct Self-Hosted
            </span>
            <span className="rounded-full bg-card border border-border px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
              {session.ref_code}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Clearbook {session.plan_name} ({session.billing_interval}) · {session.order_limit.toLocaleString()} orders/mo ·{' '}
            <span className="font-medium text-foreground">{session.merchant_name}</span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-lg font-bold font-mono tabular-nums text-foreground">
              {formatBillingAmount(session.amount_minor, session.currency)}
            </div>
            {session.currency === 'USD' && gw.supports_upi && (
              <div className="text-[11px] text-muted-foreground font-mono">
                UPI QR: {formatBillingAmount(session.upi_inr_minor, 'INR')}
              </div>
            )}
          </div>
          {!compact ? null : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copyValue('checkout_link', hostedPath)}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold text-foreground inline-flex items-center gap-1 transition"
                title="Copy shareable /pay checkout URL"
              >
                {copiedKey === 'checkout_link' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === 'checkout_link' ? 'Copied' : 'Copy Link'}</span>
              </button>
              <a
                href={session.checkout_url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold text-foreground inline-flex items-center gap-1 transition"
                title="Open hosted Clearbook Pay checkout page"
              >
                <span>Open /pay</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Payment Rail Tabs */}
      {availableRails.length > 1 && (
        <div className="inline-flex flex-wrap rounded-xl bg-muted p-1 border border-border/70 w-fit gap-1">
          {availableRails.map((rail) => (
            <button
              key={rail.id}
              type="button"
              onClick={() => setActiveRail(rail.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                activeRail === rail.id
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {rail.icon}
              <span>{rail.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Rail Payment Surface */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        {activeRail === 'upi' && gw.supports_upi && (
          <div className="grid grid-cols-1 sm:grid-cols-[210px_1fr] gap-5 items-center">
            <div className="flex flex-col items-center gap-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm w-[196px] h-[196px] flex items-center justify-center">
                {qrDataUrl ? (
                  <Image
                    src={qrDataUrl}
                    alt={`Clearbook Pay UPI QR for ${session.ref_code}`}
                    width={180}
                    height={180}
                    unoptimized
                    className="w-full h-full object-contain rounded-lg"
                  />
                ) : (
                  <span className="text-xs text-slate-500">Generating QR…</span>
                )}
              </div>
              <span className="text-[11px] font-medium text-muted-foreground">
                GPay · PhonePe · Paytm · BHIM
              </span>
            </div>

            <div className="flex flex-col gap-3 min-w-0">
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                      Payee UPI ID
                    </span>
                    <span className="font-mono font-semibold text-foreground truncate block">{gw.upi_id}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue('upi_id', gw.upi_id)}
                    className="px-2.5 py-1 rounded-lg bg-card border border-border text-[11px] font-semibold hover:bg-muted inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedKey === 'upi_id' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'upi_id' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                      Payee Name
                    </span>
                    <span className="font-semibold text-foreground truncate block">{gw.payee_name}</span>
                  </div>
                  <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                        Exact UPI Amount
                      </span>
                      <span className="font-mono font-bold tabular-nums text-foreground">
                        {formatBillingAmount(session.upi_inr_minor, 'INR')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {session.upi_uri && (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={session.upi_uri}
                    className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition shadow-sm"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Open in UPI App</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void copyValue('ref_code', session.ref_code)}
                    className="px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5 transition"
                  >
                    {copiedKey === 'ref_code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Note Ref: {session.ref_code}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {activeRail === 'bank' && gw.supports_bank && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">Beneficiary</span>
                <span className="font-semibold text-foreground">{gw.payee_name}</span>
              </div>
              <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">Bank Name</span>
                <span className="font-semibold text-foreground">{gw.bank_name}</span>
              </div>
              <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">Account Number</span>
                  <span className="font-mono font-semibold text-foreground">{gw.bank_account}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue('bank_acc', gw.bank_account)}
                  className="px-2 py-1 rounded-lg bg-card border border-border text-[11px] font-semibold"
                >
                  {copiedKey === 'bank_acc' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">IFSC / SWIFT / Routing</span>
                  <span className="font-mono font-semibold text-foreground">{gw.bank_ifsc || 'N/A'}</span>
                </div>
                {gw.bank_ifsc && (
                  <button
                    type="button"
                    onClick={() => void copyValue('bank_ifsc', gw.bank_ifsc)}
                    className="px-2 py-1 rounded-lg bg-card border border-border text-[11px] font-semibold"
                  >
                    {copiedKey === 'bank_ifsc' ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Transfer <strong className="text-foreground">{formatBillingAmount(session.amount_minor, session.currency)}</strong> via IMPS, NEFT, RTGS, or wire and include{' '}
              <code className="font-mono font-semibold text-foreground">{session.ref_code}</code> in the remarks.
            </p>
          </div>
        )}

        {activeRail === 'wallet' && gw.supports_wallet && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">Wallet Provider</span>
                <span className="font-semibold text-foreground">{gw.wallet_label || 'Direct Wallet'}</span>
              </div>
              <div className="rounded-xl bg-muted/50 border border-border/80 px-3 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">Account / Phone</span>
                  <span className="font-mono font-semibold text-foreground">{gw.wallet_number}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue('wallet_num', gw.wallet_number)}
                  className="px-2 py-1 rounded-lg bg-card border border-border text-[11px] font-semibold"
                >
                  {copiedKey === 'wallet_num' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Instructions + UTR / Reference Submission */}
      {session.proof_submitted && session.status === 'pending' && !editingProof ? (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-300 mt-0.5 shrink-0" />
              <div className="text-xs">
                <p className="font-bold text-foreground">
                  UTR Submitted (<span className="font-mono">{session.submitted_utr}</span>) — Awaiting Verification
                </p>
                <p className="text-muted-foreground mt-0.5 leading-relaxed">
                  Checking automatically every 5 seconds. Your Clearbook {session.plan_name} plan will activate immediately once verification completes.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={checkingStatus}
                onClick={() => void pollSessionStatus(true)}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${checkingStatus ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingProof(true)}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-semibold"
              >
                Edit UTR
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmitProof} className="rounded-2xl border border-border bg-card p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h5 className="text-xs font-bold text-foreground">Confirm Your Payment</h5>
              <p className="text-[11px] text-muted-foreground mt-0.5">{gw.instructions}</p>
            </div>
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-foreground" htmlFor="clearpay-utr-input">
                UTR / Transaction Reference *
              </label>
              <input
                id="clearpay-utr-input"
                type="text"
                required
                minLength={6}
                maxLength={64}
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                placeholder="e.g. 426918472910 or TrxID"
                className="text-xs px-3 py-2 rounded-xl border border-input bg-background text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-foreground" htmlFor="clearpay-payer-input">
                Payer Name (optional)
              </label>
              <input
                id="clearpay-payer-input"
                type="text"
                maxLength={48}
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                placeholder="Name on sending bank/UPI app"
                className="text-xs px-3 py-2 rounded-xl border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-foreground" htmlFor="clearpay-note-input">
              Note (optional)
            </label>
            <input
              id="clearpay-note-input"
              type="text"
              maxLength={80}
              value={payerNote}
              onChange={(e) => setPayerNote(e.target.value)}
              placeholder="Any payment timestamp or account suffix"
              className="text-xs px-3 py-2 rounded-xl border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              Zero gateway fee · Verified directly inside Clearbook
            </span>
            <div className="flex items-center gap-2 ml-auto">
              {session.proof_submitted && (
                <button
                  type="button"
                  onClick={() => setEditingProof(false)}
                  className="px-3 py-2 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-sm transition disabled:opacity-50"
              >
                {submitting ? 'Submitting UTR…' : 'Submit Payment Reference'}
              </button>
            </div>
          </div>
        </form>
      )}

      {feedback &&
        (feedback.type === 'error' ? (
          <ErrorCard compact message={feedback.text} onDismiss={() => setFeedback(null)} />
        ) : (
          <div
            className={`p-3 rounded-xl border text-xs font-medium ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-foreground'
            }`}
          >
            {feedback.text}
          </div>
        ))}
    </div>
  );
}
