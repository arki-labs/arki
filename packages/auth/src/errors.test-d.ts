/**
 * The code type of `@arki/auth` errors: `AuthError.code` is exactly the values of `AUTH_ERROR_CODES`, so a new
 * code needs its HTTP status before it compiles, and a caller matching on `code` sees every code by name.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { AuthError, AuthErrorCode } from './errors.js';
import { AUTH_ERROR_CODES } from './errors.js';

describe('@arki/auth errors', () => {
  it('AuthError.code is the union of AUTH_ERROR_CODES values', () => {
    expectTypeOf<AuthError['code']>().toEqualTypeOf<AuthErrorCode>();
    expectTypeOf<AuthErrorCode>().toEqualTypeOf<(typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES]>();
    expectTypeOf(AUTH_ERROR_CODES.policyUnknown).toEqualTypeOf<'ARKI_AUTH_E012'>();
    expectTypeOf(AUTH_ERROR_CODES.methodNotEnabled).toEqualTypeOf<'ARKI_AUTH_E018'>();
  });

  it('the constructor takes a code, a message and optional options', () => {
    expectTypeOf<ConstructorParameters<typeof AuthError>[0]>().toEqualTypeOf<AuthErrorCode>();
    expectTypeOf<ConstructorParameters<typeof AuthError>[1]>().toEqualTypeOf<string>();
  });
});
