// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SignInFormOptions, SignInHandlers } from './use-sign-in-form.js';
import { SignInRefused } from '../boundary-failures.js';
import { defineAuth } from '../definition.js';
import { useSignInForm } from './use-sign-in-form.js';

const app = { name: 'Notes', key: 'notes' };

/** A skin with no Tailwind and its own markup: everything it shows comes from the hook. */
function PlainSkin(options: SignInFormOptions) {
  const form = useSignInForm(options);
  if (form.status === 'sent') {
    return (
      <section>
        <h1 ref={form.sentHeadingRef} tabIndex={-1}>
          {form.localization.magicLinkSentTitle}
        </h1>
        {form.resent ? (
          <p>{form.localization.magicLinkResentConfirmation}</p>
        ) : form.resendIn > 0 ? (
          <p>{form.localization.magicLinkResendCountdown.replace('{seconds}', String(form.resendIn))}</p>
        ) : (
          <button type="button" onClick={form.resend}>
            {form.localization.magicLinkResendAction}
          </button>
        )}
        {form.error ? <p role="alert">{form.error}</p> : null}
      </section>
    );
  }
  return (
    <form onSubmit={form.submit} aria-label="sign in">
      {form.error ? <p role="alert">{form.error}</p> : null}
      <label htmlFor={form.ids.email}>{form.localization.email}</label>
      <input id={form.ids.email} value={form.email} onChange={event => form.setEmail(event.target.value)} />
      {form.passwordOpen ? (
        <>
          <label htmlFor={form.ids.password}>{form.localization.password}</label>
          <input
            id={form.ids.password}
            type="password"
            value={form.password}
            onChange={event => form.setPassword(event.target.value)}
          />
        </>
      ) : null}
      <button type="submit" disabled={form.busy}>
        {form.submitLabel}
      </button>
      {form.canSwitchMode ? (
        <button type="button" onClick={() => form.switchMode(form.mode === 'password' ? 'magic-link' : 'password')}>
          {form.mode === 'password' ? form.localization.useMagicLinkToggle : form.localization.usePasswordToggle}
        </button>
      ) : null}
    </form>
  );
}

/** Real handlers that record what they were asked to do and answer with the given outcome. */
function recordingHandlers(answer: { password?: ReturnType<typeof SignInRefused> } = {}) {
  const calls = { magicLink: [] as string[], password: [] as [string, string][] };
  const handlers: SignInHandlers = {
    onMagicLink: email => {
      calls.magicLink.push(email);
      return Promise.resolve();
    },
    onPasswordSignIn: (email, password) => {
      calls.password.push([email, password]);
      return Promise.resolve(answer.password);
    },
    onSocialSignIn: () => Promise.resolve(),
  };
  return { calls, handlers };
}

afterEach(() => {
  // jsdom 31 schedules its frame loop (requestAnimationFrame, focus fix-up) with one setTimeout and
  // waits for it. A timer left pending when the fake clock goes away never fires, so no later
  // frame runs. Run it first, while the clock is still fake.
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe('useSignInForm in a custom skin', () => {
  it('sends the link, counts down, then lets the user resend once', async () => {
    // WHY: the cooldown stops a user from flooding their inbox (and the mailer); the resend must
    // come back only when it ends, and must go to the same trimmed address.
    vi.useFakeTimers();
    const { calls, handlers } = recordingHandlers();
    render(<PlainSkin definition={defineAuth({ app, methods: ['magicLink'] })} handlers={handlers} />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: '  ada@notes.test ' } });
    await act(() => Promise.resolve(fireEvent.submit(screen.getByRole('form', { name: 'sign in' }))));

    const heading = screen.getByRole('heading', { name: 'Check your inbox' });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText('Resend in 30s')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resend link' })).toBeNull();

    const tickSeconds = (seconds: number) => {
      for (let tick = 0; tick < seconds; tick++) {
        act(() => {
          vi.advanceTimersByTime(1000);
        });
      }
    };
    tickSeconds(29);
    expect(screen.getByText('Resend in 1s')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resend link' })).toBeNull();
    tickSeconds(1);
    await act(() => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Resend link' }))));

    expect(calls.magicLink).toEqual(['ada@notes.test', 'ada@notes.test']);
    expect(screen.getByText('Sent again — give it a minute to arrive.')).toBeTruthy();
  });

  it('shows the text for the refusal reason, not the server words', async () => {
    const { calls, handlers } = recordingHandlers({ password: SignInRefused({ reason: 'credentials' }) });
    render(
      <PlainSkin
        definition={defineAuth({ app, methods: ['password'] })}
        handlers={handlers}
        localization={{ credentialsError: 'That email and password do not match.' }}
      />,
    );

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@notes.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    await act(() => Promise.resolve(fireEvent.submit(screen.getByRole('form', { name: 'sign in' }))));

    expect(calls.password).toEqual([['ada@notes.test', 'wrong']]);
    expect(screen.getByRole('alert').textContent).toBe('That email and password do not match.');
    // The form is usable again for the next try.
    expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('disabled')).toBe(false);
  });

  it('switches to password in place, keeps the email and focuses the password field', async () => {
    const { calls, handlers } = recordingHandlers();
    render(<PlainSkin definition={defineAuth({ app, methods: ['magicLink', 'password'] })} handlers={handlers} />);

    expect(screen.getByRole('button', { name: 'Send sign-in link' })).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@notes.test' } });

    fireEvent.click(screen.getByRole('button', { name: 'Sign in with password' }));

    const passwordField = screen.getByLabelText('Password');
    await waitFor(() => expect(document.activeElement).toBe(passwordField));
    expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('ada@notes.test');

    fireEvent.change(passwordField, { target: { value: 'secret' } });
    await act(() => Promise.resolve(fireEvent.submit(screen.getByRole('form', { name: 'sign in' }))));
    expect(calls.password).toEqual([['ada@notes.test', 'secret']]);
    expect(calls.magicLink).toEqual([]);
  });
});
