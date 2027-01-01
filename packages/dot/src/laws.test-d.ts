/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Held elsewhere by type tests:
 * - every mount form keeps the provider order: `tests/from-features.test-d.ts`, `tests/boot-authoring.test-d.ts`;
 * - no factory or hook hides its failure behind `void`: `tests/boot-authoring.test-d.ts`.
 *
 * Not held by types:
 * - law 1, the "nothing auto-loaded from disk" part: loading is runtime code, not a type;
 * - law 2, the "no I/O" part: a synchronous `configure` can still read a file or open a socket;
 * - law 3, the "nothing sorts it" part: a sort in the kernel has no type, only review holds it;
 * - law 4, the "no cast" part: TypeScript cannot forbid `as`; only the `isFailure` check is held;
 * - law 5, the kernel imports no adapter: an import is not a type, `import-purity.test.ts` checks it;
 * - law 6, the stable `dot.*` codes inside `UnexpectedDefect.cause`, their JSDoc and their numbers,
 *   and owned resources settling before finalization: the cause is private, settling is timing,
 *   and `error-index.ts` checks `@fix` and `@verify`;
 * - law 7, a deterministic manifest: a clock or a random id has the same type as a fixed value,
 *   `tests/manifest.test.ts` compares two builds.
 */
import { describe, it } from 'vitest';

import { defineFailure, isFailure } from '@arki/failure';

import { defineApp, infra } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const Refused = defineFailure('test.laws.refused');
const opening = async (): Promise<void> => {
  await Promise.resolve();
};
const database = infra({ name: 'database', provides: { db: () => ({ count: 0 }) } });
const sessions = infra({
  name: 'sessions',
  needs: { db: database.provides.db },
  provides: { sessions: ({ db }) => ({ open: () => db.count }) },
});

describe('the laws the compiler holds', () => {
  it('law 1: a unit has only the five hooks and sees only the services a unit provides', () => {
    infra({ name: 'hooked', configure: () => undefined, start: () => undefined });
    // @ts-expect-error -- `init` is not one of configure, boot, start, stop, dispose
    infra({ name: 'hidden-hook', init: () => undefined });
    infra({ name: 'reader', needs: { db: database.provides.db }, provides: { reader: ({ db }) => db } });
    // @ts-expect-error -- no unit provides `logger` here, so there is no `logger` to read
    infra({ name: 'ghost', provides: { reader: ({ logger }) => logger } });
  });

  it('law 2: configure is synchronous, so a configure that returns a Promise does not compile', () => {
    infra({ name: 'sync', configure: () => undefined });
    // @ts-expect-error -- an async configure returns a Promise, not `undefined` or a failure
    infra({ name: 'async', configure: opening });
    // @ts-expect-error -- a configure that returns a Promise is async work: move it to `boot`
    infra({ name: 'promise', configure: () => Promise.resolve() });
  });

  it('law 3: a provider is mounted before its consumers', () => {
    defineApp('right').infra(database, sessions);
    // @ts-expect-error -- `sessions` needs `db`, and `database` provides it only later
    defineApp('wrong').infra(sessions, database);
  });

  it('law 4: the configured result is read only after the isFailure check', () => {
    const configured = defineApp('shop').infra(database, sessions).configure();
    if (!isFailure(configured)) void configured.manifest;
    // @ts-expect-error -- the result may be a failure, which has no `manifest`
    void configured.manifest;
  });

  it('law 6: a hook failure stays typed, so a typo in its code does not compile', async () => {
    const refusing = infra({ name: 'refusing', boot: () => Refused() });
    const booted = await defineApp('refusing').infra(refusing).boot();
    if (isFailure(booted) && booted.code === 'test.laws.refused') void booted.data;
    // @ts-expect-error -- 'test.laws.refusedd' is not a code any hook of this app returns
    if (isFailure(booted) && booted.code === 'test.laws.refusedd') void booted.data;
  });
});
