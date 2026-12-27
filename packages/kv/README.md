# @arki/kv

> A Redis key-value store with a TTL, plus rate limiting.

`@arki/kv` stores small values in Redis that expire after a time you choose, and it limits how often an action may run. Use it for caches, counters and login throttles, when Redis is already part of your stack.

## Install

```sh
bun add @arki/kv @arki/contracts @arki/failure
# or
npm install @arki/kv @arki/contracts @arki/failure
```

`@arki/contracts` gives you `z`, the schema builder. `@arki/failure` gives you `isFailure`. Then set one variable: `KV_URL`, the Redis address (use `rediss://` for TLS). The Quick start passes the address directly, so it needs no variable.

## Quick start

Open a store, write a value with a TTL, read it back, and close.

```ts
import { z } from '@arki/contracts';
import { isFailure } from '@arki/failure';
import { KV } from '@arki/kv';

const kv = new KV('redis://localhost:6379', 'pizzeria');
await kv.set('oven:temperature', '240', 60); // forgotten after 60 seconds
// `get` checks the stored value with the schema. A failure means Redis was down or the value did not match.
const value = await kv.get('oven:temperature', z.string());
await kv.close();
console.log(isFailure(value) ? 'failed' : value); // '240'
```

This needs a Redis at that URL, so the block is compiled and not run. In an app, read the URL from `KV_URL` with `createKV('pizzeria')`.

## When not to use this

- You need a store that is not Redis. The adapter is Redis through Keyv. There is no other backend.
- You need a durable database. Keys expire and Redis can lose data. Keep records of truth in Postgres.
- You need strict global rate limits when Redis is down. The limiter falls back to memory, per process. Limits are then per instance.
- You need transactions across keys. `KV` is get, set and delete, with a TTL.
- You need pub/sub or queues. Use `@arki/pubsub` or `@arki/queue`.

## Runtime support

Node, Bun and Deno on a server. It does not run in a browser or Hermes. The full table is in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Read the URL from the environment

`createKV` reads `KV_URL` and throws if it is missing.

```ts
import { createKV } from '@arki/kv';

const kv = createKV('pizzeria'); // needs KV_URL, for example redis://localhost:6379
await kv.set('oven:temperature', '240', 60);
await kv.close();
```

### Stop a user hitting an action too often

```ts
import { createKV, RateLimiterRes } from '@arki/kv';

const kv = createKV('pizzeria');
const userId = 'usr_ada';
const limiter = kv.getRateLimiter('login', { points: 5, duration: 60 }); // 5 tries a minute

try {
  await limiter.consume(userId);
  console.log('allowed');
} catch (cause) {
  if (cause instanceof RateLimiterRes) {
    // 429. `cause.msBeforeNext` is the wait in ms: send it as `Retry-After` (seconds).
    console.log(`wait ${Math.ceil(cause.msBeforeNext / 1000)} seconds`);
  } else throw cause;
}
```

Hold the limiter and reuse it. Creating a `KV` opens no connection: both Redis clients connect on first use. The first `getRateLimiter` call starts the limiter connection, so that first limiter counts in memory until the connection is ready. When the limiter Redis client is not ready, the limiter falls back to memory. A warning is logged and the id is listed in `kv.degradedRateLimiters`. Once Redis is ready, the next `getRateLimiter` call for that id returns a Redis-backed limiter.

### Which factory to use

| You want | Use |
| --- | --- |
| `KV_URL` required, fail fast without it | `createKV(namespace)` from `@arki/kv` |
| No Redis in development or tests (`null` instead) | `createKVInstance(namespace)` from `@arki/kv/instance` |
| Same, plus a connection test at start | `initializeKV(namespace)` from `@arki/kv/instance` |
| A dedicated limiter Redis | `createRateLimitKV` from `@arki/kv` |
| A Dot app | `kv()` or `kv.optional()` from `@arki/kv/dot` |

`createKVInstance` returns `null` in development when `KV_URL` is missing. In production it throws a `KVInitializationError`.

## Redis streams

A stream keeps a short, ordered log that a late reader can catch up from. Each entry holds one JSON value; the stream id (`<ms>-<seq>`) sorts in order.

```ts
import { z } from '@arki/contracts';
import { createKV } from '@arki/kv';

const kv = createKV();
const alert = z.object({ level: z.string() });

const id = await kv.streamAdd('app:alerts', { level: 'high' }, { maxLength: 1000 });
const missed = await kv.streamAfter('app:alerts', '0-0', alert, { limit: 200 });
const newest = await kv.streamLatest('app:alerts', alert, { limit: 50 });
```

