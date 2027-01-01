/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, a refusal is returned, not thrown: TypeScript does not type what a function throws;
 * - law 2, every answer goes through the output check: a runtime check of counts and numbers;
 * - law 3, beyond the result type: that no partial vectors leak out is a runtime behaviour;
 * - law 4, no provider SDK, `process.env` or `node:*` in the root: an import graph, held by the runtime checks;
 * - law 5, no environment reads and no network on create: runtime behaviours;
 * - law 6, spaces are never mixed: two spaces have the same type, `isSameSpace` and `SpaceMismatch` check them;
 * - law 7, input text is never changed: a runtime behaviour;
 * - law 8, a failure listed in `EMBED_FAILURES`: a list a review checks, not a type;
 * - law 9, types written once: a review rule;
 * - law 10, `fakeEmbedder` is not semantic: a fact about its vectors;
 * - law 11, beyond the factory result: a per-call option is checked by `assert` at runtime.
 */
import { describe, expectTypeOf, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { EmbeddingModel } from './index.js';
import { embedMany } from './index.js';
import { createOpenAIModel } from './openai/index.js';
import { fakeEmbedder } from './testing/index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const embedder = fakeEmbedder({ dimensions: 8 });

describe('the laws the compiler holds', () => {
  it('law 3: a failed embedMany has no vectors, so vectors are read only after the failure check', async () => {
    const batch = await embedMany(embedder, ['a', 'b']);
    // @ts-expect-error -- `batch` may be a failure, which has no `vectors`
    void batch.vectors;
    if (!isFailure(batch)) expectTypeOf(batch.vectors).toEqualTypeOf<readonly (Float32Array | Int8Array | Uint8Array)[]>();
  });

  it('law 5: an app passes the key to createXModel, the package never finds one', () => {
    const keyed = createOpenAIModel({ apiKey: 'sk-test' });
    expectTypeOf(keyed).not.toBeNever();
    // @ts-expect-error -- `apiKey` is required: the package does not read `OPENAI_API_KEY` for you
    const unkeyed = createOpenAIModel({});
    expectTypeOf(unkeyed).not.toBeNever();
  });

  it('law 11: a factory returns ConfigurationFailure, so its result is checked before use', () => {
    const model = createOpenAIModel({ apiKey: 'sk-test' });
    // @ts-expect-error -- `model` may be a ConfigurationFailure, which is not an EmbeddingModel
    const unchecked: EmbeddingModel = model;
    void unchecked;
    if (!isFailure(model)) {
      const checked: EmbeddingModel = model;
      void checked;
    }
  });
});
