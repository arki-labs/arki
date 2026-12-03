/**
 * The shapes every part of `@arki/mail` shares: what a template renders, who a mail goes to,
 * what a transport returns. Written once here; everything else infers from them.
 */
import type { FailureOf, Result } from '@arki/failure';

import type { MailInvalidMessage, MailQuotaExhausted, MailRejected, MailUncertain } from './failures.js';
import type { renderTemplate } from './template.js';

export type Awaitable<T> = T | Promise<T>;

/** One address: `user@example.com` or `Name <user@example.com>`. */
export type Address = string;
export type Addresses = Address | readonly Address[];

/** A file sent with the mail. */
export type MailAttachment = {
  /** The name the recipient sees, e.g. `nine-lamps.epub`. */
  readonly filename: string;
  /** The file's bytes. */
  readonly content: Uint8Array;
  /** Its media type, e.g. `application/epub+zip`. */
  readonly contentType: string;
};

/** What a template produces. Every mail has a plain-text part. */
export type MailContent = {
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly tags?: Readonly<Record<string, string>>;
  /** Files sent with the mail. Every transport carries them. */
  readonly attachments?: readonly MailAttachment[];
};

/** Per send: who receives it, and how the send behaves. */
export type SendOptions = {
  readonly to: Addresses;
  /** The template's default, then the mailer's. */
  readonly from?: Address;
  readonly cc?: Addresses;
  readonly bcc?: Addresses;
  readonly replyTo?: Addresses;
  /**
   * Forwarded to transports that support it, so a retried send is not delivered twice. It may travel as an
   * HTTP header, so a key holding a line break, a NUL character or a character above U+00FF is refused as
   * `MailInvalidMessage` before any transport sees it.
   */
  readonly idempotencyKey?: string;
  readonly signal?: AbortSignal;
  readonly locale?: string;
};

/** A complete mail: content plus addressing. Independent of how it is sent. */
export type MailMessage = MailContent &
  Omit<SendOptions, 'signal' | 'idempotencyKey' | 'locale' | 'from'> & {
    readonly from: Address;
    /** The template name, for logs and the test sink. */
    readonly template?: string;
  };

/** Passed to every renderer. */
export type RenderContext = { readonly locale?: string };

export type RecipientOutcome = {
  readonly address: string;
  readonly status: 'accepted' | 'rejected' | 'suppressed' | 'unknown';
};

export type SentMail = {
  /** The provider's message id, or `null` when it gives none. Never made up. */
  readonly id: string | null;
  readonly transport: string;
  /** `simulated`: nothing left the process (log transport, test sink). */
  readonly status: 'accepted' | 'partial' | 'simulated';
  readonly recipients: readonly RecipientOutcome[];
};

/** What a transport returns in place of a sent mail. `failover` adds the quota failure. */
export type TransportFailure =
  FailureOf<typeof MailRejected> | FailureOf<typeof MailUncertain> | FailureOf<typeof MailQuotaExhausted>;

/** What `sendRaw` returns in place of a sent mail: a transport failure, or a message that cannot be sent as written. */
export type SendRawFailure = TransportFailure | FailureOf<typeof MailInvalidMessage>;

/** What a send returns in place of a sent mail: a transport failure, a bad message, or input the template refused. */
export type SendFailure = SendRawFailure | FailureOf<typeof renderTemplate>;

/** Sends one mail through one service. */
export type MailTransport = {
  /** Stable name for logs and quota counters; unique within a mailer. */
  readonly id: string;
  /** Monthly budget, counted per UTC month by `failover`. Omit for none. A whole number of at least 0, or the mailer throws `ARKI_MAIL_E001`. */
  readonly quotaPerMonth?: number;
  /**
   * The sent mail, or a returned failure for what the service answered. Throws only `MailError`
   * (`ARKI_MAIL_E005`) for a field it cannot carry, before any request.
   */
  send(
    message: MailMessage,
    options: { readonly idempotencyKey?: string; readonly signal?: AbortSignal },
  ): Promise<Result<SentMail, TransportFailure>>;
};

/** What the mailer reports to `onEvent`. Observe only. */
export type MailEvent =
  | { readonly type: 'sending'; readonly transport: string; readonly template?: string }
  | { readonly type: 'sent'; readonly result: SentMail; readonly template?: string }
  | { readonly type: 'failed'; readonly failure: SendFailure; readonly template?: string };
