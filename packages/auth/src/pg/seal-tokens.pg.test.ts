/**
 * `sealTokens` on real Postgres: a Google sign-in through the browser redirect stores only sealed
 * provider tokens, so a copy of the database reads none of them. Only the private key of the pair
 * opens them. A row stored before sealing still reads, and is sealed on the next sign-in. The
 * engine's own token routes are closed, since they would hand out sealed text.
 *
 * The web server's shape: the auth holds the public key only. Google's token endpoint is the one
 * thing answered locally (an outside service with no local copy); the engine's OAuth flow runs.
 */
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { pushSchema } from 'drizzle-kit/api-postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pgSchema } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { z } from '@arki/contracts';
import { isFailure } from '@arki/failure';

import { cookiesOf, get, post } from '../__fixtures__/http.js';
import { authTables } from '../__fixtures__/tables.js';
import { defineAuth } from '../definition.js';
import { AUTH_ERROR_CODES } from '../errors.js';
import { createSealKeys, isSealed, unsealToken } from '../seal.js';
import { TEST_AUTH_SECRET } from '../testing/index.js';
import { createAuth } from './index.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const definition = defineAuth({ app: { name: 'Mail', key: 'mail' }, methods: ['google'] });

let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let keys: Awaited<ReturnType<typeof createSealKeys>>;

type GoogleTokens = {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly email: string;
  readonly sub: string;
};

/** What Google's token endpoint answers next: a token set for the person named here. */
let nextTokens: GoogleTokens & { readonly idToken: string };

const base64url = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An id token as Google returns it from the code exchange. The engine reads its claims. */
function idTokenFor(email: string, sub: string): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'google-id',
    sub,
    email,
    email_verified: true,
    name: 'Ada',
    iat: now,
    exp: now + 600,
  };
  return `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url(claims)}.signature`;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  pool = new pg.Pool({ connectionString: container.getConnectionUri(), max: 5 });
  const { apply } = await pushSchema({ notes: pgSchema('notes'), ...authTables }, drizzle({ client: pool }));
  await apply();
  keys = await createSealKeys();
});

afterAll(async () => {
  await pool.end();
  await container.stop();
});

beforeEach(() => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url !== GOOGLE_TOKEN_URL) return realFetch(input, init);
    return Promise.resolve(
      Response.json({
        access_token: nextTokens.accessToken,
        refresh_token: nextTokens.refreshToken,
        id_token: nextTokens.idToken,
        expires_in: 3599,
        token_type: 'Bearer',
        scope: 'openid email profile https://www.googleapis.com/auth/gmail.readonly',
      }),
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type SealTokens = { readonly publicKey: string; readonly privateKey?: string };

function mailAuth(sealTokens?: SealTokens) {
  return createAuth(definition, {
    db: drizzle({ client: pool }),
    tables: authTables,
    rateLimit: false,
    runtime: () => ({
      url: 'http://localhost:3000',
      secret: TEST_AUTH_SECRET,
      production: false,
      providers: { google: { clientId: 'google-id', clientSecret: 'google-secret' } },
      ...(sealTokens !== undefined && { sealTokens }),
    }),
  });
}

type MailAuth = ReturnType<typeof mailAuth>;

/** Signs in with Google the way a browser does: start, then Google's redirect back with a code. */
async function signInWithGoogle(auth: MailAuth, tokens: GoogleTokens): Promise<string> {
  nextTokens = { ...tokens, idToken: idTokenFor(tokens.email, tokens.sub) };
  const start = await post(auth, '/sign-in/social', { provider: 'google', callbackURL: '/' });
  const { url } = startSchema.parse(await start.json());
  const state = new URL(url).searchParams.get('state') ?? '';
  const callback = await get(auth, `/callback/google?code=code-1&state=${encodeURIComponent(state)}`, {
    cookie: cookiesOf(start),
  });
  expect(callback.status).toBe(302);
  expect(callback.headers.get('location')).not.toContain('error');
  return cookiesOf(callback);
}

/** The stored tokens of the user with `email`, as a copy of the database would show them. */
async function storedTokens(email: string) {
  const db = drizzle({ client: pool });
  const rows = await db
    .select({
      id: authTables.Account.id,
      accessToken: authTables.Account.accessToken,
      refreshToken: authTables.Account.refreshToken,
      idToken: authTables.Account.idToken,
    })
    .from(authTables.Account)
    .innerJoin(authTables.User, eq(authTables.Account.userId, authTables.User.id))
    .where(eq(authTables.User.email, email));
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row?.accessToken == null || row.refreshToken == null || row.idToken == null) throw new Error('no tokens stored');
  return {
    accountId: row.id,
    tokens: { accessToken: row.accessToken, refreshToken: row.refreshToken, idToken: row.idToken },
  };
}

