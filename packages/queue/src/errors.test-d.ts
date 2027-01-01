import { describe, expectTypeOf, it } from 'vitest';

import type { QueueConfigErrorCode, QueueMiddlewareErrorCode } from './index.ts';
import type { QUEUE_CONFIG_ERROR_CODES, QUEUE_MIDDLEWARE_ERROR_CODES, QueueConfigError, QueueMiddlewareError } from './index.ts';

describe('queue error codes', () => {
  it('each code type is the union of its registry values', () => {
    expectTypeOf<QueueConfigErrorCode>().toEqualTypeOf<
      (typeof QUEUE_CONFIG_ERROR_CODES)[keyof typeof QUEUE_CONFIG_ERROR_CODES]
    >();
    expectTypeOf<QueueConfigErrorCode>().toEqualTypeOf<
      'ARKI_QUEUE_E021' | 'ARKI_QUEUE_E022' | 'ARKI_QUEUE_E023' | 'ARKI_QUEUE_E024' | 'ARKI_QUEUE_E025'
    >();
    expectTypeOf<QueueMiddlewareErrorCode>().toEqualTypeOf<
      (typeof QUEUE_MIDDLEWARE_ERROR_CODES)[keyof typeof QUEUE_MIDDLEWARE_ERROR_CODES]
    >();
    expectTypeOf<QueueMiddlewareErrorCode>().toEqualTypeOf<'ARKI_QUEUE_E026' | 'ARKI_QUEUE_E027' | 'ARKI_QUEUE_E028'>();
  });

  it('each error class carries its own code type', () => {
    expectTypeOf<QueueConfigError['code']>().toEqualTypeOf<QueueConfigErrorCode>();
    expectTypeOf<QueueMiddlewareError['code']>().toEqualTypeOf<QueueMiddlewareErrorCode>();
    expectTypeOf<QueueConfigError>().toExtend<Error>();
  });
});
