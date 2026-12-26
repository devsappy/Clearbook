'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { api } from '@/lib/api';
import HexuiLogin3, { AuthMode, DEFAULT_LOGIN_BACKGROUND } from '@/components/ui/hexui-login-3';
import { CrowdCanvas, DEFAULT_CROWD_SPRITE } from '@/components/ui/skiper39';

interface NirvulAuthScreenProps {
  initialMode?: AuthMode;
  backgroundImageSrc?: string;
  onAuthenticated?: () => void;
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    'Google OAuth is not configured on the server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel and redeploy.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_state_invalid: 'Google sign-in session expired or could not be verified. Please try again.',
  google_exchange_failed: 'Could not complete Google authentication. Please verify your OAuth redirect URI and try again.',
  google_email_unverified: 'Your Google account email must be verified with Google before signing in.',
  account_disabled: 'This account is currently disabled. Please contact your workspace administrator.',
};

export function NirvulAuthScreen({
  initialMode = 'signin',
  backgroundImageSrc = DEFAULT_LOGIN_BACKGROUND,
  onAuthenticated,
}: NirvulAuthScreenProps) {
  const router = useRouter();
  const appleSsoEnabled = process.env.NEXT_PUBLIC_APPLE_SSO_ENABLED === 'true';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  const [storeName, setStoreName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const qMode = params.get('mode');
    if (qMode === 'register' || qMode === 'forgot' || qMode === 'signin') {
      setMode(qMode);
    }
    const authErr = params.get('auth_error');
    if (authErr) {
      setError(AUTH_ERROR_MESSAGES[authErr] || 'Google sign-in failed. Please try again.');
      params.delete('auth_error');
      const cleanQuery = params.toString();
      const nextUrl = cleanQuery ? `${window.location.pathname}?${cleanQuery}` : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
    }
    const qPlan = (params.get('plan') || '').toLowerCase();
    const qPeriod = (params.get('period') || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
    const qLevel = Math.max(0, (parseInt(params.get('level') || '1', 10) || 1) - 1);
    const storedPlan = sessionStorage.getItem('nirvul_selected_plan');
    const resolvedPlan = qPlan || (storedPlan || '').toLowerCase();
    if (resolvedPlan && ['plus', 'basic', 'pro', 'max', 'business'].includes(resolvedPlan)) {
      setMode('register');
      setSelectedPlan(resolvedPlan);
      const labelMap: Record<string, string> = {
        plus: 'Pro',
        basic: 'Basic',
        pro: 'Pro',
        max: 'Max',
        business: 'Business',
      };
      sessionStorage.setItem(
        'clearbook_pending_plan',
        JSON.stringify({
          plan: resolvedPlan === 'plus' ? 'pro' : resolvedPlan,
          period: qPeriod,
          level: qLevel,
        })
      );
      setNotice(
        `Clearbook ${labelMap[resolvedPlan] || resolvedPlan} (${qPeriod}) selected. Sign up or sign in to complete Razorpay checkout.`
      );
    } else if (qPlan === 'free' || qPlan === 'enterprise') {
      setMode('register');
      setSelectedPlan(qPlan);
    }
    if (storedPlan) {
      const t = setTimeout(() => sessionStorage.removeItem('nirvul_selected_plan'), 1500);
      return () => clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    if (onAuthenticated) return;
    api
      .get<{ authenticated?: boolean; user?: unknown }>('/api/auth/session')
      .then((res) => {
        if (res?.authenticated && res?.user) {
          router.replace('/dashboard');
        }
      })
      .catch(() => {
        // Not signed in
      });
  }, [router, onAuthenticated]);

  const finishAuth = () => {
    if (onAuthenticated) {
      onAuthenticated();
    } else {
      router.replace('/dashboard');
      router.refresh();
    }
  };

  const handleModeChange = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    if (!onAuthenticated && typeof window !== 'undefined') {
      const targetPath = next === 'register' ? '/signup' : '/login';
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
    }
    if (next === 'forgot' && identifier.trim()) {
      setResetIdentifier(identifier.trim());
      setResetRequested(false);
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Please enter your email or phone number and password.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<{ ok?: boolean }>('/api/auth/login', {
        email: identifier.trim(),
        password,
        remember_me: rememberMe,
      });
      if (res?.ok) {
        finishAuth();
      } else {
        setError('Login failed. Please check your credentials.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !password) {
      setError('Please fill in all required fields.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<{ ok?: boolean }>('/api/auth/register', {
        name: fullName.trim(),
        store_name: storeName.trim() || undefined,
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
      });
      if (res?.ok) {
        finishAuth();
      } else {
        setError('Registration failed. Please try again.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create account');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim()) {
      setError('Enter your registered email address or phone number.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<{ message?: string }>('/api/auth/forgot-password', {
        identifier: resetIdentifier.trim(),
      });
      setResetRequested(true);
      setNotice(res?.message || 'Reset instructions issued. Enter your reset token below.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to request password reset');
    } finally {
      setLoading(false);
    }
  };

  const handleResetConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken.trim() || resetNewPassword.length < 6) {
      setError('Enter the reset token and a new password of at least 6 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<{ message?: string }>('/api/auth/reset-password', {
        token: resetToken.trim(),
        new_password: resetNewPassword,
      });
      setMode('signin');
      setResetToken('');
      setResetNewPassword('');
      setResetRequested(false);
      setNotice(res?.message || 'Password updated cleanly. You can sign in now.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  const sideShowcase = (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-card dark:bg-[#111712] text-foreground">
      {/* Soft Radial Brand Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(75% 55% at 50% 0%, color-mix(in oklab, var(--fy-400) 20%, transparent), transparent 72%)',
        }}
      />

      {/* Top Editorial Lockup */}
      <div className="relative z-10 mx-auto max-w-xl px-10 pt-14 xl:pt-20 text-center">
        <span className="inline-flex items-center gap-2 rounded-full bg-[var(--fy-soft)] px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--fy-text)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--fy-600)]" />
          Clearbook · Commerce OS
        </span>
        <h2 className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-foreground xl:text-4xl leading-[1.12]">
          Built for every seller, courier &amp; finance operator.
        </h2>
        <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
          Strict double-entry books, universal currency telemetry, Kanban order tracking, and cited AI analytics in one workspace.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {['Double-Entry P&L', 'Kanban Fulfillment', 'Multi-Currency', 'Cited AI Assistant'].map((pill) => (
            <span
              key={pill}
              className="rounded-full border border-border bg-muted/70 px-3 py-1 text-[11.5px] font-medium text-muted-foreground"
            >
              {pill}
            </span>
          ))}
        </div>
      </div>

      {/* Bottom Interactive Canvas Crowd Animation */}
      <div className="relative z-0 mt-auto h-[62%] w-full overflow-hidden">
        <CrowdCanvas
          src={DEFAULT_CROWD_SPRITE}
          rows={15}
          cols={7}
          className="h-full w-full dark:invert dark:opacity-85"
        />
      </div>
    </div>
  );

  const googleQuery = new URLSearchParams({
    mode: mode === 'register' ? 'register' : 'signin',
  });
  if (selectedPlan) {
    googleQuery.set('plan', selectedPlan);
  }
  const googleSsoHref = `/api/auth/sso/google?${googleQuery.toString()}`;

  return (
    <HexuiLogin3
      mode={mode}
      onModeChange={handleModeChange}
      error={error}
      notice={notice}
      loading={loading}
      ssoEnabled={true}
      appleSsoEnabled={appleSsoEnabled}
      googleSsoHref={googleSsoHref}
      backgroundImageSrc={backgroundImageSrc}
      backgroundAlt="Clearbook workspace background"
      brandSlot={
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Home</span>
          </Link>
          <span className="text-[11px] font-medium text-muted-foreground">Clearbook</span>
        </div>
      }
      sideContent={sideShowcase}
      identifier={identifier}
      onIdentifierChange={setIdentifier}
      password={password}
      onPasswordChange={setPassword}
      rememberMe={rememberMe}
      onRememberMeChange={setRememberMe}
      onSignInSubmit={handleSignInSubmit}
      storeName={storeName}
      onStoreNameChange={setStoreName}
      fullName={fullName}
      onFullNameChange={setFullName}
      email={email}
      onEmailChange={setEmail}
      phone={phone}
      onPhoneChange={setPhone}
      confirmPassword={confirmPassword}
      onConfirmPasswordChange={setConfirmPassword}
      onRegisterSubmit={handleRegisterSubmit}
      resetIdentifier={resetIdentifier}
      onResetIdentifierChange={setResetIdentifier}
      resetRequested={resetRequested}
      resetToken={resetToken}
      onResetTokenChange={setResetToken}
      resetNewPassword={resetNewPassword}
      onResetNewPasswordChange={setResetNewPassword}
      onForgotSubmit={handleForgotSubmit}
      onResetConfirmSubmit={handleResetConfirmSubmit}
      footerNote="Clearbook · Double-entry ledger · Multi-currency"
    />
  );
}
