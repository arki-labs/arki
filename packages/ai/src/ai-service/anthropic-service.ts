/**
 * Generic Anthropic Service using Vercel AI SDK
 * Provides helper methods for structured data generation
 */

import type { LanguageModelUsage, ModelMessage, SystemModelMessage } from 'ai';
import type { AnthropicLanguageModelOptions } from '@ai-sdk/anthropic';
import { anthropic } from '../anthropic.js';
import { generateText, NoObjectGeneratedError, Output, RetryError, streamText } from 'ai';

import { isFailure } from '@arki/failure';
import type { SchemaOutput, StandardSchemaV1 } from '@arki/schema';
import type { ProviderFailure } from '../failures.js';
import type { AIServiceConfig } from '../validation.js';

import { debugService } from '../debug.js';
import { RateLimited } from '../failures.js';
import { modelSchema } from './model-schema.js';
import { finishFailure, providerFailure, readTextParts } from './provider-failure.js';
import { aiTelemetry } from './telemetry.js';
import type { GenerateOptions, Generation } from './types.js';
import { rateLimiters } from '../utils/rate-limiter.js';
import { validateInput } from './validate-input.js';
import { aiServiceConfigSchema } from '../validation-schemas.js';
import { DEFAULT_ANTHROPIC_MODEL } from './factory.js';

type ChatMessage = ModelMessage;

/**
 * A system prompt part that can optionally be cached via Anthropic's prompt caching.
 * When `cacheControl` is set, the content is marked for caching at Anthropic's edge,
 * reducing cost by ~90% on cache hits (5-minute TTL).
 */
export type SystemPart = {
  text: string;
  cacheControl?: { type: 'ephemeral' };
};

/** Options for {@link AnthropicService.streamConversation}. */
type AnthropicStreamOptions = {
  temperature?: number;
  systemPrompt?: string | SystemPart[];
  signal?: AbortSignal;
  telemetry?: GenerateOptions['telemetry'];
  onStart?: () => void;
  onToken?: (chunk: string) => void;
  onComplete?: (text: string) => void;
  /** Called with the failure that ends the stream, just before the stream yields it. */
  onError?: (failure: ProviderFailure) => void;
};

export type AnthropicServiceConfig = Pick<AIServiceConfig, 'model' | 'temperature' | 'maxRetries'>;

/**
 * The tokens one answered call billed, under the AI SDK's own names (cache reads and writes in
 * `inputTokenDetails`), the model id that served it, and the provider's id for the response
 * (`null` when unknown). A count is `undefined` when the provider did not report it; never read
 * it as zero.
 */
export type CallUsage = {
  readonly usage: LanguageModelUsage;
  readonly model: string;
  readonly responseId: string | null;
};

/** Options for {@link AnthropicService.generateStructuredResult} and {@link AnthropicService.generateStructuredDataFromMessages}. */
export type AnthropicStructuredOptions = {
  temperature?: number;
  maxRetries?: number;
  systemPrompt?: string | SystemPart[];
  signal?: AbortSignal;
  telemetry?: GenerateOptions['telemetry'];
  /** How much the model thinks before answering. The provider's own default applies when unset. */
  effort?: AnthropicLanguageModelOptions['effort'];
  /**
   * Called once with the usage of every call the provider answered, whether the answer was used
   * or not: a cut-off or off-schema answer is billed too. Not called when no answer came back
   * (a local rate limit, a network or HTTP error): nothing was billed. Use it to record spend.
   */
  onUsage?: (call: CallUsage) => void;
};

/** The usage a thrown generation error still carries: an answer that did not parse was billed. */
function usageOfError(error: unknown, model: string): CallUsage | undefined {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (!NoObjectGeneratedError.isInstance(cause) || cause.usage === undefined) return undefined;
  return { usage: cause.usage, model: cause.response?.modelId ?? model, responseId: cause.response?.id ?? null };
}

/**
 * Converts a system prompt (string or SystemPart[]) into the format expected by
 * the Vercel AI SDK. When parts have `cacheControl`, they are passed via
 * `providerOptions.anthropic.cacheControl` for Anthropic's prompt caching.
 */
function buildSystemParam(systemPrompt: string | SystemPart[] | undefined): string | SystemModelMessage[] | undefined {
  if (!systemPrompt) return undefined;
  if (typeof systemPrompt === 'string') return systemPrompt;

  return systemPrompt.map((part): SystemModelMessage => ({
    role: 'system',
    content: part.text,
    providerOptions: part.cacheControl ? { anthropic: { cacheControl: part.cacheControl } } : undefined,
  }));
}

/**
 * Model-id prefixes of the Claude models that reject `temperature`, `top_p` and `top_k`
 * (the API answers 400 for any non-default value). Source: claude-api skill, thinking and
 * effort table (Fable/Mythos 5.x, Opus 5.5/5/4.8/4.7, Sonnet 5.5/5, Haiku 5.5). A prefix also
 * covers later ids of the same family, such as `claude-opus-5-5`.
 */
