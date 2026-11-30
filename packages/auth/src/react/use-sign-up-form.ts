'use client';

import type { FormEvent } from 'react';
import { useState } from 'react';

import { isFailure } from '@arki/failure';

import type { SignUpHandlers, SignUpRefusal } from './account-handlers.js';
import { PASSWORD_MIN_LENGTH } from '../constants.js';
import { fill, thrownMessage, useFocusOnMount } from './form-helpers.js';

const DEFAULT_SIGN_UP_LOCALIZATION = {
  title: 'Create an account',
  /** Optional sub-title under the title. */
  description: '',
  name: 'Name',
  namePlaceholder: 'Ada Lovelace',
  email: 'Email',
  emailPlaceholder: 'you@example.com',
  password: 'Password',
  passwordPlaceholder: '••••••••',
  /** `{min}` is replaced with the shortest password allowed. */
  passwordHint: 'At least {min} characters.',
  submitAction: 'Create account',
  /** Shown when the account is made and the email must be verified before signing in. */
  doneTitle: 'Check your inbox',
  /** `{email}` is replaced with the address the verify link went to. */
  doneDescription: 'We sent a link to {email}. Open it to confirm your address.',
  nameRequired: 'Enter your name.',
  emailRequired: 'Enter your email address.',
  /** `{min}` is replaced with the shortest password allowed. */
  passwordTooShort: 'Use at least {min} characters.',
  emailTakenError: 'This email already has an account. Sign in instead.',
  notInvitedError: 'Sign-up is by invitation only.',
  weakPasswordError: 'Choose a different password.',
  rateLimitedError: 'Too many attempts. Wait a moment and try again.',
  genericError: 'Something went wrong. Please try again.',
};

/** The texts of the sign-up form. Every key has a plain-English default; pass only the ones you change. */
export type SignUpLocalization = typeof DEFAULT_SIGN_UP_LOCALIZATION;

/** The ids of the inputs. Give them to your inputs and labels. Its keys are the form's fields. */
const SIGN_UP_FIELD_IDS = { name: 'sign-up-name', email: 'sign-up-email', password: 'sign-up-password' } as const;

type SignUpField = keyof typeof SIGN_UP_FIELD_IDS;

/** The field a server refusal belongs to, so the skin shows it there; `null` is a form-wide error. */
const REFUSAL_FIELD = {
  emailTaken: 'email',
  weakPassword: 'password',
  notInvited: null,
  rateLimited: null,
  unknown: null,
} as const satisfies Record<SignUpRefusal['data']['reason'], SignUpField | null>;

/** What `useSignUpForm` reads: the handlers, and optional texts and password length. */
export type SignUpFormOptions = {
  handlers: SignUpHandlers;
  localization?: Partial<SignUpLocalization>;
  /** The shortest password the form accepts before calling the server. Default 8, the server's own. */
  minPasswordLength?: number;
};

/**
 * Every piece of state and every action of a sign-up form, without markup. Draw your own form from
 * it; it keeps the rules: the checks before the server is called, the text and field of each
 * refusal, and the focus move to the "check your inbox" view.
 *
 * Give `ids.*` to the inputs and labels, put `error` next to the `errorField` input (with
 * `aria-invalid`), and give `doneHeadingRef` to the heading of the done view.
 */
export function useSignUpForm({ handlers, localization, minPasswordLength = PASSWORD_MIN_LENGTH }: SignUpFormOptions) {
  const l = { ...DEFAULT_SIGN_UP_LOCALIZATION, ...localization };

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<SignUpField | null>(null);

  const busy = status === 'submitting';
  const passwordLongEnough = password.length >= minPasswordLength;
  const doneHeadingRef = useFocusOnMount();

  function fail(message: string, field: SignUpField | null) {
    setError(message);
    setErrorField(field);
  }

  /** The text for a refusal a handler returned: by its reason, never the server's own words. */
  function refusalMessage(refusal: SignUpRefusal): string {
    const messages = {
      emailTaken: l.emailTakenError,
      notInvited: l.notInvitedError,
      weakPassword: l.weakPasswordError,
      rateLimited: l.rateLimitedError,
      unknown: l.genericError,
    } as const satisfies Record<SignUpRefusal['data']['reason'], string>;
    return messages[refusal.data.reason];
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setErrorField(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) return fail(l.nameRequired, 'name');
    if (!trimmedEmail) return fail(l.emailRequired, 'email');
    if (!passwordLongEnough) return fail(fill(l.passwordTooShort, { min: minPasswordLength }), 'password');

    try {
      setStatus('submitting');
      const refused = await handlers.onSignUp({ name: trimmedName, email: trimmedEmail, password });
      if (isFailure(refused)) {
        fail(refusalMessage(refused), REFUSAL_FIELD[refused.data.reason]);
        setStatus('idle');
        return;
      }
      // Signed in: the handler navigates away. Verification first: the done view says so.
      setStatus('done');
    } catch (error_) {
      fail(thrownMessage(error_, l.genericError), null);
      setStatus('idle');
    }
  }

  return {
    /** The text, with the app's overrides merged over the defaults. */
    localization: l,
    name,
    setName,
    email,
    setEmail,
    password,
    setPassword,
    /** `'done'`: the account is made; show the "check your inbox" view. */
    status,
    /** A submit is running: disable the controls. */
    busy,
    /** The text to show for the last failure, or `null`. */
    error,
    /** The input the error belongs to (show it there, set `aria-invalid`), or `null` for a form-wide error. */
    errorField,
    ids: SIGN_UP_FIELD_IDS,
    minPasswordLength,
    /** The password meets `minPasswordLength`: a skin can tick its hint. */
    passwordLongEnough,
    doneHeadingRef,
    /** Form submit handler: checks the fields, then makes the account. */
    submit,
  };
}

/** What `useSignUpForm` returns, for skins split into several components. */
export type SignUpFormState = ReturnType<typeof useSignUpForm>;
