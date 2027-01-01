/* eslint-disable failure/must-use -- type tests: these calls only check what compiles; they never run, so there is no result to handle */
/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, never a throw: TypeScript does not type what a function throws;
 * - law 2, defects become `UnexpectedDefect` and only misuse throws: a runtime behaviour;
 * - law 3, never renumber `LOCK_ERROR_CODES`: a new value for a key still compiles;
 * - law 4, pass the fence to the resource: TypeScript cannot force a value to be used;
 * - law 6, a store failure is never read as free or held: a runtime behaviour;
 * - law 7, pass `ctx.signal` to the work: TypeScript cannot force a value to be used;
 * - law 8, logging and counting a failed release, observers and dispose bridges: a runtime behaviour;
 * - law 9, no database code in the root entry: an import graph, not a type;
 * - law 10, raw keys out of logs: a runtime behaviour;
 * - law 11, a store timeout is a `store` failure: both are in the same result union, the runtime picks one;
 * - law 12, never cast: a cast compiles by design;
 * - law 13, spans and metrics carry no raw keys: a runtime behaviour;
 * - law 14, JSDoc on every code: held by `arki-library-check`.
 */
import { describe, it } from 'vitest';

import { defineFailure, isFailure } from '@arki/failure';

import type { fileStore } from './file/index.js';
import type { LockFence, LockKey, LockRunFailure, LockToken, ReleaseFailure } from './index.js';
import { createLocks, LockHeld } from './index.js';
import { memoryStore } from './memory.js';
import { lockFenceSchema, lockKeySchema, lockTokenSchema } from './zod.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const files: ReturnType<typeof fileStore>;
declare const rawToken: string;
declare const rawFence: bigint;
declare const rawKey: string;

const Declined = defineFailure('laws.declined', { message: 'declined' });
const locks = createLocks({ store: memoryStore(), namespace: 'laws' });

describe('the laws the compiler holds', () => {
  it('law 1: a busy lock is in the result, so the result is not the value until it is checked', async () => {
    const result = await locks.mutex('job').tryRun(() => 1);
    // @ts-expect-error -- the result may be `LockHeld`, not yet the callback's number
    const unchecked: number = result;
    if (LockHeld.is(result)) return;
    if (isFailure(result)) return;
    const checked: number = result;
    void [unchecked, checked];
  });

  it("law 2: a callback's own failure keeps its identity in the result", async () => {
    const result = await locks.mutex('job').tryRun(() => (Math.random() > 0.5 ? Declined() : 1));
    const kept: number | ReturnType<typeof Declined> | LockRunFailure = result;
    // @ts-expect-error -- `Declined` is still in the result; it is not folded into the lock failures
    const folded: number | LockRunFailure = result;
    void [kept, folded];
  });

  it('law 5: a method a store cannot back does not exist on its handle', () => {
    const onFiles = createLocks({ store: files, namespace: 'laws' });
    void onFiles.mutex('job').lead(() => undefined);
    // @ts-expect-error -- the file store declares `permits: false`, so there is no semaphore
    onFiles.semaphore('pool', { limit: 2 });
    void locks.semaphore('pool', { limit: 2 });
    // @ts-expect-error -- the memory store is a hold store, and leader election needs a lease store
    void locks.mutex('job').lead(() => undefined);
  });

  it('law 8: a manual release returns its failure', async () => {
    const guard = await locks.mutex('job').tryAcquire();
    if (isFailure(guard)) return;
    const released = await guard.release();
    const handled: void | ReleaseFailure = released;
    // @ts-expect-error -- the release may be a `LockReleaseFailed`, not only `void`
    const ignored: void = released;
    void [handled, ignored];
  });

  it('law 12: keys, owner tokens and fences are distinct nominal types, and a raw value is not one', () => {
    const token: LockToken = lockTokenSchema.parse(rawToken);
    // @ts-expect-error -- a raw string is not a `LockToken`; parse it through `@arki/lock/zod`
    const rawAsToken: LockToken = rawToken;
    const fence: LockFence = lockFenceSchema.parse(rawFence);
    // @ts-expect-error -- a raw bigint is not a `LockFence`
    const rawAsFence: LockFence = rawFence;
    const key: LockKey = lockKeySchema.parse(rawKey);
    // @ts-expect-error -- an owner token is never a resource key
    const tokenAsKey: LockKey = token;
    void [rawAsToken, fence, rawAsFence, key, tokenAsKey];
  });
});
