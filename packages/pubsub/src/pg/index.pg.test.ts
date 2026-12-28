/**
 * The pg backend against a real Postgres (container): LISTEN/NOTIFY needs
 * separate connections, which PGlite does not have. `bun run test:pg`; fails
 * without Docker.
 */
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findCause } from '@arki/failure';

import { ListenUnavailable } from '@arki/db/pg';

import type { PgPubSubPool } from './index.js';
import { describePubSubContract } from '../testing/index.js';
import { pgPubSub } from './index.js';

let container: StartedPostgreSqlContainer;
let pool: pg.Pool;
let db: NodePgDatabase;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  pool = new pg.Pool({ connectionString: container.getConnectionUri(), max: 20 });
  db = drizzle({ client: pool });
});

afterAll(async () => {
  await pool.end();
  await container.stop();
});

/** A pool on the right host with the wrong password: every connection is refused. */
function refusedPool(): pg.Pool {
  const refused = new URL(container.getConnectionUri());
  refused.password = 'wrong-password';
  const refusing = new pg.Pool({ connectionString: refused.toString(), max: 1 });
  refusing.on('error', () => null);
  return refusing;
}

let brokenPools: pg.Pool[] = [];

afterAll(async () => {
  await Promise.all(brokenPools.map(broken => broken.end()));
  brokenPools = [];
});

describePubSubContract(
  'pg on Postgres 17',
  () => Promise.resolve({ pubsub: pgPubSub({ pool }), transaction: fn => db.transaction(fn) }),
  {
    broken: () => {
      const refusing = refusedPool();
      brokenPools.push(refusing);
      return Promise.resolve(pgPubSub({ pool: refusing }));
    },
  },
);

describe('pg subscribe when Postgres refuses the listener', () => {
  // Why: a subscriber must learn that it hears nothing (a typed failure it can act on), and the
  // failed channel must not stay cached, or every later subscribe would share the dead listen.
  it('resolves to pubsub.subscribe_failed caused by db.listen_unavailable, keeps no channel, and tries again', async () => {
    const refusing = refusedPool();
    let connects = 0;
    const counting: PgPubSubPool = {
      connect: () => {
        connects += 1;
        return refusing.connect();
      },
      query: (text, values) => refusing.query(text, values),
    };
    const pubsub = pgPubSub({ pool: counting });
    try {
      const first = await pubsub.subscribe('refused', () => null);
      expect(first).toMatchObject({ code: 'pubsub.subscribe_failed' });
      expect(findCause(first, ListenUnavailable)).toMatchObject({ code: 'db.listen_unavailable' });
      expect(await pubsub.subscribe('refused', () => null)).toMatchObject({ code: 'pubsub.subscribe_failed' });
      expect(connects).toBe(2);
    } finally {
      await pubsub.close();
      await refusing.end();
    }
  });
});
