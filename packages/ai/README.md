# @arki/ai

> Call AI models from TypeScript and get typed JSON back, with budgets, safety checks, test fakes and a tool-loop runtime.

Calls an AI model (local Ollama by default, or OpenAI and other cloud providers) and returns JSON that matches your schema.

Use it when your app calls a model and needs checked output, cost control and tests that need no network.

- [Install](#install), [Quick start](#quick-start), [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support) and [Common tasks](#common-tasks)
- [SQLite and erasure](#sqlite) and [Observability](#observability)
- [Failure behaviour](#failure-behaviour), [Limits](#limits) and [Public imports](#public-imports)
- [Documentation](#documentation) and [Support](#support)

## Install

```sh
bun add @arki/ai @arki/failure zod
npm i @arki/ai @arki/failure zod
```

`@arki/failure` gives you `isFailure`. Everything heavy is an optional peer: install `@arki/dot` for `@arki/ai/dot`, `drizzle-orm` and `@arki/db` for `@arki/ai/drizzle`, `react` and `@ai-sdk/react` for `@arki/ai/react`.

To run a model on your machine, install [Ollama](https://ollama.com) and pull the default model: `ollama pull qwen4`.

## Quick start

Ask a model for typed JSON. The schema (zod here, but any Standard Schema works) is what the answer must look like.

```ts skip="needs a running model"
import { z } from 'zod';

import { createLLMProvider } from '@arki/ai';
import { isFailure } from '@arki/failure';

// Reads LLM_PROVIDER (default `ollama`) and LLM_MODEL (default `qwen4:latest`).
const llm = createLLMProvider();
const answer = await llm.generateStructuredResult('Name one planet.', z.object({ planet: z.string() }));
if (isFailure(answer)) throw new Error(answer.code); // e.g. `ai.rate_limited`
console.log(answer.value); // { planet: 'Mars' }
```

Nothing leaves your machine until you call a model. Vectors come from `@arki/embeddings`, not from this package. Next: [Set up AI](docs/recipes/set-up-ai.md) takes you from nothing to a first model call.

### Which call to use

- `generateStructuredResult(prompt, schema)`: the one call for typed JSON. It returns `{ value, usage, provider, model }`, or a failure value: `RateLimited` (`ai.rate_limited`), `InvalidOutput` for JSON that is broken or does not fit the schema (`ai.invalid_output`), `IncompleteGeneration` for a cut-off answer (`ai.incomplete`), `ProviderFailed` for an outage (`ai.provider_failed`), and the rest of `ProviderFailure`. Check it with `isFailure`. Ready-made schemas for a summary, a question, a class, entities and sentiment are `CommonSchemas` in `@arki/ai/zod`.

## When not to use this

- You only need one provider's SDK and will never change it. Use that SDK (or the AI SDK, `ai`) directly.
- You need work that survives a restart or waits for hours. `createFlow` runs in memory. Use an `@arki/journal` workflow.
- You need browser or Hermes support for the server entries. They import `node:crypto` and Node clients.
- You want a hosted agent platform with memory and evals. This package adapts the tool loop only.

## Runtime support

Node, Bun and Deno. The React entries target the browser; the server entries do not. See [Runtime support](docs/runtimes.md) for the tested versions.

## Common tasks

### Get typed JSON in a test

Check the provider, call it, and read what the call used. In a test, the fake provider stands in for the model:

```ts run expect
import { z } from 'zod';

import { calculateLLMCost } from '@arki/ai';
import { createFakeLLMProvider } from '@arki/ai/testing';
import { isFailure } from '@arki/failure';

const llm = createFakeLLMProvider({ answers: [{ planet: 'Mars' }], usage: { inputTokens: 12, outputTokens: 4 } });
const answer = await llm.generateStructuredResult('Name one planet.', z.object({ planet: z.string() }));
// Rate limits, refusals and bad answers come back as failures, never as thrown errors.
if (isFailure(answer)) throw new Error(answer.message);
const { inputTokens = 0, outputTokens = 0 } = answer.usage;
const usd = calculateLLMCost('qwen4:latest', inputTokens, outputTokens, { provider: 'ollama' });

console.log(JSON.stringify({ value: answer.value, usage: answer.usage, usd }));
```

```text
{"value":{"planet":"Mars"},"usage":{"inputTokens":12,"outputTokens":4},"usd":0}
```

### Check the provider before the first call

In the app, ask before the first call. `probeLLMProvider()` never throws:

```ts skip="needs a running Ollama"
import { createLLMProvider, probeLLMProvider, ProviderUnavailable } from '@arki/ai';

const ready = await probeLLMProvider();
if (ProviderUnavailable.is(ready)) console.log(`not ready: ${ready.data.problem}`);
else console.log(await createLLMProvider(ready).generateText('Say hi.'));
```

The long guides are in [the reference](docs/reference.md): [text and structured generation](docs/reference.md#generate-text-and-structured-data), [embeddings and the vector index](docs/reference.md#embeddings-and-the-vector-index), [the tool loop](docs/reference.md#the-tool-loop), [flows](docs/reference.md#flows) and [React](docs/reference.md#react).

### Run steps in memory with a flow

A flow runs steps in memory, one after another. A restart loses a run that is in flight.

```ts
import { createFlow } from '@arki/ai';

type StoryState = { outline?: string; draft?: string };

type StoryContext = {
  /** Calls a model. A test passes a plain function instead. */
  write: (instruction: string) => Promise<string>;
};

/** Two steps in memory: outline, then draft. A restart loses a run that is in flight. */
const draftStory = createFlow<StoryState, StoryContext>({
  start: 'outline',
  nodes: {
    outline: {
      id: 'outline',
      run: async (_state, context) => ({ outline: await context.write('Outline a short story about a pizza oven that learns to count.') }),
      next: 'draft',
    },
    draft: {
      id: 'draft',
      run: async (state, context) => ({ draft: await context.write(`Write it from: ${state.outline ?? ''}`) }),
      next: undefined,
    },
  },
});

// Run it with `draftStory.run(initialState, context)`.
```

## SQLite

A tombstone is a row that records a deleted item, so the vector index can erase its vectors too. The tombstone table is written once. Pass it the column kit for your database. The outbox has one file per database, because Drizzle's Postgres and SQLite query builders are different classes.

```ts
import { pgSchema } from 'drizzle-orm/pg-core';

import { createTombstoneTable, tombstoneOutbox } from '@arki/ai/drizzle';
import { defineId } from '@arki/contracts';
import { pgColumns } from '@arki/db/pg';

const tombstones = createTombstoneTable(pgColumns(pgSchema('app')), {
  name: 'vector_tombstones',
  idPrefix: 'vtmb_',
  userId: defineId('usr_'), // types `user_id`
});
export const outbox = tombstoneOutbox(tombstones.table);
```

```ts
import { createTombstoneTable, sqliteTombstoneOutbox } from '@arki/ai/drizzle/sqlite';
import { defineId } from '@arki/contracts';
import { sqliteColumns } from '@arki/db/sqlite';

const tombstones = createTombstoneTable(sqliteColumns(), {
  name: 'vector_tombstones',
  idPrefix: 'vtmb_',
  userId: defineId('usr_'),
});
export const outbox = sqliteTombstoneOutbox(tombstones.table);
```

SQLite limits that apply here:

- Timestamps keep milliseconds, not microseconds. Rows written in the same millisecond drain in id order.
- `varchar(256)` columns become `text` with a `CHECK (length(col) <= 256)`.
- Tables are not `STRICT`: raw SQL can store a wrongly typed value. Drizzle-typed writes are unaffected.

## Failure behaviour

A bug or bad configuration throws. An expected problem is returned as a value: check it with `isFailure` from `@arki/failure`.

| Result                                                                                                                                                             | When                                                                                                                                                                                    | What to do                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `RateLimited` (returned, code `ai.rate_limited`, status 429, data `{ retryAfterMs }`)                                                                              | The local limiter has no free slot.                                                                                                                                                     | Wait `retryAfterMs`, then retry.                                                        |
| `BudgetExceeded` (returned, code `ai.budget_exceeded`, status 402)                                                                                                 | The estimated cost passes the budget of one period.                                                                                                                                     | Wait for the period to reset, or raise the limit.                                       |
| `CircuitOpen` (returned by `CostCircuitBreaker.execute`, code `ai.circuit_open`, status 503, data `{ reason, retryAfterMs, cumulativeCostUsd, costThresholdUsd }`) | The breaker is open, or this call would cross `costThresholdUsd`. The operation did not run.                                                                                            | Wait `retryAfterMs`, or raise the threshold.                                            |
| `KeywordSearchUnavailable` (returned by `SemanticSearchService.search`, code `ai.keyword_search_unavailable`, status 500)                                          | Mode `keyword` with no keyword search provider.                                                                                                                                         | Pass a `KeywordSearchProvider`, or search in `semantic` mode.                           |
| `ProviderUnavailable` (returned by `probeLLMProvider`, code `ai.provider_unavailable`, status 503, data `{ provider, model, problem }`)                            | `problem` is `unreachable` (Ollama or the `baseURL` server does not answer), `model_missing` (Ollama runs without the model) or `missing_key`. The `llm` Dot plugin fails boot with it. | Start Ollama and `ollama pull` the model, or set the provider's key.                    |
| `ConfigurationError` (thrown)                                                                                                                                      | A key, model or variable is missing or wrong.                                                                                                                                           | Set what the message names.                                                             |
| `GenerationError`, `EmbeddingError`, `VectorSearchError` (thrown)                                                                                                  | The provider or the store is down or refused.                                                                                                                                           | Read `cause`. Retry later.                                                              |
| `ToolOutputError` (thrown, code `TOOL_OUTPUT_ERROR`)                                                                                                               | A tool result did not match its `output` schema. The run emits `tool:error`.                                                                                                            | Fix the tool's `execute`.                                                               |
| A failure a tool returns                                                                                                                                           | An expected outcome of that tool.                                                                                                                                                       | Nothing: the model reads the remediation and tries again. The run emits `tool:failure`. |

Check a returned value with `isFailure` from `@arki/failure`, or a definition's `is`: `RateLimited.is(result)`.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                                                                                                          | When                                                    | Attributes                                                   |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------ |
| `ai.vector.<operation>` (`upsert`, `search`, `search_sparse`, `retrieve`, `scroll`, `delete`, `delete_batch`) | each Qdrant call                                        | `ai.vector.collection`, `failure.code` on failure            |
| `ai.transcribe`                                                                                               | each Deepgram transcription                             | `ai.provider`, `failure.code` on failure                     |
| `ai.mastra.run_tool_loop`                                                                                     | one Mastra tool loop, for the life of its stream        | `failure.code` of the first `run:error`                      |
| `ai.reconcile`                                                                                                | one `runVectorReconciliation` tick                      | `ai.reconcile.*` counts, `failure.code` of the first failure |
| `gen_ai` spans (`@ai-sdk/otel`)                                                                               | each generation or tool loop that spreads `aiTelemetry` | model, function id, token usage, finish reason               |

Name a call in traces with `telemetry: { functionId: 'app.summarize' }` in `GenerateOptions`; unset, the id is `<provider>.<operation>`.

Prompts and model output are not recorded by default. `AI_TELEMETRY_RECORD_CONTENT=on` adds them (the AI SDK's `recordInputs` and `recordOutputs`) to the `gen_ai` spans. `AI_TELEMETRY=off` turns the `gen_ai` spans off. Both are read at each call; browsers and Hermes have no `process`, so there the spans are on and the content is off.

Metrics: none. Token usage is on the `gen_ai` spans and in the hooks registered with `registerTelemetry` (`@arki/ai/sdk`).

Not instrumented: cost, safety, validation and prompt helpers (pure computation, no I/O); the `vectorIndex()` and `llm()` Dot units (Dot spans their boot, the `llm()` probe included, as `dot.unit.boot`).

## Limits

- **Import paths can move.** Parts of this package have moved to their own packages (vectors are now `@arki/embeddings`). `CHANGELOG.md` notes each move.
- **Not cross-runtime.** Qdrant imports `node:crypto`. Do not import `@arki/ai`'s server entries in a browser bundle.
- **Flow retry waits return failures.** A failed retry wait returns the original `UnexpectedDefect` alongside inferred node refusals. Check the result before using its state; persist required business failure state before propagating it. Existing FlowError exception paths retain their documented behaviour.
- **Flow is not durable.** `createFlow` loses a run on restart. A run that waits for hours belongs in an `@arki/journal` workflow.
- **Rate-limit check comes first.** `streamText` takes a limiter slot before it returns the stream. Check for `RateLimited` before you iterate: a `RateLimited` value is not a stream.
- **Reconciliation is capped per run.** `runVectorReconciliation` handles at most `ROW_CAP_PER_RUN` (50) rows and `TOMBSTONE_CAP_PER_RUN` (200) tombstones per call. With 10 000 pending tombstones you need 50 calls (cron runs) to clear them.
- **Only a durable index acknowledges erasure.** With no `QDRANT_URL` the index is in memory (`durable: false`), and tombstones stay pending.
- **Spans leave prompts out.** Generation calls report `gen_ai` spans whenever an OpenTelemetry tracer provider is registered. Prompts, model output, tool arguments and tool results are not on them unless the app sets `AI_TELEMETRY_RECORD_CONTENT=on`. `AI_TELEMETRY=off` turns the spans off.
- **Your `registerTelemetry` hooks still fire.** Each call passes its span integration, and the SDK then ignores the global ones. So each call also passes every integration registered with `registerTelemetry` (`@arki/ai/sdk`), read at the call: your hooks (tokens, cost) and the spans both see it.
- **The probe does not test a key.** `probeLLMProvider` checks that a cloud key is set, not that the provider accepts it. A wrong key still fails at the first call.
- **Usage can be missing.** `usage.inputTokens` and `usage.outputTokens` are `undefined` when the provider does not report them. Do not read that as zero.
- **The fake is not a model.** `createFakeLLMProvider` answers from a script. A test of what a model would reason passes or fails for the wrong reason.
- **Small local models fail more often on structured output.** Ollama's constrained decoding keeps output on the schema; a model that is too small still gives weak content.
- **`@mastra/core` is pinned** to `1.37.1` as an optional peer. Other versions are untested.

## Public imports

Start with `@arki/ai` and `@arki/ai/testing`. Add `@arki/ai/cost` and `@arki/ai/safety` when you need budgets or input checks. The rest is optional. Every import path is listed in `package.json` `exports`; no other path resolves. The root entry reaches no Node built-in, so it bundles for the browser.

| Import | What it gives you |
| --- | --- |
| `@arki/ai` | Providers (`createLLMProvider`, Ollama, OpenAI, Anthropic and more), `generateStructuredResult`, token usage, `probeLLMProvider`, the vector index, semantic search and `createFlow`. |
| `@arki/ai/testing` | `createFakeLLMProvider`: scripted answers and usage with no network, for tests. |
| `@arki/ai/cost` | Budgets, a circuit breaker and cost estimates. |
| `@arki/ai/safety` | Prompt-injection checks, PII redaction and output filtering. |
| `@arki/ai/dot` | `vectorIndex` and `llm` plugins for a Dot app (Dot is the Arki app framework). `llm` checks the provider at boot. |
| `@arki/ai/drizzle` | The erasure tombstone table and its Postgres outbox. |
| `@arki/ai/drizzle/sqlite` | The same table and outbox on SQLite (libSQL). |
| `@arki/ai/react` | Chat, streaming text and search components and hooks. |
| `@arki/ai/react/index` | The React entry by its index path. |
| `@arki/ai/react/md` | Markdown rendering for chat output. |
| `@arki/ai/env` | The package environment schema and the parsed `env`. |
| `@arki/ai/sdk` | A re-export of the AI SDK (`ai`), so your app uses the version this package was built with. |
| `@arki/ai/anthropic` | Anthropic models, imported directly. |
| `@arki/ai/google` | Google models, imported directly. |
| `@arki/ai/groq` | Groq models, imported directly. |
| `@arki/ai/mistral` | Mistral models, imported directly. |
| `@arki/ai/openai` | OpenAI models, imported directly. |
| `@arki/ai/mastra` | The bridge to Mastra agents. |
| `@arki/ai/transcription` | Speech-to-text through Deepgram. |
| `@arki/ai/validation` | The config and input types. |
| `@arki/ai/zod` | The Zod schemas of the package: request bodies, stored documents and config. |
| `@arki/ai/runtime/index` | The tool-loop runtime on its own. |
| `@arki/ai/ai-service/types` | Service types. |
| `@arki/ai/capabilities/ask` | A ready-made capability: answer a question over a transcript. |
| `@arki/ai/capabilities/episode-analysis` | A ready-made capability: analyse an episode transcript. |
| `@arki/ai/capabilities/pips` | A ready-made capability: find candidate intervals in a transcript. |
| `@arki/ai/capabilities/queue` | A ready-made capability: order a queue of items. |
| `@arki/ai/capabilities/podhop` | Written for one product: moment selection and narration. Node only, because it runs the macOS `say` command. Not general purpose. |

`llms.txt` lists every export.

## Documentation

- [Set up AI](docs/recipes/set-up-ai.md): from nothing to a first model call.
- [Reference](docs/reference.md): the long guides.
- [Agent guide](docs/agent-guide.md): tasks and rules for agents.
- [Runtime support](docs/runtimes.md): tested runtime versions.
- [Changelog](CHANGELOG.md): what changed in each version.


## Support

Report bugs and ask questions on the [Arki issue tracker](https://github.com/arki-labs/arki/issues). Include the package version, your `LLM_PROVIDER`, and the error code.

## License

MIT
