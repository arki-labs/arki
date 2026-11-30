'use client';

import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';

import { isFailure } from '@arki/failure';

import type { SignInRefused } from '../boundary-failures.js';
import type { AuthDefinition, SocialMethod } from '../definition.js';
import { authCapabilities } from './capabilities.js';

/** Async actions the form delegates to (wired per-app to the auth client). */
export type SignInHandlers = {
  /** Send a magic sign-in link to `email`. Resolves on send. */
  onMagicLink: (email: string) => Promise<void | SignInRefusal>;
  /**
   * Sign in with email + password. On success the handler is responsible for
   * navigating (it typically never resolves because the page redirects).
   */
  onPasswordSignIn: (email: string, password: string) => Promise<void | SignInRefusal>;
  /** Start an OAuth flow. The browser is redirected to the provider. */
  onSocialSignIn: (provider: SocialMethod) => Promise<void | SignInRefusal> | void;
};

/** A refused sign-in, returned by a handler. The form shows the text for its `data.reason`. */
export type SignInRefusal = ReturnType<typeof SignInRefused>;

export type SignInLocalization = {
  title: string;
  /** Optional sub-title under the title. */
  description: string;
  email: string;
  emailPlaceholder: string;
  emailRequired: string;
  password: string;
  passwordPlaceholder: string;
  magicLinkAction: string;
  passwordAction: string;
  usePasswordToggle: string;
  useMagicLinkToggle: string;
  /** Prefix for social buttons, e.g. "Sign in with" + "Google". */
  signInWith: string;
  orContinueWith: string;
  forgotPassword: string;
  magicLinkSentTitle: string;
  /** `{email}` is replaced (and emphasised) with the address linked to. */
  magicLinkSentDescription: string;
  /** Lead-in before the resend countdown / link, e.g. "Didn't get it?". */
  magicLinkResendPrompt: string;
  /** `{seconds}` is replaced with the remaining cooldown, e.g. "Resend in {seconds}s". */
  magicLinkResendCountdown: string;
  /** Resend action shown once the cooldown elapses. */
  magicLinkResendAction: string;
  /** Confirmation after a successful resend. */
  magicLinkResentConfirmation: string;
  /** Lead-in before the change-email action, e.g. "Wrong email?". */
  changeEmailPrompt: string;
  /** Action that returns to the form to edit the email. */
  changeEmailAction: string;
  genericError: string;
  /** Shown when the email or password is wrong. */
  credentialsError: string;
  /** Shown when the account's email is not verified yet. */
  unverifiedError: string;
  /** Shown when too many attempts were made. */
  rateLimitedError: string;
};

const DEFAULT_LOCALIZATION: SignInLocalization = {
  title: 'Sign in',
  description: '',
  email: 'Email',
  emailPlaceholder: 'you@example.com',
  emailRequired: 'Enter your email address.',
  password: 'Password',
  passwordPlaceholder: '••••••••',
  magicLinkAction: 'Send sign-in link',
  passwordAction: 'Sign in',
  usePasswordToggle: 'Sign in with password',
  useMagicLinkToggle: 'Sign in with magic link',
  signInWith: 'Sign in with',
  orContinueWith: 'or continue with',
  forgotPassword: 'Forgot password?',
  magicLinkSentTitle: 'Check your inbox',
  magicLinkSentDescription: 'We sent a sign-in link to {email}.',
  magicLinkResendPrompt: "Didn't get it?",
  magicLinkResendCountdown: 'Resend in {seconds}s',
  magicLinkResendAction: 'Resend link',
  magicLinkResentConfirmation: 'Sent again — give it a minute to arrive.',
  changeEmailPrompt: 'Wrong email?',
  changeEmailAction: 'Change it',
  genericError: 'Something went wrong. Please try again.',
  credentialsError: 'Check your details and try again.',
  unverifiedError: 'Verify your email address first. Check your inbox for the link.',
  rateLimitedError: 'Too many attempts. Wait a moment and try again.',
};

type Mode = 'magic-link' | 'password';
type Status = 'idle' | 'submitting' | 'social' | 'sent';

/** Cooldown before a magic link can be resent, mirroring the design prototype. */
const RESEND_COOLDOWN_SECONDS = 30;

/** The ids of the email and password inputs. Give them to your inputs and labels. */
const FIELD_IDS = { email: 'sign-in-email', password: 'sign-in-password' } as const;

/** What the form renders from: the app's auth definition (the same object the server boots from). */
export type SignInFormSource = { definition: AuthDefinition };

/** What `useSignInForm` reads: the definition, the handlers, and optional text and opening mode. */
export type SignInFormOptions = SignInFormSource & {
  handlers: SignInHandlers;
  localization?: Partial<SignInLocalization>;
  /** Which mode to open in. Clamped to an available mode. */
  initialMode?: Mode;
};

/**
 * Every piece of state and every action of the sign-in form, without markup. `SignInForm` is one
 * skin over it; an app draws its own form from the same object and keeps the same rules: the
 * modes the definition allows, refusal texts by reason, the resend cooldown, focus moves.
 *
 * Give `ids.email` / `ids.password` to the inputs and their labels, and `sentHeadingRef` to the
 * heading of the "check your inbox" view so focus moves there (the change is announced).
 */
