import { expectTypeOf } from 'vitest';

import type { HttpErrorCode, HttpTypeError } from './index.js';
import { HTTP_ERROR_CODES, HttpTypeError as HttpTypeErrorClass } from './index.js';

type RegistryValue = (typeof HTTP_ERROR_CODES)[keyof typeof HTTP_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<HttpErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<'ARKI_HTTP_E015'>().toExtend<HttpErrorCode>();
expectTypeOf<HttpErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(HTTP_ERROR_CODES.invalidWebCrypto).toEqualTypeOf<'ARKI_HTTP_E015'>();

// The coded TypeError carries that code type and stays a TypeError.
expectTypeOf<HttpTypeError['code']>().toEqualTypeOf<HttpErrorCode>();
expectTypeOf<HttpTypeError>().toExtend<TypeError>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/http
expectTypeOf(new HttpTypeErrorClass({ code: 'ARKI_HTTP_E999', message: 'm', remediation: 'r' })).toBeObject();