const SAMPLING_REJECTED_MODEL_PREFIXES = [
  'claude-fable-5',
  'claude-mythos-5',
  'claude-opus-5',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-sonnet-5',
  'claude-haiku-5',
] as const;

function acceptsSampling(model: string): boolean {
  return !SAMPLING_REJECTED_MODEL_PREFIXES.some((prefix) => model.startsWith(prefix));
}

export class AnthropicService {
  readonly name = 'anthropic';
  private model: string;
  private defaultTemperature: number;
  private defaultMaxRetries: number;

  constructor(config: AnthropicServiceConfig = {}) {
    const validConfig = validateInput(aiServiceConfigSchema, {
      provider: 'anthropic',
      ...config,
    });

    this.model = validConfig.model || DEFAULT_ANTHROPIC_MODEL;
    this.defaultTemperature = validConfig.temperature ?? 0.2;
    this.defaultMaxRetries = validConfig.maxRetries ?? 2;

    debugService.debug(
      '[Anthropic] Service initialized (model: {model}, temperature: {temperature}, maxRetries: {maxRetries})',
      { model: this.model, temperature: this.defaultTemperature, maxRetries: this.defaultMaxRetries },
    );
  }

  /**
   * The `temperature` to send: the per-call value, else the service default. `undefined` for a
   * model that rejects sampling parameters, so the request keeps the model's own sampling. An
   * explicit per-call value is dropped with a debug log instead of failing the request.
   */
  private temperatureFor(requested: number | undefined): number | undefined {
    if (acceptsSampling(this.model)) return requested ?? this.defaultTemperature;

    if (requested !== undefined) {
      debugService.debug('[Anthropic] Dropping temperature {temperature}: {model} rejects sampling parameters', {
        temperature: requested,
        model: this.model,
      });
    }
    return undefined;
  }

  /**
   * Generate structured data from a single text prompt, with the call's token usage:
   * `{ value, usage, provider, model }`. Every way the call can fail is a returned `ProviderFailure`.
   */
  async generateStructuredResult<S extends StandardSchemaV1>(
    prompt: string,
    schema: S,
    options: AnthropicStructuredOptions = {},
  ): Promise<Generation<SchemaOutput<S>> | ProviderFailure> {
    return this.structured([{ role: 'user', content: prompt }], schema, options);
  }

  /**
   * Generate structured data from message payloads (supports multimodal content)
   */
  async generateStructuredDataFromMessages<S extends StandardSchemaV1>(
    messages: ChatMessage[],
    schema: S,
    options: AnthropicStructuredOptions = {},
  ): Promise<SchemaOutput<S> | ProviderFailure> {
    const answer = await this.structured(messages, schema, options);
    return isFailure(answer) ? answer : answer.value;
  }

  /** The one structured call both public methods make. */
  private async structured<S extends StandardSchemaV1>(
    messages: ChatMessage[],
    schema: S,
    options: AnthropicStructuredOptions,
  ): Promise<Generation<SchemaOutput<S>> | ProviderFailure> {
    debugService.debug('[Anthropic] Generating structured data (messages: {messages}, temperature: {temperature})', {
      messages: messages.length,
      temperature: this.temperatureFor(options.temperature),
    });

    const system = buildSystemParam(options.systemPrompt);
    // Filled inside the rate-limited call, read after it: the usage of the answer, when one came back.
    const billed: { call?: CallUsage } = {};

    const result = await rateLimiters.anthropic.execute('generateStructuredResult', async () => {
      try {
        debugService.debug('[Anthropic] Calling Anthropic API for structured generation');

        const response = await generateText({
          model: anthropic(this.model),
          instructions: system,
          messages,
          output: Output.object({ schema: modelSchema(schema, 'Anthropic structured generation') }),
          maxRetries: options.maxRetries ?? this.defaultMaxRetries,
          temperature: this.temperatureFor(options.temperature),
          abortSignal: options.signal,
          providerOptions: options.effort ? { anthropic: { effort: options.effort } } : undefined,
          ...aiTelemetry('anthropic.generateStructuredResult', options.telemetry),
        });
        billed.call = { usage: response.totalUsage, model: response.response.modelId, responseId: response.response.id };

        debugService.debug('[Anthropic] Structured data generated (cache: creation={creation}, read={read})', {
          creation: response.usage.inputTokenDetails.cacheWriteTokens ?? 0,
          read: response.usage.inputTokenDetails.cacheReadTokens ?? 0,
        });

        const { inputTokens, outputTokens } = response.totalUsage;
        return (
          finishFailure(response.finishReason, this.call(options)) ?? {
            value: response.output,
            usage: { inputTokens, outputTokens },
            provider: this.name,
            model: this.model,
          }
        );
      } catch (error) {
        billed.call = usageOfError(error, this.model);
        return providerFailure(error, this.call(options));
      }
    });

    if (billed.call) options.onUsage?.(billed.call);
    return this.logged('generateStructuredResult', result);
  }

