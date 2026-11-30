// @vitest-environment jsdom
/**
 * The sign-up, forgot-password and reset-password hooks in tiny skins of their own markup, driven
 * by the real handlers against the real engine on PGlite. Only the countdown test uses plain
 * recording handlers: its fake clock would stall the database.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetPassword } from '@arki/mail/templates/auth';

import type { PasswordResetHandlers, SignUpHandlers } from './account-handlers.js';
import { authTables } from '../__fixtures__/tables.js';
import { defineAuth } from '../definition.js';
import { AUTH_ERROR_CODES, AuthError } from '../errors.js';
import { lastLink, testAuth } from '../testing/index.js';
import { clientOnAuth, tokenOf } from './__fixtures__/client-on-auth.js';
import { createPasswordResetHandlers, createSignUpHandlers } from './account-handlers.js';
import { useForgotPasswordForm } from './use-forgot-password-form.js';
import { useResetPasswordForm } from './use-reset-password-form.js';
import { useSignUpForm } from './use-sign-up-form.js';

const app = { name: 'Notes', key: 'notes' };
/** `onSignedUp` for tests: records the sign-up instead of navigating away. */
const stayed: string[] = [];
const stay = () => {
  stayed.push('signed up');
};
const sendOnly = defineAuth({ app, methods: ['password'], verifyEmail: 'send' });
const requireVerified = defineAuth({ app, methods: ['password'] });
const ada = { name: 'Ada', email: 'ada@notes.test', password: 'correct horse battery' };
const WAIT = { timeout: 10_000 };

/** An input with its label, and the error under it when the error belongs to it. */
function Field(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  type?: string;
}) {
  return (
    <>
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        type={props.type ?? 'text'}
        value={props.value}
        aria-invalid={props.error !== null}
        aria-describedby={props.error === null ? undefined : `${props.id}-error`}
        onChange={event => props.onChange(event.target.value)}
      />
      {props.error === null ? null : <p id={`${props.id}-error`}>{props.error}</p>}
    </>
  );
}

function SignUpSkin({ handlers }: { handlers: SignUpHandlers }) {
  const form = useSignUpForm({ handlers });
  const l = form.localization;
  if (form.status === 'done') {
    return (
      <h1 ref={form.doneHeadingRef} tabIndex={-1}>
        {l.doneTitle}
      </h1>
    );
  }
  const errorOf = (field: typeof form.errorField) => (form.errorField === field ? form.error : null);
  return (
    <form onSubmit={form.submit} aria-label="sign up">
      {form.error !== null && form.errorField === null ? <p role="alert">{form.error}</p> : null}
      <Field id={form.ids.name} label={l.name} value={form.name} onChange={form.setName} error={errorOf('name')} />
      <Field id={form.ids.email} label={l.email} value={form.email} onChange={form.setEmail} error={errorOf('email')} />
      <Field
        id={form.ids.password}
        label={l.password}
        type="password"
        value={form.password}
        onChange={form.setPassword}
        error={errorOf('password')}
      />
      <button type="submit" disabled={form.busy}>
        {l.submitAction}
      </button>
    </form>
  );
}

function ForgotSkin({ handlers }: { handlers: PasswordResetHandlers }) {
  const form = useForgotPasswordForm({ handlers });
  const l = form.localization;
  if (form.status === 'sent') {
    return (
      <section>
        <h1 ref={form.sentHeadingRef} tabIndex={-1}>
          {l.sentTitle}
        </h1>
        <p>{l.sentDescription.replace('{email}', form.email.trim())}</p>
        {form.resent ? (
          <p>{l.resentConfirmation}</p>
        ) : form.resendIn > 0 ? (
          <p>{l.resendCountdown.replace('{seconds}', String(form.resendIn))}</p>
        ) : (
          <button type="button" onClick={form.resend}>
            {l.resendAction}
          </button>
        )}
        <button type="button" onClick={form.changeEmail}>
          {l.changeEmailAction}
        </button>
      </section>
    );
  }
  return (
    <form onSubmit={form.submit} aria-label="forgot password">
      {form.error === null ? null : <p role="alert">{form.error}</p>}
      <label htmlFor={form.ids.email}>{l.email}</label>
      <input id={form.ids.email} value={form.email} onChange={event => form.setEmail(event.target.value)} />
      <button type="submit" disabled={form.busy}>
        {l.submitAction}
      </button>
    </form>
  );
}

