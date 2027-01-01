/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, the same call moments as lodash: a timing behaviour, held by the replay test;
 * - law 2, time comes from a `Clock`: a direct `setTimeout` still compiles, held by review and tests;
 * - law 3, no task outlives its call: a runtime behaviour;
 * - law 4, beyond the `signal` argument: that the library never kills a task is a runtime behaviour;
 * - law 5, beyond a failure reaching `close`: close order and "every finalizer runs" are runtime behaviours;
 * - law 7, settling cleans up: a leaked timer or listener is not in the types;
 * - law 8, beyond `Promise.withResolvers`: `AbortSignal.any` is in the DOM lib and `async function*` compiles,
 *   held by the Hermes runtime check;
 * - law 9, coded definitions and private causes: held by `arki-library-check` and the runtime;
 * - law 10, no semaphore, mutex or deferred: a scope rule for review;
 * - law 11, no hand-written benchmark numbers: held by `bun run bench --write-readme`.
 */
import { describe, it } from 'vitest';

import type { SuccessOf } from '@arki/failure';
import { defineFailure, isFailure } from '@arki/failure';

import { all, dynamicScope, mapConcurrent, resource, scoped } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const Refused = defineFailure('laws.refused');
const Foreign = defineFailure('laws.foreign');
declare const maybe: boolean;
const openDb = () => (maybe ? Refused() : { query: () => 42 });
const closeDb = (db: SuccessOf<typeof openDb>) => void db.query();

describe('the laws the compiler holds', () => {
  it('law 4: every task gets a `signal`', async () => {
    const flags = await all([signal => Promise.resolve(signal.aborted)]);
    const items = await mapConcurrent([1, 2], (item, signal) => Promise.resolve(signal.aborted ? 0 : item));
    // @ts-expect-error -- a task's first argument is the `AbortSignal` the library owns, not a value of its own
    const labels = await all([(label: string) => Promise.resolve(label)]);
    return [flags, items, labels];
  });

  it('law 5: a returned failure is never a resource, so it never reaches `close`', () => {
    resource(openDb, db => db.query());
    // @ts-expect-error -- `close` gets only the acquired value: a refusal of `open` has no `code` here
    resource(openDb, db => db.code);
  });

  it('law 6: typed outcomes are inferred, success stays unwrapped, dynamic registrations fit the definitions', async () => {
    const outcome = await scoped({ db: resource(openDb, closeDb) }, ({ db }) => db.query());
    if (isFailure(outcome)) return;
    const rows: number = outcome;
    // @ts-expect-error -- the outcome carries the inferred `Refused` of `open`, so it is not only a number
    const unchecked: number = await scoped({ db: resource(openDb, closeDb) }, ({ db }) => db.query());
    // @ts-expect-error -- a success is the value itself: there is no `.value` to unwrap
    const wrapped: number = outcome.value;
    void [rows, unchecked, wrapped];
    const dynamic = await dynamicScope([Refused]).run(scope => {
      const listed = scope.defer(() => (maybe ? Refused() : undefined));
      // @ts-expect-error -- `Foreign` is not in the scope's definition tuple, so it cannot widen the outcome
      const unlisted = scope.defer(() => (maybe ? Foreign() : undefined));
      return [listed, unlisted];
    });
    return dynamic;
  });

  it('law 8: no `Promise.withResolvers`, which Hermes lacks', () => {
    let resolve: ((value: number) => void) | undefined;
    const pending = new Promise<number>(settle => {
      resolve = settle;
    });
    // @ts-expect-error -- the ES2023 lib of this package has no `Promise.withResolvers`
    const resolvers = Promise.withResolvers<number>();
    void [pending, resolve, resolvers];
  });
});
