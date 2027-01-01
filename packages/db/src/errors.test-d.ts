import { expectTypeOf } from 'vitest';

import type { DbListenErrorCode } from './listen-errors.js';
import { DB_LISTEN_ERROR_CODES, DbListenError } from './listen-errors.js';

type RegistryValue = (typeof DB_LISTEN_ERROR_CODES)[keyof typeof DB_LISTEN_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<DbListenErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<DbListenErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(DB_LISTEN_ERROR_CODES.invalidDuration).toEqualTypeOf<'ARKI_DB_LISTEN_E001'>();
expectTypeOf<DbListenError['code']>().toEqualTypeOf<DbListenErrorCode>();
expectTypeOf<DbListenError>().toExtend<RangeError>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of the listener
expectTypeOf(new DbListenError('ARKI_DB_LISTEN_E999', 'message', 'remediation')).toBeObject();
