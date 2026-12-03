/**
 * The Zod schemas of a queued mail. Internal: `args.ts` and `testing.ts` read rows with them. The TS types
 * (`MailMessage`, `QueuedArgs`) are the source; `args.test-d.ts` locks each schema to its type both ways.
 * A row is JSON, so attachment bytes are stored as base64: `z.encode` writes a row, parsing reads one back.
 */
import { z } from 'zod';

import { isFailure } from '@arki/failure';
import { base64ToBytes, bytesToBase64 } from '@arki/string/base64';

const addressesSchema = z.union([z.string(), z.array(z.string()).readonly()]);
const stringRecordSchema = z.record(z.string(), z.string()).readonly();

/** Bytes in the message, base64 in the row. A row with bad base64 is refused, not read as other bytes. */
const bytesSchema = z.codec(z.string(), z.custom<Uint8Array>(value => value instanceof Uint8Array), {
  decode: (encoded, context) => {
    const bytes = base64ToBytes(encoded);
    if (!isFailure(bytes)) return bytes;
    context.issues.push({ code: 'custom', message: 'Attachment content is not strict base64.', input: encoded });
    return z.NEVER;
  },
  encode: bytes => bytesToBase64(bytes),
});

/** A stored `MailAttachment`. `args.test-d.ts` locks its output to the type. */
export const mailAttachmentSchema = z
  .object({ filename: z.string(), content: bytesSchema, contentType: z.string() })
  .readonly();

/**
 * A stored message, checked field by field: the row may predate a deploy or be edited by hand.
 * `args.test-d.ts` locks its output to `MailMessage`. Fields are `optional`, not `exactOptional`: a composed
 * message holds `cc: undefined` and the like, which `z.encode` must take (JSON then leaves them out).
 */
export const mailMessageSchema = z
  .object({
    from: z.string(),
    subject: z.string(),
    text: z.string(),
    to: addressesSchema,
    html: z.string().optional(),
    cc: addressesSchema.optional(),
    bcc: addressesSchema.optional(),
    replyTo: addressesSchema.optional(),
    headers: stringRecordSchema.optional(),
    tags: stringRecordSchema.optional(),
    attachments: z.array(mailAttachmentSchema).readonly().optional(),
    template: z.string().optional(),
  })
  .readonly();

/** A `QueuedArgs` (`args.ts`): what a queue row holds. */
export const queuedArgsSchema = z
  .object({
    version: z.literal(1),
    message: mailMessageSchema,
    expiresAt: z.string().exactOptional(),
  })
  .readonly();
