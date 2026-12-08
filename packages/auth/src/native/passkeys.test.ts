/**
 * Native passkeys against a real engine on PGlite, through a real Better Auth client whose fetch
 * keeps cookies the way the Expo client does. The device is the software authenticator (a real
 * ES256 key, real CBOR); the clock is faked so a session goes stale. A device that throws stands
 * in for the person tapping Cancel, and a fetch that rejects stands in for a phone offline.
 *
 * Why it matters: a grown-up check on a phone passes with Face ID only if a passkey sign-in
 * makes a stale session fresh again, and an Android answer is accepted only from the app the
 * server names.
 */
import { createAuthClient } from 'better-auth/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFailure } from '@arki/failure';

import type { PasskeyDevice } from './passkeys.js';
import { createSoftwareAuthenticator } from '../__fixtures__/authenticator.js';
import { ORIGIN, PASSWORD } from '../__fixtures__/http.js';
import { authTables, passkeyTables } from '../__fixtures__/tables.js';
import { defineAuth } from '../definition.js';
import { testAuth } from '../testing/index.js';
import { nativePasskeys, PasskeyCancelled, PasskeyDeviceFailed, PasskeyRefused, PasskeyUnreachable } from './passkeys.js';

const HALF_HOUR = 1800;
/** A native Android app's origin: the base64url SHA-256 of its signing certificate (43 characters). */
const ANDROID = `android:apk-key-hash:${'Qk9PS19PRl9QQVNTS0VZUw'.padEnd(43, 'x')}`;
const definition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password', 'passkey'],
  passkey: { rpName: 'Notes' },
  verifyEmail: 'none',
  sessions: { freshFor: HALF_HOUR },
});
const tables = { ...authTables, ...passkeyTables };

type Auth = { readonly handler: (request: Request) => Promise<Response> };
type Authenticator = Awaited<ReturnType<typeof createSoftwareAuthenticator>>;

/** A Better Auth client on `auth`, with a cookie jar: what the Expo client keeps in SecureStore. */
function phoneClient(auth: Auth) {
  const jar = new Map<string, string>();
  return createAuthClient({
    baseURL: ORIGIN,
    fetchOptions: {
      customFetchImpl: async (input, init) => {
        const request = new Request(input, init);
        request.headers.set('origin', ORIGIN);
        if (jar.size > 0) request.headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '));
        const response = await auth.handler(request);
        for (const line of response.headers.getSetCookie()) {
          const pair = line.split(';')[0] ?? '';
          const name = pair.slice(0, pair.indexOf('='));
          const value = pair.slice(pair.indexOf('=') + 1);
          if (value === '' || /max-age=0/i.test(line)) jar.delete(name);
          else jar.set(name, value);
        }
        return response;
      },
    },
  });
}

const deviceOf = (authenticator: Authenticator): PasskeyDevice => ({
  create: options => authenticator.register(options),
  get: options => authenticator.authenticate(options),
});

async function signedUpPhone(auth: Auth, email: string) {
  const client = phoneClient(auth);
  const signedUp = await client.signUp.email({ email, password: PASSWORD, name: 'Ada' });
  expect(signedUp.error).toBeNull();
  return client;
}

