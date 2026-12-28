/** The limits every backend enforces, so code moves between backends unchanged. */
import { invariant } from '@arki/failure';

import { InvalidChannel, PayloadTooLarge } from './failures.js';

/** A channel name: a Postgres identifier of 1 to 63 characters of `[a-z0-9_]`. */
export const CHANNEL_PATTERN = /^[a-z0-9_]{1,63}$/;

/** The largest payload, in UTF-8 bytes. Postgres NOTIFY refuses 8000 bytes or more, so the limit is 7999. */
export const MAX_PAYLOAD_BYTES = 7999;

const utf8 = new TextEncoder();

/** `pubsub.invalid_channel` unless `channel` matches {@link CHANNEL_PATTERN}. */
export function checkChannel(channel: string) {
  return CHANNEL_PATTERN.test(channel) ? undefined : InvalidChannel();
}

/** `pubsub.invalid_channel` or `pubsub.payload_too_large` unless `payload` fits in {@link MAX_PAYLOAD_BYTES}. */
export function checkMessage(channel: string, payload: string) {
  const refused = checkChannel(channel);
  if (refused !== undefined) return refused;
  const bytes = utf8.encode(payload).byteLength;
  return bytes > MAX_PAYLOAD_BYTES ? PayloadTooLarge({ bytes }) : undefined;
}

/** Throws a `FailureError` when `closed` is true: a call after `close()` is a bug in the caller. */
export function checkOpen(closed: boolean, backend: string): void {
  invariant(!closed, () => `this ${backend} pubsub is closed: make a new pubsub, or close it only when the app shuts down`);
}
