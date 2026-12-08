import type { z } from 'zod';
import { createAuthClient } from 'better-auth/client';
import { expectTypeOf, test } from 'vitest';

import type {
  AuthFetch,
  NativePasskeys,
  PasskeyAuthenticateOptions,
  PasskeyRegisterOptions,
  StoredPasskey,
} from './passkeys.js';
import { authenticateOptionsSchema, passkeySchema, registerOptionsSchema } from './passkeys.js';

test('each answer schema is locked to its type', () => {
  expectTypeOf<z.output<typeof registerOptionsSchema>>().toEqualTypeOf<PasskeyRegisterOptions>();
  expectTypeOf<z.output<typeof authenticateOptionsSchema>>().toEqualTypeOf<PasskeyAuthenticateOptions>();
  expectTypeOf<z.output<typeof passkeySchema>>().toEqualTypeOf<StoredPasskey>();
});

test("a Better Auth client's $fetch is an AuthFetch", () => {
  const client = createAuthClient({ baseURL: 'http://localhost:3000' });
  const fetch: AuthFetch = client.$fetch;
  expectTypeOf(fetch).toEqualTypeOf<AuthFetch>();
});

test('every call returns its value or one of the four passkey failures', () => {
  type Codes = 'auth.passkey_cancelled' | 'auth.passkey_device_failed' | 'auth.passkey_refused' | 'auth.passkey_unreachable';
  type Added = Awaited<ReturnType<NativePasskeys['add']>>;
  expectTypeOf<Extract<Added, { readonly code: string }>['code']>().toEqualTypeOf<Codes>();
  expectTypeOf<Exclude<Added, { readonly code: string }>>().toEqualTypeOf<StoredPasskey>();
  type Listed = Awaited<ReturnType<NativePasskeys['list']>>;
  expectTypeOf<Extract<Listed, { readonly code: string }>['code']>().toEqualTypeOf<
    'auth.passkey_refused' | 'auth.passkey_unreachable'
  >();
});
