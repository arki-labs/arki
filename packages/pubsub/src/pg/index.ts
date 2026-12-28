/**
 * `@arki/pubsub/pg`: Postgres LISTEN/NOTIFY. `publish` runs `pg_notify` on the
 * pool; `publishIn(tx, …)` runs it inside your transaction, so Postgres sends it
 * at commit and drops it on rollback. Each channel is heard on one dedicated
 * client of the pool (`listenOnPool` from `@arki/db/pg`), shared by all
 * subscriptions of this pubsub.
 *
 * The pool must hand out real sessions. Behind a transaction pooler
 * (PgBouncer in transaction mode, Supavisor :6543, Neon's `-pooler` host) LISTEN
 * is lost between statements: connect to the direct host (`sessionPool` from
 * `@arki/db/dot`).
 */
import type { AnyRelations } from 'drizzle-orm';
import type { PgAsyncTransaction, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import type { ListenOptions, ListenPool } from '@arki/db/pg';
import { listenOnPool, ListenUnavailable } from '@arki/db/pg';
import { attempt } from '@arki/failure';
import { getLogger } from '@arki/log';

import type { OnMessage, TransactionalPubSub } from '../types.js';
import { deliver } from '../deliver.js';
import { PublishFailed, SubscribeFailed } from '../failures.js';
import { checkChannel, checkMessage, checkOpen } from '../limits.js';
import { observePublish } from '../telemetry.js';

const log = getLogger('arki:pubsub');

/** A `pg` pool (`new pg.Pool(...)`, or a Drizzle node-postgres database's `$client`): it hands out listen clients and runs `pg_notify`. */
export type PgPubSubPool = ListenPool & { query(text: string, values: unknown[]): Promise<unknown> };

/** Any Drizzle Postgres transaction (node-postgres, postgres.js, PGlite, …). */
export type PgTransaction = PgAsyncTransaction<PgQueryResultHKT, AnyRelations>;

export type PgPubSubOptions = {
  /** A session pool on the direct host, never a transaction pooler. Not closed by `close()`. */
  readonly pool: PgPubSubPool;
  /** Reconnect and health-check timing of the listen clients. */
  readonly listen?: ListenOptions;
};

/** One heard channel: its callbacks, and the listen that resolves with the function that stops it (or its failure). */
type Channel = {
  readonly callbacks: Set<OnMessage>;
  readonly listening: ReturnType<ReturnType<typeof listenOnPool>>;
};

/**
 * A pubsub over Postgres LISTEN/NOTIFY. `subscribe` resolves to `pubsub.subscribe_failed` (its
 * private cause is `db.listen_unavailable` from `@arki/db/pg`) when the channel's first connection
 * or `LISTEN` fails.
 */
export function pgPubSub(options: PgPubSubOptions): TransactionalPubSub<PgTransaction> {
  const { pool } = options;
  const channels = new Map<string, Channel>();
  let closed = false;

  async function stop(name: string, channel: Channel): Promise<void> {
    if (channels.get(name) === channel) channels.delete(name);
    let unlisten: Awaited<Channel['listening']>;
    try {
      unlisten = await channel.listening;
    } catch {
      return; // The listen never started (its subscriber got the error), so nothing to stop.
    }
    // The listen never started (its subscribers got the failure), so nothing to stop.
    if (ListenUnavailable.is(unlisten)) return;
    await unlisten();
  }

  return {
    publish(channel, payload) {
      return observePublish('publish', 'pg', async () => {
        checkOpen(closed, 'pg');
        const refused = checkMessage(channel, payload);
        if (refused !== undefined) return refused;
        return attempt(
          async () => {
            await pool.query('select pg_notify($1, $2)', [channel, payload]);
          },
          cause => PublishFailed({ cause }),
        );
      });
    },
    publishIn(tx, channel, payload) {
      return observePublish('publish_in', 'pg', async () => {
        checkOpen(closed, 'pg');
        const refused = checkMessage(channel, payload);
        if (refused !== undefined) return refused;
        return attempt(
          async () => {
            await tx.execute(sql`select pg_notify(${channel}, ${payload})`);
          },
          cause => PublishFailed({ cause }),
        );
      });
    },
    async subscribe(name, onMessage) {
      checkOpen(closed, 'pg');
      const refused = checkChannel(name);
      if (refused !== undefined) return refused;
      let channel = channels.get(name);
      if (channel === undefined) {
        log.debug('listening on {channel}', { channel: name });
        const callbacks = new Set<OnMessage>();
        const listening = listenOnPool(
          pool,
          name,
          options.listen,
        )(payload => {
          for (const callback of callbacks) {
            deliver('pg', name, callback, payload);
          }
        });
        channel = { callbacks, listening };
        channels.set(name, channel);
      }
      // Wrapped, so the same function subscribed twice is two subscriptions.
      const subscription: OnMessage = payload => onMessage(payload);
      channel.callbacks.add(subscription);
      const leave = async (): Promise<void> => {
        if (!channel.callbacks.delete(subscription) || channel.callbacks.size > 0) return;
        await stop(name, channel);
      };
      let listened: Awaited<Channel['listening']>;
      try {
        listened = await channel.listening;
      } catch (error) {
        await leave();
        return SubscribeFailed({ cause: error });
      }
      if (ListenUnavailable.is(listened)) {
        log.debug('{channel}: the listener could not start', { channel: name });
        await leave();
        return SubscribeFailed({ cause: listened });
      }
      return leave;
    },
    async close() {
      if (closed) return;
      closed = true;
      const open = [...channels];
      for (const [, channel] of open) channel.callbacks.clear();
      await Promise.all(open.map(([name, channel]) => stop(name, channel)));
      log.debug('pg pubsub closed');
    },
  };
}
