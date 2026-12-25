import type { z } from 'zod';
import { expectTypeOf } from 'vitest';

import type { CreateOrderInput, PrintAddress, PrintFiles, PrintProduct, QuoteInput } from './types.js';
import type {
  createOrderInputSchema,
  printAddressSchema,
  printFilesSchema,
  printProductSchema,
  quoteInputSchema,
} from './zod.js';

// The TS types are the source; each schema must produce exactly its type, both ways.
expectTypeOf<z.output<typeof printProductSchema>>().toEqualTypeOf<PrintProduct>();
expectTypeOf<z.output<typeof printFilesSchema>>().toEqualTypeOf<PrintFiles>();
expectTypeOf<z.output<typeof printAddressSchema>>().toEqualTypeOf<PrintAddress>();
expectTypeOf<z.output<typeof quoteInputSchema>>().toEqualTypeOf<QuoteInput>();
expectTypeOf<z.output<typeof createOrderInputSchema>>().toEqualTypeOf<CreateOrderInput>();
