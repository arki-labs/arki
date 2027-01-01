'use client';

import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';

import type { Icon } from '@arki/icons/phosphor';
import {
  AppleLogo,
  CheckCircle,
  CircleNotch,
  EnvelopeSimpleOpen,
  FacebookLogo,
  GithubLogo,
  GoogleLogo,
  WindowsLogo,
} from '@arki/icons/phosphor';
import { Button } from '@arki/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@arki/ui/card';
import { cn } from '@arki/ui/cn';
import { Input } from '@arki/ui/input';
import { Label } from '@arki/ui/label';

import type { SocialMethod } from '../definition.js';
import type { engineClient } from './form-helpers.js';
import type { SignInFormOptions, SignInHandlers, SignInRefusal } from './use-sign-in-form.js';
import { is } from '@arki/schema';
import { z } from 'zod';

import { SignInRefused } from '../boundary-failures.js';
import { AUTH_ERROR_CODES, AuthError } from '../errors.js';
import { useSignInForm } from './use-sign-in-form.js';

export type { SignInFormSource, SignInHandlers, SignInLocalization, SignInRefusal } from './use-sign-in-form.js';

/**
 * Reusable, brand-neutral sign-in form shared across every Arki app. It is one skin over
 * {@link useSignInForm}; an app that wants its own markup calls the hook instead.
 *
 * Email-first, magic-link-by-default. The password field is revealed *in
 * place* (no navigation) when the user opts into password sign-in, so a
 * typed email is preserved across the transition. Which controls render is
 * driven entirely by the app's auth `definition` (the same object the server
 * boots from), so no dead buttons ever appear.
 *
 * Security: there is intentionally no pre-submit "does this email have a
 * password?" lookup — that would leak account existence (email enumeration).
 * The form only branches *after* the user submits, and surfaces generic
 * errors.
 */

const SOCIAL_PROVIDERS: Record<SocialMethod, { label: string; Icon: Icon }> = {
  google: { label: 'Google', Icon: GoogleLogo },
  apple: { label: 'Apple', Icon: AppleLogo },
  microsoft: { label: 'Microsoft', Icon: WindowsLogo },
  facebook: { label: 'Facebook', Icon: FacebookLogo },
  github: { label: 'GitHub', Icon: GithubLogo },
};

/** Renders a "…{email}…" template with the address emphasised inline. */
function renderSentDescription(template: string, email: string): ReactNode {
  const parts = template.split('{email}');
  if (parts.length === 1) return template;
  return parts.map((part, index) => (
    <span key={index}>
      {part}
      {index < parts.length - 1 ? <strong className="font-medium text-foreground">{email}</strong> : null}
    </span>
  ));
}

export type SignInFormProps = SignInFormOptions & {
  /** Route for the "Forgot password?" link. Hidden when omitted. */
  forgotPasswordTo?: string;
  /** Replaces the default title/description header entirely. */
  header?: ReactNode;
  /** Rendered below the card body (e.g. a "Sign up" link). */
  footer?: ReactNode;
  className?: string;
};

function Spinner() {
  return <CircleNotch className="size-4 animate-spin" aria-hidden />;
}

