/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - laws 1 and 2, what the declaration and app code import: an import graph, checked by the layer rules;
 * - law 3, the supported stack: a scope decision;
 * - law 4, ids from `$defaultFn`: an engine option;
 * - law 6, a cookie and a bearer token on one request: both are headers, so only the runtime sees them (`ARKI_AUTH_E401`);
 * - laws 7, 8 and 11, boot refusals, the closed limiter and testing helpers in production: runtime checks;
 * - law 10, security claims with a PGlite test: how the package is worked on;
 * - law 12, freshness: `session.createdAt` is a readable field, so only review stops a compare on it.
 */
import { pgSchema } from 'drizzle-orm/pg-core';
import { describe, it } from 'vitest';

import { pgColumns } from '@arki/db/pg';

import type { PrincipalFor } from './pg/types.js';
import { defineAuth } from './definition.js';
import { authIdSources } from './pg/ids.js';
import { definePolicies } from './policies.js';
import { createAuthTables } from './schema/auth-tables.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const c = pgColumns(pgSchema('notes'));
const _tables = createAuthTables(c, {
  fill: 'app',
  ids: authIdSources,
  columns: { user: { plan: c.text('plan').notNull().default('free'), stripeCustomerId: c.text('stripe_customer_id') } },
});
const _definition = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'], user: { fields: ['plan'] } });
type NotesPrincipal = PrincipalFor<typeof _definition, typeof _tables>;
declare const principal: NotesPrincipal;

type Note = { readonly id: string; readonly ownerId: string };

describe('the laws the compiler holds', () => {
  it('law 5: the principal has only the columns the table and the definition give', () => {
    void principal.user.plan;
    // @ts-expect-error -- the table has the column, but the definition does not expose it
    void principal.user.stripeCustomerId;
    // @ts-expect-error -- no such column in the table
    void principal.user.nickname;
  });

  it('law 9: a policy sees only the principal and its subject, never the input or a query', () => {
    definePolicies<{ note: Note }>()({
      note: { edit: ({ principal: caller, note }) => note.ownerId === caller.user.id },
    });
    definePolicies<{ note: Note }>()({
      // @ts-expect-error -- the input is not in a policy's argument: input rules go in the schema
      note: { edit: ({ input }) => input !== undefined },
    });
    definePolicies<{ note: Note }>()({
      // @ts-expect-error -- no database in a policy's argument: membership checks go in the loader
      note: { edit: ({ db }) => db !== undefined },
    });
  });
});
