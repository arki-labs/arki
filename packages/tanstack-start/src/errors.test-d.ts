import { describe, expectTypeOf, it } from 'vitest';

import type { TanstackStartErrorCode } from './index.js';
import { TANSTACK_START_ERROR_CODES, TanstackStartError } from './index.js';

type RegistryValue = (typeof TANSTACK_START_ERROR_CODES)[keyof typeof TANSTACK_START_ERROR_CODES];

describe('TANSTACK_START_ERROR_CODES', () => {
  it('the code type is exactly the union of the registry values', () => {
    expectTypeOf<TanstackStartErrorCode>().toEqualTypeOf<RegistryValue>();
    expectTypeOf<TanstackStartErrorCode>().not.toEqualTypeOf<string>();
    expectTypeOf(TANSTACK_START_ERROR_CODES.asyncApply).toEqualTypeOf<'ARKI_TANSTACK_START_E003'>();
  });

  it('the thrown class carries that code type and takes only registry codes', () => {
    expectTypeOf<TanstackStartError['code']>().toEqualTypeOf<TanstackStartErrorCode>();
    // @ts-expect-error -- not a code of @arki/tanstack-start
    expectTypeOf(new TanstackStartError('ARKI_TANSTACK_START_E999', 'message', 'remediation')).toBeObject();
  });
});
