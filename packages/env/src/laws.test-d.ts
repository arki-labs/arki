/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, one `defineEnv` and no `process.env` elsewhere: a second call and a raw read both compile;
 * - law 2, no skip rule but `SKIP_ENV_VALIDATION=1`: a runtime rule;
 * - law 3, beyond the `Redacted` type: logging a revealed string is a `string`, and a `string` can be logged;
 * - law 4, beyond a Standard Schema: an async `validate` still fits the Standard Schema type, refused at runtime;
 * - law 5, lazy validation: a runtime behaviour;
 * - law 6, no bare `process` global: held by lint and the runtime checks, not by types;
 * - law 7, a bad environment fails loud: a thrown error is not in the types;
 * - law 8, the Dot plugin validates nothing in `configure`: it lives in `@arki/dot`;
 * - law 9, no hand-written benchmark numbers: prose, not code;
 * - law 10, beyond the key brands and returned failures: what a diagnostic echoes is runtime data;
 * - law 11, rotation order: a runtime behaviour;
 * - law 12, telemetry without an SDK and without values: a runtime behaviour.
 */
import { describe, it } from 'vitest';
import { z } from 'zod';

import { isFailure, orThrow } from '@arki/failure';

import { defineEnv, reveal, secret } from './index.js';
import { decryptValue, encryptValue, generateKeypair, parsePublicKey } from './node/index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const env = defineEnv({
  server: { STRIPE_KEY: secret(z.string().min(1)), PORT: z.coerce.number() },
  runtimeEnv: {},
});
declare const text: string;

describe('the laws the compiler holds', () => {
  it('law 3: a secret is a `Redacted` value, so it is not a `string` until `reveal`', () => {
    const raw: string = reveal(env.STRIPE_KEY);
    // @ts-expect-error -- a `secret(...)` variable is `Redacted`, not a `string`
    const leaked: string = env.STRIPE_KEY;
    void [raw, leaked];
  });

  it('law 4: every variable is a Standard Schema', () => {
    defineEnv({ server: { PORT: z.coerce.number() }, runtimeEnv: {} });
    // @ts-expect-error -- a plain value is not a Standard Schema
    defineEnv({ server: { PORT: 3000 }, runtimeEnv: {} });
  });

  it('law 10: node results carry their failures, and only a parsed key of the right kind is a key', () => {
    const pair = generateKeypair();
    // @ts-expect-error -- the result may be `KeyGenerationFailed`, not yet a keypair
    const unchecked: { readonly publicKey: string } = pair;
    if (isFailure(pair)) return;
    orThrow(encryptValue('value', pair.publicKey));
    // @ts-expect-error -- a raw string is not an `EnvPublicKey`: parse it with `parsePublicKey`
    orThrow(encryptValue('value', text));
    // @ts-expect-error -- a private key is not a public key
    orThrow(encryptValue('value', pair.privateKey));
    const parsed = parsePublicKey(text);
    if (!isFailure(parsed)) orThrow(encryptValue('value', parsed));
    // @ts-expect-error -- a public key cannot decrypt
    orThrow(decryptValue(text, pair.publicKey));
    orThrow(decryptValue(text, pair.privateKey));
    void unchecked;
  });
});
