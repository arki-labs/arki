/**
 * `initQueue.context(createContext)` reads the job context type from a function the app
 * already has, so no caller writes a type argument. It must give exactly the builder the old
 * `initQueue.context<TContext>()` gave, for a sync factory, an async one and one that names
 * the context.
 */
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import type { QueueBuilder } from './types/builder.ts';
import type { QueueMeta } from './types/queue.ts';
import { initQueue } from './init.ts';

type Db = { readonly query: (sql: string) => Promise<unknown> };
type AppContext = { readonly db: Db; readonly region: string };

describe('initQueue.context(createContext)', () => {
  it('reads the context from what a factory returns', () => {
    const createContext = ({ db }: { db: Db }) => ({ db, region: 'eu' as string });
    expectTypeOf(initQueue.context(createContext).create()).toEqualTypeOf<
      QueueBuilder<{ db: Db; region: string }, QueueMeta>
    >();
  });

  it('awaits an async factory', () => {
    const createContext = async (): Promise<AppContext> => ({ db: { query: async () => undefined }, region: 'eu' });
    expectTypeOf(initQueue.context(createContext).create()).toEqualTypeOf<QueueBuilder<AppContext, QueueMeta>>();
  });

  it('takes a factory that names the context', () => {
    expectTypeOf(initQueue.context((context: AppContext) => context).create()).toEqualTypeOf<
      QueueBuilder<AppContext, QueueMeta>
    >();
  });

  it('gives job handlers that context', () => {
    const q = initQueue.context((context: AppContext) => context).create();
    q.job
      .name('init-context.typed')
      .input(z.object({}))
      .handler((_data, ctx) => {
        expectTypeOf(ctx.db).toEqualTypeOf<Db>();
        expectTypeOf(ctx.region).toEqualTypeOf<string>();
        return Promise.resolve(undefined);
      });
  });

  it('create() alone has an empty context', () => {
    expectTypeOf(initQueue.create()).toEqualTypeOf<QueueBuilder<Record<string, never>, QueueMeta>>();
  });

  it('refuses a value that is not a function', () => {
    // @ts-expect-error -- the context comes from a factory, not from a plain object
    initQueue.context({ region: 'eu' });
  });
});
