/* eslint-disable @next/next/no-img-element */
"use client";

import * as React from "react";
import { useMemo, useState } from "react";
import { SiApple } from "@icons-pack/react-simple-icons";
import { Eye, EyeClosed } from "lucide-react";
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { Separator as SeparatorPrimitive } from "@base-ui/react/separator";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { ClearbookLogo } from "@/components/ClearbookLogo";
import LoadingState from "@/components/ui/loading-state";

export const DEFAULT_LOGIN_BACKGROUND =
  "https://cdn.21st.dev/assets/mirror/68/68d24504d3c160c3868a6b394c374bb41ca824619c63e89ef54ef0ae06de347c.png";

// ---- inlined from components/ui/button.tsx ----
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-muted hover:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 gap-1.5 px-3",
        xs: "h-6 gap-1 rounded-md px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-md px-2.5 text-[0.8rem] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-1.5 px-4",
        icon: "size-8",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-md",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };

// ---- inlined from components/ui/label.tsx ----
function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export { Label };

// ---- inlined from components/ui/separator.tsx ----
function Separator({
  className,
  orientation = "horizontal",
  ...props
}: SeparatorPrimitive.Props) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch",
        className
      )}
      {...props}
    />
  );
}

export { Separator };

// ---- inlined from components/ui/field.tsx ----
function FieldSet({ className, ...props }: React.ComponentProps<"fieldset">) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  );
}

function FieldLegend({
  className,
  variant = "legend",
  ...props
}: React.ComponentProps<"legend"> & { variant?: "legend" | "label" }) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(
        "mb-1.5 font-medium data-[variant=label]:text-sm data-[variant=legend]:text-base",
        className
      )}
      {...props}
    />
  );
}

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-group"
      className={cn("group/field-group flex w-full flex-col gap-4", className)}
      {...props}
    />
  );
}

const fieldVariants = cva(
  "group/field flex w-full gap-1.5 data-[invalid=true]:text-destructive",
  {
    variants: {
      orientation: {
        vertical: "flex-col *:w-full [&>.sr-only]:w-auto",
        horizontal: "flex-row items-center",
        responsive: "flex-col *:w-full sm:flex-row sm:items-center",
      },
    },
    defaultVariants: {
      orientation: "vertical",
    },
  }
);

function Field({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof fieldVariants>) {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  );
}

function FieldContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-content"
      className={cn("group/field-content flex flex-1 flex-col gap-0.5 leading-snug", className)}
      {...props}
    />
  );
}

function FieldLabel({
  className,
  ...props
}: React.ComponentProps<typeof Label>) {
  return (
    <Label
      data-slot="field-label"
      className={cn("group/field-label peer/field-label flex w-fit gap-2 leading-snug", className)}
      {...props}
    />
  );
}

function FieldTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-label"
      className={cn("flex w-fit items-center gap-2 text-sm font-medium", className)}
      {...props}
    />
  );
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        "text-left text-sm leading-normal font-normal text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  );
}

function FieldSeparator({
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  children?: React.ReactNode;
}) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn("relative my-1 h-5 text-sm", className)}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {children && (
        <span
          className="relative mx-auto block w-fit bg-background px-2 text-xs text-muted-foreground"
          data-slot="field-separator-content"
        >
          {children}
        </span>
      )}
    </div>
  );
}

function FieldError({
  className,
  children,
  errors,
  ...props
}: React.ComponentProps<"div"> & {
  errors?: Array<{ message?: string } | undefined>;
}) {
  const content = useMemo(() => {
    if (children) return children;
    if (!errors?.length) return null;
    const uniqueErrors = [...new Map(errors.map((error) => [error?.message, error])).values()];
    if (uniqueErrors.length === 1) return uniqueErrors[0]?.message;
    return (
      <ul className="ml-4 flex list-disc flex-col gap-1">
        {uniqueErrors.map((error, index) => error?.message && <li key={index}>{error.message}</li>)}
      </ul>
    );
  }, [children, errors]);

  if (!content) return null;

  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn(
        "rounded-xl bg-ds-red-800 text-contrast-fg shadow-menu border border-white/10 p-4 text-[0.875rem] leading-[21px] font-medium",
        className
      )}
      {...props}
    >
      {content}
    </div>
  );
}