export function useSignInForm({ definition, handlers, localization, initialMode }: SignInFormOptions) {
  const l = { ...DEFAULT_LOCALIZATION, ...localization };

  const methods = authCapabilities(definition);
  const canMagicLink = methods.magicLink;
  const canPassword = methods.password;
  const defaultMode: Mode =
    (initialMode && (initialMode === 'password' ? canPassword : canMagicLink) ? initialMode : undefined) ??
    (canMagicLink ? 'magic-link' : 'password');

  const [mode, setMode] = useState<Mode>(defaultMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [socialPending, setSocialPending] = useState<SocialMethod | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [resent, setResent] = useState(false);

  const busy = status === 'submitting' || status === 'social';

  function resolveErrorMessage(err: unknown): string {
    return err instanceof Error && err.message ? err.message : l.genericError;
  }

  /** The text for a refusal a handler returned: by its reason, never the server's own words. */
  function refusalMessage(refusal: SignInRefusal): string {
    const messages = {
      credentials: l.credentialsError,
      unverified: l.unverifiedError,
      rateLimited: l.rateLimitedError,
      unknown: l.genericError,
    } as const satisfies Record<SignInRefusal['data']['reason'], string>;
    return messages[refusal.data.reason];
  }

  // Tick the resend cooldown down while the "check your inbox" state is shown.
  useEffect(() => {
    if (status !== 'sent' || resent || resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn(seconds => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [status, resent, resendIn]);

  // The heading only mounts in the "sent" view, so focusing it on mount announces the change.
  const sentHeadingRef = useCallback((node: HTMLElement | null) => node?.focus(), []);

  function switchMode(next: Mode) {
    if (busy) return;
    setError(null);
    setMode(next);
    if (next === 'password') {
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`#${FIELD_IDS.password}`)?.focus());
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(l.emailRequired);
      return;
    }

    try {
      setStatus('submitting');
      if (mode === 'password' && canPassword) {
        const refused = await handlers.onPasswordSignIn(trimmedEmail, password);
        if (isFailure(refused)) {
          setError(refusalMessage(refused));
          setStatus('idle');
        }
        // On success the handler navigates away; keep the button busy.
        return;
      }
      const refused = await handlers.onMagicLink(trimmedEmail);
      if (isFailure(refused)) {
        setError(refusalMessage(refused));
        setStatus('idle');
        return;
      }
      setResent(false);
      setResendIn(RESEND_COOLDOWN_SECONDS);
      setStatus('sent');
    } catch (error_) {
      setError(resolveErrorMessage(error_));
      setStatus('idle');
    }
  }

  async function signInWithSocial(provider: SocialMethod) {
    if (busy) return;
    setError(null);
    try {
      setStatus('social');
      setSocialPending(provider);
      const refused = await handlers.onSocialSignIn(provider);
      if (isFailure(refused)) {
        setError(refusalMessage(refused));
        setStatus('idle');
        setSocialPending(null);
      }
    } catch (error_) {
      setError(resolveErrorMessage(error_));
      setStatus('idle');
      setSocialPending(null);
    }
  }

  /** Leaves the "sent" view for the form, keeping the typed email. */
  function changeEmail() {
    setStatus('idle');
    setError(null);
    setPassword('');
    setResent(false);
    setResendIn(0);
  }

  async function resend() {
    try {
      const refused = await handlers.onMagicLink(email.trim());
      if (isFailure(refused)) {
        setError(refusalMessage(refused));
        return;
      }
      setResent(true);
    } catch (error_) {
      setError(resolveErrorMessage(error_));
    }
  }

  return {
    /** The text, with the app's overrides merged over the defaults. */
    localization: l,
    /** What the definition turns on: `magicLink`, `password`, the `social` providers in order. */
    methods,
    mode,
    /** Both magic link and password are on, so a mode toggle is worth showing. */
    canSwitchMode: canMagicLink && canPassword,
    /** The password field is in use (password mode, and passwords are on). */
    passwordOpen: mode === 'password' && canPassword,
    /** An email method is on, so the email form is worth showing. */
    hasEmailAuth: canMagicLink || canPassword,
    /** The label of the submit button for the current mode. */
    submitLabel: mode === 'password' ? l.passwordAction : l.magicLinkAction,
    email,
    setEmail,
    password,
    setPassword,
    status,
    /** A submit or a social sign-in is running: disable the controls. */
    busy,
    /** The text to show for the last failure, or `null`. */
    error,
    /** The provider whose sign-in is running, or `null`. */
    socialPending,
    /** Seconds left before a resend is allowed; `0` shows the resend action. */
    resendIn,
    /** The link was sent again: show the confirmation instead of the resend action. */
    resent,
    ids: FIELD_IDS,
    sentHeadingRef,
    /** Form submit handler: sends the magic link or signs in with the password. */
    submit,
    switchMode,
    resend,
    changeEmail,
    signInWithSocial,
  };
}

/** What `useSignInForm` returns, for skins split into several components. */
export type SignInFormState = ReturnType<typeof useSignInForm>;
