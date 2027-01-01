/** The code type of `@arki/content-build`: a `ContentBuildError` carries exactly the registry's codes. */
import { describe, expectTypeOf, it } from 'vitest';

import type { ContentBuildErrorCode } from './errors.js';
import { CONTENT_BUILD_ERROR_CODES, ContentBuildError } from './errors.js';

describe('@arki/content-build error codes', () => {
  it('ContentBuildErrorCode is the union of the CONTENT_BUILD_ERROR_CODES values', () => {
    expectTypeOf<ContentBuildError['code']>().toEqualTypeOf<ContentBuildErrorCode>();
    expectTypeOf<ContentBuildErrorCode>().toEqualTypeOf<
      | 'ARKI_CONTENT_BUILD_E001'
      | 'ARKI_CONTENT_BUILD_E002'
      | 'ARKI_CONTENT_BUILD_E003'
      | 'ARKI_CONTENT_BUILD_E004'
      | 'ARKI_CONTENT_BUILD_E005'
      | 'ARKI_CONTENT_BUILD_E006'
      | 'ARKI_CONTENT_BUILD_E007'
      | 'ARKI_CONTENT_BUILD_E008'
      | 'ARKI_CONTENT_BUILD_E009'
    >();
    expectTypeOf(CONTENT_BUILD_ERROR_CODES.wrongFolder).toEqualTypeOf<'ARKI_CONTENT_BUILD_E001'>();
  });

  it('a ContentBuildError takes only a registry code', () => {
    expectTypeOf(new ContentBuildError(CONTENT_BUILD_ERROR_CODES.wrongFolder, 'run from the app')).toExtend<Error>();
    // @ts-expect-error -- 'ARKI_CONTENT_BUILD_E999' is not a content-build code
    expectTypeOf(new ContentBuildError('ARKI_CONTENT_BUILD_E999', 'run from the app')).toExtend<Error>();
  });
});
