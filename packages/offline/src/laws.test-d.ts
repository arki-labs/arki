/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, no root entry: the exports map, held by `arki-library-check`;
 * - law 2, beyond the marker: that a procedure really is safe to run twice is the author's promise;
 * - law 3, replay only under the same account: the queue checks `actorId()` at run time;
 * - law 4, nothing is thrown: TypeScript does not type what a function throws;
 * - law 5, corrupt bytes are kept and rejected: a runtime behaviour of the storage;
 * - law 6, reconciling before a repeat: TypeScript cannot force a step to happen;
 * - law 7, spans carry only codes: a runtime behaviour;
 * - law 8, web-only and browser-only entries: the runtime checks, not types;
 * - law 9, the dev panel costs nothing in production: a bundle fact;
 * - law 10, JSDoc on every error code: held by `arki-library-check` (`ERR_E001`);
 * - law 11, types written once: a type written twice still compiles, so review holds it;
 * - law 12, no deleted exports and minor changesets below 1.0: release rules.
 */
import { oc } from '@orpc/contract';
import { describe, it } from 'vitest';
import { z } from 'zod';

import { OPERATION, operations } from '@arki/contracts/orpc';
import { isFailure } from '@arki/failure';

import type { OfflineMutationQueue } from './mutations/index.js';
import { offlineSafe } from './orpc/index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const queue: OfflineMutationQueue;

const note = z.object({ text: z.string() });
const contract = {
  notes: {
    create: offlineSafe(oc.input(note).output(note)),
    delete: oc.input(note).output(note),
  },
};
const ops = operations(contract);
const notes = {
  create: { [OPERATION]: ops.notes.create },
  delete: { [OPERATION]: ops.notes.delete },
};

describe('the laws the compiler holds', () => {
  it('law 2: only a procedure marked `offlineSafe` on its contract can be queued', async () => {
    const created = await queue.enqueue(notes.create, { text: 'a' });
    // @ts-expect-error -- `notes.delete` is not marked `offlineSafe`, so it cannot be queued
    const deleted = await queue.enqueue(notes.delete, { text: 'a' });
    if (isFailure(created) || isFailure(deleted)) return;
  });

  it('law 4: an outcome is a receipt or a failure, and the receipt is not usable before the check', async () => {
    const queued = await queue.enqueue(notes.create, { text: 'a' });
    // @ts-expect-error -- `queued` may be a failure, which has no `idempotencyKey`
    void queued.idempotencyKey;
    if (isFailure(queued)) {
      queued.code satisfies string;
      return;
    }
    void queued.idempotencyKey;

    const drained = await queue.drain();
    // @ts-expect-error -- `drain` gives nothing or a failure, so there is no `code` before the check
    void drained.code;
    if (isFailure(drained)) drained.code satisfies string;
  });

  it('law 6: an unconfirmed write is its own failure, and its identity is read only after matching its code', async () => {
    const queued = await queue.enqueue(notes.create, { text: 'a' });
    if (!isFailure(queued)) return;
    // @ts-expect-error -- not every enqueue failure carries an identity
    void queued.data.idempotencyKey;
    if (queued.code === 'offline.queue_acceptance_unconfirmed') void queued.data.idempotencyKey;

    const drained = await queue.drain();
    if (!isFailure(drained)) return;
    if (drained.code === 'offline.queue_effect_unconfirmed') void drained.data.id;
    // @ts-expect-error -- a local write that was not confirmed carries no remote identity
    if (drained.code === 'offline.queue_persistence_unconfirmed') void drained.data.id;
  });
});
