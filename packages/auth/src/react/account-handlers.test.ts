/**
 * The sign-up and password-reset handlers against the real engine on PGlite, through the real
 * browser client. The engine's error shapes were read from these same calls; each case pins the
 * reason a form shows, so a changed engine code shows up here and not as "Something went wrong".
 */
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';
import { resetPassword } from '@arki/mail/templates/auth';

import { authTables } from '../__fixtures__/tables.js';
import { PasswordResetRefused, SignUpRefused } from '../boundary-failures.js';
import { defineAuth } from '../definition.js';
import { AUTH_ERROR_CODES, AuthError } from '../errors.js';
import { lastLink, testAuth } from '../testing/index.js';
import { clientOnAuth, tokenOf } from './__fixtures__/client-on-auth.js';
import { createPasswordResetHandlers, createSignUpHandlers } from './account-handlers.js';

const app = { name: 'Notes', key: 'notes' };
/** `onSignedUp` for tests: records the sign-up instead of navigating away. */
const stayed: string[] = [];
const stay = () => {
  stayed.push('signed up');
};
/** Lets users in before they verify, so a sign-up signs in at once. */
const sendOnly = defineAuth({ app, methods: ['password'], verifyEmail: 'send' });
/** The default: no session until the verify link is used. */
const requireVerified = defineAuth({ app, methods: ['password'] });
const ada = { name: 'Ada', email: 'ada@notes.test', password: 'correct horse battery' };

describe('createSignUpHandlers', () => {
  it('makes the account and navigates on when the engine signs the user in', async () => {
    const { auth, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      let signedUp = 0;
      const handlers = createSignUpHandlers(clientOnAuth(sendOnly, auth), {
        redirectTo: '/home',
        onSignedUp: () => signedUp++,
      });
      await expect(handlers.onSignUp(ada)).resolves.toBeUndefined();
      expect(signedUp).toBe(1);
    } finally {
      await dispose();
    }
  });

  it('does not navigate when the email must be verified first, and mails the link', async () => {
    // WHY: there is no session yet; navigating would bounce the user to sign-in with no word about the mail.
    const { auth, mail, dispose } = await testAuth(requireVerified, { tables: authTables });
    try {
      let signedUp = 0;
      const handlers = createSignUpHandlers(clientOnAuth(requireVerified, auth), {
        redirectTo: '/home',
        onSignedUp: () => signedUp++,
      });
      await expect(handlers.onSignUp(ada)).resolves.toBeUndefined();
      expect(signedUp).toBe(0);
      expect(mail.sentTo(ada.email)).toHaveLength(1);
    } finally {
      await dispose();
    }
  });

  it('refuses an email that has an account as emailTaken (engine: 422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL)', async () => {
    const { auth, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const handlers = createSignUpHandlers(clientOnAuth(sendOnly, auth), { redirectTo: '/home', onSignedUp: stay });
      await expect(handlers.onSignUp(ada)).resolves.toBeUndefined();
      const refused = await handlers.onSignUp({ ...ada, name: 'Someone else' });
      expect(SignUpRefused.is(refused) && refused.data).toEqual({ reason: 'emailTaken' });
    } finally {
      await dispose();
    }
  });

  it("answers a taken email like a new one under verifyEmail 'require', so nobody learns who has an account", async () => {
    const { auth, dispose } = await testAuth(requireVerified, { tables: authTables });
    try {
      const handlers = createSignUpHandlers(clientOnAuth(requireVerified, auth), { redirectTo: '/home' });
      await expect(handlers.onSignUp(ada)).resolves.toBeUndefined();
      await expect(handlers.onSignUp(ada)).resolves.toBeUndefined();
    } finally {
      await dispose();
    }
  });

  it('refuses a password the engine finds too short as weakPassword (engine: 400 PASSWORD_TOO_SHORT)', async () => {
    const { auth, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const handlers = createSignUpHandlers(clientOnAuth(sendOnly, auth), { redirectTo: '/home', onSignedUp: stay });
      const refused = await handlers.onSignUp({ ...ada, password: 'short' });
      expect(SignUpRefused.is(refused) && refused.data).toEqual({ reason: 'weakPassword' });
    } finally {
      await dispose();
    }
  });

  it('refuses a sign-up an invite-only gate turns down as notInvited (engine: 403 ARKI_AUTH_E403)', async () => {
    const { auth, dispose } = await testAuth(sendOnly, {
      tables: authTables,
      on: {
        beforeUserCreate: ({ email }) =>
          email === 'invited@notes.test'
            ? Promise.resolve()
            : Promise.reject(new AuthError(AUTH_ERROR_CODES.forbidden, 'Sign-up is by invitation only.')),
      },
    });
    try {
      let signedUp = 0;
      const handlers = createSignUpHandlers(clientOnAuth(sendOnly, auth), {
        redirectTo: '/home',
        onSignedUp: () => signedUp++,
      });
      const refused = await handlers.onSignUp(ada);
      expect(SignUpRefused.is(refused) && refused.data).toEqual({ reason: 'notInvited' });
      await expect(handlers.onSignUp({ ...ada, email: 'invited@notes.test' })).resolves.toBeUndefined();
      expect(signedUp).toBe(1);
    } finally {
      await dispose();
    }
  });
});

