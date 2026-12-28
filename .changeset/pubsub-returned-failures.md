---
'@arki/pubsub': minor
---

Every expected outcome is a returned failure from `@arki/failure`, the same set on every backend: `pubsub.invalid_channel`, `pubsub.payload_too_large`, `pubsub.publish_failed` (the backend refused; the driver error is the private cause) and `pubsub.subscribe_failed` (on Postgres, caused by `db.listen_unavailable`). `PubSubError`, `PUBSUB_ERROR_CODES` and `PubSubErrorCode` are removed. A call after `close()` and a bad `intervalMs` or `retainMs` throw a `FailureError`. `PubSub` and `TransactionalPubSub` lose their `SubscribeFailure` type argument. New exports: `InvalidChannel`, `PayloadTooLarge`, `PublishFailed`, `SubscribeFailed`, `PUBLISH_FAILURES`, `SUBSCRIBE_FAILURES`, and the types `PublishFailure`, `SubscribeFailure`. The conformance suite takes a `broken` option to check the backend failures. Redis: a failed `SUBSCRIBE` no longer throws from its cleanup, and `close()` works when the connection is down.

Upgrade: docs/upgrades/0.4.0-to-0.5.0.md
