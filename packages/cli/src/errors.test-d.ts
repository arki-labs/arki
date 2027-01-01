/** The code type of `@arki/cli`: a `CliTypeError` carries exactly the values of `CLI_ERROR_CODES`, and is a `TypeError`. */
import { describe, expectTypeOf, it } from 'vitest';

import type { CLI_ERROR_CODES, CliErrorCode, CliTypeError } from './index.js';

describe('@arki/cli error code types', () => {
  it('CliErrorCode is the union of the CLI_ERROR_CODES values', () => {
    expectTypeOf<CliErrorCode>().toEqualTypeOf<(typeof CLI_ERROR_CODES)[keyof typeof CLI_ERROR_CODES]>();
    expectTypeOf<CliErrorCode>().toEqualTypeOf<
      'ARKI_CLI_E001' | 'ARKI_CLI_E002' | 'ARKI_CLI_E003' | 'ARKI_CLI_E004' | 'ARKI_CLI_E005' | 'ARKI_CLI_E006'
    >();
    expectTypeOf<CliTypeError['code']>().toEqualTypeOf<CliErrorCode>();
    expectTypeOf<CliTypeError>().toExtend<TypeError>();
  });
});
