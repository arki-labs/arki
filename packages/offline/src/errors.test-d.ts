import { expectTypeOf } from 'vitest';

import type { OfflineErrorCode, OfflineTypeError } from './errors.js';
import { OFFLINE_ERROR_CODES, OfflineError } from './errors.js';

type RegistryValue = (typeof OFFLINE_ERROR_CODES)[keyof typeof OFFLINE_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<OfflineErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<OfflineErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(OFFLINE_ERROR_CODES.notOfflineSafe).toEqualTypeOf<'ARKI_OFFLINE_E003'>();

// Both thrown classes carry that code type. (That the type error is a `TypeError` is a runtime fact: tests check it.)
expectTypeOf<OfflineError['code']>().toEqualTypeOf<OfflineErrorCode>();
expectTypeOf<OfflineTypeError['code']>().toEqualTypeOf<OfflineErrorCode>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/offline
expectTypeOf(new OfflineError('ARKI_OFFLINE_E999', 'message', 'remediation')).toBeObject();