export function SignInForm({ forgotPasswordTo, header, footer, className, ...options }: SignInFormProps) {
  const {
    localization: l,
    methods,
    mode,
    canSwitchMode: bothModes,
    passwordOpen,
    hasEmailAuth,
    submitLabel: primaryLabel,
    email,
    setEmail,
    password,
    setPassword,
    status,
    busy,
    error,
    socialPending,
    resendIn,
    resent,
    ids: { email: emailId, password: passwordId },
    sentHeadingRef,
    submit: handleSubmit,
    switchMode,
    resend: handleResend,
    changeEmail: resetToForm,
    signInWithSocial: handleSocial,
  } = useSignInForm(options);
  const canPassword = methods.password;

  return (
    <Card className={cn('w-full', className)}>
      {status === 'sent' ? null : (
        <CardHeader>
          {header ?? (
            <>
              <CardTitle>{l.title}</CardTitle>
              {l.description ? <CardDescription>{l.description}</CardDescription> : null}
            </>
          )}
        </CardHeader>
      )}

      <CardContent className="flex flex-col gap-4">
        {status === 'sent' ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center" role="status" data-slot="auth-sent">
            <span
              className="flex size-16 items-center justify-center text-foreground"
              data-slot="auth-sent-glyph"
              aria-hidden
            >
              <EnvelopeSimpleOpen className="size-11" />
            </span>
            <div className="space-y-2">
              <h2
                ref={sentHeadingRef}
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight outline-none"
                data-slot="auth-sent-title"
              >
                {l.magicLinkSentTitle}
              </h2>
              <p className="mx-auto max-w-[38ch] text-sm text-muted-foreground" data-slot="auth-sent-body">
                {renderSentDescription(l.magicLinkSentDescription, email.trim())}
              </p>
            </div>
            <div
              className="flex flex-col items-center gap-2.5 text-sm text-muted-foreground"
              data-slot="auth-sent-meta"
            >
              {resent ? (
                <span className="inline-flex items-center gap-1.5" data-slot="auth-sent-resent">
                  <CheckCircle className="size-4 text-primary" weight="fill" aria-hidden />
                  {l.magicLinkResentConfirmation}
                </span>
              ) : resendIn > 0 ? (
                <span>
                  {l.magicLinkResendPrompt}{' '}
                  <span className="tabular-nums">
                    {l.magicLinkResendCountdown.replace('{seconds}', String(resendIn))}
                  </span>
                </span>
              ) : (
                <span>
                  {l.magicLinkResendPrompt}{' '}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2 transition-opacity hover:opacity-70"
                    data-slot="auth-sent-link"
                    onClick={handleResend}
                  >
                    {l.magicLinkResendAction}
                  </button>
                </span>
              )}
              <span>
                {l.changeEmailPrompt}{' '}
                <button
                  type="button"
                  className="font-medium underline underline-offset-2 transition-opacity hover:opacity-70"
                  data-slot="auth-sent-link"
                  onClick={resetToForm}
                >
                  {l.changeEmailAction}
                </button>
              </span>
            </div>
          </div>
        ) : (
          <>
            {error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}

            {hasEmailAuth ? (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
                <div className="space-y-2">
                  <Label htmlFor={emailId}>{l.email}</Label>
                  <Input
                    id={emailId}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={l.emailPlaceholder}
                    value={email}
                    disabled={busy}
                    onChange={event => setEmail(event.target.value)}
                  />
                </div>

                {canPassword ? (
                  <div
                    className={cn(
                      'grid transition-all duration-300 ease-out motion-reduce:transition-none',
                      passwordOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                    )}
                  >
                    <div className="overflow-hidden">
                      <div className="space-y-2 pt-px">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor={passwordId}>{l.password}</Label>
                          {forgotPasswordTo ? (
                            <Link
                              to={forgotPasswordTo}
                              tabIndex={passwordOpen ? 0 : -1}
                              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                            >
                              {l.forgotPassword}
                            </Link>
                          ) : null}
                        </div>
                        <Input
                          id={passwordId}
                          type="password"
                          autoComplete="current-password"
                          placeholder={l.passwordPlaceholder}
                          value={password}
                          disabled={!passwordOpen || busy}
                          tabIndex={passwordOpen ? 0 : -1}
                          aria-hidden={!passwordOpen}
                          onChange={event => setPassword(event.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                ) : null}

                <Button type="submit" className="w-full" size="lg" disabled={busy} aria-busy={status === 'submitting'}>
                  {status === 'submitting' ? <Spinner /> : primaryLabel}
                </Button>

                {bothModes ? (
                  <div className="text-center">
                    {mode === 'magic-link' ? (
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        disabled={busy}
                        onClick={() => switchMode('password')}
                      >
                        {l.usePasswordToggle}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        disabled={busy}
                        onClick={() => switchMode('magic-link')}
                      >
                        {l.useMagicLinkToggle}
                      </Button>
                    )}
                  </div>
                ) : null}
              </form>
            ) : null}

            {methods.social.length > 0 ? (
              <>
                {hasEmailAuth ? (
                  <div className="flex items-center gap-3">
                    <span className="h-px flex-1 bg-border" />
                    <span className="text-xs text-muted-foreground">{l.orContinueWith}</span>
                    <span className="h-px flex-1 bg-border" />
                  </div>
                ) : null}

                <div className="flex flex-col gap-2">
                  {methods.social.map(provider => {
                    const meta = SOCIAL_PROVIDERS[provider];
                    const Icon = meta.Icon;
                    return (
                      <Button
                        key={provider}
                        type="button"
                        variant="outline"
                        size="lg"
                        className="w-full"
                        disabled={busy}
                        aria-busy={socialPending === provider}
                        onClick={() => handleSocial(provider)}
                      >
                        {socialPending === provider ? <Spinner /> : <Icon className="size-4" aria-hidden />}
                        {l.signInWith} {meta.label}
                      </Button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </>
        )}

        {footer ? <div className="text-center text-sm text-muted-foreground">{footer}</div> : null}
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Auth-client adapter                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The `error` of an engine sign-in call, taken from the client `createAuthClient` returns, so it
 * cannot drift from it: `null` on success, else `status` (the HTTP status) and `code` (the
 * engine's error code, such as `EMAIL_NOT_VERIFIED`). The server's `message` is not read.
 */
type EngineSignInError = Awaited<ReturnType<typeof engineClient.signIn.email<{ throw: false }>>>['error'];

/** The part of a sign-in call result the adapter reads. `data` is read only to spot a pending second factor. */
type AuthClientResult = { readonly error: EngineSignInError; readonly data?: unknown };

/**
 * The engine's `twoFactor` plugin answers a password sign-in that still needs a code with this
 * body, and its client plugin opens the code page. Navigating to `redirectTo` as well would race
 * that and land the user, still signed out, back on the sign-in page.
 */
const secondFactorPendingSchema = z.object({ twoFactorRedirect: z.literal(true) });

/**
 * Structural subset of a better-auth client the adapter needs. Methods use
 * method syntax (not arrow properties) so parameter checking is bivariant —
 * an app's concrete client (with a narrower `provider` union and extra
 * optional args) stays assignable without `any` or unsafe casts.
 */
export type SignInCapableAuthClient = {
  signIn: {
    email(params: { email: string; password: string; callbackURL?: string }): Promise<AuthClientResult>;
    /** Absent when the definition does not enable magic links. */
    magicLink?(params: { email: string; callbackURL?: string; errorCallbackURL?: string }): Promise<AuthClientResult>;
    social(params: { provider: SocialMethod; callbackURL?: string; errorCallbackURL?: string }): Promise<AuthClientResult>;
  };
};

export type SignInHandlerOptions = {
  /** Where to send the user after a successful sign-in. */
  redirectTo: string;
  /**
   * Called after a successful password sign-in. Defaults to a full-document
   * navigation to `redirectTo` so the SSR session cookie is picked up.
   */
  onSignedIn?: () => void;
  /**
   * Where a magic link or a social sign-in that fails lands, such as the app's sign-in page.
   * The engine adds `?error=…` (an expired or used link, a cancelled provider). Without it the
   * engine's own error page shows.
   */
  errorTo?: string;
};

/** The reason a better-auth error means, from its HTTP status and code (the same map as the server's `failureOf`). */
function refusalReason(error: NonNullable<AuthClientResult['error']>): SignInRefusal['data']['reason'] {
  if (error.status === 429) return 'rateLimited';
  if (error.status === 401) return 'credentials';
  if (error.status === 403 && error.code === 'EMAIL_NOT_VERIFIED') return 'unverified';
  return 'unknown';
}

/** `undefined` when the call succeeded, else the refusal for its error. */
function refusalOf(result: AuthClientResult): SignInRefusal | undefined {
  return result.error ? SignInRefused({ reason: refusalReason(result.error) }) : undefined;
}

/**
 * Wires a better-auth client to {@link SignInHandlers}. Pass the result as
 * the `handlers` prop of {@link SignInForm}.
 */
export function createSignInHandlers(
  authClient: SignInCapableAuthClient,
  { redirectTo, onSignedIn, errorTo }: SignInHandlerOptions,
): SignInHandlers {
  const signedIn = onSignedIn ?? (() => window.location.assign(redirectTo));
  // Left out when unset, so the engine keeps its default error page.
  const onError = errorTo === undefined ? {} : { errorCallbackURL: errorTo };

  return {
    onMagicLink: async email => {
      if (authClient.signIn.magicLink === undefined) {
        throw new AuthError(AUTH_ERROR_CODES.methodNotEnabled, 'Magic-link sign-in is not enabled.');
      }
      return refusalOf(await authClient.signIn.magicLink({ email, callbackURL: redirectTo, ...onError }));
    },
    onPasswordSignIn: async (email, password) => {
      const result = await authClient.signIn.email({ email, password, callbackURL: redirectTo });
      const refused = refusalOf(result);
      if (refused === undefined && !is(result.data, secondFactorPendingSchema)) signedIn();
      return refused;
    },
    onSocialSignIn: async provider => {
      return refusalOf(await authClient.signIn.social({ provider, callbackURL: redirectTo, ...onError }));
    },
  };
}
