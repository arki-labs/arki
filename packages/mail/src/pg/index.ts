/**
 * Mail that commits with the business write. `enqueue` renders the mail and inserts one journal
 * queue row in the caller's transaction: a rollback drops the mail with the write, a commit
 * makes it durable. The journal worker sends it through `runner`, retries failures that can
 * succeed later (`MailUncertain`, a `retryable` `MailRejected`), and dead-letters the rest. It
 * is the only thing that retries.
 *
 * The row stores the rendered message, not the template input, so every retry sends the same
 * bytes and a template changed after the enqueue cannot change a mail already queued.
 *
 * Delivery is at least once. The job id is passed to the transport as the idempotency key, so a
 * provider that supports keys drops a repeat within its own window (Resend: 24 hours).
 */
import { and, eq, sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';

import type { Failure, FailureOf } from '@arki/failure';
import type { DbHandle, JobRunner, JournalTables } from '@arki/journal';
import type { Backoff } from '@arki/resilience';
import type { SchemaInput, StandardSchemaV1 } from '@arki/schema';
import { isFailure } from '@arki/failure';
import { jobId } from '@arki/journal';
import { backoff } from '@arki/resilience';
import { z } from 'zod';

import type { Mailer } from '../mailer.js';
import type { MailTemplate, renderTemplate } from '../template.js';
import type { SendOptions } from '../types.js';
import type { QueuedArgs } from './args.js';
import { invalidConfig, isMailError, MAIL_ERROR_CODES, MailError } from '../errors.js';
import {
  MailEnqueueContended,
  MailExpired,
  MailInvalidMessage,
  MailRejected,
  MailTooLarge,
  MailUncertain,
} from '../failures.js';
import { holdsLoneSurrogate, holdsNul, listOf } from '../message.js';
import { MAIL_JOB, queuedArgs } from './args.js';
import { queuedArgsSchema } from './args-schemas.js';

export { MAIL_JOB } from './args.js';

const WAKE_PAYLOAD = '{"queue":1}';
const DEFAULT_MAX_BYTES = 256 * 1024;
/** The journal's `dedupe_key varchar(256)`: the longest `idempotencyKey`, in characters (code points). */
const MAX_IDEMPOTENCY_KEY = 256;
/** How often `enqueue` tries the insert when the dedupe key keeps changing hands under it. */
const ENQUEUE_ATTEMPTS = 3;
/** 5 s, 10 s, 20 s, … capped at 1 h; dead after the 5th try. */
const DEFAULT_RETRY = backoff.exponential({ base: 5000, max: 3_600_000 }).upTo(4);

/** A transaction: it has `rollback()`, which the root database does not. */
export type MailTx = DbHandle & { rollback(): never };

export type MailOutboxOptions = {
  readonly mailer: Mailer;
  readonly tables: Pick<JournalTables, 'jobs'>;
  /** Waits between tries. Default: 5 s doubling to 1 h, 5 tries in all. */
  readonly retry?: Backoff;
  /** Largest stored message, in bytes of JSON. Default 256 KiB. A whole number above 0, or `mailOutbox` throws `ARKI_MAIL_E001`. */
  readonly maxBytes?: number;
};

export type EnqueueOptions = Omit<SendOptions, 'signal'> & {
  /** After this moment the mail is not sent; the job is dead with `MailExpired`. An Invalid Date is a returned `MailInvalidMessage`. */
  readonly expiresAt?: Date;
};

export type MailOutbox = {
  /**
   * Queues one mail inside `tx`. Returns `MailInvalidInput` when the template's schema refuses
   * the input, `MailInvalidMessage` when the message cannot be sent as written (an empty address,
   * a line break, a NUL character or a lone surrogate in any field, an `idempotencyKey` that is empty,
   * holds NUL or a lone surrogate or is over 256 characters, an `expiresAt` that is an Invalid Date),
   * `MailTooLarge` when it is over `maxBytes`, and `MailEnqueueContended` when other
   * writers kept taking its `idempotencyKey` while it queued; nothing is queued. Throws
   * {@link MailError}: `E009` for the root database, `E002` unless there is exactly one `to`
   * recipient. The same `idempotencyKey` while a job is still queued returns that job (`deduped: true`).
   */
  enqueue<S extends StandardSchemaV1>(
    tx: MailTx,
    template: MailTemplate<S>,
    input: NoInfer<SchemaInput<S>>,
    options: EnqueueOptions,
  ): Promise<
    | { readonly jobId: string; readonly deduped: boolean }
    | FailureOf<typeof renderTemplate>
    | FailureOf<typeof MailInvalidMessage>
    | FailureOf<typeof MailTooLarge>
    | FailureOf<typeof MailEnqueueContended>
    | FailureOf<typeof jobId>
  >;
  /** Runs queued mail: pass it to `journal.worker(db, { jobs })`, or combine it with `combineRunners`. */
  readonly runner: JobRunner;
};

/**
 * A queued send that returned a failure. The journal fails a try only when the runner throws, so
 * the runner throws this; the message is the failure as JSON, so `lastError` keeps its code.
 */
class QueuedSendFailed extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(JSON.stringify(failure), { cause: failure.cause });
    this.name = 'QueuedSendFailed';
    this.failure = failure;
  }
}

