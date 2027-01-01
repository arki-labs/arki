/**
 * The `next()` protocol of job middleware, run through the public `executeMiddlewareChain`.
 * Each broken form throws a `QueueMiddlewareError` with its own code, so an agent can fix it by code.
 */
import { describe, expect, it } from 'vitest';

import type { Failure } from '@arki/failure';
import { defineFailure } from '@arki/failure';

import type { MiddlewareFunction } from './types/middleware.ts';
import type { QueueMeta } from './types/queue.ts';
import { executeMiddlewareChain, QUEUE_MIDDLEWARE_ERROR_CODES, QueueMiddlewareError } from './index.ts';

const job = {
  id: 'job-1',
  name: 'middleware.protocol',
  data: {},
  attemptsMade: 0,
  updateProgress: () => Promise.resolve(),
  log: () => Promise.resolve(),
};
const Refused = defineFailure('test.refused', { message: 'refused' });

const middleware = (fn: MiddlewareFunction<unknown, unknown, QueueMeta, Failure>) => ({
  _type: 'middleware' as const,
  _fn: fn,
});

async function run(one: ReturnType<typeof middleware>): Promise<unknown> {
  return executeMiddlewareChain([one], {}, {}, job, {}, () => Promise.resolve({ done: true }));
}

describe('middleware next() protocol', () => {
  it('runs the handler once through a middleware that calls next() once', async () => {
    await expect(run(middleware(({ next }) => next()))).resolves.toEqual({ done: true });
  });

  it('returns a defined failure without calling next()', async () => {
    expect(Refused.is(await run(middleware(() => Promise.resolve(Refused()))))).toBe(true);
  });

  it('refuses a second next() call with ARKI_QUEUE_E026', async () => {
    const twice = middleware(async ({ next }) => {
      await next();
      return next();
    });
    const error = await run(twice).catch((error_: unknown) => error_);
    expect(error).toBeInstanceOf(QueueMiddlewareError);
    expect(error).toMatchObject({ code: QUEUE_MIDDLEWARE_ERROR_CODES.nextCalledTwice });
  });

  it('refuses a result that is neither next() nor a failure with ARKI_QUEUE_E027', async () => {
    const malformed = middleware(({ ctx }) => Promise.resolve({ ctx }));
    Object.defineProperty(malformed, '_fn', { value: () => Promise.resolve(42) });
    await expect(run(malformed)).rejects.toMatchObject({ code: QUEUE_MIDDLEWARE_ERROR_CODES.invalidMiddlewareResult });
  });

  it('refuses a replaced next().output with ARKI_QUEUE_E028', async () => {
    const replacing = middleware(async ({ next }) => {
      const result = await next();
      return { ...result, output: { done: false } };
    });
    await expect(run(replacing)).rejects.toMatchObject({ code: QUEUE_MIDDLEWARE_ERROR_CODES.replacedNextOutput });
  });
});
