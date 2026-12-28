# Keyset pagination: `keysetQuery`

Page through rows with a cursor.

Blocks that import `./fixture.ts` use [the docs fixture](examples/fixture.ts): a small schema (users, posts, stories, accounts, orders, invoices) on an in-memory PGlite database, seeded with a few rows. In your app those names come from your own tables, relations and database files.


The order and the cursor are declared once in `@arki/contracts`
(`keyset({ createdAt: 'desc', id: 'desc' })`); `@arki/db/pagination` turns them
into the query:

```ts run expect
import { keyset } from '@arki/contracts';
import { and, eq } from '@arki/db/orm';
import { keysetQuery } from '@arki/db/pagination';
import { isFailure, orThrow } from '@arki/failure';

import { db, stories } from './fixture.ts';

const storyOrder = keyset({ createdAt: 'desc', id: 'desc' });
const byNewest = keysetQuery(storyOrder, stories); // columns named like the keys

async function listStories(userId: string, cursor: string | undefined, limit: number) {
  const after = byNewest.after(cursor);
  if (isFailure(after)) return after;
  const rows = await db
    .select()
    .from(stories)
    .where(and(eq(stories.userId, userId), after))
    .orderBy(...byNewest.orderBy)
    .limit(byNewest.take(limit)); // limit + 1
  return byNewest.page(rows, limit); // { items, nextCursor } — null on the last page
}

const first = orThrow(await listStories('usr_ada', undefined, 2));
const last = orThrow(await listStories('usr_ada', first.nextCursor ?? undefined, 2));
console.log(first.items.map(story => story.title).join(', '));
console.log(last.items.map(story => story.title).join(', '), last.nextCursor);
```

```text
third, second
first null
```

- End the order on a unique key (`id`): rows with the same timestamp have no
  order of their own, and pages would repeat or skip them.
- Filters, ownership included, stay in your `where`. The cursor only moves the
  start of the page.
- Keys must be NOT NULL columns. Declare keyset timestamps with
  `{ precision: 3 }` (or `mode: 'string'`): a JS `Date` keeps milliseconds,
  Postgres keeps microseconds, and a rounded cursor can skip rows.

`after` preserves the decoder's exact failures; `page` preserves the encoder's exact failures. Check both before using a predicate or page. A malformed cursor is `InvalidCursor`; unrepresentable row keys are `InvalidCursorValue`. `CURSOR_FAILURES` in `@arki/contracts` supplies original definitions for a transport error map. These local SQL/codec helpers add no separate OTel span; query execution owns it.