describe('createPasswordResetHandlers', () => {
  it('mails a link whose token sets the new password; the old one stops working', async () => {
    const { auth, mail, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const client = clientOnAuth(sendOnly, auth);
      await expect(
        createSignUpHandlers(client, { redirectTo: '/home', onSignedUp: stay }).onSignUp(ada),
      ).resolves.toBeUndefined();
      const handlers = createPasswordResetHandlers(client, { resetTo: '/reset-password' });

      await expect(handlers.onRequestReset(ada.email)).resolves.toBeUndefined();
      const link = lastLink(mail, resetPassword, ada.email);
      expect(link.searchParams.get('callbackURL')).toBe('/reset-password');

      await expect(handlers.onReset('a brand new password', tokenOf(link))).resolves.toBeUndefined();
      const old = await client.signIn.email({ email: ada.email, password: ada.password });
      expect(old.error?.status).toBe(401);
      const fresh = await client.signIn.email({ email: ada.email, password: 'a brand new password' });
      expect(fresh.error).toBeNull();
    } finally {
      await dispose();
    }
  });

  it('answers an unknown email exactly like a known one and mails nothing', async () => {
    const { auth, mail, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const handlers = createPasswordResetHandlers(clientOnAuth(sendOnly, auth), { resetTo: '/reset-password' });
      await expect(handlers.onRequestReset('nobody@notes.test')).resolves.toBeUndefined();
      expect(mail.sentTo('nobody@notes.test')).toHaveLength(0);
    } finally {
      await dispose();
    }
  });

  it('refuses a wrong or used token as invalidToken and a short password as weakPassword', async () => {
    const { auth, mail, dispose } = await testAuth(sendOnly, { tables: authTables });
    try {
      const client = clientOnAuth(sendOnly, auth);
      await expect(
        createSignUpHandlers(client, { redirectTo: '/home', onSignedUp: stay }).onSignUp(ada),
      ).resolves.toBeUndefined();
      const handlers = createPasswordResetHandlers(client, { resetTo: '/reset-password' });

      const wrong = await handlers.onReset('a brand new password', 'not-a-token');
      expect(PasswordResetRefused.is(wrong) && wrong.data).toEqual({ reason: 'invalidToken' });

      await expect(handlers.onRequestReset(ada.email)).resolves.toBeUndefined();
      const token = tokenOf(lastLink(mail, resetPassword, ada.email));
      const short = await handlers.onReset('short', token);
      expect(PasswordResetRefused.is(short) && short.data).toEqual({ reason: 'weakPassword' });

      await expect(handlers.onReset('a brand new password', token)).resolves.toBeUndefined();
      const used = await handlers.onReset('another new password', token);
      expect(isFailure(used) && PasswordResetRefused.is(used) && used.data).toEqual({ reason: 'invalidToken' });
    } finally {
      await dispose();
    }
  });
});