function ResetSkin({ handlers, token }: { handlers: PasswordResetHandlers; token: string | undefined }) {
  const form = useResetPasswordForm({ handlers, token });
  const l = form.localization;
  if (form.tokenMissing) return <h1>{l.linkIncompleteTitle}</h1>;
  if (form.status === 'done') {
    return (
      <h1 ref={form.doneHeadingRef} tabIndex={-1}>
        {l.doneTitle}
      </h1>
    );
  }
  const errorOf = (field: typeof form.errorField) => (form.errorField === field ? form.error : null);
  return (
    <form onSubmit={form.submit} aria-label="reset password">
      {form.error !== null && form.errorField === null ? <p role="alert">{form.error}</p> : null}
      <Field
        id={form.ids.password}
        label={l.password}
        type="password"
        value={form.password}
        onChange={form.setPassword}
        error={errorOf('password')}
      />
      <Field
        id={form.ids.confirm}
        label={l.confirm}
        type="password"
        value={form.confirm}
        onChange={form.setConfirm}
        error={errorOf('confirm')}
      />
      <button type="submit" disabled={form.busy}>
        {l.submitAction}
      </button>
    </form>
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = (name: string) => act(() => Promise.resolve(fireEvent.submit(screen.getByRole('form', { name }))));

function fillSignUp(person: { name: string; email: string; password: string }) {
  type('Name', person.name);
  type('Email', person.email);
  type('Password', person.password);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useSignUpForm', () => {
  it('makes the account and moves focus to the "check your inbox" heading', async () => {
    const { auth, dispose } = await testAuth(requireVerified, { tables: authTables });
    try {
      const client = clientOnAuth(requireVerified, auth);
      render(<SignUpSkin handlers={createSignUpHandlers(client, { redirectTo: '/' })} />);
      fillSignUp({ ...ada, email: '  ada@notes.test ' });
      await submit('sign up');

      const heading = await screen.findByRole('heading', { name: 'Check your inbox' }, WAIT);
      expect(document.activeElement).toBe(heading);
      // The account exists under the trimmed address and waits for its verify link (403, not 401).
      // (jsdom's Uint8Array breaks the engine's JWT signing, so the verify mail itself is checked in node.)
      const signIn = await client.signIn.email({ email: ada.email, password: ada.password });
      expect(signIn.error?.code).toBe('EMAIL_NOT_VERIFIED');
    } finally {
      await dispose();
    }
  });

  it('refuses a short password before calling the server, on the password field', async () => {
    // WHY: the server would refuse it too, but only after a round trip; the field says why at once.
    const { auth, dispose } = await testAuth(requireVerified, { tables: authTables });
    try {
      const real = createSignUpHandlers(clientOnAuth(requireVerified, auth), { redirectTo: '/' });
      let calls = 0;
      const counted: SignUpHandlers = {
        onSignUp: input => {
          calls++;
          return real.onSignUp(input);
        },
      };
      render(<SignUpSkin handlers={counted} />);
      fillSignUp({ ...ada, password: 'short' });
      await submit('sign up');

      expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByText('Use at least 8 characters.')).toBeTruthy();
      expect(calls).toBe(0);
    } finally {
      await dispose();
    }
  });

  it('puts a taken email on the email field', async () => {
    const { auth, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const client = clientOnAuth(sendOnly, auth);
      await expect(
        createSignUpHandlers(client, { redirectTo: '/', onSignedUp: stay }).onSignUp(ada),
      ).resolves.toBeUndefined();
      render(<SignUpSkin handlers={createSignUpHandlers(client, { redirectTo: '/', onSignedUp: stay })} />);
      fillSignUp({ ...ada, name: 'Another Ada' });
      await submit('sign up');

      expect(await screen.findByText('This email already has an account. Sign in instead.', {}, WAIT)).toBeTruthy();
      expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByRole('button', { name: 'Create account' }).hasAttribute('disabled')).toBe(false);
    } finally {
      await dispose();
    }
  });

  it('shows an invite-only refusal for the whole form', async () => {
    const { auth, dispose } = await testAuth(sendOnly, {
      tables: authTables,
      on: { beforeUserCreate: () => Promise.reject(new AuthError(AUTH_ERROR_CODES.forbidden, 'Invite only.')) },
    });
    try {
      render(<SignUpSkin handlers={createSignUpHandlers(clientOnAuth(sendOnly, auth), { redirectTo: '/' })} />);
      fillSignUp(ada);
      await submit('sign up');

      const alert = await screen.findByRole('alert', {}, WAIT);
      // The text for the reason, never the server's own words.
      expect(alert.textContent).toBe('Sign-up is by invitation only.');
    } finally {
      await dispose();
    }
  });
});

