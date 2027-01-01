import { expectTypeOf } from 'vitest';

import type { BenchErrorCode, BenchRangeError, BenchTypeError } from './index.js';
import { BENCH_ERROR_CODES, BenchError } from './index.js';

type RegistryValue = (typeof BENCH_ERROR_CODES)[keyof typeof BENCH_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<BenchErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<'ARKI_BENCH_E001'>().toExtend<BenchErrorCode>();
expectTypeOf<BenchErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(BENCH_ERROR_CODES.invalidSamples).toEqualTypeOf<'ARKI_BENCH_E001'>();

// Every thrown class carries that code type and keeps its built-in kind.
expectTypeOf<BenchError['code']>().toEqualTypeOf<BenchErrorCode>();
expectTypeOf<BenchRangeError['code']>().toEqualTypeOf<BenchErrorCode>();
expectTypeOf<BenchTypeError['code']>().toEqualTypeOf<BenchErrorCode>();
expectTypeOf<BenchRangeError>().toExtend<RangeError>();
expectTypeOf<BenchTypeError>().toExtend<TypeError>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/bench
expectTypeOf(new BenchError('ARKI_BENCH_E999', 'message', 'remediation')).toBeObject();