/** The start response: the URL to send the browser to. */
const startSchema = z.object({ url: z.url() });

describe('runtime().sealTokens', () => {
  it('a Google sign-in stores sealed tokens that only the private key opens', async () => {
    const auth = mailAuth({ publicKey: keys.publicKey });
    const tokens = {
      accessToken: 'ya29.ada-access',
      refreshToken: '1//ada-refresh',
      email: 'ada@mail.test',
      sub: 'g-ada',
    };
    await signInWithGoogle(auth, tokens);

    const { tokens: stored } = await storedTokens(tokens.email);
    for (const value of Object.values(stored)) {
      expect(isSealed(value)).toBe(true);
    }
    expect(JSON.stringify(stored)).not.toContain('ada-access');
    expect(JSON.stringify(stored)).not.toContain('ada-refresh');

    expect(await unsealToken(stored.accessToken, keys.privateKey)).toBe(tokens.accessToken);
    expect(await unsealToken(stored.refreshToken, keys.privateKey)).toBe(tokens.refreshToken);
    expect(await unsealToken(stored.idToken, keys.privateKey)).toBe(nextTokens.idToken);

    const other = await createSealKeys();
    const opened = await unsealToken(stored.refreshToken, other.privateKey);
    expect(isFailure(opened) && opened.code).toBe('auth.seal_unopenable');
  });

  it('a row stored before sealing still reads, and the next sign-in seals it', async () => {
    const tokens = { accessToken: 'ya29.bo-access', refreshToken: '1//bo-refresh', email: 'bo@mail.test', sub: 'g-bo' };
    await signInWithGoogle(mailAuth(), tokens);
    const { tokens: before } = await storedTokens(tokens.email);
    expect(before.accessToken).toBe(tokens.accessToken);
    expect(await unsealToken(before.accessToken, keys.privateKey)).toBe(tokens.accessToken);

    const renewed = { ...tokens, accessToken: 'ya29.bo-access-2', refreshToken: '1//bo-refresh-2' };
    await signInWithGoogle(mailAuth({ publicKey: keys.publicKey }), renewed);
    const { tokens: after } = await storedTokens(tokens.email);
    expect(isSealed(after.accessToken) && isSealed(after.refreshToken)).toBe(true);
    expect(await unsealToken(after.refreshToken, keys.privateKey)).toBe(renewed.refreshToken);
  });

  it("closes the engine's token routes, which would hand out sealed text", async () => {
    const tokens = { accessToken: 'ya29.cy-access', refreshToken: '1//cy-refresh', email: 'cy@mail.test', sub: 'g-cy' };
    const sealing = mailAuth({ publicKey: keys.publicKey, privateKey: keys.privateKey });
    const cookie = await signInWithGoogle(sealing, tokens);
    const { accountId } = await storedTokens(tokens.email);
    const refused = [
      await post(sealing, '/get-access-token', { accountId }, { cookie }),
      await post(sealing, '/refresh-token', { accountId }, { cookie }),
      await get(sealing, `/account-info?accountId=${accountId}`, { cookie }),
      await get(sealing, `/account-info/?accountId=${accountId}`, { cookie }),
    ];
    expect(refused.map(response => response.status)).toEqual([404, 404, 404, 404]);

    // The same route without sealing answers: the switch, not the route, closes it.
    const plain = mailAuth();
    const plainCookie = await signInWithGoogle(plain, { ...tokens, email: 'dee@mail.test', sub: 'g-dee' });
    const plainAccount = await storedTokens('dee@mail.test');
    const open = await post(plain, '/get-access-token', { accountId: plainAccount.accountId }, { cookie: plainCookie });
    expect(open.status).toBe(200);
    expect(await open.json()).toMatchObject({ accessToken: tokens.accessToken });
  });

  it('refuses at boot a key that does not parse (ARKI_AUTH_E011)', () => {
    const invalid = { code: AUTH_ERROR_CODES.sealKeyInvalid };
    expect(() => mailAuth({ publicKey: keys.privateKey })).toThrow(expect.objectContaining(invalid));
    expect(() => mailAuth({ publicKey: keys.publicKey, privateKey: keys.publicKey })).toThrow(
      expect.objectContaining(invalid),
    );
    expect(() => mailAuth({ publicKey: '' })).toThrow(expect.objectContaining(invalid));
  });
});
