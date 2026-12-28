/**
 * Every expected outcome of `@arki/pubsub` is a returned failure with a dotted `pubsub.*` code, the
 * same set on every backend. Match on `code` (or `Def.is`), never on the message. Misuse (a call
 * after `close()`, a bad option) throws a `FailureError` instead: fix the call.
 */
import { z } from 'zod';

import { defineFailure } from '@arki/failure';

/**
 * The channel is not 1 to 63 characters of `[a-z0-9_]` (a Postgres identifier). Nothing was sent or subscribed.
 * @fix Use a short lower-case name such as `orders_changed`.
 * @verify bun run test -- src/testing/memory.contract.test.ts
 */
export const InvalidChannel = defineFailure('pubsub.invalid_channel', {
  status: 400,
  message: 'The channel is not 1 to 63 characters of [a-z0-9_].',
  remediation: 'Use a short lower-case name such as orders_changed.',
});

/**
 * The payload is 8000 bytes or more in UTF-8 (NOTIFY refuses it; the limit is 7999). Nothing was sent.
 * @fix Send an id and let the subscriber read the rest from the database.
 * @verify bun run test -- src/testing/memory.contract.test.ts
 */
export const PayloadTooLarge = defineFailure('pubsub.payload_too_large', {
  status: 413,
  data: z.object({ bytes: z.number().int() }),
  message: 'The payload is {bytes} bytes in UTF-8; the limit is 7999.',
  remediation: 'Send an id and let the subscriber read the rest from the database.',
});

/**
 * The backend refused the publish: the connection is lost or closed, the query failed, or the server
 * said no. The raw driver error is the private `cause`. Nothing was sent.
 * @fix Check the database or Redis connection, then publish again.
 * @verify bun run test:pg
 */
export const PublishFailed = defineFailure('pubsub.publish_failed', {
  status: 503,
  message: 'The pubsub backend refused the publish.',
  remediation: 'Inspect the private cause: check the database or Redis connection, then publish again.',
});

/**
 * The backend could not start listening: the first connection, `LISTEN`, `SUBSCRIBE` or read failed.
 * The raw error (on Postgres, `db.listen_unavailable`) is the private `cause`. Nothing is subscribed,
 * and the next `subscribe` tries again.
 * @fix Check the database or Redis connection, then subscribe again.
 * @verify bun run test:pg
 */
export const SubscribeFailed = defineFailure('pubsub.subscribe_failed', {
  status: 503,
  message: 'The pubsub backend could not start listening.',
  remediation: 'Inspect the private cause: check the database or Redis connection, then subscribe again.',
});

/** What `publish` and `publishIn` can return, on every backend. */
export const PUBLISH_FAILURES = [InvalidChannel, PayloadTooLarge, PublishFailed] as const;

/** What `subscribe` can return, on every backend. */
export const SUBSCRIBE_FAILURES = [InvalidChannel, SubscribeFailed] as const;

/** A failure `publish` or `publishIn` returns. */
export type PublishFailure = ReturnType<(typeof PUBLISH_FAILURES)[number]>;

/** A failure `subscribe` returns. */
export type SubscribeFailure = ReturnType<(typeof SUBSCRIBE_FAILURES)[number]>;
