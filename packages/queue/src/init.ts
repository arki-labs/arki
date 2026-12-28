/**
 * Queue initialization - inspired by tRPC's initTRPC pattern
 *
 * @example
 * ```typescript
 * // 1. Create context
 * const createContext = () => ({
 *   db: database,
 *   repo: repositories,
 *   kv: kvStore,
 * });
 *
 * // 2. Initialize queue: the context type is createContext's return type
 * const q = initQueue
 *   .context(createContext)
 *   .create({
 *     transformer: superjson,
 *   });
 *
 * // 3. Create job builders with middleware
 * const baseJob = q.job.use(errorHandling).use(logging);
 * const authJob = baseJob.use(authMiddleware);
 * ```
 */

import superjson from 'superjson';

import type { Failure } from '@arki/failure';

import type { QueueInstanceOptions } from './create-queue.ts';
import type { FlowBuilderFactory, QueueBuilder, ScheduleBuilderFactory } from './types/builder.ts';
import type { JobContext } from './types/index.ts';
import type { JobMiddleware, MiddlewareFunction } from './types/middleware.ts';
import type { DataTransformer, QueueConfig, QueueMeta } from './types/queue.ts';
import { createQueueInstance } from './create-queue.ts';
import { CronPatterns } from './cron-patterns.ts';
import { debugBuilder, observeQueue } from './debug.ts';
import { createFlowBuilder } from './flow-builder.ts';
import { createJobBuilder } from './job-builder.ts';
import { createScheduleBuilder } from './schedule-builder.ts';

/** The context of a queue built with `initQueue.create()`: no keys. */
const emptyContext = (): Record<string, never> => ({});

/**
 * Initialize queue system
 * This is the entry point, similar to tRPC's initTRPC
 */
export const initQueue = {
  /**
   * The context every job handler gets. Its type is what `createContext` returns (awaited):
   * pass the factory the worker builds the context with, or one that names it,
   * `(context: { db: Db }) => context`. Read for its type only: it is never called here.
   */
  context<CreateContext extends (...args: never) => unknown>(createContext: CreateContext) {
    type TContext = Awaited<ReturnType<CreateContext>>;
    observeQueue(() => debugBuilder.debug('Queue context from {factory}', { factory: createContext.name }));
    return {
      /**
       * Configure metadata type for the queue
       */
      meta<TMeta extends QueueMeta>() {
        return {
          /**
           * Create the queue builder with configuration
           */
          create(config?: Partial<QueueConfig>): QueueBuilder<TContext, TMeta> {
            const fullConfig: QueueConfig = {
              transformer: config?.transformer ?? (superjson as DataTransformer),
              errorFormatter: config?.errorFormatter ?? (error => error),
              // Read on use, not here: `create()` runs when the queue module is
              // imported, and importing a declaration must not read the environment.
              get isDev() {
                return config?.isDev ?? process.env['NODE_ENV'] === 'development';
              },
            };

            return createQueueBuilder<TContext, TMeta>(fullConfig);
          },
        };
      },

      /**
       * Create the queue builder without metadata
       */
      create(config?: Partial<QueueConfig>): QueueBuilder<TContext, QueueMeta> {
        return this.meta<QueueMeta>().create(config);
      },
    };
  },

  /**
   * Create the queue builder without context or metadata
   */
  create(config?: Partial<QueueConfig>): QueueBuilder<Record<string, never>, QueueMeta> {
    return this.context(emptyContext).create(config);
  },
};

/**
 * Create the queue builder implementation
 * @internal
 */
function createQueueBuilder<TContext, TMeta extends QueueMeta>(config: QueueConfig): QueueBuilder<TContext, TMeta> {
  observeQueue(() => debugBuilder.debug('Creating queue builder'));

  // Create base job builder with empty middleware
  // Output context is JobContext<TContext> because runtime wraps user context with framework utilities
  const baseJobBuilder = createJobBuilder<TContext, JobContext<TContext>, TMeta>({
    config,
    middlewares: [],
  });

  // Middleware factory
  // By default, middleware maintains JobContext<TContext> as both input and output
  function middlewareFactory<TContextIn = JobContext<TContext>, TContextOut = TContextIn>(
    fn: MiddlewareFunction<TContextIn, TContextOut, TMeta>,
  ): JobMiddleware<TContextIn, TContextOut, TMeta>;
  function middlewareFactory<
    TContextIn = JobContext<TContext>,
    TContextOut = TContextIn,
    TFailure extends Failure = never,
  >(
    fn: MiddlewareFunction<TContextIn, TContextOut, TMeta, TFailure>,
  ): JobMiddleware<TContextIn, TContextOut, TMeta, TFailure>;
  function middlewareFactory<
    TContextIn = JobContext<TContext>,
    TContextOut = TContextIn,
    TFailure extends Failure = never,
  >(
    fn: MiddlewareFunction<TContextIn, TContextOut, TMeta, TFailure>,
  ): JobMiddleware<TContextIn, TContextOut, TMeta, TFailure> {
    observeQueue(() => debugBuilder.debug('Creating middleware'));
    return { _type: 'middleware', _fn: fn };
  }

  // Registry factory (simple pass-through for now)
  const registryFactory = <TRegistry extends Record<string, unknown>>(jobs: TRegistry): TRegistry => {
    observeQueue(() =>
      debugBuilder.debug('Creating registry with {value1} jobs', { value1: Object.keys(jobs).length }),
    );

    return jobs;
  };

  // Schedule builder factory
  const scheduleBuilderFactory: ScheduleBuilderFactory<TContext, TMeta> = {
    // Core Schedule Types
    cron: (pattern, options) =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>('cron', pattern, options, config, []),
    interval: milliseconds =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>('interval', milliseconds, undefined, config, []),
    timeout: milliseconds =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>('timeout', milliseconds, undefined, config, []),

    // Time-Based Helpers
    everySeconds: n =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.everySeconds(n),
        undefined,
        config,
        [],
      ),
    everyMinutes: n =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.everyMinutes(n),
        undefined,
        config,
        [],
      ),
    everyHours: n =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.everyHours(n),
        undefined,
        config,
        [],
      ),

    // Daily Schedules
    daily: (time, options) =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.daily(time),
        options,
        config,
        [],
      ),
    weekdays: (time, options) =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.weekdays(time),
        options,
        config,
        [],
      ),
    weekends: (time, options) =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.weekends(time),
        options,
        config,
        [],
      ),

    // Weekly/Monthly Schedules
    weekly: (day, time, options) =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.weekly(day, time),
        options,
        config,
        [],
      ),
    monthly: (day, time, options) =>
      createScheduleBuilder<TContext, JobContext<TContext>, TMeta>(
        'cron',
        CronPatterns.monthly(day, time),
        options,
        config,
        [],
      ),
  };

  // Flow builder factory
  const flowBuilderFactory: FlowBuilderFactory<TContext, TMeta> = {
    name: (name: string) => createFlowBuilder<TContext, TMeta>(name, config),
  };

  return {
    _config: config,
    job: baseJobBuilder,
    middleware: middlewareFactory,
    registry: registryFactory,
    schedule: scheduleBuilderFactory,
    flow: flowBuilderFactory,
    createQueue: (options: QueueInstanceOptions<TContext>) => {
      return createQueueInstance<TContext>(options);
    },
  };
}
