import { expectTypeOf, test } from 'vitest';

import type { NoProviderConfigured } from '../failures';
import type { LLMProviderWithUsage } from './types';
import type { ModelRoute, PlannedModelCall, SpentModelCall } from './model-router';
import { createModelRouter } from './model-router';

test('a router is a drop-in LLMProviderWithUsage, or NoProviderConfigured', () => {
  expectTypeOf(createModelRouter).returns.toEqualTypeOf<LLMProviderWithUsage | NoProviderConfigured>();
  expectTypeOf<ModelRoute['llm']>().toEqualTypeOf<LLMProviderWithUsage>();
  expectTypeOf<PlannedModelCall['promptChars']>().toEqualTypeOf<number>();
  expectTypeOf<SpentModelCall['price']['usd']>().toEqualTypeOf<number>();
});
