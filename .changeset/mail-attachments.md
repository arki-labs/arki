---
'@arki/mail': patch
---

A mail can carry files. `MailContent` gains `attachments?: readonly MailAttachment[]`, where a `MailAttachment` is `{ filename, content: Uint8Array, contentType }`, exported from the root entry. Pass attachments to `sendRaw`, or return them from a template's new optional `attachments` renderer. Every transport carries them: Resend and Unosend as base64 `attachments` with `content_type`, Mailpit as `Attachments`, Cloudflare as base64 `attachments` with `type` and `disposition`, SES as `Content.Simple.Attachments`. The log transport logs only each file's name, type and size. A file name that is empty or holds a path separator or a control character, or an empty `contentType`, is the returned `MailInvalidMessage`. The Postgres outbox stores attachment bytes as base64 and reads them back as bytes; they count against `maxBytes`. `@arki/mail` now depends on `@arki/string` for its portable base64 encoder.

no demo impact: no demo sends attachments.
