/** The code type of `@arki/ts`: a `TsError` carries exactly the values of `TS_ERROR_CODES`. */
import { describe, expectTypeOf, it } from 'vitest';

import type { TS_ERROR_CODES, TsError, TsErrorCode } from './index.js';

describe('@arki/ts error code types', () => {
  it('TsErrorCode is the union of the TS_ERROR_CODES values', () => {
    expectTypeOf<TsErrorCode>().toEqualTypeOf<(typeof TS_ERROR_CODES)[keyof typeof TS_ERROR_CODES]>();
    expectTypeOf<TsErrorCode>().toEqualTypeOf<
      'ARKI_TS_E001' | 'ARKI_TS_E002' | 'ARKI_TS_E003' | 'ARKI_TS_E004' | 'ARKI_TS_E005'
    >();
    expectTypeOf<TsError['code']>().toEqualTypeOf<TsErrorCode>();
    expectTypeOf<TsError>().toExtend<Error>();
  });
});
