import { describe, expectTypeOf, it } from 'vitest';

import type { LOCK_ERROR_CODES, LockError, LockErrorCode } from './index.js';

describe('LOCK_ERROR_CODES', () => {
  it('names every code once: `code` is a key of the registry and `errorCode` one of its values', () => {
    expectTypeOf<LockErrorCode>().toEqualTypeOf<keyof typeof LOCK_ERROR_CODES>();
    expectTypeOf<LockError['errorCode']>().toEqualTypeOf<(typeof LOCK_ERROR_CODES)[keyof typeof LOCK_ERROR_CODES]>();
  });
});