  /**
   * Generate plain text (helper for future use cases)
   */
  async generateText(
    prompt: string,
    options: {
      temperature?: number;
      maxRetries?: number;
      systemPrompt?: string;
      signal?: AbortSignal;
      telemetry?: GenerateOptions['telemetry'];
    } = {},
  ): Promise<string | ProviderFailure> {
    debugService.debug('[Anthropic] Generating text (prompt length: {length})', { length: prompt.length });

    try {
      const result = await generateText({
        model: anthropic(this.model),
        instructions: options.systemPrompt,
        prompt,
        temperature: this.temperatureFor(options.temperature),
        maxRetries: options.maxRetries ?? this.defaultMaxRetries,
        abortSignal: options.signal,
        ...aiTelemetry('anthropic.generateText', options.telemetry),
      });
      return this.logged('generateText', finishFailure(result.finishReason, this.call(options)) ?? result.text);
    } catch (error) {
      return this.logged('generateText', providerFailure(error, this.call(options)));
    }
  }

  /**
   * Plain-text multi-turn generation. Sends the full conversation history and
   * returns the model's natural-language reply (no JSON schema), preserving its
   * own voice. The system prompt goes through {@link buildSystemParam} so an
   * identical-every-turn prompt can be Anthropic prompt-cached.
   */
  async generateConversation(
    messages: ChatMessage[],
    options: {
      temperature?: number;
      maxRetries?: number;
      systemPrompt?: string | SystemPart[];
      signal?: AbortSignal;
      telemetry?: GenerateOptions['telemetry'];
    } = {},
  ): Promise<string | ProviderFailure> {
    debugService.debug('[Anthropic] generateConversation (messages: {messages})', { messages: messages.length });

    const system = buildSystemParam(options.systemPrompt);

    const result = await rateLimiters.anthropic.execute('generateConversation', async () => {
      try {
        const response = await generateText({
          model: anthropic(this.model),
          instructions: system,
          messages,
          maxRetries: options.maxRetries ?? this.defaultMaxRetries,
          temperature: this.temperatureFor(options.temperature),
          abortSignal: options.signal,
          ...aiTelemetry('anthropic.generateConversation', options.telemetry),
        });

        return finishFailure(response.finishReason, this.call(options)) ?? response.text;
      } catch (error) {
        return providerFailure(error, this.call(options));
      }
    });

    return this.logged('generateConversation', result);
  }

  /**
   * Streaming variant of {@link generateConversation}. Takes a rate-limit slot
   * before streaming starts, so an over-limit caller gets `RateLimited` up front
   * rather than mid-stream. Otherwise it resolves to a generator that yields each
   * text delta for a typing-indicator UX; when the stream fails or stops early, its
   * last item is the `ProviderFailure`.
   */
  async streamConversation(
    messages: ChatMessage[],
    options: AnthropicStreamOptions = {},
  ): Promise<AsyncGenerator<string | ProviderFailure, void, unknown> | RateLimited> {
    const slot = await this.consumeRateLimitSlot('streamConversation');
    if (RateLimited.is(slot)) return slot;

    return this.streamConversationChunks(messages, options);
  }

  private async *streamConversationChunks(
    messages: ChatMessage[],
    options: AnthropicStreamOptions,
  ): AsyncGenerator<string | ProviderFailure, void, unknown> {
    const call = this.call(options);
    options.onStart?.();

    let chunks: AsyncIterable<string | ProviderFailure> | readonly ProviderFailure[];
    try {
      const result = streamText({
        model: anthropic(this.model),
        instructions: buildSystemParam(options.systemPrompt),
        messages,
        temperature: this.temperatureFor(options.temperature),
        abortSignal: options.signal,
        ...aiTelemetry('anthropic.streamConversation', options.telemetry),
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

  /** The names and signal of one call, for the failure boundary. */
  private call(options: { signal?: AbortSignal | undefined }) {
    return { provider: this.name, model: this.model, signal: options.signal };
  }

  /** Log a failed call at DEBUG; the result passes through unchanged. */
  private logged<T>(operation: string, result: T | ProviderFailure): T | ProviderFailure {
    const value: unknown = result;
    if (isFailure(value)) debugService.debug('[Anthropic] {operation} failed: {code}', { operation, code: value.code });
    return result;
  }

  /**
   * Reserves a rate-limit slot without wrapping a function — used by streaming
   * methods so the limit is checked before the generator starts yielding.
   */
  private async consumeRateLimitSlot(key: string): Promise<RateLimited | undefined> {
    const result = await rateLimiters.anthropic.execute(key, () => Promise.resolve());

    if (RateLimited.is(result)) {
      debugService.debug('[Anthropic] Rate limit exceeded for {key} (retry after: {after}ms)', {
        key,
        after: result.data.retryAfterMs,
      });
      return result;
    }
    return;
  }
}
