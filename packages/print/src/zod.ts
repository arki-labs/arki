/**
 * Zod schemas for every input a print client takes. The TS types in `types.ts` are the source; an
 * exact two-way type test (`zod.test-d.ts`) locks each schema to its type. The clients parse their
 * input through these before any request, so a bad address or page count never reaches a partner.
 */
import { z } from 'zod';

import type { CreateOrderInput, PrintAddress, PrintFiles, PrintProduct, QuoteInput } from './types.js';
import { bookBindings, bookSizes, printPartners } from './types.js';

const millimetres = z.number().positive().finite();

export const printProductSchema = z
  .object({
    partner: z.enum(printPartners),
    id: z.string().min(1),
    size: z.enum(bookSizes),
    binding: z.enum(bookBindings),
    trim: z.object({ width: millimetres, height: millimetres }).readonly(),
    bleed: z.number().nonnegative().finite(),
    safeMargin: z.number().nonnegative().finite(),
    fileLayout: z.enum(['single-pdf', 'cover-and-interior']),
  })
  .readonly() satisfies z.ZodType<PrintProduct>;

/** Partners download the files themselves, so every URL is public HTTPS. */
const fileUrl = z.url({ protocol: /^https$/ });

export const printFilesSchema = z.discriminatedUnion('layout', [
  z.object({ layout: z.literal('single-pdf'), bookPdfUrl: fileUrl }).readonly(),
  z.object({ layout: z.literal('cover-and-interior'), coverPdfUrl: fileUrl, interiorPdfUrl: fileUrl }).readonly(),
]) satisfies z.ZodType<PrintFiles>;

const line = z.string().trim().min(1);

export const printAddressSchema = z
  .object({
    firstName: line,
    lastName: line,
    company: line.optional(),
    line1: line,
    line2: line.optional(),
    city: line,
    postCode: line,
    state: line.optional(),
    country: z.string().regex(/^[A-Z]{2}$/, 'an ISO 3166-1 alpha-2 code such as RO'),
    email: z.email(),
    phone: z.string().regex(/^\+?[\d\s\-./()]{8,20}$/, 'a phone number of 8 to 20 digits and separators'),
  })
  .readonly() satisfies z.ZodType<PrintAddress>;

const pageCount = z.number().int().positive();
const quantity = z.number().int().min(1).max(1000);
const currency = z.string().regex(/^[A-Z]{3}$/, 'an ISO 4217 code such as EUR');

export const quoteInputSchema = z
  .object({
    product: printProductSchema,
    pageCount,
    quantity,
    address: printAddressSchema,
    currency,
  })
  .readonly() satisfies z.ZodType<QuoteInput>;

export const createOrderInputSchema = z
  .object({
    product: printProductSchema,
    pageCount,
    quantity,
    files: printFilesSchema,
    address: printAddressSchema,
    reference: z.string().trim().min(1).max(100),
    shippingMethod: z.string().min(1).optional(),
    currency,
    draft: z.boolean().optional(),
  })
  .readonly() satisfies z.ZodType<CreateOrderInput>;