describe('useForgotPasswordForm', () => {
  it('counts down before a resend, then resends to the same trimmed address once', async () => {
    // WHY: the cooldown stops a user from flooding their inbox and the mailer.
    vi.useFakeTimers();
    const asked: string[] = [];
    const handlers: PasswordResetHandlers = {
      onRequestReset: email => {
        asked.push(email);
        return Promise.resolve();
      },
      onReset: () => Promise.resolve(),
    };
    render(<ForgotSkin handlers={handlers} />);
    type('Email', ' ada@notes.test ');
    await submit('forgot password');

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Check your inbox' }));
    for (let tick = 0; tick < 29; tick++) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(screen.getByText('Resend in 1s')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resend link' })).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Resend link' }))));

    expect(asked).toEqual(['ada@notes.test', 'ada@notes.test']);
    expect(screen.getByText('Sent again — give it a minute to arrive.')).toBeTruthy();

    // "Change it" goes back to the form with the email kept and no cooldown left over.
    fireEvent.click(screen.getByRole('button', { name: 'Change it' }));
    expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe(' ada@notes.test ');
  });

  it('refuses an empty email without asking the server', async () => {
    const asked: string[] = [];
    render(
      <ForgotSkin
        handlers={{
          onRequestReset: email => {
            asked.push(email);
            return Promise.resolve();
          },
          onReset: () => Promise.resolve(),
        }}
      />,
    );
    type('Email', '   ');
    await submit('forgot password');
    expect(screen.getByRole('alert').textContent).toBe('Enter your email address.');
    expect(asked).toEqual([]);
  });
});

describe('useResetPasswordForm', () => {
  it('shows the incomplete-link view when the page has no token', () => {
    render(
      <ResetSkin
        handlers={{ onRequestReset: () => Promise.resolve(), onReset: () => Promise.resolve() }}
        token={undefined}
      />,
    );
    expect(screen.getByRole('heading', { name: 'This link is incomplete' })).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('runs the whole reset: request in one form, the mailed token in the other, then the new password works', async () => {
    const { auth, mail, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const client = clientOnAuth(sendOnly, auth);
      await expect(
        createSignUpHandlers(client, { redirectTo: '/', onSignedUp: stay }).onSignUp(ada),
      ).resolves.toBeUndefined();
      const handlers = createPasswordResetHandlers(client, { resetTo: '/reset-password' });

      const forgot = render(<ForgotSkin handlers={handlers} />);
      type('Email', ada.email);
      await submit('forgot password');
      expect(
        await screen.findByText(`If ${ada.email} has an account, we sent it a link to reset the password.`, {}, WAIT),
      ).toBeTruthy();
      forgot.unmount();

      render(<ResetSkin handlers={handlers} token={tokenOf(lastLink(mail, resetPassword, ada.email))} />);
      type('New password', 'a brand new password');
      type('Confirm new password', 'a brand new passwrd');
      await submit('reset password');
      // A typo in the copy is caught on the confirm field before the token is spent.
      expect(screen.getByLabelText('Confirm new password').getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByText('The passwords do not match.')).toBeTruthy();

      type('Confirm new password', 'a brand new password');
      await submit('reset password');
      const heading = await screen.findByRole('heading', { name: 'Password changed' }, WAIT);
      expect(document.activeElement).toBe(heading);

      const old = await client.signIn.email({ email: ada.email, password: ada.password });
      expect(old.error?.status).toBe(401);
      const fresh = await client.signIn.email({ email: ada.email, password: 'a brand new password' });
      expect(fresh.error).toBeNull();
    } finally {
      await dispose();
    }
  });

  it('says the link expired when the token is wrong', async () => {
    const { auth, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const handlers = createPasswordResetHandlers(clientOnAuth(sendOnly, auth), { resetTo: '/reset-password' });
      render(<ResetSkin handlers={handlers} token="not-a-token" />);
      type('New password', 'a brand new password');
      type('Confirm new password', 'a brand new password');
      await submit('reset password');

      const alert = await screen.findByRole('alert', {}, WAIT);
      expect(alert.textContent).toBe('This link has expired or was already used. Ask for a new one.');
    } finally {
      await dispose();
    }
  });

  it('refuses a short new password before the token is spent', async () => {
    const reset: string[] = [];
    render(
      <ResetSkin
        handlers={{
          onRequestReset: () => Promise.resolve(),
          onReset: password => {
            reset.push(password);
            return Promise.resolve();
          },
        }}
        token="token"
      />,
    );
    type('New password', 'short');
    type('Confirm new password', 'short');
    await submit('reset password');
    expect(screen.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Use at least 8 characters.')).toBeTruthy();
    expect(reset).toEqual([]);
  });
});
