/**
 * Literal methods drive the runtime bindings: an enabled social method must get credentials, a
 * disabled one cannot. A typo in a method name does not compile.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { AuthRuntime, ProviderCredentials } from './pg/types.js';
import type { AnyPrincipal } from './principal.js';
import { defineAuth } from './definition.js';

const withGoogle = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password', 'google'] });
const passwordOnly = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'] });
const base = { url: 'http://localhost:3000', secret: undefined, production: false } as const;
const credentials = { clientId: 'id', clientSecret: 'secret' };

describe('defineAuth', () => {
  it('keeps the methods as a literal tuple', () => {
    expectTypeOf(withGoogle.methods).toEqualTypeOf<readonly ['password', 'google']>();
  });

  it('keeps the exposed field names as a literal tuple', () => {
    const definition = defineAuth({
      app: { name: 'Notes', key: 'notes' },
      methods: ['magicLink'],
      user: { fields: ['plan', 'segment'], signUpFields: ['plan'] },
    });
    expectTypeOf(definition.user?.fields).toEqualTypeOf<readonly ['plan', 'segment'] | undefined>();
  });

  it('takes sessions.freshFor in seconds, and the principal carries it', () => {
    const definition = defineAuth({
      app: { name: 'Notes', key: 'notes' },
      methods: ['password'],
      sessions: { freshFor: 1800 },
    });
    expectTypeOf(definition.sessions?.freshFor).toEqualTypeOf<number | undefined>();
    expectTypeOf<AnyPrincipal['freshFor']>().toEqualTypeOf<number | undefined>();
    // @ts-expect-error -- freshFor is seconds, not text
    defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'], sessions: { freshFor: '30m' } });
  });

  it('refuses an unknown method', () => {
    // @ts-expect-error -- 'twitter' is not a method
    defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['twitter'] });
  });

  it('refuses a sign-up field that is not exposed', () => {
    defineAuth({
      app: { name: 'Notes', key: 'notes' },
      methods: ['password'],
      // @ts-expect-error -- 'role' is not in `fields`
      user: { fields: ['plan'], signUpFields: ['role'] },
    });
  });
});

describe('runtime.providers', () => {
  it('requires the credentials of every enabled social method', () => {
    const ok: AuthRuntime<typeof withGoogle> = { ...base, providers: { google: credentials } };
    expectTypeOf(ok.providers.google).exclude<null>().toHaveProperty('clientSecret');
    // @ts-expect-error -- google is enabled, so its credentials are required
    const missing: AuthRuntime<typeof withGoogle> = { ...base, providers: {} };
    // @ts-expect-error -- providers itself is required
    const absent: AuthRuntime<typeof withGoogle> = { ...base };
    expectTypeOf(missing).not.toBeNever();
    expectTypeOf(absent).not.toBeNever();
  });

  it('turns an enabled method off with an explicit null, never by leaving it out', () => {
    const off: AuthRuntime<typeof withGoogle> = { ...base, providers: { google: null } };
    expectTypeOf(off.providers.google).toEqualTypeOf<ProviderCredentials<'google'> | null>();
    // @ts-expect-error -- undefined is not "off": a forgotten env var must not turn a provider off
    const unset: AuthRuntime<typeof withGoogle> = { ...base, providers: { google: undefined } };
    expectTypeOf(unset).not.toBeNever();
  });

  it('rejects credentials for a method that is not enabled', () => {
    const extra: AuthRuntime<typeof withGoogle> = {
      ...base,
      // @ts-expect-error -- github is not enabled
      providers: { google: credentials, github: credentials },
    };
    expectTypeOf(extra).not.toBeNever();
    // @ts-expect-error -- null turns off an enabled method; a method that is not enabled takes nothing
    const offExtra: AuthRuntime<typeof withGoogle> = { ...base, providers: { google: null, github: null } };
    expectTypeOf(offExtra).not.toBeNever();
  });

  it('needs no providers without social methods', () => {
    expectTypeOf(passwordOnly.methods).toEqualTypeOf<readonly ['password']>();
    const ok: AuthRuntime<typeof passwordOnly> = { ...base };
    expectTypeOf(ok).not.toBeNever();
  });

  it('reads them from a boot-time function, as the bindings do', () => {
    const runtime: () => AuthRuntime<typeof withGoogle> = () => ({
      ...base,
      // @ts-expect-error -- github is not enabled, also inside a returned literal
      providers: { google: credentials, github: credentials },
    });
    expectTypeOf(runtime).returns.toHaveProperty('providers');
  });
});

describe('passkey options', () => {
  it('are required when a written method list names passkey', () => {
    defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['passkey'], passkey: { rpName: 'Notes' } });
    // @ts-expect-error `passkey: { rpName }` is missing
    defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password', 'passkey'] });
    expectTypeOf<Parameters<typeof defineAuth<readonly ['passkey']>>[0]['passkey']>().toEqualTypeOf<{
      readonly rpName: string;
    }>();
  });
});
