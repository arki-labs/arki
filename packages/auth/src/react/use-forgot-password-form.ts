'use client';

import type { FormEvent } from 'react';
import { useState } from 'react';

import { isFailure } from '@arki/failure';

import type { PasswordResetHandlers, PasswordResetRefusal } from './account-handlers.js';
import { thrownMessage, useFocusOnMount, useResendCountdown } from './form-helpers.js';

const DEFAULT_FORGOT_PASSWORD_LOCALIZATION = {
  title: 'Reset your password',
  description: 'Enter your email and we will send you a link to choose a new password.',
  email: 'Email',
  emailPlaceholder: 'you@example.com',
  emailRequired: 'Enter your email address.',
  submitAction: 'Send reset link',
  sentTitle: 'Check your inbox',
  /** `{email}` is replaced with the address typed. It never says whether that address has an account. */
  sentDescription: 'If {email} has an account, we sent it a link to reset the password.',
  /** Lead-in before the resend countdown or action, e.g. "Didn't get it?". */
  resendPrompt: "Didn't get it?",
  /** `{seconds}` is replaced with the remaining cooldown. */
  resendCountdown: 'Resend in {seconds}s',
  resendAction: 'Resend link',
  resentConfirmation: 'Sent again — give it a minute to arrive.',
  changeEmailPrompt: 'Wrong email?',
  changeEmailAction: 'Change it',
  rateLimitedError: 'Too many attempts. Wait a moment and try again.',
  genericError: 'Something went wrong. Please try again.',
};

/** The texts of the forgot-password form. Pass only the ones you change. */
export type ForgotPasswordLocalization = typeof DEFAULT_FORGOT_PASSWORD_LOCALIZATION;

/** The id of the email input. Give it to your input and label. */
const FORGOT_PASSWORD_FIELD_IDS = { email: 'forgot-password-email' } as const;

/** What `useForgotPasswordForm` reads: the handlers and optional texts. */
export type ForgotPasswordFormOptions = {
  handlers: PasswordResetHandlers;
  localization?: Partial<ForgotPasswordLocalization>;
};

/**
 * Every piece of state and every action of a "forgot your password?" form, without markup. It
 * keeps the rules: the email check, the same answer for every address, the resend cooldown and the
 * focus move to the "check your inbox" view (give it `sentHeadingRef`).
 */
export function useForgotPasswordForm({ handlers, localization }: ForgotPasswordFormOptions) {
  const l = { ...DEFAULT_FORGOT_PASSWORD_LOCALIZATION, ...localization };

  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const countdown = useResendCountdown(status === 'sent');
  const sentHeadingRef = useFocusOnMount();

  const busy = status === 'submitting';

  /** The text for a refusal: a request is only ever refused for too many attempts or a fault. */
  function refusalMessage(refusal: PasswordResetRefusal): string {
    const messages = {
      rateLimited: l.rateLimitedError,
      invalidToken: l.genericError,
      weakPassword: l.genericError,
      unknown: l.genericError,
    } as const satisfies Record<PasswordResetRefusal['data']['reason'], string>;
    return messages[refusal.data.reason];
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
      const refused = await handlers.onRequestReset(trimmedEmail);
      if (isFailure(refused)) {
        setError(refusalMessage(refused));
        setStatus('idle');
        return;
      }
      countdown.start();
      setStatus('sent');
    } catch (error_) {
      setError(thrownMessage(error_, l.genericError));
      setStatus('idle');
    }
  }

  async function resend() {
    try {
      const refused = await handlers.onRequestReset(email.trim());
      if (isFailure(refused)) {
        setError(refusalMessage(refused));
        return;
      }
      countdown.markResent();
    } catch (error_) {
      setError(thrownMessage(error_, l.genericError));
    }
  }

  /** Leaves the "sent" view for the form, keeping the typed email. */
  function changeEmail() {
    setStatus('idle');
    setError(null);
    countdown.clear();
  }

  return {
    /** The text, with the app's overrides merged over the defaults. */
    localization: l,
    email,
    setEmail,
    /** `'sent'`: show the "check your inbox" view. */
    status,
    /** A submit is running: disable the controls. */
    busy,
    /** The text to show for the last failure, or `null`. */
    error,
    ids: FORGOT_PASSWORD_FIELD_IDS,
    /** Form submit handler: checks the email, then asks for the link. */
    submit,
    /** Seconds left before a resend is allowed; `0` shows the resend action. */
    resendIn: countdown.resendIn,
    /** The link was sent again: show the confirmation instead of the resend action. */
    resent: countdown.resent,
    resend,
    changeEmail,
    sentHeadingRef,
  };
}

/** What `useForgotPasswordForm` returns, for skins split into several components. */
export type ForgotPasswordFormState = ReturnType<typeof useForgotPasswordForm>;
