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

/** Each character of `S`, as a union. */
type CharsOf<S extends string, Found extends string = never> = S extends `${infer C}${infer Rest}`
  ? CharsOf<Rest, Found | C>
  : Found;

/** The ASCII characters a channel cannot hold: everything outside `[a-z0-9_]` that prints, plus tab and newline. */
type NotChannelChar = CharsOf<'ABCDEFGHIJKLMNOPQRSTUVWXYZ !"#$%&\'()*+,-./:;<=>?@[\\]^`{|}~\t\n'>;

/** The type a refused channel must have to compile. No string has it, so the compiler shows this message. */
type NotAChannel = {
  readonly 'A channel is 1 to 63 characters of [a-z0-9_]: lower case letters, digits and "_". Use "orders_changed".': never;
};

/** Looked up by channel: an empty channel, or one whose type shows a character outside `[a-z0-9_]`, finds `NotAChannel`. */
type ChannelCheck = {
  readonly [channel: string]: unknown;
  readonly [channel: `${string}${NotChannelChar}${string}`]: NotAChannel;
  readonly '': NotAChannel;
};

/**
 * A channel `C`, refused at compile time when its type is `''` or shows an ASCII character outside
 * `[a-z0-9_]` (`'Orders'`, `'orders-changed'`, `` `orders:${string}` ``). A plain `string` compiles and is
 * checked at run time (`pubsub.invalid_channel`), and so does a generic wrapper that passes
 * `<C extends string>(c: C)` through: the lookup resolves through the constraint of `C`. The length
 * limit and non-ASCII characters are checked at run time only.
 */
export type Channel<C extends string> = C & ChannelCheck[C];

/**
 * Publish and subscribe on named channels. Every backend returns the same failures
 * (`PUBLISH_FAILURES`, `SUBSCRIBE_FAILURES`); a call after `close()` throws a `FailureError`.
 */
export type PubSub = {
  /**
   * Sends `payload` to the channel's subscribers now. Resolves once the backend accepted it, or to
   * `pubsub.invalid_channel`, `pubsub.payload_too_large` or `pubsub.publish_failed`; nothing was sent then.
   */
  publish<const C extends string>(channel: Channel<C>, payload: string): Promise<void | PublishFailure>;
  /**
   * Resolves once the subscription is live: every later publish on `channel` reaches `onMessage`.
   * Resolves to `pubsub.invalid_channel` or `pubsub.subscribe_failed` instead; nothing is subscribed then.
   */
  subscribe<const C extends string>(channel: Channel<C>, onMessage: OnMessage): Promise<Unsubscribe | SubscribeFailure>;
  /** Stops every subscription and frees the backend's connections. Later calls throw a `FailureError`. */
  close(): Promise<void>;
};

/** A {@link PubSub} that can also publish inside the writer's own database transaction. */
export type TransactionalPubSub<Tx> = PubSub & {
  /**
   * Sent when `tx` commits; dropped if it rolls back. Returns the same failures as `publish`. A
   * returned failure does not roll `tx` back: throw it inside the transaction if it must.
   */
  publishIn<const C extends string>(tx: Tx, channel: Channel<C>, payload: string): Promise<void | PublishFailure>;
};
