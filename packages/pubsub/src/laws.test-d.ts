/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, best-effort delivery: a runtime behaviour;
 * - law 2, one contract, one entry per backend: an import graph and a test suite;
 * - law 3, in part: a `string` channel, the 63-character limit, non-ASCII characters and the payload size are
 *   checked at run time (`pubsub.invalid_channel`, `pubsub.payload_too_large`);
 * - law 4, beyond `publishIn` in the types: a rolled-back `publishIn` is never delivered is a runtime behaviour;
 * - law 5, `close()` leaves the caller's connections open: a runtime behaviour;
 * - law 6, beyond the failure codes: TypeScript does not type what a function throws;
 * - law 7, every backend runs `describePubSubContract`: a test rule;
 * - law 8, no channel names or payloads in telemetry: a runtime behaviour;
 * - law 9, JSDoc on every failure: held by `arki-library-check` (`ERR_E001`);
 * - law 10: a type written twice still compiles, so review holds it;
 * - law 11: review and release rules.
 */
/* eslint-disable failure/must-use -- type tests: nothing here runs, so no failure is ever dropped */
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import pg from 'pg';
import { describe, it } from 'vitest';

import { isFailure } from '@arki/failure';

import { memoryPubSub } from './memory.js';
import { pgPubSub } from './pg/index.js';
import { sqlitePubSub } from './sqlite/index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const sqliteDb: LibSQLDatabase;
declare const tx: Parameters<ReturnType<typeof pgPubSub>['publishIn']>[0];

declare const runtimeChannel: string;
declare const tenant: string;
const ignore = (): void => undefined;

describe('the laws the compiler holds', () => {
  it('law 3: a literal channel that is empty or holds an ASCII character outside [a-z0-9_] does not compile', () => {
    const pubsub = memoryPubSub();
    void pubsub.publish('orders_changed', 'created');
    void pubsub.subscribe('wake_42', ignore);
    // @ts-expect-error -- upper case is outside [a-z0-9_]
    void pubsub.publish('Orders', 'created');
    // @ts-expect-error -- '-' is outside [a-z0-9_]
    void pubsub.subscribe('orders-changed', ignore);
    // @ts-expect-error -- a channel has 1 to 63 characters, never 0
    void pubsub.publish('', 'created');
    // A template with a non-literal part types as `string`, so the runtime check refuses `orders:${tenant}`.
    void pgPubSub({ pool: new pg.Pool() }).publishIn(tx, 'orders', 'created');
    // @ts-expect-error -- publishIn refuses the same channels
    void pgPubSub({ pool: new pg.Pool() }).publishIn(tx, 'orders.changed', 'created');

    // A channel read at run time, a template with a valid fixed part and a generic wrapper still compile.
    void pubsub.publish(runtimeChannel, 'created');
    void pubsub.publish(`orders_${tenant}`, 'created');
    const wake = <C extends string>(channel: C) => pubsub.subscribe(channel, ignore);
    // A generic prefix compiles too.
    const wakePrefixed = <Name extends string>(name: Name) => pubsub.subscribe(`orders_${name}`, ignore);
    void wakePrefixed;
    void wake('wake');
    const send = (channel: string, payload: string) => pubsub.publish(channel, payload);
    void send(runtimeChannel, 'created');
  });

  it('law 4: only pgPubSub and sqlitePubSub have publishIn', () => {
    void pgPubSub({ pool: new pg.Pool() }).publishIn(tx, 'orders', 'created');
    void sqlitePubSub({ db: sqliteDb }).publishIn;
    // @ts-expect-error -- memory cannot join a database transaction, so it has no publishIn
    void memoryPubSub().publishIn;
  });

  it('law 6: every backend returns the same listed failure codes', async () => {
    for (const pubsub of [memoryPubSub(), pgPubSub({ pool: new pg.Pool() }), sqlitePubSub({ db: sqliteDb })]) {
      const published = await pubsub.publish('orders', 'created');
      if (!isFailure(published)) continue;
      if (published.code === 'pubsub.payload_too_large') continue;
      // @ts-expect-error -- `pubsub.timeout` is not a pubsub failure code
      if (published.code === 'pubsub.timeout') continue;
      // @ts-expect-error -- `publish` never returns the subscribe failure
      if (published.code === 'pubsub.subscribe_failed') continue;
    }
  });
});