export {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
};

// ---- inlined from components/ui/input.tsx ----
export type InputProps = Omit<
  InputPrimitive.Props & React.RefAttributes<HTMLInputElement>,
  "size"
> & {
  size?: "sm" | "default" | "lg" | number;
  unstyled?: boolean;
  nativeInput?: boolean;
};

export function Input({
  className,
  size = "default",
  unstyled = false,
  nativeInput = false,
  style,
  ...props
}: InputProps): React.ReactElement {
  const inputClassName = cn(
    "h-9 w-full min-w-0 rounded-md bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground/70",
    size === "sm" && "h-8 px-2.5 text-xs",
    size === "lg" && "h-10 px-3.5 text-sm",
    props.type === "search" &&
      "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none [&::-webkit-search-results-button]:appearance-none [&::-webkit-search-results-decoration]:appearance-none",
    props.type === "file" &&
      "text-muted-foreground file:me-3 file:bg-transparent file:font-medium file:text-foreground file:text-sm"
  );

  return (
    <span
      className={
        cn(
          !unstyled &&
            "relative inline-flex w-full rounded-md border border-input bg-background text-base text-foreground shadow-sm transition-shadow focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25 aria-invalid:border-destructive/60 sm:text-sm",
          className
        ) || undefined
      }
      data-size={typeof size === "string" ? size : "default"}
      data-slot="input-control"
    >
      {nativeInput ? (
        <input
          className={inputClassName}
          data-slot="input"
          size={typeof size === "number" ? size : undefined}
          style={typeof style === "function" ? undefined : style}
          {...props}
        />
      ) : (
        <InputPrimitive
          className={inputClassName}
          data-slot="input"
          size={typeof size === "number" ? size : undefined}
          style={style}
          {...props}
        />
      )}
    </span>
  );
}

export { InputPrimitive };

export type AuthMode = "signin" | "register" | "forgot";

export interface LoginFormProps {
  mode?: AuthMode;
  onModeChange?: (mode: AuthMode) => void;
  title?: string;
  subtitle?: string;
  error?: string | null;
  notice?: string | null;
  loading?: boolean;
  ssoEnabled?: boolean;
  appleSsoEnabled?: boolean;
  googleSsoLabel?: string;
  // Sign In fields
  identifier?: string;
  onIdentifierChange?: (val: string) => void;
  password?: string;
  onPasswordChange?: (val: string) => void;
  rememberMe?: boolean;
  onRememberMeChange?: (val: boolean) => void;
  onSignInSubmit?: (e: React.FormEvent) => void;
  // Register fields
  storeName?: string;
  onStoreNameChange?: (val: string) => void;
  fullName?: string;
  onFullNameChange?: (val: string) => void;
  email?: string;
  onEmailChange?: (val: string) => void;
  phone?: string;
  onPhoneChange?: (val: string) => void;
  confirmPassword?: string;
  onConfirmPasswordChange?: (val: string) => void;
  onRegisterSubmit?: (e: React.FormEvent) => void;
  // Forgot / Reset fields
  resetIdentifier?: string;
  onResetIdentifierChange?: (val: string) => void;
  resetRequested?: boolean;
  resetToken?: string;
  onResetTokenChange?: (val: string) => void;
  resetNewPassword?: string;
  onResetNewPasswordChange?: (val: string) => void;
  onForgotSubmit?: (e: React.FormEvent) => void;
  onResetConfirmSubmit?: (e: React.FormEvent) => void;
  // SSO URLs
  googleSsoHref?: string;
  appleSsoHref?: string;
  footerNote?: React.ReactNode;
}

function GoogleMark() {
  return (
    <svg className="size-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.36 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.03 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.36 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
      />
    </svg>
  );
}

