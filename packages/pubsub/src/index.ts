/** `@arki/pubsub`: the contract, its limits and its failures. Each backend lives on its own entry. */
export type { OnMessage, PubSub, TransactionalPubSub, Unsubscribe } from './types.js';
export {
  InvalidChannel,
  PayloadTooLarge,
  PUBLISH_FAILURES,
  PublishFailed,
  SUBSCRIBE_FAILURES,
  SubscribeFailed,
} from './failures.js';
export type { PublishFailure, SubscribeFailure } from './failures.js';
export { CHANNEL_PATTERN, MAX_PAYLOAD_BYTES } from './limits.js';
