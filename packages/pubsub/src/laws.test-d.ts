/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, best-effort delivery: a runtime behaviour;
 * - law 2, one contract, one entry per backend: an import graph and a test suite;
 * - law 3, the channel and payload limits: both are a plain `string`, checked at runtime (`pubsub.invalid_channel`,
 *   `pubsub.payload_too_large`);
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

describe('the laws the compiler holds', () => {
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
