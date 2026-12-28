/**
 * Ollama Service — local-first LLM provider for `@arki/ai`.
 *
 * Targets a locally-running Ollama daemon (default `http://localhost:11434`)
 * via the `ai-sdk-ollama` AI SDK v6 provider — *not* the OpenAI-compat
 * shim and not raw `ollama-js`. The choice gives us, in one swap:
 *
 *   1. **Constrained decoding via Ollama's native `format` param.** The
 *      provider feeds the JSON Schema (derived from the Zod schema by
 *      AI SDK's `Output.object()`) directly into Ollama's grammar
 *      engine. Result: every emitted token is a valid prefix of the
 *      schema.
 *   2. **Cascade JSON repair, automatic.** When constrained decoding
 *      produces output that nonetheless fails Zod parsing (a refinement
 *      like `.min(5)` on an array, a stray trailing comma from a
 *      smaller model, etc.), `ai-sdk-ollama`'s enhanced `generateText`
 *      / `streamText` runs `jsonrepair` then an Ollama-specific
 *      fallback transparently — controlled by `enableTextRepair`
 *      (default `true`).
 *   3. **v6-idiomatic `generateText({ output: Output.object(...) })`.**
 *      Same SDK surface as our `OpenAIService` and `AnthropicService`,
 *      so the three providers remain interchangeable through the
 *      `DiscoveryLlmAdapter` boundary. The deprecated
 *      `generateObject` / `streamObject` paths are NOT used — they emit
 *      deprecation warnings under `ai@^6` and are scheduled for
 *      removal.
 *
 * No API key, no egress, no per-call cost. Per `@arki/ai/AGENTS.md`
 * LAW 1, this is the **default** LLM provider in Arki — cloud
 * providers are explicit fall-throughs.
 */

import type { ModelMessage } from 'ai';
import { Output } from 'ai';
import { createOllama, generateText, streamText } from 'ai-sdk-ollama';

import { z } from '@arki/contracts';
import { isFailure } from '@arki/failure';
import type { SchemaOutput, StandardSchemaV1 } from '@arki/schema';

import type { ProviderFailure } from '../failures.js';
import { debugService } from '../debug.js';
import { ConfigurationError } from '../errors.js';
import { deterministicSeedSchema } from '../setting-schemas.js';
import { modelSchema } from './model-schema.js';
import { finishFailure, providerFailure, readTextParts } from './provider-failure.js';
import { aiTelemetry } from './telemetry.js';
import type { GenerateOptions, Generation } from './types.js';

type ChatMessage = ModelMessage;

export type OllamaServiceConfig = {
  /** Disable extended reasoning for latency-sensitive structured extraction. */
  think?: boolean;
  /** Model tag, e.g. `gemma4`, `qwen4`, `llama3.2-vision:11b`. */
  model?: string;
  /**
   * Base URL of the Ollama daemon. Defaults to `OLLAMA_HOST` env, then
   * `OLLAMA_BASE_URL` env (with `/v1` suffix stripped if present), then
   * `http://localhost:11434`.
   */
  host?: string;
  /** Default sampling temperature (0–2). */
  temperature?: number;
  /** Per-call retry budget. Local models rarely need >1 retry. */
  maxRetries?: number;
  /**
   * How long the daemon should keep the model resident in memory
   * after a call completes. Forwarded as `keep_alive` to the Ollama
   * provider's `chat` settings.
   *
   * Format accepts duration strings like `'5m'`, `'20m'`, `'1h'`,
   * or `0` to unload immediately. Defaults to Ollama's built-in
   * 5-minute idle unload.
   *
   * Why a caller might set this: pipelines that issue many vision
   * calls back-to-back pay a 10-20s reload cost every time the model
   * unloads between calls. A longer keep-alive amortizes that cost.
   */
  keepAlive?: string | number;
  /**
   * Context window in tokens, forwarded as Ollama's `num_ctx`. Defaults to the daemon's choice, which
   * for recent models is their full trained context (1 048 576 tokens for qwen4): a large model then
   * reserves far more memory than its weights, and two such models evict each other on a 96 GB Mac. Batch jobs with short
   * prompts should set it (16 384 is plenty for a one-page prompt plus reasoning).
   */
  contextLength?: number;
  /**
   * Run every call at temperature 0 with this seed, overriding any per-call temperature, so the
   * same input gets the same answer. Defaults to `AI_DETERMINISTIC_SEED`; meant for tests.
   */
  deterministicSeed?: number;
};

