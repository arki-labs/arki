/**
 * The browser reads `GET /__arki/trace` with these schemas. If a field is
 * added to the written type and not to the schema (or the other way), the
 * browser would silently drop it or reject every answer.
 */
import { expectTypeOf, test } from 'vitest';
import type { z } from 'zod';

import type { DevTraceRecord, DevTraceRequest } from './dev-report';
import type { devTraceListSchema, devTraceRecordSchema, devTraceRequestSchema } from './dev-trace-schema';

test('the trace schemas output exactly the trace types', () => {
  expectTypeOf<z.output<typeof devTraceRecordSchema>>().toEqualTypeOf<DevTraceRecord>();
  expectTypeOf<z.output<typeof devTraceRequestSchema>>().toEqualTypeOf<DevTraceRequest>();
  expectTypeOf<z.output<typeof devTraceListSchema>>().toEqualTypeOf<{ readonly requests: readonly DevTraceRequest[] }>();
});