function OAuthButtons({
  appleEnabled,
  googleSsoHref,
  appleSsoHref,
  googleLabel,
  loading,
}: {
  appleEnabled: boolean;
  googleSsoHref: string;
  appleSsoHref: string;
  googleLabel: string;
  loading: boolean;
}) {
  const [oauthRedirect, setOauthRedirect] = useState<"google" | "apple" | null>(null);
  const busy = loading || oauthRedirect !== null;

  return (
    <>
      <FieldSeparator>Or continue with</FieldSeparator>
      <Field className={appleEnabled ? "grid grid-cols-2 gap-3" : "grid grid-cols-1"}>
        {appleEnabled && (
          <Button
            variant="outline"
            size="lg"
            type="button"
            disabled={busy}
            className="disabled:opacity-90"
            onClick={() => {
              setOauthRedirect("apple");
              if (typeof window !== "undefined") window.location.href = appleSsoHref;
            }}
          >
            {oauthRedirect === "apple" ? (
              <LoadingState label="Connecting Apple" variant="Dots" />
            ) : (
              <>
                <SiApple />
                <span className="font-normal">Apple</span>
              </>
            )}
          </Button>
        )}
        <Button
          variant="outline"
          size="lg"
          type="button"
          disabled={busy}
          className="disabled:opacity-90"
          onClick={() => {
            setOauthRedirect("google");
            if (typeof window !== "undefined") window.location.href = googleSsoHref;
          }}
        >
          {oauthRedirect === "google" ? (
            <LoadingState label="Connecting Google" variant="Dots" />
          ) : (
            <>
              <GoogleMark />
              <span className="font-medium">{appleEnabled ? "Google" : googleLabel}</span>
            </>
          )}
        </Button>
      </Field>
    </>
  );
}

