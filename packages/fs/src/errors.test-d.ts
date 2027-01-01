import { describe, expectTypeOf, it } from 'vitest';

import type { FileErrorCode } from './files/index.ts';
import type { FILE_ERROR_CODES, FileStorageError } from './files/index.ts';

describe('FileErrorCode', () => {
  it('is the union of the FILE_ERROR_CODES values', () => {
    expectTypeOf<FileErrorCode>().toEqualTypeOf<(typeof FILE_ERROR_CODES)[keyof typeof FILE_ERROR_CODES]>();
    expectTypeOf<FileErrorCode>().toEqualTypeOf<'ARKI_FS_E001' | 'ARKI_FS_E006' | 'ARKI_FS_E008'>();
    expectTypeOf<FileStorageError['code']>().toEqualTypeOf<FileErrorCode>();
  });
});