export type OllamaGenerationOptions = Pick<GenerateOptions, 'telemetry'> & {
  temperature?: number;
  maxRetries?: number;
  systemPrompt?: string;
  /**
   * Per-token streaming callback. When provided, the service uses
   * `streamText` so each delta token (the raw text the model emits
   * mid-generation) is forwarded to this callback. The structured
   * output is still parsed + Zod-validated at the end of the stream,
   * so the caller gets the same `T` return value as the non-streaming
   * path — `onToken` is purely a side-channel for observability
   * (debug panes, smoke tests, log files, …).
   *
   * NB: with constrained decoding, partial output is always a valid
   * JSON prefix — useful when you want to render structured output
   * progressively. For *parsed* partial objects (DeepPartial<T> as
   * the model fills fields in), expose `partialOutputStream` from the
   * underlying `streamText` result instead.
   */
  onToken?: (chunk: string) => void;
  /**
   * Abort signal forwarded to the AI SDK (`abortSignal`). When the
   * signal aborts, the streaming/non-streaming request is cancelled
   * AND the upstream Ollama daemon stops generating — without this,
   * a cockatiel timeout would hand control back to the caller while
   * the model kept burning cycles on a now-orphaned response.
   */
  signal?: AbortSignal;
};

/**
 * Streaming options for {@link OllamaService.streamConversation}. Extends the
 * base generation options with lifecycle callbacks that mirror
 * `OpenAIService`'s stream surface, so the three providers stay interchangeable
 * for streaming callers (e.g. a chat copilot endpoint).
 */
export type OllamaStreamOptions = OllamaGenerationOptions & {
  onStart?: () => void;
  onComplete?: (text: string) => void;
  /** Called with the failure that ends the stream, just before the stream yields it. */
  onError?: (failure: ProviderFailure) => void;
};

const DEFAULT_MODEL = 'gemma4';
const DEFAULT_TEMPERATURE = 0.7;
const DEFAULT_MAX_RETRIES = 1;

/**
 * Resolve the Ollama daemon host with sensible fallbacks.
 *
 * `OLLAMA_BASE_URL` is what the discovery feature uses, plus many
 * `@ai-sdk/openai`-against-`/v1` setups. The `ai-sdk-ollama` provider
 * expects a host without the `/v1` suffix, so we strip it when present.
 * That way operators can keep one env var across both call paths.
 * A host that is not an http or https URL throws `ConfigurationError` when the service is built.
 */
function resolveHost(explicit?: string): string {
  const raw = explicit ?? process.env['OLLAMA_HOST'] ?? process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434';
  const host = raw.replace(/\/v1\/?$/, '');
  if (!ollamaHostSchema.safeParse(host).success)
    throw new ConfigurationError(
      `Ollama host "${host}" is not an http or https URL. Fix \`host\`, OLLAMA_HOST or OLLAMA_BASE_URL, e.g. http://localhost:11434.`,
    );
  return host;
}

const ollamaHostSchema = z.url({ protocol: /^https?$/ });

/**
 * `AI_DETERMINISTIC_SEED`, read on its own: the service reads only its own settings, so a bad
 * variable it never uses (say `QDRANT_URL`) cannot stop it. An empty value counts as unset.
 */
function deterministicSeedFromEnv(): number | undefined {
  const raw = process.env['AI_DETERMINISTIC_SEED'];
  const parsed = deterministicSeedSchema.safeParse(raw === '' ? undefined : raw);
  if (!parsed.success) throw new ConfigurationError(`AI_DETERMINISTIC_SEED must be a whole number, got "${raw ?? ''}".`);
  return parsed.data;
}

/**
 * Local-first LLM service. Mirrors `OpenAIService` / `AnthropicService`
 * for the `generateStructured*` methods — drop-in compatible for callers
 * typed against the `DiscoveryLlmAdapter` boundary.
 */
export class OllamaService {
  readonly name = 'ollama';
  private readonly provider: ReturnType<typeof createOllama>;
  private readonly model: string;
  private readonly defaultTemperature: number;
  private readonly deterministicSeed: number | undefined;
  private readonly defaultMaxRetries: number;
  private readonly keepAlive: string | number | undefined;
  private readonly contextLength: number | undefined;
  private readonly think: boolean | undefined;

