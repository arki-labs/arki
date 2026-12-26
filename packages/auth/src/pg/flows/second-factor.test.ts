/**
 * `secondFactorPlugins`: once a user turns the factor on, no sign-in method opens a session by
 * itself. The engine alone challenges only the password, so a magic link or a Google sign-in would
 * skip the code. These tests drive the real engine on PGlite as a browser would: enrol an
 * authenticator, sign in again by each method, and check that only the pending cookie comes back,
 * with a redirect to the code page, until a right code is given. Turning the factor off needs a
 * current code. Google's token endpoint is the one thing answered locally (an outside service with
 * no local copy); the engine's OAuth flow runs.
 */
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { eq } from 'drizzle-orm';
import { pgSchema } from 'drizzle-orm/pg-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { defineId, z } from '@arki/contracts';
import { pgColumns } from '@arki/db/pg';

import type { TestAuth } from '../../testing/index.js';
import { cookiesOf, get, post } from '../../__fixtures__/http.js';
import { defineAuth } from '../../definition.js';
import { createAuthTables } from '../../schema/auth-tables.js';
import { lastMagicLink, testAuth } from '../../testing/index.js';
import { authIdSources } from '../ids.js';
import { secondFactorPlugins } from '../second-factor.js';

const CODE_PAGE = '/auth/two-factor';
const EMAIL = 'ada@notes.test';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

const c = pgColumns(pgSchema('notes'));

const authTables = createAuthTables(c, {
  fill: 'app',
  ids: authIdSources,
  columns: {
    user: {
      twoFactorEnabled: c.boolean('two_factor_enabled').notNull().default(false),
    },
  },
});

/** The engine's `twoFactor` model: the encrypted TOTP secret and backup codes, one row per user. */
const TwoFactor = c.table('two_factors', {
  id: c.id(defineId('tfa_')).primaryColumn(),
  secret: c.text('secret').notNull(),
  backupCodes: c.text('backup_codes').notNull(),
  userId: c
    .text('user_id')
    .notNull()
    .references(() => authTables.User.id, { onDelete: 'cascade' }),
  verified: c.boolean('verified').default(true),
  failedVerificationCount: c.integer('failed_verification_count').default(0),
  lockedUntil: c.timestamp('locked_until'),
});

const tables = { ...authTables, TwoFactor };
const definition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['magicLink', 'google'],
});
const plugins = secondFactorPlugins({
  issuer: 'Notes',
  codePage: CODE_PAGE,
  allowPasswordless: true,
});

const startSchema = z.object({ url: z.url() });
const enabledSchema = z.object({ totpURI: z.url() });

const base64url = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An id token as Google returns it from the code exchange, for the test client id `testAuth` gives Google. */
function googleIdToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'google-test-id',
    sub: '1234567890',
    email: EMAIL,
    email_verified: true,
    name: 'Ada',
    iat: now,
    exp: now + 600,
  };
  return `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url(claims)}.signature`;
}

