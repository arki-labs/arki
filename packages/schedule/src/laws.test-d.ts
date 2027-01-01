/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the shape: a unique name without surrounding spaces is checked when defined (`ARKI_SCHEDULE_E002`);
 * - law 2, a throw is `handler-failed`: TypeScript does not type what a handler throws;
 * - law 3, beyond the missing option: whether the runtime calls a handler again is a runtime behaviour;
 * - law 4, skipped and caught-up ticks: a runtime behaviour;
 * - law 5, at-least-once delivery and idempotency keys: TypeScript cannot force a key to be passed;
 * - law 6, beyond a literal name: a plain `string` name or a `boolean` durable flag is checked when defined (`ARKI_SCHEDULE_E001`);
 * - law 7, a `lock` with several replicas: a deployment fact, not in the types;
 * - law 8, no queue or lock runtime imported: an import graph;
 * - law 9, no timers or logger in the main entry: an import graph;
 * - law 10, telemetry never changes a result: a runtime behaviour;
 * - law 11, JSDoc on every error code: held by `arki-library-check`.
 */
import { describe, expectTypeOf, it } from 'vitest';

import { defineFailure } from '@arki/failure';

import type { ScheduleRunResult } from './runtime.js';
import { defineSchedule } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const NotReady = defineFailure('test.laws.not_ready', { status: 409 });
type Refusal = ReturnType<typeof NotReady>;
declare const result: ScheduleRunResult<'ok' | Refusal>;
const handler = () => Promise.resolve('ok' as const);
declare const plainName: string;

describe('the laws the compiler holds', () => {
  it('law 1: a schedule has a name, exactly one of `cron` or `every`, and a handler', () => {
    defineSchedule({ name: 'law1.cron', cron: '0 3 * * *', handler });
    defineSchedule({ name: 'law1.every', every: '5m', handler });
    // @ts-expect-error -- a schedule takes one timing, not both
    defineSchedule({ name: 'law1.both', cron: '0 3 * * *', every: '5m', handler });
    // @ts-expect-error -- a schedule needs a timing
    defineSchedule({ name: 'law1.none', handler });
    // @ts-expect-error -- a schedule needs a handler
    defineSchedule({ name: 'law1.nohandler', every: '5m' });
    // @ts-expect-error -- `every` takes an interval in s, m or h
    defineSchedule({ name: 'law1.unit', every: '5d', handler });
    // @ts-expect-error -- a schedule needs a name
    defineSchedule({ every: '5m', handler });
  });

  it('law 2: a refusal is `refused` with the declared failure, never the value of `ran`', () => {
    if (result.status === 'ran') {
      expectTypeOf(result.value).toEqualTypeOf<'ok'>();
      // @ts-expect-error -- a `ran` value never holds the refusal
      expectTypeOf(result.value).toEqualTypeOf<'ok' | Refusal>();
    }
    if (result.status === 'refused') {
      expectTypeOf(NotReady.is(result.failure)).toEqualTypeOf<boolean>();
      expectTypeOf(result.failure).toEqualTypeOf<Refusal>();
      // @ts-expect-error -- a `refused` result holds the failure, not the handler value
      expectTypeOf(result.failure).toEqualTypeOf<'ok'>();
    }
  });

  it('law 3: a schedule takes no retry option, so the runtime has none to apply', () => {
    defineSchedule({ name: 'law3.plain', every: '5m', overlap: 'skip', handler });
    // @ts-expect-error -- retry is the caller's or the durable backend's job, not an option here
    defineSchedule({ name: 'law3.retry', every: '5m', retry: 3, handler });
  });

  it('law 6: a durable name whose type shows a `:` does not compile', () => {
    defineSchedule({ name: 'law6.nightly', cron: '0 3 * * *', durable: true, handler });
    // An in-process name may hold ':'; only a queue name cannot.
    defineSchedule({ name: 'law6:in-process', cron: '0 3 * * *', handler });
    // A plain string compiles; the runtime check (`ARKI_SCHEDULE_E001`) holds it.
    defineSchedule({ name: plainName, cron: '0 3 * * *', durable: true, handler });
    // A generic wrapper that passes a name through still compiles and keeps the literal.
    const durableNamed = <C extends string>(name: C) => defineSchedule({ name, every: '5m', durable: true, handler });
    expectTypeOf(durableNamed('law6.wrapped').name).toEqualTypeOf<'law6.wrapped'>();
    // A generic prefix compiles too.
    const durablePrefixed = <Name extends string>(name: Name) => defineSchedule({ name: `law6.${name}`, every: '5m', durable: true, handler });
    void durablePrefixed;
    // @ts-expect-error -- a durable name is a BullMQ queue name, which cannot hold ':'
    defineSchedule({ name: 'law6:nightly', cron: '0 3 * * *', durable: true, handler });
    // A template with a non-literal part types as `string`, so the runtime check (ARKI_SCHEDULE_E001) refuses `law6:${plainName}`.
  });
});