  constructor(config: OllamaServiceConfig = {}) {
    this.model = config.model ?? DEFAULT_MODEL;
    this.defaultTemperature = config.temperature ?? DEFAULT_TEMPERATURE;
    this.deterministicSeed = config.deterministicSeed ?? deterministicSeedFromEnv();
    this.defaultMaxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.keepAlive = config.keepAlive;
    this.contextLength = config.contextLength;
    this.think = config.think;

    const host = resolveHost(config.host);
    this.provider = createOllama({ baseURL: host });

    debugService.debug(
      '[Ollama] Service initialized (model: {model}, host: {host}, temperature: {temperature}, maxRetries: {maxRetries}, keepAlive: {keepAlive})',
      {
        model: this.model,
        host,
        temperature: this.defaultTemperature,
        maxRetries: this.defaultMaxRetries,
        keepAlive: this.keepAlive ?? 'default',
      },
    );
  }

  /** The sampling settings of one call: the asked temperature, or temperature 0 + the seed in deterministic mode. */
  private sampling(options: { readonly temperature?: number }): { temperature: number; seed: number | undefined } {
    if (this.deterministicSeed === undefined) {
      return { temperature: options.temperature ?? this.defaultTemperature, seed: undefined };
    }
    return { temperature: 0, seed: this.deterministicSeed };
  }

  /** The names and signal of one call, for the failure boundary. */
  private call(options: OllamaGenerationOptions) {
    return { provider: this.name, model: this.model, signal: options.signal };
  }

  /** Log a failed call at DEBUG; the result passes through unchanged. */
  /** The value with the call's usage and this service's names. */
  private generation<T>(value: T, usage: Generation<T>['usage']): Generation<T> {
    return { value, usage, provider: this.name, model: this.model };
  }

  private logged<T>(operation: string, result: T | ProviderFailure): T | ProviderFailure {
    const value: unknown = result;
    if (isFailure(value)) {
      debugService.debug('[Ollama] {operation} failed (model={model}): {code}', { operation, model: this.model, code: value.code });
    }
    return result;
  }

  /**
   * Build the ai-sdk-ollama LanguageModel for this call. Threads
   * `keep_alive` into the chat settings so the daemon doesn't unload
   * the model between calls (default Ollama unload is 5 min idle).
   */
  private buildModel() {
    return this.provider(this.model, {
      ...(this.keepAlive === undefined ? {} : { keep_alive: this.keepAlive }),
      ...(this.think === undefined ? {} : { think: this.think }),
      ...(this.contextLength === undefined ? {} : { options: { num_ctx: this.contextLength } }),
    });
  }

  /**
   * Single-prompt structured generation, with the call's token usage: `{ value, usage, provider, model }`.
   * Every way the call can fail is a returned `ProviderFailure`.
   */
  async generateStructuredResult<S extends StandardSchemaV1>(
    prompt: string,
    schema: S,
    options: OllamaGenerationOptions = {},
  ): Promise<Generation<SchemaOutput<S>> | ProviderFailure> {
    return this.structured([{ role: 'user', content: prompt }], schema, options);
  }

  /**
   * Multi-message structured generation. Uses AI SDK v6's
   * `generateText({ output: Output.object({ schema }) })` — the
   * stable replacement for the deprecated `generateObject`. Cascade
   * JSON repair is auto-applied by `ai-sdk-ollama`'s enhanced
   * functions (`enableTextRepair: true` by default).
   */
  async generateStructuredDataFromMessages<S extends StandardSchemaV1>(
    messages: ChatMessage[],
    schema: S,
    options: OllamaGenerationOptions = {},
  ): Promise<SchemaOutput<S> | ProviderFailure> {
    const answer = await this.structured(messages, schema, options);
    return isFailure(answer) ? answer : answer.value;
  }