export function LoginForm({
  mode = "signin",
  onModeChange,
  title,
  subtitle,
  error,
  notice,
  loading = false,
  ssoEnabled = false,
  appleSsoEnabled = false,
  googleSsoLabel = "Continue with Google",
  identifier,
  onIdentifierChange,
  password,
  onPasswordChange,
  rememberMe = true,
  onRememberMeChange,
  onSignInSubmit,
  storeName = "",
  onStoreNameChange,
  fullName = "",
  onFullNameChange,
  email = "",
  onEmailChange,
  phone = "",
  onPhoneChange,
  confirmPassword = "",
  onConfirmPasswordChange,
  onRegisterSubmit,
  resetIdentifier = "",
  onResetIdentifierChange,
  resetRequested = false,
  resetToken = "",
  onResetTokenChange,
  resetNewPassword = "",
  onResetNewPasswordChange,
  onForgotSubmit,
  onResetConfirmSubmit,
  googleSsoHref = "/api/auth/sso/google",
  appleSsoHref = "/api/auth/sso/apple",
  footerNote,
}: LoginFormProps = {}) {
  const [showPassword, setShowPassword] = useState(false);
  const [internalMode, setInternalMode] = useState<AuthMode>(mode);
  const [localIdentifier, setLocalIdentifier] = useState("");
  const [localPassword, setLocalPassword] = useState("");

  const activeMode = onModeChange ? mode : internalMode;
  const setActiveMode = (next: AuthMode) => {
    if (onModeChange) onModeChange(next);
    else setInternalMode(next);
  };

  const idValue = identifier ?? localIdentifier;
  const pwdValue = password ?? localPassword;

  const heading =
    title ??
    (activeMode === "signin"
      ? "Welcome back"
      : activeMode === "register"
      ? "Create your account"
      : "Reset your password");

  const subheading =
    subtitle ??
    (activeMode === "signin"
      ? "Sign in to your account to continue"
      : activeMode === "register"
      ? "Start tracking orders, cashflow, and net profit"
      : "Request a one-time reset token and set a new password");

  return (
    <div className="flex w-full max-w-sm min-w-0 flex-col gap-6 pb-6">
      {activeMode === "signin" && (
        <form onSubmit={onSignInSubmit ?? ((e) => e.preventDefault())}>
          <FieldGroup>
            <div className="flex flex-col items-center gap-1 text-center">
              <ClearbookLogo className="mb-3 size-8 text-foreground" />
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{heading}</h1>
              <FieldDescription className="text-center sm:text-base">{subheading}</FieldDescription>
            </div>

            {notice && (
              <div className="rounded-lg border border-border bg-[var(--fy-soft)] px-3 py-2 text-xs font-medium text-[var(--fy-text)]">
                {notice}
              </div>
            )}
            {error && <FieldError>{error}</FieldError>}

            <Field>
              <FieldLabel htmlFor="email">Email or phone</FieldLabel>
              <Input
                id="email"
                name="email"
                type="text"
                autoComplete="username"
                spellCheck={false}
                placeholder="name@company.com"
                value={idValue}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  onIdentifierChange ? onIdentifierChange(e.target.value) : setLocalIdentifier(e.target.value)
                }
                required
              />
            </Field>

            <Field>
              <div className="flex items-center">
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <button
                  type="button"
                  onClick={() => setActiveMode("forgot")}
                  className="ml-auto inline-block text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:text-sm"
                >
                  Forgot your password?
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="pr-9"
                  value={pwdValue}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    onPasswordChange ? onPasswordChange(e.target.value) : setLocalPassword(e.target.value)
                  }
                  required
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((cur) => !cur)}
                  className="absolute top-1/2 right-1 z-10 -translate-y-1/2 text-muted-foreground active:-translate-y-1/2"
                >
                  {showPassword ? <EyeClosed className="size-4" /> : <Eye className="size-4" />}
                </Button>
              </div>
            </Field>

            {onRememberMeChange && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onRememberMeChange(e.target.checked)}
                  className="size-3.5 rounded border-input accent-primary"
                />
                <span>Keep me signed in</span>
              </label>
            )}

            <Field className="mt-1">
              <Button type="submit" size="lg" disabled={loading} className="disabled:opacity-95">
                {loading ? <LoadingState label="Signing in" variant="Drive" tone="primary" /> : "Login"}
              </Button>
            </Field>

            {ssoEnabled && (
              <OAuthButtons
                appleEnabled={appleSsoEnabled}
                googleSsoHref={googleSsoHref}
                appleSsoHref={appleSsoHref}
                googleLabel={googleSsoLabel}
                loading={loading}
              />
            )}
          </FieldGroup>
        </form>
      )}

      {activeMode === "register" && (
        <form onSubmit={onRegisterSubmit ?? ((e) => e.preventDefault())}>
          <FieldGroup>
            <div className="flex flex-col items-center gap-1 text-center">
              <ClearbookLogo className="mb-3 size-8 text-foreground" />
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{heading}</h1>
              <FieldDescription className="text-center text-sm">{subheading}</FieldDescription>
            </div>

            {notice && (
              <div className="rounded-lg border border-border bg-[var(--fy-soft)] px-3 py-2 text-xs font-medium text-[var(--fy-text)]">
                {notice}
              </div>
            )}
            {error && <FieldError>{error}</FieldError>}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="reg-name">Full name</FieldLabel>
                <Input
                  id="reg-name"
                  type="text"
                  placeholder="Alex Morgan"
                  value={fullName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onFullNameChange?.(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reg-store">Store name</FieldLabel>
                <Input
                  id="reg-store"
                  type="text"
                  placeholder="Acme Commerce"
                  value={storeName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onStoreNameChange?.(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="reg-email">Email</FieldLabel>
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onEmailChange?.(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reg-phone">Phone (optional)</FieldLabel>
                <Input
                  id="reg-phone"
                  type="tel"
                  placeholder="+1 555 0100"
                  value={phone}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onPhoneChange?.(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="reg-password">Password</FieldLabel>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Min 6 chars"
                    className="pr-9"
                    value={pwdValue}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      onPasswordChange ? onPasswordChange(e.target.value) : setLocalPassword(e.target.value)
                    }
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((cur) => !cur)}
                    className="absolute top-1/2 right-1 z-10 -translate-y-1/2 text-muted-foreground active:-translate-y-1/2"
                  >
                    {showPassword ? <EyeClosed className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="reg-confirm">Confirm</FieldLabel>
                <Input
                  id="reg-confirm"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Repeat"
                  value={confirmPassword}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onConfirmPasswordChange?.(e.target.value)}
                  required
                />
              </Field>
            </div>

            <Field className="mt-1">
              <Button type="submit" size="lg" disabled={loading} className="disabled:opacity-95">
                {loading ? <LoadingState label="Creating account" variant="Dots" tone="primary" /> : "Create Account"}
              </Button>
            </Field>

            {ssoEnabled && (
              <OAuthButtons
                appleEnabled={appleSsoEnabled}
                googleSsoHref={googleSsoHref}
                appleSsoHref={appleSsoHref}
                googleLabel={googleSsoLabel}
                loading={loading}
              />
            )}
          </FieldGroup>
        </form>
      )}

      {activeMode === "forgot" && (
        <FieldGroup>
          <div className="flex flex-col items-center gap-1 text-center">
            <ClearbookLogo className="mb-3 size-8 text-foreground" />
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{heading}</h1>
            <FieldDescription className="text-center text-sm">{subheading}</FieldDescription>
          </div>

          {error && <FieldError>{error}</FieldError>}
          {notice && (
            <div className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs font-medium text-foreground">
              {notice}
            </div>
          )}

          <form onSubmit={onForgotSubmit ?? ((e) => e.preventDefault())} className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor="reset-id">Email or phone</FieldLabel>
              <Input
                id="reset-id"
                type="text"
                placeholder="you@company.com"
                value={resetIdentifier}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => onResetIdentifierChange?.(e.target.value)}
                required
              />
            </Field>
            <Button type="submit" size="lg" disabled={loading} className="disabled:opacity-95">
              {loading ? <LoadingState label="Requesting token" variant="Orbit" tone="primary" /> : "Request Reset Token"}
            </Button>
          </form>

          {resetRequested && (
            <form onSubmit={onResetConfirmSubmit ?? ((e) => e.preventDefault())} className="flex flex-col gap-3 border-t border-border pt-3">
              <Field>
                <FieldLabel htmlFor="reset-token">Reset token</FieldLabel>
                <Input
                  id="reset-token"
                  type="text"
                  placeholder="Paste reset token"
                  value={resetToken}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onResetTokenChange?.(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="reset-new-password">New password (min 6 chars)</FieldLabel>
                <Input
                  id="reset-new-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={resetNewPassword}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onResetNewPasswordChange?.(e.target.value)}
                  required
                />
              </Field>
              <Button type="submit" size="lg" disabled={loading} className="disabled:opacity-95">
                {loading ? <LoadingState label="Updating password" variant="Drive" tone="primary" /> : "Update Password"}
              </Button>
            </form>
          )}
        </FieldGroup>
      )}

      <FieldDescription className="px-0 text-center sm:px-4">
        {activeMode === "signin" ? (
          <>
            Don&rsquo;t have an account?{" "}
            <button
              type="button"
              onClick={() => setActiveMode("register")}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Sign up
            </button>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <button
              type="button"
              onClick={() => setActiveMode("signin")}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Sign in
            </button>
          </>
        )}
      </FieldDescription>

      {footerNote && <div className="text-center text-xs text-muted-foreground">{footerNote}</div>}
    </div>
  );
}

export interface HexuiLogin3Props extends LoginFormProps {
  backgroundImageSrc?: string;
  backgroundAlt?: string;
  brandSlot?: React.ReactNode;
  sideContent?: React.ReactNode;
}

export default function HexuiLogin3({
  backgroundImageSrc = DEFAULT_LOGIN_BACKGROUND,
  backgroundAlt = "Background",
  brandSlot,
  sideContent,
  ...formProps
}: HexuiLogin3Props = {}) {
  return (
    <div className="grid min-h-svh w-full bg-background text-foreground lg:grid-cols-10">
      <div className="col-span-1 flex flex-col items-center justify-center px-6 py-10 lg:col-span-4">
        {brandSlot && <div className="mb-6 w-full max-w-sm">{brandSlot}</div>}
        <div className="w-full max-w-sm">
          <LoginForm {...formProps} />
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-muted lg:col-span-6 lg:block">
        {sideContent ? (
          sideContent
        ) : (
          <img
            width={1500}
            height={1600}
            src={backgroundImageSrc}
            alt={backgroundAlt}
            className="absolute inset-0 h-full w-full object-cover dark:brightness-[0.2] dark:grayscale"
          />
        )}
      </div>
    </div>
  );
}
