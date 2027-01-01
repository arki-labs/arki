/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, returned failures, never a throw: TypeScript does not type what a function throws;
 * - law 2, `MailUncertain` after a timeout: which failure a transport returns is runtime behaviour;
 * - law 3, no second provider after `MailUncertain`: `failover` decides at runtime;
 * - law 4, the "never made up" part: any string fits `id`, so an invented id still compiles;
 * - law 5, one shared mapping of provider answers: an import graph is not in the types;
 * - law 6, a field the transport cannot carry: the fields are typed for every transport, and each transport refuses at runtime;
 * - law 7, header injection: a header value is a `string`, checked in `src/message.ts` at runtime;
 * - law 9, the one `to` recipient part: `to` accepts a list, so a second recipient is refused at runtime (`E002`);
 * - law 10, advisory quota counts: a failing counter is handled at runtime;
 * - law 11, no secrets in the manifest or logs: a secret is a `string` like any other.
 */
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { describe, it } from 'vitest';
import { z } from 'zod';

import type { SentMail } from './index.js';
import type { MailOutbox } from './pg/index.js';
import { defineTemplate } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const sent: SentMail;
declare const outbox: MailOutbox;
declare const db: PgliteDatabase;
const input = z.object({ name: z.string() });
const welcome = defineTemplate({
  name: 'welcome',
  input,
  subject: data => `Welcome, ${data.name}`,
  text: data => `Hello ${data.name}.`,
});

describe('the laws the compiler holds', () => {
  it('law 4: a message id may be null', () => {
    const handled: string = sent.id ?? 'none';
    // @ts-expect-error -- `id` is `string | null`, so the caller must handle a missing id
    const assumed: string = sent.id;
    void [handled, assumed];
  });

  it('law 8: every template has `text`; `html` is optional', () => {
    const textOnly = defineTemplate({
      name: 'welcome',
      input,
      subject: data => `Welcome, ${data.name}`,
      text: data => `Hello ${data.name}.`,
    });
    const htmlOnly = defineTemplate(
      // @ts-expect-error -- `text` is required
      {
        name: 'welcome',
        input,
        subject: data => `Welcome, ${data.name}`,
        html: data => `<p>Hello ${data.name}.</p>`,
      },
    );
    void [textOnly, htmlOnly];
  });

  it('law 9: a queued mail goes in a transaction, never on the root database', () => {
    const queued = db.transaction(async tx => outbox.enqueue(tx, welcome, { name: 'Ada' }, { to: 'ada@example.com' }));
    const unguarded = outbox.enqueue(
      // @ts-expect-error -- the root database has no `rollback`, so it is not a `MailTx`
      db,
      welcome,
      { name: 'Ada' },
      { to: 'ada@example.com' },
    );
    // eslint-disable-next-line failure/must-use -- compile-time only; nothing runs
    void [queued, unguarded];
  });
});
