import { expectTypeOf } from 'vitest';

import type { AsyncErrorCode } from './index.js';
import { ASYNC_ERROR_CODES, AsyncError } from './index.js';

type RegistryValue = (typeof ASYNC_ERROR_CODES)[keyof typeof ASYNC_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<AsyncErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<AsyncErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(ASYNC_ERROR_CODES.invalidWait).toEqualTypeOf<'ARKI_ASYNC_E001'>();
expectTypeOf<AsyncError['code']>().toEqualTypeOf<AsyncErrorCode>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/async
expectTypeOf(new AsyncError('ARKI_ASYNC_E999', 'message', 'remediation')).toBeObject();
