import { expectTypeOf } from 'vitest';

import type { UnscorableError } from './ai/index.js';
import type { TestingErrorCode, TestingTypeError } from './index.js';
import { TESTING_ERROR_CODES, TestingError } from './index.js';

type RegistryValue = (typeof TESTING_ERROR_CODES)[keyof typeof TESTING_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<TestingErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<'ARKI_TESTING_E001'>().toExtend<TestingErrorCode>();
expectTypeOf<TestingErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(TESTING_ERROR_CODES.wrongType).toEqualTypeOf<'ARKI_TESTING_E001'>();

// Every thrown class carries that code type, and keeps its base class.
expectTypeOf<TestingError['code']>().toEqualTypeOf<TestingErrorCode>();
expectTypeOf<TestingTypeError['code']>().toEqualTypeOf<TestingErrorCode>();
expectTypeOf<UnscorableError['code']>().toEqualTypeOf<TestingErrorCode>();
expectTypeOf<TestingTypeError>().toExtend<TypeError>();
expectTypeOf<UnscorableError>().toExtend<TestingError>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/testing
expectTypeOf(new TestingError('ARKI_TESTING_E999', 'message', 'remediation')).toBeObject();
