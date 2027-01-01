import { expectTypeOf, it } from 'vitest';

import type { AIErrorCode } from './index.js';
import { AI_ERROR_CODES, AIUsageError } from './index.js';

it('the code type is the union of the AI_ERROR_CODES values', () => {
  expectTypeOf<AIErrorCode>().toEqualTypeOf<(typeof AI_ERROR_CODES)[keyof typeof AI_ERROR_CODES]>();
  expectTypeOf<AIErrorCode>().toEqualTypeOf<'ARKI_AI_E001' | 'ARKI_AI_E002' | 'ARKI_AI_E003'>();
  expectTypeOf<AIUsageError['code']>().toEqualTypeOf<AIErrorCode>();
  // @ts-expect-error -- a code outside the registry is not an AIErrorCode
  new AIUsageError('ARKI_AI_E999', 'x');
});
