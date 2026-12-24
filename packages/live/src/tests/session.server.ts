/**
 * The server half of the session browser test (`session.pg.test.ts`). It runs once, in the Vitest process, as the
 * Chromium project's `globalSetup`: one real Postgres container per image, and one HTTP server (the "lab").
 *
 * Why a server: the test runs in real Chromium, because `@arki/offline` keeps its write queue in the browser's
 * IndexedDB. A browser cannot open a Postgres connection, so everything that needs one lives here and the test
 * reaches it over HTTP, as a real app's page would:
 *
 * - `/apps/<app>/api/live`: the app's live stream (`liveEndpoint` on a hub over `pgSource`);
 * - `/apps/<app>/rpc/*`: the app's procedures (oRPC), which read the session from the `authorization` header;
 * - `/lab/*`: what the test itself does to the world (start an app, sign in, commit rows, hold a read), as oRPC
 *   procedures. Their types reach the test through `SessionLab`.
 *
 * The page and the lab are on different origins, so every answer allows any origin (no cookies are involved).
 */
import { setTimeout as sleep } from 'node:timers/promises';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { implement, ORPCError, os } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { listen } from '@arki/http';

import type { LiveGrant } from '../http.js';
import { liveEndpoint } from '../http.js';
import { createLiveHub } from '../index.js';
import { liveManifest } from '../orpc/index.js';
import { liveMigration, pgSource } from '../pg/index.js';
import { contract, IMAGES, POSTS, SECRETS } from './session.contract.js';

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- module augmentation can only merge into an interface
  export interface ProvidedContext {
    /** The session lab: each test's app under `/apps/<app>`, the test's own procedures under `/lab`. */
    sessionLabUrl: string;
  }
}

const manifest = liveManifest(contract);
const USERS = ['alice', 'bob'] as const;
/** Alice may read secrets; Bob may not. */
const GRANTS: Record<(typeof USERS)[number], LiveGrant> = {
  alice: { tables: [POSTS, SECRETS] },
  bob: { tables: [POSTS] },
};

