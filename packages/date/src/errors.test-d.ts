import { expectTypeOf } from 'vitest';

import type { DateErrorCode, DateTypeError } from './index.js';
import { DATE_ERROR_CODES, DateError } from './index.js';

type RegistryValue = (typeof DATE_ERROR_CODES)[keyof typeof DATE_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<DateErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<'ARKI_DATE_E001'>().toExtend<DateErrorCode>();
expectTypeOf<DateErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(DATE_ERROR_CODES.mixedKinds).toEqualTypeOf<'ARKI_DATE_E001'>();

// Both thrown classes carry that code type.
expectTypeOf<DateError['code']>().toEqualTypeOf<DateErrorCode>();
expectTypeOf<DateTypeError['code']>().toEqualTypeOf<DateErrorCode>();
expectTypeOf<DateError>().toExtend<RangeError>();
expectTypeOf<DateTypeError>().toExtend<TypeError>();

// The constructor takes only registry codes.
// @ts-expect-error — not a code of @arki/date
expectTypeOf(new DateError('ARKI_DATE_E999', 'message', 'remediation')).toBeObject();
