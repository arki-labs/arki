import { expectTypeOf, it } from 'vitest';

import type { UI_ERROR_CODES, UiErrorCode } from './errors.js';
import { UiError } from './errors.js';

it('the code type is the union of the UI_ERROR_CODES values', () => {
  expectTypeOf<UiErrorCode>().toEqualTypeOf<(typeof UI_ERROR_CODES)[keyof typeof UI_ERROR_CODES]>();
  expectTypeOf<UiErrorCode>().toEqualTypeOf<'ARKI_UI_E001'>();
  expectTypeOf<UiError['code']>().toEqualTypeOf<UiErrorCode>();
  // @ts-expect-error -- a code outside the registry is not a UiErrorCode
  new UiError('ARKI_UI_E999', 'x');
});
