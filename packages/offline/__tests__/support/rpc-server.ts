import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';

import { implement, ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';
import { CORSPlugin } from '@orpc/server/plugins';
import { defineRelations, sql } from 'drizzle-orm';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';

import { createLibsqlDb } from '@arki/db/libsql';
import { sqliteColumns } from '@arki/db/sqlite';

import type { IdempotentContext } from '../../src/orpc/idempotency.ts';
import { idempotency } from '../../src/orpc/idempotency.ts';
import { SqliteIdempotencyRepository } from '../../src/orpc/idempotency-repository-sqlite.ts';
import { createIdempotencyTable } from '../../src/orpc/idempotency-table.ts';
import { createPostInput, rpcContract } from './rpc-contract.ts';

/** The header a test sets to say who is signed in. The test server trusts it; a real app reads a session cookie. */
export const USER_HEADER = 'X-Test-User';

/** A title `flaky-2` fails with 500 on the first 2 requests that carry the same idempotency key, then works. `refuse-once` is BAD_REQUEST the first time that title arrives, then works. */
const FLAKY_TITLE = /^flaky-(\d+)$/;

/** The port a listening server got from the system. */
function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The test server is not listening on a TCP port');
  return address.port;
}

/** Node hands headers over as a plain object; the idempotency middleware wants a `Headers`. */
function toHeaders(incoming: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming)) {
    if (typeof value === 'string') headers.set(name, value);
    else if (value) for (const item of value) headers.append(name, item);
  }
  return headers;
}

/**
 * Starts the real oRPC server on a free port: Node's `http` server, the real `RPCHandler`, the package's own
 * `idempotency` middleware over its real `SqliteIdempotencyRepository`. A post's title picks the outcome, as
 * input would on a real server: `refuse` is BAD_REQUEST (400), `unauthorized` is 401, `crash` is 500 every time,
 * `flaky-N` is 500 for the first N requests of one idempotency key. No signed-in user is 401.
 */
export async function startRpcServer() {
  const table = createIdempotencyTable(sqliteColumns());
  const { db, close: closeDb } = createLibsqlDb({ url: ':memory:', relations: defineRelations({ table }) });
  const empty = await generateDrizzleJson({});
  for (const statement of await generateMigration(empty, await generateDrizzleJson({ table }))) {
    await db.run(sql.raw(statement));
  }

  const posts: { id: string; title: string; authorId: string }[] = [];
  const received: { idempotencyKey: string | null; title: string }[] = [];
  let notRpcRequests = 0;

  const impl = implement(rpcContract)
    .$context<IdempotentContext>()
    .use(({ context, path, next }, input) => {
      if (path.join('.') === 'posts.create') {
        const parsed = createPostInput.safeParse(input);
        if (parsed.success) received.push({ idempotencyKey: context.headers.get('Idempotency-Key'), title: parsed.data.title });
      }
      return next();
    })
    .use(({ context, path, next }) => {
      if (path.join('.') === 'posts.create' && !context.session) throw new ORPCError('UNAUTHORIZED');
      return next();
    })
    .use(idempotency(new SqliteIdempotencyRepository(db, table)));

  const router = impl.router({
    posts: {
      create: impl.posts.create.handler(({ input, context }) => {
        if (input.title === 'refuse') throw new ORPCError('BAD_REQUEST', { message: 'The server refuses this post' });
        if (input.title === 'refuse-once' && received.filter(request => request.title === 'refuse-once').length === 1) {
          throw new ORPCError('BAD_REQUEST', { message: 'The server refuses this post the first time' });
        }
        if (input.title === 'unauthorized') throw new ORPCError('UNAUTHORIZED');
        if (input.title === 'crash') throw new ORPCError('INTERNAL_SERVER_ERROR');
        const flaky = FLAKY_TITLE.exec(input.title);
        const key = context.headers.get('Idempotency-Key');
        if (flaky?.[1] !== undefined && received.filter(request => request.idempotencyKey === key).length <= Number(flaky[1])) {
          throw new ORPCError('INTERNAL_SERVER_ERROR');
        }
        const post = { id: `post_${String(posts.length + 1)}`, title: input.title, authorId: context.session?.user.id ?? 'nobody' };
        posts.push(post);
        return { id: post.id };
      }),
      list: impl.posts.list.handler(() => ({ posts: [...posts], received: [...received], notRpcRequests })),
    },
    testServer: {
      reset: impl.testServer.reset.handler(async () => {
        posts.length = 0;
        received.length = 0;
        notRpcRequests = 0;
        await db.run(sql`delete from offline_idempotency_keys`);
        return null;
      }),
    },
  });

  const handler = new RPCHandler(router, { plugins: [new CORSPlugin()] });
  const server = createServer((request, response) => {
    const headers = toHeaders(request.headers);
    const userId = headers.get(USER_HEADER);
    void handler
      .handle(request, response, { prefix: '/rpc', context: { headers, session: userId ? { user: { id: userId } } : null } })
      .then(({ matched }) => {
        if (!matched) {
          // The browser's CORS preflight (OPTIONS) asks permission first; only the real request is a send the queue made.
          if (request.method !== 'OPTIONS') notRpcRequests += 1;
          response.setHeader('Access-Control-Allow-Origin', '*');
          response.setHeader('Access-Control-Allow-Methods', '*');
          response.setHeader('Access-Control-Allow-Headers', '*');
          response.setHeader('Content-Type', 'application/json');
          response.end('This is not an RPC endpoint');
        }
      });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    /** The RPC endpoint. */
    url: `http://127.0.0.1:${String(portOf(server))}/rpc`,
    /** The same server where it answers 200 with a broken JSON body instead of an RPC response. */
    notRpcUrl: `http://127.0.0.1:${String(portOf(server))}`,
    close: async () => {
      await new Promise<void>(resolve => server.close(() => resolve()));
      closeDb();
    },
  };
}

/** A URL on this machine where nothing listens: a request to it fails the way a lost network does. */
export async function unusedUrl(): Promise<string> {
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = portOf(probe);
  await new Promise<void>(resolve => probe.close(() => resolve()));
  return `http://127.0.0.1:${String(port)}`;
}
