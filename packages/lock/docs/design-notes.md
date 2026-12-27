# Design notes

## Not building

| Not building                               | Why                                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Redlock, quorum or multi-node Redis        | The safety of Redlock is contested. A fence plus one node covers the need.                                                                 |
| Reentrant locks                            | There is no portable async owner identity. A Postgres session lock taken twice must be released twice, so a missed release leaks the lock. |
| Fair distributed locks                     | They break under clock skew. The memory store is first-in first-out already.                                                               |
| A manual renewal mode                      | It is a footgun other libraries have. `extend()` stretches a lease, but renewal is always automatic.                                       |
| Automatic read-to-write upgrade            | Two upgraders deadlock. Release the read, then take the write.                                                                             |
| Throttles and rate limits                  | A limiter is not a lock.                                                                                                                   |
| Unique-job policies                        | They belong to a queue or journal, built on `tryAcquire`.                                                                                  |
| Row-lock helpers                           | Your database layer owns `FOR UPDATE SKIP LOCKED`.                                                                                         |
| Handing a token to another process         | Real but rare. A lease store can add `resume(key, token)` later.                                                                           |
| A generic key-value store adapter          | Without compare-token-and-delete, release is unsafe.                                                                                       |
| A native file-lock binding                 | It breaks "install only what you use" on Bun. The file store is a lease, and says so.                                                      |
| etcd, ZooKeeper, Consul, DynamoDB adapters | The store port is public, and the conformance suite makes third-party adapters cheap.                                                      |
| A hosted coordinator                       | Out of scope for a library.                                                                                                                |

## Deliberate differences from `@nestjs/locks`

[`@nestjs/locks`](https://www.npmjs.com/package/@nestjs/locks) is a NestJS package. We read it closely. Some of its choices are good and we kept them: automatic renewal at one third of the ttl, fencing tokens, and a `signal` for each run. Where we chose differently, it is on purpose.

| `@nestjs/locks` does                                                    | `@arki/lock` does                                           | Why                                                                                  |
| ----------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Hands you an `AsyncLocalStorage` context.                               | Passes `{ signal, fence, key }` to your callback.           | `AsyncLocalStorage` is Node-only and hides a dependency.                             |
| Decorators: `@OnOneInstance`, `@WithoutOverlapping`, `@LeaderElection`. | `lock: true` on a Dot schedule, and the `lead` verb.        | Dot has no decorators.                                                               |
| Default key is `ClassName.methodName`.                                  | Explicit, namespaced keys.                                  | Their own docs warn that a rename or a minifier breaks it.                           |
| `ttl` per call.                                                         | `ttl` once, on the store.                                   | One lease length per store keeps replicas consistent.                                |
| `withLock` resolves after the lock was lost ("fn decides").             | `run` throws `lost`.                                        | A result you cannot trust should not look like success. `onLost: 'ignore'` opts out. |
| `acquire()` returns `null` on contention.                               | Every verb returns the `LockHeld` failure.                  | One answer for contention, with a code, a status and a remediation.                  |
| `fencingToken` is a `number`.                                           | `fence` is a `bigint`.                                      | It matches the Postgres column.                                                      |
| A store registers itself by a constructor side effect.                  | Dot `needs` and a store factory.                            | Explicit, and quick to review.                                                       |
| rxjs `events$` and `node:diagnostics_channel`.                          | `@arki/log` logs and counters.                              | Cross-runtime, and the same as the rest of the Arki libraries.                       |
| Duration units include `d` and `w`.                                     | `ms`, `s`, `m`, `h`.                                        | A lock measured in days is a smell.                                                  |
| Sticky per-job ownership.                                               | A lock for each tick, with `holdAtLeast` of 1 s by default. | Sticky ownership on a hold store pins a connection forever.                          |

### vs `@nestjs/locks` 0.0.3

A fact table, taken from the 0.0.3 package and its docs. Both packages are young, and theirs may have changed since.

|                            | `@arki/lock`                                                                        | `@nestjs/locks` 0.0.3                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Lock types                 | mutex, semaphore with weights, read/write, leader election                          | one: an exclusive lease with an owner id, a fence and auto-renewal every `ttl / 3`       |
| Stores shipped             | memory, Postgres (advisory session, advisory transaction, lease table), Redis, file | in-memory only. Postgres (Drizzle, TypeORM) and Redis are recipes you copy into your app |
| Test helpers               | `@arki/lock/testing`: conformance suite, chaos hooks, replica property              | a `./testing` entry point                                                                |
| Runtime                    | Node, Bun, Deno. The memory store also runs in browsers and on Hermes.              | Node 20.19 or newer, ESM only                                                            |
| Framework                  | none required. A Dot unit is optional.                                              | NestJS 11 or 12, with `reflect-metadata` and `rxjs` as peers                             |
| Fence                      | `bigint`; `durable` on `pgLease`                                                    | `number`                                                                                 |
| Store call time limit      | `storeTimeout`, default 10 s                                                        | `storeTimeout` is in their docs for the next release, and is not in the 0.0.3 package    |
| Decorators and Nest module | no                                                                                  | yes                                                                                      |

If you build on NestJS and need one in-memory exclusive lock, theirs fits well. If you need several lock types, more than one runtime, or stores you do not have to write, this package covers that.