`streamAdd` trims with `MAXLEN ~`, so the length can run a little over `maxLength`. `streamAfter` and `streamLatest` return `{ entries, skipped }`: an entry that is not JSON or does not match the schema is left out and its id is in `skipped`. All three return `KvUnavailable` or `KvCancelled` as values. The key is used as given, with no namespace. Needs Redis 6.2 or newer. There is no blocking read.

## Idempotency response cache (Redis)

`@arki/kv/redis/idempotency` stores replayable HTTP responses for the `idempotent()` middleware of `@arki/http/idempotency`. It uses the `ioredis` client you already have.

```ts
import { Redis } from 'ioredis';

import { route } from '@arki/http';
import { IDEMPOTENCY_FAILURES, idempotent } from '@arki/http/idempotency';
import { redisResponseCache } from '@arki/kv/redis/idempotency';

const redis = new Redis(process.env.KV_URL ?? 'redis://localhost:6379');
const scope = (): string => 'tenant-1';

idempotent({ cache: redisResponseCache(redis), scope, routes: [route.post('/orders', { id: 'orders.create', failures: IDEMPOTENCY_FAILURES })], ttl: 86_400_000 });
```

`begin` uses `SET key value NX` without expiry. Pending reservations persist until the application reconciles them. `finish` checks the owner and atomically writes the response with `PX ttl`, starting replay retention then. A missing or different owner returns `IdempotencyOwnershipLost`; Redis rejection returns the operation's unconfirmed failure with a private cause. Invalid replay data returns `IdempotencyReplayInvalid`. `abandon` releases only a pending reservation owned by the caller, after reconciliation proves repetition safe. Keys use `idem:` unless you pass `{ prefix }`. `@arki/http` is an optional peer.

Upgrade with all old writers stopped: drain active requests, inventory legacy pending keys, reconcile their application outcomes, and `PERSIST` unresolved keys before reopening traffic. Do not delete a pending key merely because its old TTL elapsed. Mixed writer versions are unsafe because old writers can expire unresolved reservations. Use durable Redis persistence and an eviction policy that preserves reservations; store loss still needs durable application receipts to prevent duplicate business work.

## Dot

