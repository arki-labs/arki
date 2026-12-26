/**
 * The seal entry's types: keys are plain text for env vars, an unseal result is the token or the
 * one failure it can return (a widened union fails here), and `sealTokens` takes the public key
 * alone or both keys.
 */
import { describe, expectTypeOf, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { AuthRuntime } from './pg/types.js';
import { defineAuth } from './definition.js';
import { createSealKeys, isSealed, sealedKeyId, sealKeyId, sealToken, SealUnopenable, unsealToken } from './seal.js';

const definition = defineAuth({ app: { name: 'Mail', key: 'mail' }, methods: ['google'] });

describe('@arki/auth/seal', () => {
  it('createSealKeys gives both keys as text', () => {
    expectTypeOf(createSealKeys).returns.resolves.toEqualTypeOf<{
      readonly publicKey: string;
      readonly privateKey: string;
    }>();
  });

  it('sealToken takes text and a key and gives text; isSealed is a boolean test', () => {
    expectTypeOf(sealToken).parameters.toEqualTypeOf<[value: string, publicKey: string, options?: { readonly context?: string }]>();
    expectTypeOf(sealToken).returns.resolves.toEqualTypeOf<string>();
    expectTypeOf(isSealed).toEqualTypeOf<(value: string) => boolean>();
  });

  it('sealKeyId reads a public key, sealedKeyId reads a sealed value', () => {
    expectTypeOf(sealKeyId).toEqualTypeOf<(publicKey: string) => Promise<string>>();
    expectTypeOf(sealedKeyId).toEqualTypeOf<(value: string) => string | null>();
  });

  it('unsealToken gives the token or exactly auth.seal_unopenable', async () => {
    expectTypeOf(unsealToken).parameters.toEqualTypeOf<
      [value: string, privateKey: string | readonly string[], options?: { readonly context?: string }]
    >();
    const opened = await unsealToken('sealed:v1:x', 'key');
    if (isFailure(opened)) {
      expectTypeOf(opened.code).toEqualTypeOf<'auth.seal_unopenable'>();
    } else {
      expectTypeOf(opened).toEqualTypeOf<string>();
    }
  });

  it('SealUnopenable narrows an unseal result to that failure, and the rest to the token', async () => {
    const opened = await unsealToken('sealed:v1:x', 'key');
    expectTypeOf(SealUnopenable.code).toEqualTypeOf<'auth.seal_unopenable'>();
    expectTypeOf(SealUnopenable()).toEqualTypeOf<Extract<typeof opened, { readonly code: string }>>();
    if (SealUnopenable.is(opened)) {
      expectTypeOf(opened.code).toEqualTypeOf<'auth.seal_unopenable'>();
    } else {
      expectTypeOf(opened).toEqualTypeOf<string>();
    }
  });
});

describe('runtime().sealTokens', () => {
  it('is optional: the public key alone, or both keys', () => {
    expectTypeOf(definition.methods).toEqualTypeOf<readonly ['google']>();
    expectTypeOf<AuthRuntime<typeof definition>['sealTokens']>().toEqualTypeOf<
      { readonly publicKey: string; readonly privateKey?: string } | undefined
    >();
  });
});
