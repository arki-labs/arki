/** The code type of `@arki/embeddings`: an `EmbeddingsError` carries exactly the values of `EMBEDDINGS_ERROR_CODES`. */
import { describe, expectTypeOf, it } from 'vitest';

import type { EMBEDDINGS_ERROR_CODES, EmbeddingsError, EmbeddingsErrorCode } from './index.js';

describe('@arki/embeddings error code types', () => {
  it('EmbeddingsErrorCode is the union of the EMBEDDINGS_ERROR_CODES values', () => {
    expectTypeOf<EmbeddingsErrorCode>().toEqualTypeOf<
      (typeof EMBEDDINGS_ERROR_CODES)[keyof typeof EMBEDDINGS_ERROR_CODES]
    >();
    expectTypeOf<EmbeddingsErrorCode>().toEqualTypeOf<'ARKI_EMBEDDINGS_E001'>();
    expectTypeOf<EmbeddingsError['code']>().toEqualTypeOf<EmbeddingsErrorCode>();
    expectTypeOf<EmbeddingsError>().toExtend<Error>();
  });
});
