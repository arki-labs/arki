/**
 * The code types of `@arki/math/errors`: a `MathTypeError` carries exactly the type codes, and every one of
 * them is also a `MathErrorCode`, so one match on `MATH_ERROR_CODES` covers both families.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { MathErrorCode, MathTypeError, MathTypeErrorCode } from './errors.js';
import { MATH_TYPE_ERROR_CODES } from './errors.js';

describe('@arki/math/errors code types', () => {
  it('MathTypeError.code is the union of MATH_TYPE_ERROR_CODES values', () => {
    expectTypeOf<MathTypeError['code']>().toEqualTypeOf<MathTypeErrorCode>();
    expectTypeOf<MathTypeErrorCode>().toEqualTypeOf<
      'ARKI_MATH_E012' | 'ARKI_MATH_E013' | 'ARKI_MATH_E014' | 'ARKI_MATH_E015' | 'ARKI_MATH_E016'
    >();
    expectTypeOf(MATH_TYPE_ERROR_CODES.coercion).toEqualTypeOf<'ARKI_MATH_E015'>();
  });

  it('every type code is a MathErrorCode, and MathTypeError is a TypeError', () => {
    expectTypeOf<MathTypeErrorCode>().toExtend<MathErrorCode>();
    expectTypeOf<MathTypeError>().toExtend<TypeError>();
  });

  it('the constructor takes only a type code', () => {
    expectTypeOf<ConstructorParameters<typeof MathTypeError>>().toEqualTypeOf<[MathTypeErrorCode, string]>();
  });
});
