import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildPgBossAdapter } from './adapter';

const pglite = new PGlite();
const adapter = buildPgBossAdapter(pglite);

// PGlite's WASM start can pass the 5s test timeout when the whole suite runs in parallel.
beforeAll(async () => {
  await pglite.waitReady;
}, 30_000);

afterAll(async () => {
  await pglite.close();
});

describe('buildPgBossAdapter', () => {
  // The adapter pastes values into the SQL text, so every literal must escape
  // its quotes. An array element with an apostrophe used to end the literal
  // early: the query failed, and the rest of the element ran as SQL.
  it('keeps an apostrophe inside an array element as data', async () => {
    const values = ["it's", "x'); select 'injected"];
    const result = await adapter.executeSql('select $1::text[] as v', [values]);
    expect(result.rows).toEqual([{ v: values }]);
  });

  it('keeps an apostrophe inside a scalar string as data', async () => {
    const result = await adapter.executeSql('select $1::text as v', ["it's"]);
    expect(result.rows).toEqual([{ v: "it's" }]);
  });

  // pg-boss sends its maintenance as one transaction (BEGIN; lock; batch; COMMIT) and finds
  // its result row among the rows of every statement, as node-postgres returns them. Returning
  // only the first statement's rows (BEGIN has none) failed every maintenance pass of a
  // runtime-local queue with "maintenance batch returned no result row".
  it('returns the rows of every statement in a multi-statement query', async () => {
    const result = await adapter.executeSql(
      'BEGIN; SELECT $1::int AS "lockKey"; SELECT $2::text AS "walkCursor"; COMMIT',
      [7, 'next'],
    );
    expect(result.rows).toEqual([{ lockKey: 7 }, { walkCursor: 'next' }]);
  });
});
