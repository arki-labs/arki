/**
 * The contract every backend implements. Delivery is best effort, like Postgres
 * NOTIFY: a subscriber gets the messages published after its `subscribe`
 * resolved, nothing is replayed, and order is kept per channel per publisher.
 */
import type { PublishFailure, SubscribeFailure } from './failures.js';

/** Called once per message on the channel it was given to. */
export type OnMessage = (payload: string) => void;

/**
 * Stops one subscription. Calling it again does nothing. Its shape fits
 * `@arki/journal`'s `WakeListener`, so `listen: fn => pubsub.subscribe(channel, fn)` needs no adapter
 * (a subscribe failure fits it too: the worker's `start()` returns it).
 */
export type Unsubscribe = () => Promise<void>;

/**
 * Publish and subscribe on named channels. Every backend returns the same failures
 * (`PUBLISH_FAILURES`, `SUBSCRIBE_FAILURES`); a call after `close()` throws a `FailureError`.
 */
export type PubSub = {
  /**
   * Sends `payload` to the channel's subscribers now. Resolves once the backend accepted it, or to
   * `pubsub.invalid_channel`, `pubsub.payload_too_large` or `pubsub.publish_failed`; nothing was sent then.
   */
  publish(channel: string, payload: string): Promise<void | PublishFailure>;
  /**
   * Resolves once the subscription is live: every later publish on `channel` reaches `onMessage`.
   * Resolves to `pubsub.invalid_channel` or `pubsub.subscribe_failed` instead; nothing is subscribed then.
   */
  subscribe(channel: string, onMessage: OnMessage): Promise<Unsubscribe | SubscribeFailure>;
  /** Stops every subscription and frees the backend's connections. Later calls throw a `FailureError`. */
  close(): Promise<void>;
};

/** A {@link PubSub} that can also publish inside the writer's own database transaction. */
export type TransactionalPubSub<Tx> = PubSub & {
  /**
   * Sent when `tx` commits; dropped if it rolls back. Returns the same failures as `publish`. A
   * returned failure does not roll `tx` back: throw it inside the transaction if it must.
   */
  publishIn(tx: Tx, channel: string, payload: string): Promise<void | PublishFailure>;
};
