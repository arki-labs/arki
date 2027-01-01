# @arki/pubsub

> Send a short message to everyone listening on a channel name. Nothing is stored.

`@arki/pubsub` lets one part of your app tell the others that something happened, with one API over memory, Postgres, SQLite and Redis. Use it to wake workers or refresh screens. Delivery is best effort and the message is not kept for a subscriber that was not listening.

## Install

```sh
bun add @arki/pubsub
# or
npm install @arki/pubsub
```

Each backend needs its own client. `@arki/pubsub/pg` uses a Postgres session pool. `@arki/pubsub/sqlite` uses a libSQL database through `drizzle-orm`. `@arki/pubsub/redis` uses an `ioredis` client. `@arki/pubsub/memory` needs nothing. `ioredis`, `@arki/db` and `drizzle-orm` are optional: install only the ones your backend uses.

## Quick start

Publish on a channel and read it in a subscriber. This is the in-memory backend.

```ts run expect
import { orThrow } from '@arki/failure';
import { memoryPubSub } from '@arki/pubsub/memory';

const pubsub = memoryPubSub();
let deliver: (payload: string) => void = () => undefined;
const delivered = new Promise<string>(resolve => (deliver = resolve)); // delivery is asynchronous
// subscribe and publish return a failure instead of throwing; orThrow turns one into a throw.
const unsubscribe = await orThrow(pubsub.subscribe('pizza_ready', payload => deliver(payload)));

await orThrow(pubsub.publish('pizza_ready', 'ord_42'));
console.log(`pizza ready: ${await delivered}`);

await unsubscribe();
await pubsub.close();
```

```text
pizza ready: ord_42
```

## When not to use this

- You need a queue. Nothing is stored for a subscriber that was not listening, and a message is never replayed. Use `@arki/queue`.
- You need delivery to every subscriber with no loss. Delivery is best effort, like NOTIFY (the Postgres message command).
- You need payloads over 7999 bytes. Send an id and let the subscriber read the rest from the database.

## Runtime support

Memory runs everywhere, browsers included. The other backends need their client and a server runtime. The full table is in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

1. **Tell other parts of one process.** The quick start.
2. **Tell other servers.** Use `pgPubSub({ pool })` or `redisPubSub({ client })` from the table below. The calls are the same as in the quick start.
3. **Send only after your transaction commits.** Use `publishIn(tx, channel, payload)` on Postgres or SQLite. See the example below.

## Choose a backend

| You have | Use |
| --- | --- |
| One process, or tests | `memoryPubSub` |
| Postgres already | `pgPubSub` |
| SQLite (libSQL) only | `sqlitePubSub` |
| Redis already | `redisPubSub` |

| Entry                 | Factory                                                | `publishIn` | How                                                                                                                                 |
| --------------------- | ------------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `@arki/pubsub/memory` | `memoryPubSub()`                                       | no          | In-process fan-out. Tests and one-process apps.                                                                                     |
| `@arki/pubsub/pg`     | `pgPubSub({ pool })`                                   | yes         | `pg_notify` and `LISTEN`. Needs a session pool (connections that stay yours between calls), never a transaction pooler. On a pooled host use `sessionPool` from `@arki/db/dot`. |
| `@arki/pubsub/sqlite` | `sqlitePubSub({ db, table?, intervalMs?, retainMs? })` | yes         | A message table from `pubsubTable()`, read every `intervalMs` (default 250). libSQL.                                                |
| `@arki/pubsub/redis`  | `redisPubSub({ client })`                              | no          | `PUBLISH`, and `SUBSCRIBE` on a duplicate of the ioredis client.                                                                    |

`publishIn(tx, channel, payload)` publishes inside your database transaction: the message is sent when `tx` commits and dropped if it rolls back. Only `pgPubSub` and `sqlitePubSub` have it, and their types say so, so code that needs commit-time delivery cannot pick memory or Redis by mistake. The `tx` type comes from your database; you never write it.

```ts skip="needs a database"
import { orThrow } from '@arki/failure';
import { pubsubTable, sqlitePubSub } from '@arki/pubsub/sqlite';

export const pubsubMessages = pubsubTable(); // export it from your schema so migrations create it

const pubsub = sqlitePubSub({ db, table: pubsubMessages });
await db.transaction(async tx => {
  await tx.insert(orders).values(order);
  // A returned failure does not roll back: orThrow throws it, so a refused message undoes the order too.
  await orThrow(pubsub.publishIn(tx, 'pizza_ready', order.id));
});
```

## Semantics, on every backend