  /** The one structured call both public methods make. */
  private async structured<S extends StandardSchemaV1>(
    messages: ChatMessage[],
    schema: S,
    options: OllamaGenerationOptions,
  ): Promise<Generation<SchemaOutput<S>> | ProviderFailure> {
    const { temperature, seed } = this.sampling(options);
    const maxRetries = options.maxRetries ?? this.defaultMaxRetries;
    const output = Output.object({ schema: modelSchema(schema, 'Ollama structured generation') });

    debugService.debug(
      '[Ollama] generateText (model={model}, messages={messages}, temperature={temperature}, stream={stream})',
      { model: this.model, messages: messages.length, temperature, stream: !!options.onToken },
    );

    try {
      // Streaming path — emit token deltas to `onToken` as the model
      // generates, then await the assembled + Zod-validated output. An
      // error part or an early finish ends the stream with a failure.
      if (options.onToken) {
        const result = await streamText({
          model: this.buildModel(),
          instructions: options.systemPrompt,
          messages,
          output,
          temperature,
          seed,
          maxRetries,
          abortSignal: options.signal,
          ...aiTelemetry('ollama.generateStructuredResult', options.telemetry),
        });

        for await (const chunk of readTextParts(result.fullStream, this.call(options))) {
          if (isFailure(chunk)) return this.logged('generateStructuredResult', chunk);
          options.onToken(chunk);
        }

        const value = await result.output;
        const { inputTokens, outputTokens } = await result.totalUsage;
        return this.generation(value, { inputTokens, outputTokens });
      }

      // Non-streaming path — single round-trip, full structured output
      // arrives in `result.output`.
      const result = await generateText({
        model: this.buildModel(),
        instructions: options.systemPrompt,
        messages,
        output,
        temperature,
        seed,
        maxRetries,
        abortSignal: options.signal,
        ...aiTelemetry('ollama.generateStructuredResult', options.telemetry),
      });

      const { inputTokens, outputTokens } = result.totalUsage;
      return this.logged(
        'generateStructuredResult',
        finishFailure(result.finishReason, this.call(options)) ?? this.generation(result.output, { inputTokens, outputTokens }),
      );
    } catch (error) {
      return this.logged('generateStructuredResult', providerFailure(error, this.call(options)));
    }
  }

  /**
   * Plain-text multi-turn generation. Sends the full conversation history to
   * the model and returns its natural-language reply *without* forcing a JSON
   * schema — unlike {@link generateStructuredDataFromMessages}, this preserves
   * the model's own voice and formatting. The anti-leak / role system prompt is
   * threaded via `options.systemPrompt`.
   */
  async generateConversation(
    messages: ChatMessage[],
    options: OllamaGenerationOptions = {},
  ): Promise<string | ProviderFailure> {
    const { temperature, seed } = this.sampling(options);
    const maxRetries = options.maxRetries ?? this.defaultMaxRetries;

    debugService.debug(
      '[Ollama] generateConversation (model={model}, messages={messages}, temperature={temperature})',
      { model: this.model, messages: messages.length, temperature },
    );

    try {
      const result = await generateText({
        model: this.buildModel(),
        instructions: options.systemPrompt,
        messages,
        temperature,
        seed,
        maxRetries,
        abortSignal: options.signal,
        ...aiTelemetry('ollama.generateConversation', options.telemetry),
      });
      return this.logged('generateConversation', finishFailure(result.finishReason, this.call(options)) ?? result.text);
    } catch (error) {
      return this.logged('generateConversation', providerFailure(error, this.call(options)));
    }
  }

  /**
   * Streaming variant of {@link generateConversation}. Yields each text delta as
   * the model emits it (for a typing-indicator UX) and invokes the optional
   * lifecycle callbacks. The abort signal cancels both the stream and the
   * upstream Ollama generation. When the stream fails or stops early, its last
   * item is the `ProviderFailure` (an abort is `Cancelled`).
   */
  async *streamConversation(
    messages: ChatMessage[],
    options: OllamaStreamOptions = {},
  ): AsyncGenerator<string | ProviderFailure, void, unknown> {
    const { temperature, seed } = this.sampling(options);
    const maxRetries = options.maxRetries ?? this.defaultMaxRetries;

    debugService.debug('[Ollama] streamConversation (model={model}, messages={messages}, temperature={temperature})', {
      model: this.model,
      messages: messages.length,
      temperature,
    });

    const call = this.call(options);
    options.onStart?.();

    let chunks: AsyncIterable<string | ProviderFailure> | readonly ProviderFailure[];
    try {
      const result = await streamText({
        model: this.buildModel(),
        instructions: options.systemPrompt,
        messages,
        temperature,
        seed,
        maxRetries,
        abortSignal: options.signal,
        ...aiTelemetry('ollama.streamConversation', options.telemetry),
      });
      chunks = readTextParts(result.fullStream, call);
    } catch (error) {
      chunks = [providerFailure(error, call)];
    }

    let fullText = '';
    for await (const chunk of chunks) {
      if (isFailure(chunk)) {
        const failure = this.logged('streamConversation', chunk);
        options.onError?.(failure);
        yield failure;
        return;
      }
      fullText += chunk;
      options.onToken?.(chunk);
      yield chunk;
    }

    options.onComplete?.(fullText);
  }
}
