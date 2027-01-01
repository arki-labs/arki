import { describe, expectTypeOf, it } from 'vitest';

import type { ENV_ERROR_CODES, EnvError, EnvErrorCode } from './index.js';

describe('env error codes', () => {
  it('the code type is the union of the registry values', () => {
    expectTypeOf<EnvErrorCode>().toEqualTypeOf<'ARKI_ENV_E001'>();
    expectTypeOf<EnvErrorCode>().toEqualTypeOf<(typeof ENV_ERROR_CODES)[keyof typeof ENV_ERROR_CODES]>();
    expectTypeOf<EnvError['code']>().toEqualTypeOf<EnvErrorCode>();
  });
});
