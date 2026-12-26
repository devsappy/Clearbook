'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { ClearbookPayCheckout } from '@/components/ClearbookPayCheckout';
import { getApiBaseUrl } from '@/lib/api';
import { SelfHostedCheckoutSession } from '@/types';

function PayPageInner() {
  const searchParams = useSearchParams();
  const invoiceRaw = searchParams.get('invoice') || '';
  const token = searchParams.get('token') || '';

  const [session, setSession] = useState<SelfHostedCheckoutSession | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const invNum = Number(invoiceRaw);
    if (!Number.isInteger(invNum) || invNum <= 0 || !token) {
      setError('Invalid Clearbook Pay link. Launch checkout from Clearbook Settings -> Plan & Billing.');
      setLoading(false);
      return;
    }

    const base = getApiBaseUrl();
    const qs = new URLSearchParams({ invoice_id: String(invNum), token });
    const url = base ? `${base}/api/billing/self-hosted/session?${qs.toString()}` : `/api/billing/self-hosted/session?${qs.toString()}`;

    setLoading(true);
    setError(null);
    fetch(url, { method: 'GET', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body?.detail || 'Checkout session unavailable or expired.');
        }
        return body as SelfHostedCheckoutSession;
      })
      .then((data) => {
        if (!cancelled) setSession(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Clearbook Pay session.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [invoiceRaw, token]);

  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Clearbook</span>
          </Link>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-semibold text-foreground shadow-xs">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Clearbook Pay · Hosted Checkout</span>
          </div>
        </div>

        <section className="rounded-[24px] border border-border bg-card p-5 sm:p-7 shadow-sm">
          {loading ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Verifying signed Clearbook Pay session…
            </div>
          ) : error || !session ? (
            <div className="py-8 flex flex-col items-center text-center gap-3">
              <h1 className="text-base font-bold text-foreground">Checkout Session Unavailable</h1>
              <p className="text-xs text-muted-foreground max-w-md leading-relaxed">
                {error || 'This payment link is invalid or expired.'}
              </p>
              <Link
                href="/dashboard"
                className="mt-1 px-4 py-2 rounded-xl bg-[#062E1F] hover:bg-[#0B3B28] text-white text-xs font-semibold transition"
              >
                Return to Clearbook Dashboard
              </Link>
            </div>
          ) : (
            <ClearbookPayCheckout
              session={session}
              onSessionUpdate={setSession}
              onDoneNavigate={() => {
                window.location.href = '/dashboard';
              }}
            />
          )}
        </section>

        <p className="text-center text-[11px] text-muted-foreground">
          Self-hosted payment gateway by Clearbook · Direct UPI / Bank / Wallet · 0% third-party transaction fee
        </p>
      </div>
    </main>
  );
}

export default function PayPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
          <div className="text-xs text-muted-foreground">Loading Clearbook Pay…</div>
        </main>
      }
    >
      <PayPageInner />
    </Suspense>
  );
}
