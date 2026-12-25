/**
 * A model router: one `LLMProviderWithUsage` over several models, tried in order. The first route
 * answers; the next one answers only when the one before it is out (rate limited, down, or its key
 * refused). A route sits in a region; `regions` keeps every route outside them from ever being
 * called, which is how an app keeps a customer's data inside the EU. Two hooks let the app meter
 * spend: `beforeCall` runs before each attempt and may throw to stop it, `afterCall` gets the
 * usage and price of each answer.
 */
import { invariant } from '@arki/failure';

import type { Price } from '../cost/pricing.js';
import type { ProviderFailure } from '../failures.js';
import type { GenerationUsage, LLMProviderWithUsage, Message } from './types.js';
import { priceOf } from '../cost/pricing.js';
import { debugService } from '../debug.js';
import { isProviderFailure, NoProviderConfigured } from '../failures.js';
import { PROVIDER_OUTAGES } from './provider-router.js';

/** One model the router may call, and the region its endpoint processes data in (e.g. `eu`, `us`). */
export type ModelRoute = {
  readonly llm: LLMProviderWithUsage;
  readonly region: string;
};

/** The attempt `beforeCall` is asked about: which model, and how long the prompt is. */
export type PlannedModelCall = {
  readonly provider: string;
  readonly model: string;
  readonly region: string;
  /** Characters of prompt, system prompt and messages: a basis for a cost estimate. */
  readonly promptChars: number;
};

/** What one answer used, for `afterCall`. */
export type SpentModelCall = {
  readonly provider: string;
  readonly model: string;
  readonly region: string;
  readonly usage: GenerationUsage;
  /** `priceOf` the usage: 0 on a local model. A count the provider did not report is priced as 0. */
  readonly price: Price;
};

export type ModelRouterOptions = {
  /** The models in order of preference. Put the local model first. */
  readonly routes: readonly ModelRoute[];
  /** Only routes in these regions are ever called. Unset: every route may be. */
  readonly regions?: readonly string[];
  /**
   * Runs before each attempt on a route. Throw to stop the call, e.g. an app's spend allowance;
   * the router does not catch it. The router fails nothing on its own here.
   */
  readonly beforeCall?: (call: PlannedModelCall) => Promise<void> | void;
  /**
   * Runs after each answer that reports usage (`...Result`, `generateStructuredData`,
   * `generateText`). Message and stream calls report no usage and do not call it.
   */
  readonly afterCall?: (call: SpentModelCall) => Promise<void> | void;
};

function isOutage(failure: ProviderFailure): boolean {
  return PROVIDER_OUTAGES.some(definition => definition.is(failure));
}

function charsOf(messages: readonly Message[]): number {
  return messages.reduce((total, message) => total + message.content.length, 0);
}

/**
 * Builds the router, or returns `NoProviderConfigured` when no route is left in the allowed
 * regions. The router names the provider and model of its first route.
 *
 * @example
 * ```ts
 * const llm = createModelRouter({
 *   routes: [
 *     { llm: createLLMProvider({ provider: 'ollama', model: 'qwen3:8b' }), region: 'eu' },
 *     { llm: createLLMProvider({ provider: 'openai', model: 'gpt-4o-mini' }), region: 'us' },
 *   ],
 *   regions: ['eu'],
 * });
 * if (isFailure(llm)) return llm; // no EU route
 * const answer = await llm.generateStructuredResult('Name one planet.', z.object({ planet: z.string() }));
 * ```
 */
export function createModelRouter(options: ModelRouterOptions): LLMProviderWithUsage | NoProviderConfigured {
  const allowed = options.regions === undefined ? undefined : new Set(options.regions);
  const routes = options.routes.filter(route => allowed === undefined || allowed.has(route.region));
  const first = routes[0];
  if (first === undefined) return NoProviderConfigured();

  const before = async (route: ModelRoute, promptChars: number) => {
    await options.beforeCall?.({ provider: route.llm.provider, model: route.llm.model, region: route.region, promptChars });
  };
  const after = async (route: ModelRoute, usage: GenerationUsage) => {
    if (options.afterCall === undefined) return;
    const price = priceOf({
      provider: route.llm.provider,
      model: route.llm.model,
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
    });
    await options.afterCall({ provider: route.llm.provider, model: route.llm.model, region: route.region, usage, price });
  };

  /**
   * Tries each route until one answers or fails for a reason that is not an outage. The last
   * route's failure is the answer when every route is out.
   */
  async function attempt<T>(
    promptChars: number,
    run: (llm: LLMProviderWithUsage) => Promise<T | ProviderFailure>,
    usageOf: (value: T) => GenerationUsage | undefined,
  ): Promise<T | ProviderFailure> {
    let last: ProviderFailure | undefined;
    for (const route of routes) {
      await before(route, promptChars);
      const result = await run(route.llm);
      if (!isProviderFailure(result)) {
        const usage = usageOf(result);
        if (usage !== undefined) await after(route, usage);
        return result;
      }
      if (!isOutage(result)) return result;
      debugService.debug('Model {provider}/{model} is out ({code}); trying the next route', {
        provider: route.llm.provider,
        model: route.llm.model,
        code: result.code,
      });
      last = result;
    }
    invariant(last !== undefined, 'a router with routes kept the last failure');
    return last;
  }

  return {
    provider: first.llm.provider,
    model: first.llm.model,
    generateStructuredResult: (prompt, schema, callOptions) =>
      attempt(
        prompt.length + (callOptions?.systemPrompt?.length ?? 0),
        llm => llm.generateStructuredResult(prompt, schema, callOptions),
        answer => answer.usage,
      ),
    generateTextResult: (prompt, callOptions) =>
      attempt(
        prompt.length + (callOptions?.systemPrompt?.length ?? 0),
        llm => llm.generateTextResult(prompt, callOptions),
        answer => answer.usage,
      ),
    async generateStructuredData(prompt, schema, callOptions) {
      const answer = await attempt(
        prompt.length + (callOptions?.systemPrompt?.length ?? 0),
        llm => llm.generateStructuredResult(prompt, schema, callOptions),
        result => result.usage,
      );
      return isProviderFailure(answer) ? answer : answer.value;
    },
    async generateText(prompt, callOptions) {
      const answer = await attempt(
        prompt.length + (callOptions?.systemPrompt?.length ?? 0),
        llm => llm.generateTextResult(prompt, callOptions),
        result => result.usage,
      );
      return isProviderFailure(answer) ? answer : answer.value;
    },
    generateStructuredDataFromMessages: (messages, schema, callOptions) =>
      attempt(
        charsOf(messages) + (callOptions?.systemPrompt?.length ?? 0),
        llm => llm.generateStructuredDataFromMessages(messages, schema, callOptions),
        () => undefined,
      ),
    async *streamConversation(messages, callOptions) {
      const promptChars = charsOf(messages) + (callOptions?.systemPrompt?.length ?? 0);
      for (const [index, route] of routes.entries()) {
        await before(route, promptChars);
        let started = false;
        let outage: ProviderFailure | undefined;
        for await (const chunk of route.llm.streamConversation(messages, callOptions)) {
          // Before the first text, an outage moves on to the next route; after it, the stream is the answer.
          if (typeof chunk !== 'string' && !started && isOutage(chunk) && index < routes.length - 1) {
            outage = chunk;
            break;
          }
          started = true;
          yield chunk;
        }
        if (outage === undefined) return;
      }
    },
  };
}
