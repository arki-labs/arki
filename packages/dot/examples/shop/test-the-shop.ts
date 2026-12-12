/**
 * Testing the shop with the real kernel: `testUnit` boots one part with stand-ins for what it needs, `testApp` boots
 * real parts together. `bun run typecheck` proves the two refused lines.
 */
import { testApp, testUnit } from '@arki/dot';
import { orThrow } from '@arki/failure';

import type { Database } from './infra/database';
import { database } from './infra/database';
import { sessions } from './infra/sessions';

/** A stand-in database with empty tables. */
const emptyDatabase: Database = { orders: new Map(), sessions: new Map() };

export async function testSessionsAlone() {
  const app = orThrow(await testUnit(sessions).provide('db', emptyDatabase).boot());
  const token = app.services.sessions.signIn('ana@example.com');
  orThrow(await app.dispose());
  return token;
}

export function bootWithoutTheStandIn() {
  // @ts-expect-error -- `sessions` needs `db`: without a `.provide('db', …)`, `.boot()` does not compile
  return testUnit(sessions).boot();
}

export async function testSessionsWithTheRealDatabase() {
  const app = orThrow(await testApp([database, sessions]).boot());
  orThrow(await app.dispose());
}

export function bootInTheWrongOrder() {
  // @ts-expect-error -- `sessions` before the database it needs does not compile
  return testApp([sessions, database]);
}
