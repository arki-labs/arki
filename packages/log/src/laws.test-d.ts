/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, libraries never call `configure()`: `configure` is a public export, and who calls it is not in the types;
 * - law 2, zero dependencies and web-standard globals in the core: an import graph;
 * - law 3, importing does nothing: a runtime behaviour;
 * - law 4, beyond a placeholder and its field: a template literal is a plain `string`, and a plain
 *   `string` template accepts any fields;
 * - law 5, logging never throws: TypeScript does not type what a function throws;
 * - law 6, a category rule replaces its parent's: a runtime behaviour;
 * - law 7, never log secrets: a secret is a `string` like any other;
 * - law 8, `fatal` never ends the process: a runtime behaviour;
 * - law 9, no `@arki/failure` import: an import graph;
 * - law 10, generated benchmark numbers: a process rule.
 */
import { describe, it } from 'vitest';

import { getLogger } from './core/index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const log = getLogger('arki:laws');

describe('the laws the compiler holds', () => {
  it('law 4: a placeholder in the template needs its value as a field', () => {
    log.info('user {userId} signed in', { userId: 'u_1' });
    log.with({ userId: 'u_1' }).info('user {userId} signed in');
    // @ts-expect-error -- `{userId}` has no field, so the value would be lost from the record
    log.info('user {userId} signed in');
    // @ts-expect-error -- the fields hold `id`, not the `userId` the template names
    log.info('user {userId} signed in', { id: 'u_1' });
  });
});
