/**
 * Checks on a message before any transport sees it. A line break in a header or an address
 * would let input add headers of its own (header injection), so it is refused, not cleaned.
 * A NUL character (U+0000) is refused too: no mail can carry it, and Postgres refuses it in the
 * outbox row (SQLSTATE 22P05), so `send` and `enqueue` agree. So is a lone surrogate (such as
 * `'\ud800'` alone): it is not text, UTF-8 cannot encode it, and the outbox's jsonb column
 * refuses its `\ud800` escape (SQLSTATE 22P02).
 */
import type { FailureOf } from '@arki/failure';

import type { Addresses, MailAttachment, MailMessage } from './types.js';
import { MailInvalidMessage } from './failures.js';

/** Headers the message fields own. Setting them through `headers` would contradict those fields. */
const RESERVED_HEADERS = new Set([
  'from',
  'to',
  'cc',
  'bcc',
  'reply-to',
  'subject',
  'content-type',
  'content-transfer-encoding',
  'mime-version',
]);

const LINE_BREAK = /[\r\n]/;
const NUL = '\u0000';
/** A UTF-16 surrogate with no partner: a high one not followed by a low one, or a low one not after a high one. Hermes-safe: no lookbehind. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
/** A path separator: a file name naming a folder could be saved outside the folder the recipient picked. */
const PATH_SEPARATOR = /[/\\]/;
/** A control character (U+0000 to U+001F, U+007F to U+009F): it would break the MIME header that carries the name or type. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTER = /[\u0000-\u001F\u007F-\u009F]/;
/** A character `fetch` refuses in a header value: NUL, CR, LF, or anything above U+00FF (a header value is bytes). */
const UNSENDABLE_IN_HEADER = /[\0\n\r\u{100}-\u{10FFFF}]/u;

/** Whether `fetch` would refuse `value` as an HTTP header value, before sending anything. */
export function unsendableInHeader(value: string): boolean {
  return UNSENDABLE_IN_HEADER.test(value);
}

/** Whether a key or a string anywhere in this value holds U+0000. */
export function holdsNul(value: unknown): boolean {
  let found = false;
  JSON.stringify(value, (key: string, item: unknown) => {
    if (key.includes(NUL) || (typeof item === 'string' && item.includes(NUL))) found = true;
    return item;
  });
  return found;
}

/** Whether a key or a string anywhere in this value holds a lone surrogate (such as `'\ud800'` alone). */
export function holdsLoneSurrogate(value: unknown): boolean {
  let found = false;
  JSON.stringify(value, (key: string, item: unknown) => {
    if (LONE_SURROGATE.test(key) || (typeof item === 'string' && LONE_SURROGATE.test(item))) found = true;
    return item;
  });
  return found;
}

/** Addresses as a list; `undefined` is an empty list. */
export function listOf(addresses: Addresses | undefined): readonly string[] {
  if (addresses === undefined) return [];
  return typeof addresses === 'string' ? [addresses] : addresses;
}

/**
 * The first problem with `message`, as `MailInvalidMessage`, or `undefined` when it can be sent.
 * Addresses usually come from a user, so a bad one is an expected outcome, returned not thrown.
 */
export function checkMessage(message: MailMessage): FailureOf<typeof MailInvalidMessage> | undefined {
  const problem = problemWith(message);
  return problem === undefined ? undefined : MailInvalidMessage({ problem });
}

function problemWith(message: MailMessage): string | undefined {
  const recipients = [...listOf(message.to), ...listOf(message.cc), ...listOf(message.bcc)];
  if (recipients.length === 0) return 'A mail needs at least one recipient in to, cc or bcc.';
  const addresses = [message.from, ...recipients, ...listOf(message.replyTo)];
  if (addresses.some(address => address.trim() === '')) return 'An address is empty.';
  if (addresses.some(address => LINE_BREAK.test(address))) return 'An address contains a line break.';
  if (LINE_BREAK.test(message.subject)) return 'The subject contains a line break.';
  for (const [field, value] of Object.entries(message)) {
    // Attachment bytes are not text; their name and type are checked below.
    if (field === 'attachments') continue;
    if (holdsNul(value)) return `The ${field} contains the NUL character (U+0000).`;
    if (holdsLoneSurrogate(value))
      return `The ${field} contains a lone surrogate (such as U+D800 alone), which is not text.`;
  }
  for (const [name, value] of Object.entries(message.headers ?? {})) {
    if (LINE_BREAK.test(name) || LINE_BREAK.test(value)) return `Header "${name}" contains a line break.`;
    if (RESERVED_HEADERS.has(name.toLowerCase())) {
      return `Header "${name}" is set by the message itself; use the matching field instead.`;
    }
  }
  for (const attachment of message.attachments ?? []) {
    const problem = attachmentProblem(attachment);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

function attachmentProblem({ filename, contentType }: MailAttachment): string | undefined {
  if (filename.trim() === '') return 'An attachment has an empty filename.';
  if (PATH_SEPARATOR.test(filename)) return `The attachment filename "${filename}" contains a path separator.`;
  if (CONTROL_CHARACTER.test(filename)) return 'An attachment filename contains a control character.';
  if (LONE_SURROGATE.test(filename))
    return 'An attachment filename contains a lone surrogate (such as U+D800 alone), which is not text.';
  if (contentType.trim() === '') return `The attachment "${filename}" has an empty contentType.`;
  if (CONTROL_CHARACTER.test(contentType) || LONE_SURROGATE.test(contentType))
    return `The contentType of the attachment "${filename}" contains a control character or a lone surrogate.`;
  return undefined;
}

/**
 * `MailInvalidMessage` when `idempotencyKey` cannot travel as an HTTP header (Resend sends it as
 * `Idempotency-Key`, and `failover` may pick Resend), or `undefined` when it can. Without this check
 * `fetch` refuses the request before sending and the send reads as `MailUncertain`.
 */
export function checkIdempotencyKey(key: string | undefined): FailureOf<typeof MailInvalidMessage> | undefined {
  if (key === undefined || !unsendableInHeader(key)) return undefined;
  return MailInvalidMessage({
    problem:
      'The idempotencyKey holds a line break, a NUL character or a character above U+00FF; it travels as an HTTP header.',
  });
}

/**
 * Staging guard: every mail goes to `redirectTo` instead. Cc and Bcc are dropped so no real
 * person is copied; the original To is kept in `X-Original-To` for debugging.
 */
export function redirect(message: MailMessage, redirectTo: Addresses): MailMessage {
  const { cc: _cc, bcc: _bcc, ...rest } = message;
  return {
    ...rest,
    to: redirectTo,
    headers: { ...message.headers, 'X-Original-To': listOf(message.to).join(', ') },
  };
}
