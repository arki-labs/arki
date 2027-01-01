import { isFailure } from '@arki/failure';

/**
 * Middleware execution engine
 * Handles running a chain of middleware with context transformations
 */

import type { JobContext, JobLike } from './types/job.ts';
import type { JobMiddleware, MiddlewareResult } from './types/middleware.ts';
import type { QueueMeta } from './types/queue.ts';
import { debugMiddleware, observeQueue } from './debug.ts';
import { QUEUE_MIDDLEWARE_ERROR_CODES, QueueMiddlewareError } from './errors.ts';

/**
 * Run a job's middleware chain around its handler (onion order).
 * Similar to tRPC's middleware execution but adapted for jobs
 *
 * The handler is the innermost `next()`: each middleware's `next()` resolves
 * only after everything inside it, handler included, has finished, and
 * rejects with the handler's error. `next({ ctx })` replaces the context for
 * what follows. Both the BullMQ and the runtime-local queue run jobs here.
 *
 * @param middlewares - Array of middleware to execute
 * @param initialContext - The starting context (from createContext)
 * @param data - Job data
 * @param job - The job that runs (a BullMQ `Job`, or the same shape from another lane)
 * @param meta - Queue metadata
 * @param handler - The job handler, called with the context the last middleware passed on
 * @returns What the handler returned, or `undefined` when a middleware returned without calling `next()`
 */
export async function executeMiddlewareChain<TContext, TContextOut, TOutput, TMiddlewareOutput = never>(
  middlewares: readonly JobMiddleware<unknown, unknown, QueueMeta, TMiddlewareOutput>[],
  initialContext: TContext,
  data: unknown,
  job: JobLike,
  meta: QueueMeta,
  handler: (ctx: TContextOut) => Promise<TOutput>,
): Promise<TOutput | TMiddlewareOutput | undefined> {
  observeQueue(() =>
    debugMiddleware.debug('[Job {jobId}] Starting middleware chain with {middlewaresLength} middleware', {
      jobId: job.id,
      middlewaresLength: middlewares.length,
    }),
  );

  let output: TOutput | TMiddlewareOutput | undefined;

  // Create the next function that will be passed to middleware
  const createNext = (index: number, ctx: unknown) => {
    let called = false;
    return async (opts?: { ctx?: unknown }): Promise<MiddlewareResult<unknown>> => {
      if (called)
        throw new QueueMiddlewareError({
          code: QUEUE_MIDDLEWARE_ERROR_CODES.nextCalledTwice,
          message: 'Job middleware called next() more than once.',
          remediation: 'Call next() once and return its result, or return a failure without calling it.',
        });
      called = true;
      // If context was provided, use it
      const currentContext = opts?.ctx === undefined ? ctx : opts.ctx;

      // Past the last middleware: run the handler inside every middleware's next()
      if (index >= middlewares.length) {
        observeQueue(() =>
          debugMiddleware.debug('[Job {jobId}] Reached end of middleware chain, running handler', { jobId: job.id }),
        );
        output = await handler(currentContext as TContextOut);
        return { ctx: currentContext, output };
      }

      // Execute the next middleware in the chain
      const middleware = middlewares[index]!;

      observeQueue(() =>
        debugMiddleware.debug('[Job {jobId}] Executing middleware {value2}/{middlewaresLength}', {
          jobId: job.id,
          value2: index + 1,
          middlewaresLength: middlewares.length,
        }),
      );

      const result = await middleware._fn({
        ctx: currentContext,
        data,
        job,
        meta,
        next: createNext(index + 1, currentContext),
      });

      observeQueue(() =>
        debugMiddleware.debug('[Job {jobId}] Middleware {value2}/{middlewaresLength} completed', {
          jobId: job.id,
          value2: index + 1,
          middlewaresLength: middlewares.length,
        }),
      );

      if (!isMiddlewareResult(result)) {
        if (!isFailure<unknown>(result))
          throw new QueueMiddlewareError({
            code: QUEUE_MIDDLEWARE_ERROR_CODES.invalidMiddlewareResult,
            message: 'Job middleware returned an invalid protocol value.',
            remediation: 'Return the value of next() or a failure built with defineFailure.',
          });
        output = result;
        return { ctx: currentContext, output: result };
      }
      if ('output' in result && !Object.is(result.output, output))
        throw new QueueMiddlewareError({
          code: QUEUE_MIDDLEWARE_ERROR_CODES.replacedNextOutput,
          message: 'Job middleware replaced next().output; return a defined failure directly.',
          remediation: "Return next()'s result unchanged; to refuse, return a defined failure directly.",
        });
      return result;
    };
  };

  await createNext(0, initialContext)();
  observeQueue(() => debugMiddleware.debug('[Job {jobId}] Middleware chain completed successfully', { jobId: job.id }));
  return output;
}

/**
 * The base context a feature's job runs with: the worker's context plus `services`, the
 * services of the feature that registered the job (see `FeatureJobContext` in `@arki/queue/dot`).
 * A job registered outside a feature (`services` undefined) keeps the worker's context as is.
 */
export function withFeatureServices<TContext>(baseContext: TContext, services: object | undefined): TContext {
  return services === undefined ? baseContext : { ...baseContext, services };
}

/**
 * Create a job context with utility methods
 * Wraps the base context with updateProgress, log, and job instance
 *
 * @param baseContext - The context from middleware chain
 * @param job - The job that runs (a BullMQ `Job`, or the same shape from another lane)
 * @returns JobContext with utility methods
 */
export function createJobContext<TContext>(
  baseContext: TContext,
  job: JobLike,
  signal: AbortSignal = new AbortController().signal,
): JobContext<TContext> {
  observeQueue(() =>
    debugMiddleware.debug('[Job {jobId}] Creating job context with utility methods', { jobId: job.id }),
  );

  return {
    ...baseContext,
    updateProgress: async (progress: number) => {
      observeQueue(() =>
        debugMiddleware.debug('[Job {jobId}] Updating progress to {progress}%', { jobId: job.id, progress }),
      );
      await job.updateProgress(progress);
    },
    log: async (message: string) => {
      observeQueue(() => debugMiddleware.debug('[Job {jobId}] Logging message: {message}', { jobId: job.id, message }));
      await job.log(message);
    },
    job,
    signal,
  };
}

function isMiddlewareResult<Value>(value: Value | MiddlewareResult<unknown>): value is MiddlewareResult<unknown> {
  return typeof value === 'object' && value !== null && 'ctx' in value;
}
