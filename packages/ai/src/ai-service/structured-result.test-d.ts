import { expectTypeOf, test } from 'vitest';
import { z } from 'zod';

import type { InputBlocked, ProviderFailure } from '../failures';
import type { AnthropicService } from './anthropic-service';
import type { OllamaService } from './ollama-service';
import type { OpenAIService } from './openai-service';
import type { Generation, LLMProviderWithUsage, StructuredLLMProvider } from './types';

const planet = z.object({ planet: z.string() });
type PlanetAnswer = Generation<{ planet: string }>;

declare const structured: StructuredLLMProvider;
declare const withUsage: LLMProviderWithUsage;
declare const ollama: OllamaService;
declare const claude: AnthropicService;
declare const openai: OpenAIService;

// WHY: typed JSON has one call. Each provider shape answers with the value, its usage and names, or a
// returned failure; there is no second method that drops the usage or throws.
test('generateStructuredResult is the one structured call, on every provider shape', () => {
  expectTypeOf<StructuredLLMProvider>().not.toHaveProperty('generateStructuredData');
  expectTypeOf<OllamaService>().not.toHaveProperty('generateStructuredData');

  const ask = 'Name one planet.';
  expectTypeOf(structured.generateStructuredResult(ask, planet)).toEqualTypeOf<Promise<PlanetAnswer | ProviderFailure>>();
  expectTypeOf(withUsage.generateStructuredResult(ask, planet)).toEqualTypeOf<Promise<PlanetAnswer | ProviderFailure>>();
  expectTypeOf(ollama.generateStructuredResult(ask, planet)).toEqualTypeOf<Promise<PlanetAnswer | ProviderFailure>>();
  expectTypeOf(claude.generateStructuredResult(ask, planet)).toEqualTypeOf<Promise<PlanetAnswer | ProviderFailure>>();
  expectTypeOf(openai.generateStructuredResult(ask, planet)).toEqualTypeOf<
    Promise<PlanetAnswer | ProviderFailure | InputBlocked>
  >();
});
