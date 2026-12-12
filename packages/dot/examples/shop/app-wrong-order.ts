/**
 * Refused on purpose: `sessions` needs the database, so listing it first does not compile. `bun run typecheck`
 * proves it through the `@ts-expect-error` below; `app.ts` has the right order.
 */
import { defineApp } from '@arki/dot';

import { database } from './infra/database';
import { sessions } from './infra/sessions';

// @ts-expect-error -- `sessions` needs the database, so it cannot come before it
export const wrongOrder = defineApp('shop').infra(sessions, database);