type Deferred = { readonly promise: Promise<void>; resolve(): void };
const noop = (): void => undefined;
function deferred(): Deferred {
  let resolve = noop;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

const bearer = (request: Request): string | undefined =>
  request.headers.get('authorization')?.replace(/^Bearer /, '');

/** One image: its container, and the pool the test's own reads and writes go through. */
async function startDatabase(image: (typeof IMAGES)[number]) {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(image).start();
  const writer = new pg.Pool({ connectionString: container.getConnectionUri(), max: 4 });
  await writer.query(`
    create table posts (id text primary key, title text not null, owner text not null);
    create table secrets (id text primary key);
    create table sessions (token text primary key, user_id text not null);
  `);
  await writer.query(liveMigration({ app: 'blog', tables: [POSTS, SECRETS] }).up);
  return {
    container,
    writer,
    async stop(): Promise<void> {
      await writer.end();
      await container.stop();
    },
  };
}
type Database = Awaited<ReturnType<typeof startDatabase>>;

/** The app of one test: the hub on its own listen pool, the endpoint, the procedures. Its rows start with `run`. */
async function startBlog(database: Database, options: { readonly maxAgeMs?: number | undefined }) {
  const { container, writer } = database;
  const run = Math.random().toString(36).slice(2, 8);
  const listenPool = new pg.Pool({ connectionString: container.getConnectionUri(), max: 1 });
  listenPool.on('error', noop);
  const hub = createLiveHub({
    source: pgSource({ pool: listenPool, app: 'blog', retryMs: 20 }),
    limits: { batchMs: 5 },
  });
  orThrow(await hub.start());
  for (let waited = 0; hub.status() !== 'ready'; waited += 20) {
    if (waited > 10_000) throw new Error(`the hub is ${hub.status()} after 10 s, not ready`);
    await sleep(20);
  }

  const userOf = async (token: string | undefined): Promise<string | undefined> => {
    if (token === undefined) return undefined;
    const result = await writer.query<{ user_id: string }>('select user_id from sessions where token = $1', [token]);
    return result.rows[0]?.user_id;
  };
  /** `posts.list` answers after `gate` resolves, with the rows it read when it started. */
  let postReads = 0;
  let gate = Promise.resolve();
  let held: Deferred | undefined;

  const impl = implement(contract).$context<{ token: string | undefined }>();
  const router = impl.router({
    posts: {
      list: impl.posts.list.handler(async ({ context }) => {
        postReads += 1;
        const user = await userOf(context.token);
        if (user === undefined) throw new ORPCError('UNAUTHORIZED');
        const result = await writer.query<{ title: string }>(
          'select title from posts where owner = $1 and id like $2 order by id',
          [user, `${run}%`],
        );
        await gate;
        return result.rows.map(row => row.title);
      }),
      create: impl.posts.create.handler(async ({ context, input }) => {
        const user = await userOf(context.token);
        if (user === undefined) throw new ORPCError('UNAUTHORIZED');
        await writer.query('insert into posts values ($1, $2, $3)', [input.id, input.title, user]);
      }),
    },
    secrets: {
      list: impl.secrets.list.handler(async ({ context }) => {
        if ((await userOf(context.token)) !== 'alice') throw new ORPCError('FORBIDDEN');
        const result = await writer.query<{ id: string }>('select id from secrets order by id');
        return result.rows.map(row => row.id);
      }),
    },
  });
  const rpc = new RPCHandler(router);
  const endpoint = liveEndpoint({
    hub,
    manifest,
    authorize: async request => {
      const user = await userOf(bearer(request));
      return user === 'alice' || user === 'bob' ? GRANTS[user] : null;
    },
    ...(options.maxAgeMs === undefined ? {} : { maxAgeMs: options.maxAgeMs }),
  });

  return {
    run,
    /** `path` is what follows `/apps/<run>`. */
    async fetch(request: Request, path: string): Promise<Response> {
      if (path === '/api/live') {
        const url = new URL(request.url);
        return endpoint.fetch(
          new Request(new URL(`/api/live${url.search}`, url), { headers: request.headers, signal: request.signal }),
        );
      }
      const { matched, response } = await rpc.handle(request, {
        prefix: `/apps/${run}/rpc`,
        context: { token: bearer(request) },
      });
      return matched ? response : new Response('no such procedure', { status: 404 });
    },
    async signIn(user: (typeof USERS)[number]): Promise<string> {
      const token = `${user}_${run}_${Math.random().toString(36).slice(2, 8)}`;
      await writer.query('insert into sessions values ($1, $2)', [token, user]);
      return token;
    },
    async endSession(token: string): Promise<void> {
      await writer.query('delete from sessions where token = $1', [token]);
    },
    async insertPost(id: string, owner: (typeof USERS)[number]): Promise<void> {
      await writer.query('insert into posts values ($1, $2, $3)', [`${run}${id}`, `${owner}: ${id}`, owner]);
    },
    async insertSecret(id: string): Promise<void> {
      await writer.query('insert into secrets values ($1)', [`${id}_${run}`]);
    },
    async postExists(id: string): Promise<boolean> {
      const result = await writer.query('select 1 from posts where id = $1', [id]);
      return result.rowCount === 1;
    },
    /** Holds every `posts.list` that starts from now on, after its SELECT, until `release`. */
    holdReads(): void {
      held = deferred();
      gate = held.promise;
    },
    /** Reads that start from now on answer at once; the held ones still wait for `release`. */
    openReads(): void {
      gate = Promise.resolve();
    },
    release(): void {
      held?.resolve();
    },
    postReads: (): number => postReads,
    connections: (): number => hub.connections(),
    async stop(): Promise<void> {
      held?.resolve();
      endpoint.close();
      await hub.stop();
      await listenPool.end();
    },
  };
}
type Blog = Awaited<ReturnType<typeof startBlog>>;

/** What the test does to the world, as procedures; each names its app by the `app` that `start` returned. */
function createLab(databases: ReadonlyMap<(typeof IMAGES)[number], Database>, blogs: Map<string, Blog>) {
  const blogOf = (app: string): Blog => {
    const blog = blogs.get(app);
    if (blog === undefined) throw new ORPCError('NOT_FOUND', { message: `no app ${app} in the lab` });
    return blog;
  };
  const onApp = os.input(z.object({ app: z.string() }));
  return {
    start: os
      .input(z.object({ image: z.enum(IMAGES), maxAgeMs: z.number().optional() }))
      .handler(async ({ input }) => {
        const database = databases.get(input.image);
        if (database === undefined) throw new ORPCError('NOT_FOUND', { message: `no ${input.image} in the lab` });
        const blog = await startBlog(database, { maxAgeMs: input.maxAgeMs });
        blogs.set(blog.run, blog);
        return { app: blog.run };
      }),
    signIn: os
      .input(z.object({ app: z.string(), user: z.enum(USERS) }))
      .handler(async ({ input }) => ({ token: await blogOf(input.app).signIn(input.user) })),
    endSession: os
      .input(z.object({ app: z.string(), token: z.string() }))
      .handler(({ input }) => blogOf(input.app).endSession(input.token)),
    insertPost: os
      .input(z.object({ app: z.string(), id: z.string(), owner: z.enum(USERS) }))
      .handler(({ input }) => blogOf(input.app).insertPost(input.id, input.owner)),
    insertSecret: os
      .input(z.object({ app: z.string(), id: z.string() }))
      .handler(({ input }) => blogOf(input.app).insertSecret(input.id)),
    postExists: os
      .input(z.object({ app: z.string(), id: z.string() }))
      .handler(({ input }) => blogOf(input.app).postExists(input.id)),
    holdReads: onApp.handler(({ input }) => {
      blogOf(input.app).holdReads();
    }),
    openReads: onApp.handler(({ input }) => {
      blogOf(input.app).openReads();
    }),
    release: onApp.handler(({ input }) => {
      blogOf(input.app).release();
    }),
    postReads: onApp.handler(({ input }) => blogOf(input.app).postReads()),
    connections: onApp.handler(({ input }) => blogOf(input.app).connections()),
    stop: onApp.handler(async ({ input }) => {
      const blog = blogs.get(input.app);
      blogs.delete(input.app);
      await blog?.stop();
    }),
  };
}
/** The lab's procedures, for the test's typed client. */
export type SessionLab = ReturnType<typeof createLab>;

/** Any origin may call: the test page is served by Vitest, on another port. */
function withCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.set('access-control-allow-origin', '*');
  // `*` does not cover `authorization`, so the preflight's own list is echoed back.
  headers.set('access-control-allow-headers', request.headers.get('access-control-request-headers') ?? '*');
  headers.set('access-control-allow-methods', 'GET, POST, OPTIONS');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const APP_PATH = /^\/apps\/([\da-z]+)(\/.*)$/;

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const started = await Promise.allSettled(IMAGES.map(async image => ({ image, database: await startDatabase(image) })));
  const databases = new Map<(typeof IMAGES)[number], Database>();
  for (const result of started) if (result.status === 'fulfilled') databases.set(result.value.image, result.value.database);
  const failed = started.find(result => result.status === 'rejected');
  if (failed !== undefined) {
    await Promise.all([...databases.values()].map(database => database.stop()));
    throw failed.reason;
  }

  const blogs = new Map<string, Blog>();
  const lab = new RPCHandler(createLab(databases, blogs));
  async function answer(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
    const path = new URL(request.url).pathname;
    if (path.startsWith('/lab/')) {
      const { matched, response } = await lab.handle(request, { prefix: '/lab' });
      return matched ? response : new Response('no such lab procedure', { status: 404 });
    }
    const [, app, rest] = APP_PATH.exec(path) ?? [];
    const blog = app === undefined ? undefined : blogs.get(app);
    if (blog === undefined || rest === undefined) return new Response('no such app', { status: 404 });
    return blog.fetch(request, rest);
  }
  const server = await listen(async request => withCors(await answer(request), request), {
    port: 0,
    hostname: '127.0.0.1',
  });
  project.provide('sessionLabUrl', `http://127.0.0.1:${String(server.port)}`);

  return async () => {
    for (const blog of blogs.values()) await blog.stop();
    blogs.clear();
    server.forceClose();
    await Promise.all([...databases.values()].map(database => database.stop()));
  };
}
