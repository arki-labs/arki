/**
 * `runtime().turnstile` puts Cloudflare's bot check in front of the routes the app names.
 *
 * WHY: a sign-up that needs nothing but an email and a password lets a script make accounts by the thousand (and,
 * in an app with a free trial per account, spend the app's money). With the check on, a sign-up without a passed
 * Turnstile token makes no user.
 *
 * Real objects: the auth engine on PGlite, and Cloudflare's real siteverify service with its documented test
 * secrets (one always passes, one always fails). No stand-in for Cloudflare.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { PASSWORD, post } from '../../__fixtures__/http.js';
import { allTables } from '../../__fixtures__/tables.js';
import { defineAuth } from '../../definition.js';
import { testAuth } from '../../testing/index.js';

const definition = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'], verifyEmail: 'none' });

const PASSES = '1x0000000000000000000000000000000AA';
const FAILS = '2x0000000000000000000000000000000AA';
/** The token Cloudflare's test site keys hand the browser. */
const TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

async function signUpWith(secretKey: string, token: string | undefined) {
  const { auth, db, dispose } = await testAuth(definition, {
    tables: allTables,
    runtime: { turnstile: { secretKey, paths: ['/sign-up/email'] } },
  });
  try {
    const email = 'ada@notes.test';
    const answer = await post(
      auth,
      '/sign-up/email',
      { email, password: PASSWORD, name: 'Ada' },
      token === undefined ? {} : { 'x-captcha-response': token },
    );
    const users = await db.select().from(allTables.User).where(eq(allTables.User.email, email));
    return { status: answer.status, users: users.length };
  } finally {
    await dispose();
  }
}

describe('runtime().turnstile on sign-up', () => {
  it('makes no user when the browser sends no token', async () => {
    expect(await signUpWith(PASSES, undefined)).toEqual({ status: 400, users: 0 });
  });

  it('makes no user when Cloudflare refuses the token', async () => {
    expect(await signUpWith(FAILS, TEST_TOKEN)).toEqual({ status: 403, users: 0 });
  });

  it('signs the person up when Cloudflare accepts the token', async () => {
    expect(await signUpWith(PASSES, TEST_TOKEN)).toEqual({ status: 200, users: 1 });
  });
});
