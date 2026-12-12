"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginSchema } from "@/lib/validations/auth";
import { MISSING_SUPABASE_ENV_MESSAGE } from "@/lib/env";
import {
  describeAuthError,
  describeOAuthInitError,
  GOOGLE_SETUP_MESSAGE,
  OAUTH_CALLBACK_PATH,
} from "@/lib/oauth";
import { hardNavigate } from "@/lib/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LoginFormProps {
  isConfigured: boolean;
  signupEnabled: boolean;
  googleEnabled?: boolean | null;
  authErrorCode?: string | null;
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.6v3h3.86c2.26-2.09 3.56-5.17 3.56-8.84Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a11.99 11.99 0 0 0 0 10.76l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  );
}

export function LoginForm({
  isConfigured,
  signupEnabled,
  googleEnabled = null,
  authErrorCode = null,
}: LoginFormProps) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(() =>
    describeAuthError(authErrorCode)
  );
  const [fieldErrors, setFieldErrors] = React.useState<{
    email?: string;
    password?: string;
  }>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    if (!isConfigured) {
      setErrorMessage(MISSING_SUPABASE_ENV_MESSAGE);
      return;
    }

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flattened.email?.[0],
        password: flattened.password?.[0],
      });
      setErrorMessage(
        flattened.email?.[0] ?? flattened.password?.[0] ?? "Please check your credentials."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        setErrorMessage(error.message || "Invalid email or password.");
        setIsSubmitting(false);
        return;
      }

      // Hard navigation: the server must receive the freshly written session
      // cookies in a single document request. A soft replace()+refresh() races
      // the pending navigation and can render the previous (unauthenticated)
      // route payload.
      hardNavigate("/queue");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to sign in right now. Please try again."
      );
      setIsSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setErrorMessage(null);
    setFieldErrors({});

    if (!isConfigured) {
      setErrorMessage(MISSING_SUPABASE_ENV_MESSAGE);
      return;
    }

    if (googleEnabled === false) {
      setErrorMessage(GOOGLE_SETUP_MESSAGE);
      return;
    }

    setIsGoogleLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}${OAUTH_CALLBACK_PATH}`,
          queryParams: { prompt: "select_account" },
        },
      });

      if (error) {
        setErrorMessage(describeOAuthInitError(error.message));
        setIsGoogleLoading(false);
      }
      // On success the browser is redirected to Google; keep the spinner.
    } catch (error) {
      setErrorMessage(
        describeOAuthInitError(error instanceof Error ? error.message : "")
      );
      setIsGoogleLoading(false);
    }
  }

  const isBusy = isSubmitting || isGoogleLoading;

  return (
    <div className="w-full max-w-[360px] mx-auto">
      <div className="flex flex-col items-center text-center mb-8">
        <BrandLogo variant="dark" className="mb-4 h-10 w-10" />
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-950">
          Welcome to TriageOS
        </h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Sign in to your support operations workspace
        </p>
      </div>

      {!isConfigured && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="space-y-1">
            <p className="font-medium">Supabase is not configured</p>
            <p className="text-amber-800/90 leading-relaxed">
              {MISSING_SUPABASE_ENV_MESSAGE}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="agent@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            hasError={Boolean(fieldErrors.email)}
            disabled={isBusy}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hasError={Boolean(fieldErrors.password)}
              disabled={isBusy}
              className="pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:text-slate-700 cursor-pointer"
              aria-label={showPassword ? "Hide password" : "Show password"}
              tabIndex={-1}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 text-xs font-medium text-red-600"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="leading-relaxed">{errorMessage}</span>
          </div>
        )}

        <Button
          type="submit"
          disabled={isBusy}
          className="w-full h-10 mt-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Signing in...
            </>
          ) : (
            "Continue"
          )}
        </Button>
      </form>

      <div className="my-5 flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-slate-200" />
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          or
        </span>
        <span className="h-px flex-1 bg-slate-200" />
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={handleGoogleSignIn}
        disabled={isBusy}
        className="w-full h-10"
        data-testid="google-signin-button"
      >
        {isGoogleLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Redirecting to Google...
          </>
        ) : (
          <>
            <GoogleIcon className="h-4 w-4" />
            Continue with Google
          </>
        )}
      </Button>

      {googleEnabled === false && (
        <p
          className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900"
          role="status"
        >
          Google sign-in is not enabled for this Supabase project yet. See{" "}
          <span className="font-medium">docs/google-oauth-setup.md</span> to
          configure it, or continue with email and password.
        </p>
      )}

      {signupEnabled ? (
        <p className="mt-6 text-center text-xs text-slate-500">
          Don&apos;t have an account?{" "}
          <Link
            href="/signup"
            className="font-medium text-slate-900 hover:underline underline-offset-4"
          >
            Sign up
          </Link>
        </p>
      ) : (
        <p className="mt-6 text-center text-xs text-slate-400">
          Access is restricted to provisioned Support Agents and Support Leads.
        </p>
      )}
    </div>
  );
}
