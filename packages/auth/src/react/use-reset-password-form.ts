'use client';

import type { FormEvent } from 'react';
import { useState } from 'react';

import { isFailure } from '@arki/failure';

import type { PasswordResetHandlers, PasswordResetRefusal } from './account-handlers.js';
import { PASSWORD_MIN_LENGTH } from '../constants.js';
import { fill, thrownMessage, useFocusOnMount } from './form-helpers.js';

const DEFAULT_RESET_PASSWORD_LOCALIZATION = {
  title: 'Choose a new password',
  description: '',
  password: 'New password',
  passwordPlaceholder: '••••••••',
  confirm: 'Confirm new password',
  confirmPlaceholder: '••••••••',
  /** `{min}` is replaced with the shortest password allowed. */
  passwordHint: 'At least {min} characters.',
  submitAction: 'Save password',
  doneTitle: 'Password changed',
  doneDescription: 'Sign in with your new password.',
  /** Shown instead of the form when the page has no token in its URL. */
  linkIncompleteTitle: 'This link is incomplete',
  linkIncompleteDescription: 'Open the link from the email again, or ask for a new one.',
  /** `{min}` is replaced with the shortest password allowed. */
  passwordTooShort: 'Use at least {min} characters.',
  passwordsDiffer: 'The passwords do not match.',
  invalidTokenError: 'This link has expired or was already used. Ask for a new one.',
  weakPasswordError: 'Choose a different password.',
  rateLimitedError: 'Too many attempts. Wait a moment and try again.',
  genericError: 'Something went wrong. Please try again.',
};

/** The texts of the reset-password form. Pass only the ones you change. */
export type ResetPasswordLocalization = typeof DEFAULT_RESET_PASSWORD_LOCALIZATION;

/** The ids of the inputs. Give them to your inputs and labels. Its keys are the form's fields. */
const RESET_PASSWORD_FIELD_IDS = { password: 'reset-password-new', confirm: 'reset-password-confirm' } as const;

type ResetPasswordField = keyof typeof RESET_PASSWORD_FIELD_IDS;

/** The field a server refusal belongs to; `null` is a form-wide error. */
const REFUSAL_FIELD = {
  weakPassword: 'password',
  invalidToken: null,
  rateLimited: null,
  unknown: null,
} as const satisfies Record<PasswordResetRefusal['data']['reason'], ResetPasswordField | null>;

/** What `useResetPasswordForm` reads: the handlers, the token from the page URL, optional texts and length. */
export type ResetPasswordFormOptions = {
  handlers: PasswordResetHandlers;
  /** The `token` search param of the page the mailed link landed on; `undefined` when it is missing. */
  token: string | undefined;
  localization?: Partial<ResetPasswordLocalization>;
  /** The shortest password the form accepts before calling the server. Default 8, the server's own. */
  minPasswordLength?: number;
};

/**
 * Every piece of state and every action of the "choose a new password" form the reset link opens,
 * without markup. It keeps the rules: length and match checks before the server is called, the
 * text and field of each refusal, and the focus move to the done view (give it `doneHeadingRef`).
 * When `tokenMissing` is true, show the "link is incomplete" texts instead of the form.
 */
export function useResetPasswordForm({
  handlers,
  token,
  localization,
  minPasswordLength = PASSWORD_MIN_LENGTH,
}: ResetPasswordFormOptions) {
  const l = { ...DEFAULT_RESET_PASSWORD_LOCALIZATION, ...localization };

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<ResetPasswordField | null>(null);
  const doneHeadingRef = useFocusOnMount();

  const busy = status === 'submitting';
  const passwordLongEnough = password.length >= minPasswordLength;
  const passwordsMatch = password === confirm;

  function fail(message: string, field: ResetPasswordField | null) {
    setError(message);
    setErrorField(field);
  }

  /** The text for a refusal a handler returned: by its reason, never the server's own words. */
  function refusalMessage(refusal: PasswordResetRefusal): string {
    const messages = {
      invalidToken: l.invalidTokenError,
      weakPassword: l.weakPasswordError,
      rateLimited: l.rateLimitedError,
      unknown: l.genericError,
    } as const satisfies Record<PasswordResetRefusal['data']['reason'], string>;
    return messages[refusal.data.reason];
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setErrorField(null);

    // A skin shows the "link is incomplete" view instead of the form; a submit anyway gets its text.
    if (token === undefined) return fail(l.linkIncompleteDescription, null);
    if (!passwordLongEnough) return fail(fill(l.passwordTooShort, { min: minPasswordLength }), 'password');
    if (!passwordsMatch) return fail(l.passwordsDiffer, 'confirm');

    try {
      setStatus('submitting');
      const refused = await handlers.onReset(password, token);
      if (isFailure(refused)) {
        fail(refusalMessage(refused), REFUSAL_FIELD[refused.data.reason]);
        setStatus('idle');
        return;
      }
      setStatus('done');
    } catch (error_) {
      fail(thrownMessage(error_, l.genericError), null);
      setStatus('idle');
    }
  }

  return {
    /** The text, with the app's overrides merged over the defaults. */
    localization: l,
    password,
    setPassword,
    confirm,
    setConfirm,
    /** `'done'`: the password is changed; show the done view with a link to sign in. */
    status,
    /** A submit is running: disable the controls. */
    busy,
    /** The text to show for the last failure, or `null`. */
    error,
    /** The input the error belongs to (show it there, set `aria-invalid`), or `null` for a form-wide error. */
    errorField,
    ids: RESET_PASSWORD_FIELD_IDS,
    minPasswordLength,
    passwordLongEnough,
    passwordsMatch,
    /** The page URL has no token: show the "link is incomplete" texts instead of the form. */
    tokenMissing: token === undefined,
    doneHeadingRef,
    /** Form submit handler: checks length and match, then sets the password. */
    submit,
  };
}

/** What `useResetPasswordForm` returns, for skins split into several components. */
export type ResetPasswordFormState = ReturnType<typeof useResetPasswordForm>;
