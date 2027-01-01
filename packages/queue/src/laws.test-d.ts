/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, a handler passes `ctx.job.id` as its idempotency key: TypeScript cannot force a value to be used;
 * - law 2, a refusal is returned, not thrown: TypeScript does not type what a function throws;
 * - law 3, beyond a written-in-place literal: a `JobsOptions` value that holds `attempts` still fits `bullmqOptions`;
 * - law 5, beyond a name whose type shows ':': a colon inside a plain `string` is caught at runtime (`ARKI_QUEUE_E020`),
 *   and versioning the name is a naming choice;
 * - law 7, plain JSON: the args are the job's input type, and the runtime refuses what is not JSON;
 * - law 9, `next()` once and no substituted `output`: a call count and a replaced field are not in the types;
 * - law 10, a flow is a tree: `dependsOn` is a list of strings, checked when the flow is built (`ARKI_QUEUE_E017`);
 * - law 11, no BullMQ, Redis or pg-boss in `@arki/queue/outbox`: an import graph, held by the runtime checks;
 * - law 12, telemetry never changes an outcome: a runtime behaviour;
 * - law 13, logging: held by lint, not by types.
 */
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { describe, it } from 'vitest';

import { z } from '@arki/contracts';
import { isFailure, orThrow } from '@arki/failure';
import { journalTables } from '@arki/journal/pg';

import type { QueueJobId } from './job-id.ts';
import { backoff, initQueue } from './index.ts';
import { outbox } from './outbox/index.ts';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const appDb: PgliteDatabase;
declare const queue: ReturnType<typeof q.createQueue>;

const q = initQueue.create();
const input = z.object({ userId: z.string() });
const welcome = q.job
  .name('mail.welcome.v1')
  .input(input)
  .handler(() => Promise.resolve({ sent: true }));
const schedule = outbox({ tables: journalTables() });
declare const userId: string;
const isInput = (value: unknown): value is { userId: string } => typeof value === 'object' && value !== null;

describe('the laws the compiler holds', () => {
  it('law 3: retry is a Backoff in `retry`, never `attempts` or `backoff` in `bullmqOptions`', async () => {
    q.job.name('law3.retry').options({ retry: backoff.exponential({ base: 1000 }).upTo(2) });
    // @ts-expect-error -- `retry` is a `Backoff` from `@arki/resilience`, not a count
    q.job.name('law3.count').options({ retry: 3 });
    q.job.name('law3.bullmq').options({ bullmqOptions: { removeOnComplete: true } });
    // @ts-expect-error -- `attempts` is not a `bullmqOptions` key: retry lives in `retry`
    q.job.name('law3.attempts').options({ bullmqOptions: { attempts: 3 } });
    // @ts-expect-error -- `backoff` is not a `bullmqOptions` key: retry lives in `retry`
    q.job.name('law3.backoff').options({ bullmqOptions: { backoff: { type: 'fixed', delay: 10 } } });
    orThrow(await welcome.trigger({ userId: 'u1' }, { bullmqOptions: { priority: 1 } }));
    // @ts-expect-error -- a trigger's `bullmqOptions` takes no `attempts` either
    orThrow(await welcome.trigger({ userId: 'u1' }, { bullmqOptions: { attempts: 3 } }));
  });

  it('law 4: trigger and enqueue return an id or a failure, so the id is not usable before the check', async () => {
    const triggered = await welcome.trigger({ userId: 'u1' });
    // @ts-expect-error -- the result may be a `JobTriggerFailure`, not yet an id
    const unchecked: QueueJobId = triggered;
    const enqueued = await queue.enqueue(welcome, { userId: 'u1' });
    // @ts-expect-error -- the result may be a `JobTriggerFailure`, not yet an id
    const uncheckedToo: QueueJobId = enqueued;
    if (isFailure(triggered) || isFailure(enqueued)) return;
    const ids: readonly QueueJobId[] = [triggered, enqueued];
    void [unchecked, uncheckedToo, ids];
  });

  it('law 5: a job or schedule name whose type shows a colon does not compile', () => {
    q.job.name('mail.welcome.v2');
    // @ts-expect-error -- a job name is its queue name, and a queue name cannot hold ':'
    q.job.name('mail:welcome');
    q.job.name(`mail.${userId}`);
    // A template with a non-literal part types as `string`, so `mail:${userId}` compiles; the runtime check throws ARKI_QUEUE_E020.
    q.schedule.cron('0 3 * * *').name('mail.nightly').job(welcome).data({ userId: 'u1' });
    // @ts-expect-error -- a schedule name becomes a queue name too
    q.schedule.cron('0 3 * * *').name('mail:nightly').job(welcome).data({ userId: 'u1' });
    // A plain `string` and a generic wrapper still compile; the runtime checks them.
    const named = <C extends string>(name: C) => q.job.name(name).input(input);
    const plain = (name: string) => q.job.name(name).input(input);
    // A template with a generic part and no colon compiles too (a wrapper that prefixes the name).
    const prefixed = <Name extends string>(name: Name) => q.job.name(`agents.${name}`).input(input);
    const prefixedSchedule = <Name extends string>(name: Name) => q.schedule.cron('0 3 * * *').name(`agents.${name}`);
    void [named, plain, prefixed, prefixedSchedule];
  });

  it('law 6: runAfter and runAt take the caller transaction, never the root database', async () => {
    await appDb.transaction(async tx => {
      orThrow(await schedule.runAfter(tx, welcome, { userId: 'u1' }));
      orThrow(await schedule.runAt(tx, welcome, { userId: 'u1' }, new Date()));
    });
    // @ts-expect-error -- a root database has no `rollback()`, so it gives no atomicity
    orThrow(await schedule.runAfter(appDb, welcome, { userId: 'u1' }));
    // @ts-expect-error -- a root database has no `rollback()`, so it gives no atomicity
    orThrow(await schedule.runAt(appDb, welcome, { userId: 'u1' }, new Date()));
  });

  it('law 7: outbox args are the input of the job', async () => {
    await appDb.transaction(async tx => {
      orThrow(await schedule.runAfter(tx, welcome, { userId: 'u1' }));
      // @ts-expect-error -- `user` is not a field of the job's input
      orThrow(await schedule.runAfter(tx, welcome, { user: 'u1' }));
    });
  });

  it('law 8: a job input is a Standard Schema, never a hand-written guard', () => {
    q.job.name('law8.schema').input(input);
    // @ts-expect-error -- a guard function is not a Standard Schema
    q.job.name('law8.guard').input(isInput);
  });
});
