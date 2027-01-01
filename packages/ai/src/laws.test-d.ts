/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, local models first: the provider comes from `LLM_PROVIDER` and keys at runtime;
 * - law 3, cost telemetry names the resolved model: what a log line says is a runtime value;
 * - law 4, no vectors here and no `process.env` in the core: a type cannot see a missing import or a global read;
 * - law 6, tombstones acknowledged only against a durable index: `durable` is a runtime `boolean`;
 * - law 9, feature code sees an adapter: a type cannot forbid `new OpenAIService(...)` in app code;
 * - law 10, `createFlow` runs in memory: a fact about where state lives, not a type;
 * - law 11, not cross-runtime yet: a fact about `node:crypto`, checked by the runtime tests.
 */
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import type { EmbeddingSpace } from '@arki/embeddings';

import type { KVStore, LLMProviderWithUsage } from './index.js';
import { BudgetManager, createLLMProvider, createVectorIndex, defineAgentTool } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const space: EmbeddingSpace;
declare const kv: KVStore;
declare const llm: LLMProviderWithUsage;

describe('the laws the compiler holds', () => {
  it('law 2: there is no stub provider name', () => {
    createLLMProvider({ provider: 'ollama' });
    // @ts-expect-error -- 'stub' is not one of LLM_PROVIDERS
    createLLMProvider({ provider: 'stub' });
  });

  it('law 5: the vector index takes its size from the space, never from the app', () => {
    expectTypeOf(createVectorIndex(space, { collection: 'docs', payloadIndexes: [], env: {} })).not.toBeAny();
    // @ts-expect-error -- `dimensions` is not an option: the space carries it
    expectTypeOf(createVectorIndex(space, { collection: 'docs', payloadIndexes: [], env: {}, dimensions: 768 })).not.toBeAny();
    // @ts-expect-error -- `model` is not an option: the space carries it
    expectTypeOf(createVectorIndex(space, { collection: 'docs', payloadIndexes: [], env: {}, model: 'nomic-embed-text' })).not.toBeAny();
  });

  it('law 7: an expected refusal is in the return type, so a caller must handle it', async () => {
    const text = await llm.generateText('hi');
    if (typeof text === 'string') expectTypeOf(text).toEqualTypeOf<string>();
    // @ts-expect-error -- the answer may be a returned failure such as `RateLimited`, not a string
    const unchecked: string = await llm.generateText('hi');
    void unchecked;

    const budget = new BudgetManager(kv, { limits: { daily: 1 } });
    const refusal = await budget.checkBudget('user_1', 0.5);
    if (refusal !== undefined) expectTypeOf(refusal.code).toEqualTypeOf<'ai.budget_exceeded'>();
    // @ts-expect-error -- the check may return `BudgetExceeded`, so it is not always `undefined`
    const none: undefined = await budget.checkBudget('user_1', 0.5);
    void none;
  });

  it('law 8: a tool with an output schema returns that schema type', () => {
    const output = z.object({ celsius: z.number() });
    defineAgentTool({
      name: 'weather',
      description: 'Current temperature',
      inputSchema: z.object({ city: z.string() }),
      output,
      execute: () => ({ celsius: 21 }),
    });
    defineAgentTool({
      name: 'weather',
      description: 'Current temperature',
      inputSchema: z.object({ city: z.string() }),
      output,
      // @ts-expect-error -- 'warm' is not the number the output schema needs
      execute: () => ({ celsius: 'warm' }),
    });
  });
});