`@arki/kv/dot` is a unit for the [`@arki/dot`](https://www.npmjs.com/package/@arki/dot) framework. It publishes `kv` through `provides`. Consumers write `needs: { kv: kvInfra.provides.kv }`. `kv()` fails boot without a URL (`ARKI_KV_PLUGIN_E001`).

### Optional KV: `kv.optional()`

For an app that runs without Redis in dev or tests. It takes the same options as `kv()` and publishes `kv` as `KV | null`:

- No URL (`options.url` unset or empty, and no `KV_URL`): `kv` is `null` and no client is opened. Consumers handle `null`: a rate limiter allows every request, a cache misses.
- A URL: the same client `kv()` opens. `dispose` closes it.

```ts
import type { Provided } from '@arki/dot/unit';
import { kv } from '@arki/kv/dot';

const env = { KV_URL: process.env.KV_URL };

export const cache = kv.optional(() => ({ url: env.KV_URL, namespace: 'pizzeria', probe: true }));
export type Kv = Provided<typeof cache.provides.kv>; // KV | null
```

To make a missing URL fatal in production only, throw from the thunk.

### Connection probe (both variants)

`probe: true` runs a set/get/delete round trip at boot. A bad or unreachable URL then fails boot with `ARKI_KV_PLUGIN_E002` instead of failing the first request. An unreachable Redis never answers, so the probe gives up after `probeTimeoutMs` (default `5000`) and closes the client. Off by default.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                                                                      | When                                                                         | Attributes                           |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------ |
| `kv.<command>`                                                            | each `KV` command (`get`, `set`, `delete`, …), until it answers or times out | `failure.code` on a returned failure |
| `kv.idempotency.begin`, `kv.idempotency.finish`, `kv.idempotency.abandon` | each `redisResponseCache` call; under `@arki/http`'s `http.idempotency` span | `failure.code` on a returned failure |

Metrics: `kv.commands` (counter; `command`, `outcome`).

Never recorded: keys, values, idempotency owners, fingerprints, responses.

Not instrumented: the rate limiter's `consume` — `getRateLimiter()` returns `rate-limiter-flexible`'s own object, and wrapping a foreign class to add a span would change its type and behaviour; its Redis calls show up with an ioredis instrumentation in the app. Connecting and `close()` — lifecycle, spanned by Dot's `dot.unit.*` hooks when `@arki/kv/dot` opens the client.

## Environment variables

| Variable                  | Purpose                                       |
| ------------------------- | --------------------------------------------- |
| `KV_URL`                  | Primary Redis/Keyv URL (use `rediss://` TLS; the certificate is verified). |
| `KV_ALLOW_UNVERIFIED_TLS` | `true` skips certificate checks for `rediss://`. Only for a self-signed server you trust. Default off. |
| `KV_NAMESPACE`            | Optional default namespace for keys.          |
| `RATE_LIMIT_REDIS_URL`    | Dedicated Redis URL for rate limiting.        |
| `RATE_LIMIT_PREFIX`       | Prefix for rate-limit keys (default `rl`).    |
| `CACHE_TTL_DEFAULT`       | Default TTL in seconds (default `3600`).      |

## Public imports

| Import | What it holds |
| --- | --- |
| `@arki/kv` | The `KV` class, the `createKV` and `createRateLimitKV` factories, and `RateLimiterRes`. |
| `@arki/kv/env` | The validated environment variables. |
| `@arki/kv/errors` | The failure values and the initialization error codes. |
| `@arki/kv/instance` | Factories that read the environment and may return `null`. |
| `@arki/kv/redis/idempotency` | The Redis response cache for `@arki/http/idempotency`. |
| `@arki/kv/dot` | The Dot unit that opens and closes the client. |

## Failure behaviour

A bug or bad setup throws. An expected problem (Redis down, a value in the wrong shape) comes back as a failure value. Only a rate-limit hit rejects, with the limiter's own `RateLimiterRes`.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `KvUnavailable` | `kv.unavailable` | Redis refused, dropped or did not answer in time. | Retry later. After a write, read the key before you assume it changed. |
| `KvCancelled` | `kv.cancelled` | Your `AbortSignal` ended the command. | Stop waiting, or start again with a fresh signal. |
| `KvCloseFailed` | `kv.close_failed` | `close()` could not disconnect a connection. | Check Redis and the network. The process can still end. |
| `RateLimiterRes` (rejected) | none | The limit was hit. | Answer 429 and send `Retry-After` from `cause.msBeforeNext / 1000`. |
| `KVInitializationError` (thrown) | `KV_INIT_E001` | `KV_URL` is missing in production (`createKVInstance`, `initializeKV`). | Set `KV_URL`. |
| `KVInitializationError` (thrown) | `KV_INIT_E002` | The connection test failed in production (`initializeKV`). | Check that `KV_URL` points to a reachable server. |
| `KVInitializationError` (thrown) | `KV_INIT_E003` | The instance could not be created in production. | Check that `KV_URL` is a valid URL. |
| `KVInitializationError` (thrown) | `KV_INIT_E004` | `createKV` or `createRateLimitKV` ran without a Redis URL. | Set `KV_URL` (or `RATE_LIMIT_REDIS_URL`). |
| Dot unit (boot fails) | `ARKI_KV_PLUGIN_E001` | No URL. | Set `KV_URL` or pass `url`. |
| Dot unit (boot fails) | `ARKI_KV_PLUGIN_E002` | The probe failed. | Check the URL and that Redis answers. |

Other things to know:

- `get` returns `undefined` for a missing or expired key. It does not throw. A value in the wrong shape returns a failure value (see `@arki/kv/errors`).
- If the limiter Redis client is not ready, the limiter uses memory instead of throwing. Persistence is briefly lost.
- Stream methods return `KvUnavailable` or `KvCancelled` as values. An unreadable entry lands in `skipped`.
- Never match on the message. Match on the code.

## Limits

- **TTL units.** `set(key, value, ttl)` takes seconds. The idempotency cache takes milliseconds (`ttl: 86_400_000`).
- **Rate-limit fallback.** In memory, per process. With 3 instances and 5 points per minute, a user can make up to 15 attempts while Redis is down.
- **Idempotency cache.** Needs Redis 6 or newer (`KEEPTTL`). The TTL counts from `begin`.
- **Lookup cost.** `getRateLimiter(id, options)` builds a cache key by serialising the options on every call. Hold the limiter if the call is hot.
- **Probe.** `probe: true` gives up after `probeTimeoutMs` (default 5000).
- **Values.** Values go through Keyv serialisation. Store JSON-safe data.

## Documentation

- [Agent guide](./docs/agent-guide.md): the model and a task map.
- [Runtime support](./docs/runtimes.md) and [benchmarks](./docs/benchmarks.md).

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the Redis version and the error `code`.

## License

MIT, see [LICENSE](./LICENSE).
