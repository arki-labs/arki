import { expectTypeOf } from 'vitest';

import type { MailAttachment, MailContent, RawMail } from './index.js';

// Attachments travel wherever content does: rendered content, and a mail sent with `sendRaw`.
expectTypeOf<MailContent['attachments']>().toEqualTypeOf<readonly MailAttachment[] | undefined>();
expectTypeOf<RawMail['attachments']>().toEqualTypeOf<readonly MailAttachment[] | undefined>();

// An attachment is bytes: a base64 string in place of the bytes is refused.
expectTypeOf<MailAttachment['content']>().toEqualTypeOf<Uint8Array>();
expectTypeOf<{ filename: string; content: string; contentType: string }>().not.toExtend<MailAttachment>();
