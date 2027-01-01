import { describe, expectTypeOf, it } from 'vitest';

import type { ExprErrorCode } from './index.js';
import { EXPR_ERROR_CODES, ExprTypeError } from './index.js';

describe('expr error codes', () => {
  it('the code type is the union of the registry values', () => {
    expectTypeOf<ExprErrorCode>().toEqualTypeOf<'ARKI_EXPR_E001' | 'ARKI_EXPR_E002'>();
    expectTypeOf<ExprErrorCode>().toEqualTypeOf<(typeof EXPR_ERROR_CODES)[keyof typeof EXPR_ERROR_CODES]>();
  });

  it('an ExprTypeError is a TypeError with a registry code', () => {
    expectTypeOf<ExprTypeError>().toExtend<TypeError>();
    expectTypeOf<ExprTypeError['code']>().toEqualTypeOf<ExprErrorCode>();
  });
});