- A subscriber gets the messages published after its `subscribe` resolved. Nothing is replayed.
- Order is kept per channel per publisher.
- A rolled-back `publishIn` is never delivered.
- A channel is 1 to 63 characters of `[a-z0-9_]`. A payload is at most 7999 bytes in UTF-8 (NOTIFY refuses 8000). Anything else is returned as `pubsub.invalid_channel` or `pubsub.payload_too_large`, and nothing is sent. A literal channel that is empty or holds an ASCII character outside `[a-z0-9_]` (`'orders-changed'`) does not compile.
- Every backend returns the same failures: `publish` and `publishIn` resolve to `PublishFailure`, `subscribe` to `SubscribeFailure`.
- After `close()`, calls throw a `FailureError`: that is a bug in the caller. `close()` never closes your database, pool or Redis client.
- `subscribe(channel, fn)` resolves with an `Unsubscribe` function. It also fits the `listen` option of `@arki/journal` (a journal worker's wake-up hook): `listen: fn => pubsub.subscribe(channel, fn)`.
- When the backend cannot start listening (on Postgres, the channel's first connection or `LISTEN` fails), `subscribe` resolves to `pubsub.subscribe_failed` instead, and nothing is subscribed. The journal worker's `start()` returns that failure.

SQLite has one writer, so ids commit in order and the SQLite integration never skips a row. `sqlitePubSub` polls every 250 ms by default, so a message can arrive up to that much later. Its next publisher deletes rows older than `retainMs` (default 60 s).

Delivery is asynchronous: a subscriber's callback runs after `publish` returns, so wait for it (as the quick start does) before you read what it received.

## Testing a backend

`describePubSubContract(name, make, { broken })` from `@arki/pubsub/testing` registers the conformance cases with vitest (install `vitest`). Run it against your own backend wrapper to check it behaves like the others. `broken` makes a pubsub whose transport refuses every call; the suite then checks `pubsub.publish_failed` and `pubsub.subscribe_failed`.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                 | When                                                                       | Attributes                                                         |
| -------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `pubsub.publish`     | each `publish`, until the backend accepted it                              | `pubsub.backend`, `error.type` on a failure or a throw             |
| `pubsub.publish_in`  | each `publishIn` inside the caller's transaction                           | `pubsub.backend`, `error.type` on a failure or a throw             |
| `pubsub.deliver`     | one message to one subscriber, until its callback (or its promise) settles | `pubsub.backend`, `error.type` when the callback throws or rejects |
| `pubsub.sqlite.poll` | a SQLite poll that read rows or failed; the deliveries nest under it       | `pubsub.backend`, `pubsub.messages`, `error.type` on a failed read |

Metrics: `pubsub.operations` (counter; `operation` = `publish`, `publish_in`, `deliver` or `poll`, `backend`, `outcome`). Every poll is counted, idle ones included.

`error.type` is the failure's `pubsub.*` code, the `FailureError` code, or the error class, never the message. A span is marked failed only for a fault (status 500 or more) or a throw: a bad channel or payload is the caller's to fix. Never recorded: channel names, payloads.

Not instrumented: `subscribe` — on Postgres the listen is `@arki/db`'s `db.listen.start` (one per channel); the other backends only register a callback or send one `SUBSCRIBE`, and the delivery spans show it works. Idle SQLite polls — one every `intervalMs` would flood traces; they are counted instead.

## Failure behaviour

Every expected outcome is a returned failure from `@arki/failure`, never a throw. The set is the same on every backend. Match on `code` or `Def.is(result)`, never on the message. A backend failure keeps the raw driver error as its private `cause`.

| Failure | `code` | Returned by | When | What you do |
| --- | --- | --- | --- | --- |
| `InvalidChannel` | `pubsub.invalid_channel` | `publish`, `publishIn`, `subscribe` | The channel is not 1 to 63 characters of `[a-z0-9_]`. | Use a short lower-case name such as `orders_changed`. |
| `PayloadTooLarge` | `pubsub.payload_too_large` | `publish`, `publishIn` | The payload is 8000 bytes or more (`data.bytes` says how many). | Send an id and let the subscriber read the rest from the database. |
| `PublishFailed` | `pubsub.publish_failed` | `publish`, `publishIn` | The backend refused: the connection is lost or closed, or the query failed. | Check the database or Redis connection. Publish again. |
| `SubscribeFailed` | `pubsub.subscribe_failed` | `subscribe` | The backend could not start listening (on Postgres, `db.listen_unavailable` is the cause). | Check the database or Redis connection. Subscribe again. |

Misuse throws a `FailureError` instead: a call after `close()`, or a non-positive `intervalMs` or `retainMs`. Fix the call; do not catch it.

## Limits

- A channel is 1 to 63 characters of `[a-z0-9_]`.
- A payload is at most 7999 bytes in UTF-8.
- Nothing is stored for a subscriber that was not listening. A message published before `subscribe` resolved is not replayed.
- Order is kept per channel per publisher.
- `publishIn` exists on `pgPubSub` and `sqlitePubSub` only.
- `pgPubSub` needs a session pool, never a transaction pooler.
- SQLite polls every `intervalMs` (default 250) and deletes rows older than `retainMs` (default 60 s).

## Public imports

| Import | What it holds |
| --- | --- |
| `@arki/pubsub` | The shared contract: the limits, the failures and the types. |
| `@arki/pubsub/memory` | The in-process backend. |
| `@arki/pubsub/pg` | The Postgres backend. |
| `@arki/pubsub/sqlite` | The SQLite backend and the table it needs. |
| `@arki/pubsub/redis` | The Redis backend. |
| `@arki/pubsub/testing` | The conformance suite for a backend. |

## Documentation

- [Agent guide](./docs/agent-guide.md): the model, the task map, the rules and the errors.
- [Runtime support](./docs/runtimes.md).
- [llms.txt](./llms.txt): the import map for agents.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the backend and the error `code`.