beforeEach(() => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url !== GOOGLE_TOKEN_URL) return realFetch(input, init);
    return Promise.resolve(
      Response.json({
        access_token: 'access-1',
        id_token: googleIdToken(),
        expires_in: 3599,
        token_type: 'Bearer',
      }),
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

let setup: TestAuth<typeof definition, typeof tables>;
let secret = '';

/** The cookies of a response, as request headers. */
const cookieHeaders = (response: Response) => new Headers({ cookie: cookiesOf(response) });

/** Whether the response set a live session cookie (not one that clears it). */
const setsSession = (response: Response) =>
  response.headers.getSetCookie().some(line => /session_token=[^;]+/.test(line) && !/max-age=0/i.test(line));

const setsPendingCookie = (response: Response) =>
  response.headers.getSetCookie().some(line => /two_factor=[^;]+/.test(line) && !/max-age=0/i.test(line));

async function signInByMagicLink(): Promise<Response> {
  await post(setup.auth, '/sign-in/magic-link', {
    email: EMAIL,
    callbackURL: '/',
  });
  return get(setup.auth, lastMagicLink(setup.mail, EMAIL));
}

/** A Google sign-in the way a browser makes it: start, then Google's redirect back with a code. */
async function signInWithGoogle(): Promise<Response> {
  const start = await post(setup.auth, '/sign-in/social', {
    provider: 'google',
    callbackURL: '/',
  });
  const { url } = startSchema.parse(await start.json());
  const state = new URL(url).searchParams.get('state') ?? '';
  return get(setup.auth, `/callback/google?code=code-1&state=${encodeURIComponent(state)}`, {
    cookie: cookiesOf(start),
  });
}

const currentCode = () => createOTP(secret).totp();

async function factorOn(): Promise<boolean | undefined> {
  const [row] = await setup.db
    .select({ on: authTables.User.twoFactorEnabled })
    .from(authTables.User)
    .where(eq(authTables.User.email, EMAIL));
  return row?.on;
}

beforeAll(async () => {
  setup = await testAuth(definition, { tables, plugins });
});

afterAll(async () => {
  await setup.dispose();
});

describe('secondFactorPlugins', () => {
  it('lets Google alone in while the factor is off, then turns the factor on after a first right code', async () => {
    // Google first: it creates the user, and a later magic link to the same address finds it.
    const first = await signInWithGoogle();
    expect(setsSession(first)).toBe(true);
    const session = cookieHeaders(first);

    const enabled = await post(setup.auth, '/two-factor/enable', {}, session);
    const totpURI = new URL(enabledSchema.parse(await enabled.json()).totpURI);
    expect(totpURI.pathname).toContain('Notes');
    secret = new TextDecoder().decode(base32.decode(totpURI.searchParams.get('secret') ?? ''));
    expect(await factorOn()).toBe(false);

    const verified = await post(setup.auth, '/two-factor/verify-totp', { code: await currentCode() }, session);
    expect(verified.ok).toBe(true);
    expect(await factorOn()).toBe(true);
  });

  it('answers a magic link with the pending cookie and the code page, never a session', async () => {
    const verified = await signInByMagicLink();

    expect(verified.status).toBe(302);
    expect(verified.headers.get('location')).toBe(CODE_PAGE);
    expect(setsSession(verified)).toBe(false);
    expect(setsPendingCookie(verified)).toBe(true);
    expect(await setup.auth.principal(cookieHeaders(verified))).toBeNull();
  });

  it('answers a Google callback the same way', async () => {
    const callback = await signInWithGoogle();

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(CODE_PAGE);
    expect(setsSession(callback)).toBe(false);
    expect(setsPendingCookie(callback)).toBe(true);
    expect(await setup.auth.principal(cookieHeaders(callback))).toBeNull();
  });

  it('opens the session from the pending cookie only with a right code', async () => {
    const pending = cookieHeaders(await signInByMagicLink());

    const wrong = await post(setup.auth, '/two-factor/verify-totp', { code: '000000' }, pending);
    expect(wrong.ok).toBe(false);
    expect(await setup.auth.principal(cookieHeaders(wrong))).toBeNull();

    const right = await post(setup.auth, '/two-factor/verify-totp', { code: await currentCode() }, pending);
    expect(right.ok).toBe(true);
    const principal = await setup.auth.principal(cookieHeaders(right));
    expect(principal?.user.email).toBe(EMAIL);
  });

  it('refuses to turn the factor off without a current code, and turns it off with one', async () => {
    const pending = cookieHeaders(await signInWithGoogle());
    const signedIn = await post(setup.auth, '/two-factor/verify-totp', { code: await currentCode() }, pending);
    const session = cookieHeaders(signedIn);
    const disable = (body: object) =>
      post(setup.auth, '/two-factor/disable', body, session).then(response => response.status);

    expect(await disable({})).toBe(400);
    expect(await disable({ code: '000000' })).toBe(401);
    expect(await factorOn()).toBe(true);

    expect(await disable({ code: await currentCode() })).toBe(200);
    expect(await factorOn()).toBe(false);
    expect(setsSession(await signInByMagicLink())).toBe(true);
  });
});
