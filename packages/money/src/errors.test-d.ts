/**
 * The code types of `@arki/money/errors`: each code type is exactly the values of its registry, and a
 * `MoneyTypeError` is still a `TypeError`.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { MONEY_ERROR_CODES, MoneyErrorCode, MoneyTypeError, MoneyTypeErrorCode } from './errors.js';
import { MONEY_TYPE_ERROR_CODES } from './errors.js';

describe('@arki/money/errors code types', () => {
  it('MoneyTypeErrorCode is the union of MONEY_TYPE_ERROR_CODES values', () => {
    expectTypeOf<MoneyTypeError['code']>().toEqualTypeOf<MoneyTypeErrorCode>();
    expectTypeOf<MoneyTypeErrorCode>().toEqualTypeOf<
      (typeof MONEY_TYPE_ERROR_CODES)[keyof typeof MONEY_TYPE_ERROR_CODES]
    >();
    expectTypeOf<MoneyTypeErrorCode>().toEqualTypeOf<
      'ARKI_MONEY_E005' | 'ARKI_MONEY_E006' | 'ARKI_MONEY_E007' | 'ARKI_MONEY_E008'
    >();
    expectTypeOf(MONEY_TYPE_ERROR_CODES.coercion).toEqualTypeOf<'ARKI_MONEY_E007'>();
  });

  it('MoneyErrorCode is the union of MONEY_ERROR_CODES values', () => {
    expectTypeOf<MoneyErrorCode>().toEqualTypeOf<(typeof MONEY_ERROR_CODES)[keyof typeof MONEY_ERROR_CODES]>();
    expectTypeOf<MoneyErrorCode>().toEqualTypeOf<
      'ARKI_MONEY_E001' | 'ARKI_MONEY_E002' | 'ARKI_MONEY_E003' | 'ARKI_MONEY_E004'
    >();
  });

  it('a MoneyTypeError is a TypeError and takes only a type code', () => {
    expectTypeOf<MoneyTypeError>().toExtend<TypeError>();
    expectTypeOf<ConstructorParameters<typeof MoneyTypeError>>().toEqualTypeOf<[MoneyTypeErrorCode, string]>();
  });
});
