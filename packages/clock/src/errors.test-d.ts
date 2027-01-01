import { describe, expectTypeOf, it } from 'vitest';

import type { CLOCK_ERROR_CODES, ClockError, ClockErrorCode } from './index.js';

describe('clock error codes', () => {
  it('the code type is the union of the registry values', () => {
    expectTypeOf<ClockErrorCode>().toEqualTypeOf<'ARKI_CLOCK_E001' | 'ARKI_CLOCK_E002' | 'ARKI_CLOCK_E004'>();
    expectTypeOf<ClockErrorCode>().toEqualTypeOf<(typeof CLOCK_ERROR_CODES)[keyof typeof CLOCK_ERROR_CODES]>();
    expectTypeOf<ClockError['code']>().toEqualTypeOf<ClockErrorCode>();
  });
});