let start = 0;
const later = (seconds: number) => vi.setSystemTime(start + seconds * 1000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  start = Date.now();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('nativePasskeys', () => {
  it('adds a passkey, and signing in with it makes a stale session fresh enough to add another', async () => {
    const { auth, dispose } = await testAuth(definition, { tables });
    try {
      const client = await signedUpPhone(auth, 'ada@notes.test');
      const phone = await createSoftwareAuthenticator(ORIGIN);
      const tablet = await createSoftwareAuthenticator(ORIGIN);
      const onPhone = nativePasskeys({ fetch: client.$fetch, device: deviceOf(phone) });
      const onTablet = nativePasskeys({ fetch: client.$fetch, device: deviceOf(tablet) });

      const added = await onPhone.add('Phone');
      if (isFailure(added)) throw new Error(added.code);
      expect(added).toMatchObject({ name: 'Phone', createdAt: expect.any(Date) });

      later(HALF_HOUR + 60);
      const stale = await onTablet.add('Tablet');
      expect(PasskeyRefused.is(stale) && stale.data.code).toBe('SESSION_NOT_FRESH');

      const signedIn = await onPhone.signIn();
      expect(signedIn).toMatchObject({ userId: expect.any(String) });
      await expect(onTablet.add('Tablet')).resolves.toMatchObject({ name: 'Tablet' });

      const listed = await onPhone.list();
      if (isFailure(listed)) throw new Error(listed.code);
      expect(listed).toHaveLength(2);
      expect(listed.map(passkey => passkey.name)).toEqual(expect.arrayContaining(['Phone', 'Tablet']));

      await expect(onPhone.remove(added.id)).resolves.toEqual({ id: added.id });
      await expect(onPhone.list()).resolves.toMatchObject([{ name: 'Tablet' }]);
    } finally {
      await dispose();
    }
  });

  it('turns a cancelled prompt and a device fault into their own failures', async () => {
    const { auth, dispose } = await testAuth(definition, { tables });
    try {
      const client = await signedUpPhone(auth, 'ada@notes.test');
      const throwing = (error: string): PasskeyDevice => ({
        // `react-native-passkey` rejects with `{ error, message }`; an Error carrying `error` has that shape.
        create: () => Promise.reject(Object.assign(new Error('from the device'), { error })),
        get: () => Promise.reject(Object.assign(new Error('from the device'), { error })),
      });

      const cancelled = await nativePasskeys({ fetch: client.$fetch, device: throwing('UserCancelled') }).signIn();
      expect(PasskeyCancelled.is(cancelled)).toBe(true);

      const failed = await nativePasskeys({ fetch: client.$fetch, device: throwing('BadConfiguration') }).add();
      expect(PasskeyDeviceFailed.is(failed) && failed.data.error).toBe('BadConfiguration');

      const malformed = await nativePasskeys({
        fetch: client.$fetch,
        device: { create: () => Promise.resolve({ id: 'x' }), get: () => Promise.resolve(null) },
      }).add();
      expect(PasskeyDeviceFailed.is(malformed) && malformed.data.error).toBe('MalformedAnswer');
    } finally {
      await dispose();
    }
  });

  it('says the server is unreachable when the request never gets an answer', async () => {
    const phone = await createSoftwareAuthenticator(ORIGIN);
    const offline = nativePasskeys({
      fetch: () => Promise.reject(new TypeError('Network request failed')),
      device: deviceOf(phone),
    });
    expect(PasskeyUnreachable.is(await offline.list())).toBe(true);
  });
});

describe('passkey origins of native apps', () => {
  it('accepts an Android answer only when the runtime names that app', async () => {
    const named = await testAuth(definition, { tables, runtime: { passkeyOrigins: [ANDROID] } });
    const unnamed = await testAuth(definition, { tables });
    try {
      // The Android app answers for the website's relying party (`localhost` here) from its own origin.
      const android = await createSoftwareAuthenticator(ANDROID, 'localhost');

      const namedPhone = await signedUpPhone(named.auth, 'ada@notes.test');
      const accepted = nativePasskeys({ fetch: namedPhone.$fetch, device: deviceOf(android) });
      await expect(accepted.add('Pixel')).resolves.toMatchObject({ name: 'Pixel' });
      await expect(accepted.signIn()).resolves.toMatchObject({ userId: expect.any(String) });

      const unnamedPhone = await signedUpPhone(unnamed.auth, 'ada@notes.test');
      const refused = await nativePasskeys({ fetch: unnamedPhone.$fetch, device: deviceOf(android) }).add('Pixel');
      expect(PasskeyRefused.is(refused)).toBe(true);
    } finally {
      await named.dispose();
      await unnamed.dispose();
    }
  });

  it('refuses to boot with an origin that is neither a web origin nor an Android app', async () => {
    for (const origin of ['android:apk-key-hash:short', 'https://notes.test/path', 'notes.test']) {
      await expect(testAuth(definition, { tables, runtime: { passkeyOrigins: [origin] } })).rejects.toThrow(
        /passkeyOrigins/,
      );
    }
    const noPasskeys = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'], verifyEmail: 'none' });
    await expect(
      testAuth(noPasskeys, { tables: authTables, runtime: { passkeyOrigins: [ANDROID] } }),
    ).rejects.toThrow(/passkey` method is not enabled/);
  });
});