/** Why the journal's dedupe column cannot store `key`, or `undefined` when it can. */
function idempotencyKeyProblem(key: string | undefined): string | undefined {
  if (key === undefined) return undefined;
  if (key === '') return 'The idempotencyKey is empty.';
  if (holdsNul(key)) return 'The idempotencyKey contains the NUL character (U+0000).';
  // The driver writes a lone surrogate as U+FFFD, so two different keys would share one dedupe slot.
  if (holdsLoneSurrogate(key)) return 'The idempotencyKey contains a lone surrogate (such as U+D800 alone).';
  const characters = [...key].length;
  if (characters > MAX_IDEMPOTENCY_KEY) {
    return `The idempotencyKey is ${characters} characters; the limit is ${MAX_IDEMPOTENCY_KEY}.`;
  }
  return undefined;
}

/** A later try can help: the service may not have taken the mail, or refused it for now (429, 5xx). */
const worthRetrying = (failure: Failure): boolean =>
  MailUncertain.is(failure) || (MailRejected.is(failure) && failure.data.retryable);

export function mailOutbox(options: MailOutboxOptions): MailOutbox {
  const { mailer, tables } = options;
  const retry = options.retry ?? DEFAULT_RETRY;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  // NaN would let every mail through and a negative size would refuse every mail, silently.
  if (!(Number.isSafeInteger(maxBytes) && maxBytes > 0))
    invalidConfig(`mailOutbox: \`maxBytes\` must be a whole number of bytes above 0, got ${maxBytes}.`);
  // The journal's wake channel: every journal worker of this table hears it.
  const tableSchema = getTableConfig(tables.jobs).schema;
  const channel = tableSchema === undefined ? 'journal_wake' : `${tableSchema}_journal_wake`;

  const enqueue: MailOutbox['enqueue'] = async (tx, template, input, enqueueOptions) => {
    if (typeof Reflect.get(tx, 'rollback') !== 'function') {
      throw new MailError(
        MAIL_ERROR_CODES.needsTransaction,
        'enqueue needs the transaction of the write it belongs to.',
      );
    }
    if (listOf(enqueueOptions.to).length !== 1 || enqueueOptions.cc !== undefined || enqueueOptions.bcc !== undefined) {
      throw new MailError(
        MAIL_ERROR_CODES.invalidMessage,
        'A queued mail has exactly one `to` recipient and no cc or bcc.',
      );
    }
    const badKey = idempotencyKeyProblem(enqueueOptions.idempotencyKey);
    if (badKey !== undefined) return MailInvalidMessage({ problem: badKey });
    const { expiresAt } = enqueueOptions;
    if (expiresAt !== undefined && Number.isNaN(expiresAt.getTime())) {
      return MailInvalidMessage({ problem: 'The expiresAt is an Invalid Date.' });
    }
    const composed = await mailer.compose(template, input, enqueueOptions);
    if (isFailure(composed)) return composed;

    const args: QueuedArgs = {
      version: 1,
      message: composed,
      ...(expiresAt === undefined ? {} : { expiresAt: expiresAt.toISOString() }),
    };
    // The row as stored: attachment bytes become base64 text.
    const storedArgs = z.encode(queuedArgsSchema, args);
    const bytes = new TextEncoder().encode(JSON.stringify(storedArgs)).byteLength;
    if (bytes > maxBytes) return MailTooLarge({ bytes, maxBytes });

    const dedupeKey = enqueueOptions.idempotencyKey ?? null;
    const id = jobId();
    if (isFailure(id)) return id;
    // The dedupe index refuses the insert while a job with this key is queued. The worker may send
    // and delete that job between our refused insert and our select; then the key is free again and
    // the insert is tried once more. A second loss needs another writer to win the key in between.
    for (let attempt = 0; attempt < ENQUEUE_ATTEMPTS; attempt += 1) {
      const inserted = await tx
        .insert(tables.jobs)
        .values({ id, kind: 'queue', jobName: MAIL_JOB, args: storedArgs, dedupeKey })
        .onConflictDoNothing()
        .returning({ id: tables.jobs.id });
      const [row] = inserted;
      if (row !== undefined) {
        // Delivered at commit, dropped on rollback.
        await tx.execute(sql`select pg_notify(${channel}, ${WAKE_PAYLOAD})`);
        return { jobId: row.id, deduped: false };
      }
      const [existing] = await tx
        .select({ id: tables.jobs.id })
        .from(tables.jobs)
        .where(and(eq(tables.jobs.jobName, MAIL_JOB), eq(tables.jobs.dedupeKey, dedupeKey ?? '')));
      if (existing !== undefined) return { jobId: existing.id, deduped: true };
    }
    return MailEnqueueContended({ attempts: ENQUEUE_ATTEMPTS });
  };

  const runner: JobRunner = {
    names: [MAIL_JOB],
    run: async (job, { signal }) => {
      const queued = queuedArgs(job);
      if (queued.expiresAt !== undefined && Date.parse(queued.expiresAt) <= Date.now()) {
        throw new QueuedSendFailed(MailExpired({ expiresAt: queued.expiresAt }));
      }
      const result = await mailer.sendRaw(queued.message, { idempotencyKey: job.id, signal });
      if (isFailure(result)) throw new QueuedSendFailed(result);
    },
    // Misuse and a failure no retry can fix are dead now; anything else waits for the next try.
    retryDelay: (job, error) => {
      const dead = isMailError(error) || (error instanceof QueuedSendFailed && !worthRetrying(error.failure));
      const wait = dead ? undefined : retry.delay(job.attempt, error);
      // A service that said how long to wait (Retry-After) is not asked again sooner.
      const asked =
        error instanceof QueuedSendFailed && MailRejected.is(error.failure) ? error.failure.data.retryAfterMs : undefined;
      return wait === undefined || asked === undefined ? wait : Math.max(wait, asked);
    },
  };

  return { enqueue, runner };
}
