# @arki/mail

> Send transactional email from a typed template, through any provider.

`@arki/mail` renders a mail from a template whose input is checked by a schema, then sends it through a transport (Resend, Cloudflare, SES, Mailpit and others). Use it for sign-in links, receipts and notices.

Sending never throws for a mail that was not sent: you get a failure value. A transport never makes up a message id. `failover` keeps to your quotas and never sends a mail twice to dodge a timeout. `@arki/mail/pg` queues a mail in the same transaction as the write it belongs to.

**Contents**

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Templates](#templates)
- [Transports](#transports)
- [Failover and quotas](#failover-and-quotas)
- [Mail that commits with your write](#mail-that-commits-with-your-write)
- [Dot](#dot)
- [Testing](#testing)
- [Observability](#observability)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/mail @arki/failure zod
# or: npm install @arki/mail @arki/failure zod
```

`@arki/failure` gives you `isFailure`. A template's input schema comes from any Standard Schema library; the examples use `zod`. Each transport and the queue need no more setup than their credentials; `react`, `pg` and `dot` have their own peers (see [Runtime support](#runtime-support)).

## Quick start


This runs with no account: `logTransport()` sends nothing and reports the mail as `simulated`.

```ts run
import { z } from 'zod';

import { isFailure } from '@arki/failure';
import { defineTemplate, logTransport, mailer } from '@arki/mail';

const welcome = defineTemplate({
  name: 'welcome',
  input: z.object({ name: z.string(), trialDays: z.number().default(14) }),
  subject: data => `Welcome aboard, ${data.name}`,
  text: data => `Hi ${data.name}, your trial lasts ${data.trialDays} days.`,
});

const mail = mailer({ transport: logTransport(), from: 'Analytical Pizza <hello@pizza.example>' });

const sent = await mail.send(welcome, { name: 'Ada' }, { to: 'ada@example.com' });
if (isFailure(sent)) throw new Error(`${sent.code}: ${sent.message}`);
console.log(sent.status, sent.transport); // simulated log
```

To send for real, swap the transport. Resend, with the key checked at start:

```ts
import { mailer } from '@arki/mail';
import { resend } from '@arki/mail/http/resend';

const apiKey = process.env.RESEND_API_KEY;
if (!apiKey) throw new Error('RESEND_API_KEY is not set');

export const mail = mailer({ transport: resend({ apiKey }), from: 'Analytical Pizza <hello@pizza.example>' });
```

`send` never throws for a mail that was not sent. It returns the `SentMail` itself, or a failure value from [`@arki/failure`](https://www.npmjs.com/package/@arki/failure): `MailInvalidInput`, `MailInvalidMessage`, `MailQuotaExhausted`, `MailRejected`, `MailUncertain` or canonical `ValidatorDefect` (see [Failure behaviour](#failure-behaviour)). `MailRejected` means the service surely did not take the mail, and its `data.retryable` says whether trying later can help. `MailUncertain` means it may have taken it anyway. `MailInvalidMessage` means the message cannot be sent as written (no recipient, an empty address, a line break in an address, the subject or a header, a reserved header, a NUL character or a lone surrogate in any field): show it to the user, nothing was sent. Misuse throws `MailError`: an empty sender in the config, a field the transport cannot carry.

The sender comes from the call, then the template's `defaults.from`, then the mailer's `from`.

Two options guard non-production setups:

- `transport: logTransport()` sends nothing. It logs each mail at debug level and reports it as `simulated`.
- `redirectTo: 'staging@pizza.example'` sends every mail there instead, drops Cc and Bcc, and keeps the original To in `X-Original-To`.

`onEvent` observes `sending`, `sent` and `failed`. An observer that throws is logged; it never fails or repeats a send.

## When not to use this

- Bulk or marketing sends with lists, unsubscribes and open tracking. This package sends transactional mail.
- Reading or parsing inbound mail.
- A guarantee that a mail arrives exactly once. A send that times out may or may not have been delivered (see [Limits](#limits)).

## Runtime support

The core and the `http/*` transports use only `fetch` and run on Node, Bun and Deno. `node/ses` needs Node or Bun. Debug logs use the `arki:mail` category (`DEBUG=arki:mail`). The full table is in [docs/runtimes.md](docs/runtimes.md).

## Common tasks

- **Send one mail.** The quick start above.
- **Keep working when one provider is down.** Several transports with quotas: [Failover and quotas](#failover-and-quotas).
- **Queue a mail with a database write.** The mail is saved in the same transaction as your row: [Mail that commits with your write](#mail-that-commits-with-your-write).
- **Test your mail code.** [Testing](#testing).

### Which one to use

- `@arki/mail/pg` to queue a mail inside your own database transaction. This is the usual choice.
- `@arki/mail/outbox` is the job plugin that sends what `pg` queued, when your app runs jobs with `@arki/journal`. `@arki/mail/dot` wires both into an `@arki/dot` app.
- `logTransport()` while developing; `redirectTo` on staging.

## Templates

`defineTemplate({ name, input, subject, text, html?, attachments?, defaults? })`. `input` is any Standard Schema: Zod, Valibot, ArkType or your own. Callers pass the schema's input type; renderers get its output, with defaults applied. Wrong data does not compile, and data the schema refuses comes back as `MailInvalidInput` with the schema's issues, before anything is sent.

`text` is required: every mail has a plain-text part. `html` is optional and may be async.

```ts
import { z } from 'zod';

import { isFailure } from '@arki/failure';
import { defineTemplate, renderTemplate } from '@arki/mail';

const receipt = defineTemplate({
  name: 'receipt',
  input: z.object({ total: z.string() }),
  subject: data => `Receipt: ${data.total}`,
  text: data => `You paid ${data.total}. The oven thanks you.`,
  html: data => `<p>You paid <b>${data.total}</b>.</p>`,
  defaults: { from: 'Analytical Pizza <hello@pizza.example>' },
});

// No transport needed: previews and content tests.
const preview = await renderTemplate(receipt, { total: '9.50 EUR' });
if (!isFailure(preview)) console.info(preview.subject);
```

### Attachments

A mail carries files in `attachments`: each one a `MailAttachment` with a `filename`, the `content` bytes (`Uint8Array`) and a `contentType`. Pass them to `sendRaw`, or return them from a template's `attachments` renderer (it may be async). Every transport carries them; the bytes never reach a log. A file name that is empty or holds a path separator (`/` or `\`) or a control character, or an empty `contentType`, comes back as `MailInvalidMessage` before anything is sent.

```ts
import { isFailure } from '@arki/failure';
import { mailer } from '@arki/mail';
import { mailSink } from '@arki/mail/testing';

const mail = mailer({ transport: mailSink(), from: 'Strophie <kindle@strophie.example>' });
const book = new Uint8Array([80, 75, 3, 4]);
const sent = await mail.sendRaw({
  to: 'reader@kindle.example',
  subject: 'Nine lamps',
  text: 'Your kept poems are attached.',
  attachments: [{ filename: 'nine-lamps.epub', content: book, contentType: 'application/epub+zip' }],
});
if (isFailure(sent)) console.warn(sent.message);
```

Sign-in mail is ready made in `@arki/mail/templates/auth`: `magicLink`, `verifyEmail`, `resetPassword` (`{ appName, url, expiresInMinutes? }`) and `signInCode` (`{ appName, code }`). They escape every value and refuse a URL that is not `http(s)`.

React Email works too. Render the element yourself, then send the result with `sendRaw`:

```tsx skip="needs a React Email component"
import { renderReact } from '@arki/mail/react';
import { MagicLinkEmail } from '@arki/mail/react/templates/magic-link';

const { html, text } = await renderReact(<MagicLinkEmail url={url} />);
await mail.sendRaw({ to, subject: 'Your sign-in link', html, text });
```

## Transports

A transport sends one mail through one service. It returns the sent mail or a failure, and each one maps the service's answer to the same failures, so `failover` and the journal treat every service alike.

| Transport        | Entry                        | Options                                           | Idempotency key | Notes                                                                 |
| ---------------- | ---------------------------- | ------------------------------------------------- | --------------- | --------------------------------------------------------------------- |
| `resend()`       | `@arki/mail/http/resend`     | `apiKey`                                          | yes             | Plain `fetch`, no SDK. Tags and several Reply-To addresses supported. |
| `unosend()`      | `@arki/mail/http/unosend`    | `apiKey`                                          | no              | Plain `fetch`. Tags throw `E005`.                                     |
| `cloudflare()`   | `@arki/mail/http/cloudflare` | `accountId`, `apiToken`                           | no              | Beta service. Reports each recipient; some bounced is `partial`.      |
| `ses()`          | `@arki/mail/node/ses`        | `region`, `credentials?`, `configurationSetName?` | no              | Needs the `@aws-sdk/client-sesv2` peer. SDK retries are off.          |
| `logTransport()` | `@arki/mail`                 | `id?`                                             | —               | Sends nothing.                                                        |

Every transport takes `id` (default: its name) and `quotaPerMonth`. HTTP transports also take `fetch` for tests.

How a service's answer maps:

| Answer                           | Result                                                                  | May the service have taken it? |
| -------------------------------- | ----------------------------------------------------------------------- | ------------------------------ |
| 429 or 5xx                       | `MailRejected`, `data.retryable: true`                                  | no                             |
| any other 4xx                    | `MailRejected`, `data.retryable: false`                                 | no                             |
| network failure, timeout, abort  | `MailUncertain`, with `data.reason` (`network`, `timeout`, `cancelled`) | yes                            |
| 2xx that cannot be read          | `MailUncertain`, with `data.upstreamStatus`                             | yes                            |
| a field the service cannot carry | throws `MailError` `E005`, before any request                           | no                             |

`MailRejected` carries the service's HTTP status as `data.upstreamStatus`, its own error code as `data.providerCode`, what it said as `data.detail`, and its `Retry-After` as `data.retryAfterMs`; the outbox waits at least that long before the next try. Every HTTP transport and `ses` take `timeoutMs` (default 30 000; more than 0 and at most 2 147 483 647, or building the transport throws `MailError` `ARKI_MAIL_E001`); a request that runs out of time is `MailUncertain` with `data.reason: 'timeout'`.

A message id is the provider's, or `null` when it gives none. It is never made up.

## Failover and quotas

```ts
import type { KVLike } from '@arki/mail';
import { failover, kvQuotaStore, mailer } from '@arki/mail';
import { cloudflare } from '@arki/mail/http/cloudflare';
import { ses } from '@arki/mail/node/ses';

declare const kv: KVLike; // e.g. @arki/kv
declare const env: { readonly CLOUDFLARE_ACCOUNT_ID: string; readonly CLOUDFLARE_EMAIL_API_TOKEN: string };

const mail = mailer({
  transport: failover(
    [
      cloudflare({
        accountId: env.CLOUDFLARE_ACCOUNT_ID,
        apiToken: env.CLOUDFLARE_EMAIL_API_TOKEN,
        quotaPerMonth: 3000, // Workers Paid includes 3 000 a month
      }),
      ses({ region: 'eu-west-1' }), // no quota: the deliberate unlimited fallback
    ],
    { store: kvQuotaStore(kv) },
  ),
  from: 'Analytical Pizza <hello@pizza.example>',
});
```

`failover` tries its transports in order:

- A transport over its quota for the UTC month is skipped. When every transport is over quota, nothing is sent, and the mailer returns `MailQuotaExhausted` (code `mail.quota_exhausted`). A quota is a budget; add a transport without one if you want an unlimited fallback.
- After a failure it tries the next transport only when the provider surely did not take the mail (`MailRejected`) and a retry can help (`data.retryable`). After a timeout the first provider may already be delivering it, and a second provider would send a duplicate, so the failure is returned instead.
- A permanent refusal (a bad address) stops the chain.

A mailer with one transport that has a quota counts it the same way. `kvQuotaStore` shares counters between replicas; `inMemoryQuotaStore` (the default) counts in one process. Counts are advisory: two replicas can both send the last mail of a quota. A counter that cannot be read or written is logged and never stops or fails a send.

## Mail that commits with your write

`@arki/mail/pg` queues a mail as one row in the `@arki/journal` jobs table, inside your transaction. A rollback drops it with the write. The journal worker sends it, retries failures that can pass later, and dead-letters the rest.

```ts skip="needs a Postgres database and a journal"
import { mailOutbox } from '@arki/mail/pg';

const outbox = mailOutbox({ mailer: mail, tables });

await db.transaction(async tx => {
  const user = await createUser(tx, input);
  await outbox.enqueue(tx, welcome, { name: user.name }, { to: user.email, idempotencyKey: `welcome:${user.id}` });
});

// In the worker process:
await journal.worker(db, { jobs: outbox.runner });
```

- The row stores the rendered message, so every retry sends the same bytes.
- The job id is the idempotency key on every try. Resend drops a repeat within 24 hours; other services may deliver a retry twice. Delivery is at least once.
- The same `idempotencyKey` while a mail is still queued returns that job (`deduped: true`).
- `expiresAt` stops a stale mail: past it, the job is dead with `MailExpired` and nothing is sent. Use it for sign-in links.
- A queued mail has exactly one `to` recipient and no Cc or Bcc.
- `retry` sets the waits (default 5 s doubling to 1 h, 5 tries). Only `MailUncertain` and a `MailRejected` with `data.retryable` are tried again; any other failure is dead on its first try.
- `enqueue` returns `MailInvalidInput` for bad input, and queues nothing; your code decides whether the write still commits. It also returns `MailInvalidMessage` for a message that cannot be sent as written, an `idempotencyKey` that is empty, holds a NUL character or a lone surrogate or is over 256 characters, or an `expiresAt` that is an Invalid Date, `MailTooLarge` when the message is over `maxBytes` (256 KiB), and `MailEnqueueContended` when other writers kept taking its `idempotencyKey` (retry the write). It throws `MailError`: `E009` for the root database instead of a transaction, `E002` unless there is exactly one `to` recipient.

## Dot

```ts skip="needs a Dot app with a journal"
import { mail } from '@arki/mail/dot';
import { mailJobs, mailOutboxPlugin } from '@arki/mail/outbox';

defineApp('shop')
  .infra(
    mail(() => ({
      transport: cloudflare({ accountId: env.CLOUDFLARE_ACCOUNT_ID, apiToken: env.CLOUDFLARE_EMAIL_API_TOKEN }),
      from: 'Analytical Pizza <hello@pizza.example>',
    })),
  )
  .infra(mailOutboxPlugin({ tables }))
  .entrypoints(journalWorker({ jobs: mailJobs() }));
```

- `mail(options)` provides `mail`. Pass a function so the manifest and `dot explain` never read your keys.
- `mailOutboxPlugin({ tables })` provides `mailOutbox` and needs `mail`. Without it the app does not compile.
- `mailOutboxPlugin` and `mailJobs` come from `@arki/mail/outbox`, which needs `@arki/journal`. An app that only sends mail imports `@arki/mail/dot` and does not install the journal.
- `mailJobs()` gives `journalWorker` the queued-mail runner.

## Testing

```ts
import { z } from 'zod';

import { defineTemplate, mailer, MailRejected } from '@arki/mail';
import { mailSink } from '@arki/mail/testing';

const sink = mailSink();
const mail = mailer({ transport: sink, from: 'hello@pizza.example' });
const ping = defineTemplate({
  name: 'ping',
  input: z.object({}),
  subject: () => 'Is this thing on?',
  text: () => 'It is. Carry on.',
});

await mail.send(ping, {}, { to: 'ada@example.com' });
console.info(sink.sentWith(ping).length, sink.sentTo('ada@example.com').length, sink.last()?.message.subject);

sink.failNext(MailRejected({ transport: 'sink', retryable: false })); // the next send fails once
```

- `mailSink()` records each message with its template name and idempotency key.
- `@arki/mail/pg/testing` has `mailQueueAssertions(db, tables)`: `queued(template?)` and `dead()` read committed rows, so a mail queued in a rolled-back transaction is not there.
- `transportContract(harness)` from `@arki/mail/testing` runs the shared transport tests against your own transport.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                                                                                                                           | When                                                                            | Attributes                                                              |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `mail.send`                                                                                                                    | each `send` and `sendRaw`                                                       | `mail.transport`, `mail.template` when named, `failure.code` on failure |
| `mail.<provider>.send` (`mail.resend.send`, `mail.ses.send`, `mail.cloudflare.send`, `mail.unosend.send`, `mail.mailpit.send`) | each request to a provider, under `mail.send`; `failover` makes one per attempt | `mail.provider`, `mail.transport`, `failure.code` on failure            |

A returned failure sets `failure.code`. The span status is error only for a fault: `mail.uncertain` (status 503, no answer). A refusal (`mail.rejected`), a used-up quota or input the template refuses leave it unset. A `MailError` throw (misuse) is recorded and sets the error status. Addresses, subjects, bodies, headers, tags, idempotency keys, message ids and API keys are never attributes. In a Dot app `mail.send` nests under the usecase or request span that sent it.

Metrics: `mail.operations` (counter; `operation` = `send` or `<provider>.send`, `outcome` = `success`, `failure` or `error`).

Not instrumented: `compose` and `render` — pure computation. `logTransport` and the test sink — nothing leaves the process. Quota counters and the outbox tables — they run on the app's database handle, which `@arki/db` and the driver span; queued sends run as journal jobs, which `@arki/journal` spans, and each one is a `mail.send` inside that job.

## Failure behaviour

`send` throws only when your code is wrong (a bad config, misuse). A mail that is not sent for a reason you must expect comes back as a failure value, defined with `@arki/failure` and exported from `@arki/mail`. Check it with `isFailure` or a definition's `is`. At an HTTP or oRPC boundary it answers with its status.

| Failure (import)                | Code                     | Status | When                                                                                                                                        |
| ---------------------- | ------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `MailInvalidInput`     | `mail.invalid_input`     | 422    | The template's schema refused the input. `data`: `template`, `issues`.                                                                      |
| `MailQuotaExhausted`   | `mail.quota_exhausted`   | 429    | Every transport is over quota. Nothing was sent. `data`: `month`.                                                                           |
| `MailRejected`         | `mail.rejected`          | 422    | The service refused the mail. `data`: `transport`, `retryable`, `upstreamStatus`, `retryAfterMs` (its `Retry-After`).                       |
| `MailUncertain`        | `mail.uncertain`         | 503    | No readable answer. The mail may have been sent. `data`: `transport`, `detail`, `reason` (`cancelled`, `timeout`, `network`, `unreadable`). |
| `MailInvalidMessage`   | `mail.invalid_message`   | 422    | The message cannot be sent as written. `data`: `problem`. Nothing was sent.                                                                 |
| `MailTooLarge`         | `mail.too_large`         | 413    | A queued mail is over `maxBytes`. `data`: `bytes`, `maxBytes`. Nothing was queued.                                                          |
| `MailEnqueueContended` | `mail.enqueue_contended` | 503    | Other writers kept taking the mail's `idempotencyKey` while it queued. `data`: `attempts`. Nothing was queued; retry the write.             |
| `MailExpired`          | `mail.expired`           | 410    | A queued mail passed its `expiresAt`. Nothing was sent. `data`: `expiresAt`.                                                                |


What you do:

- `MailInvalidInput`, `MailInvalidMessage`, `MailQuotaExhausted`, `MailExpired`, `MailTooLarge`: nothing was sent. Fix the input, add a transport or quota, or queue a new mail.
- `MailRejected`: the service surely did not take it. Retry later only when `data.retryable` is true.
- `MailUncertain`: the mail may have been delivered. See [Limits](#limits).
- `MailEnqueueContended`: nothing was queued; retry the write.

A mistake in how the package is used is thrown as `MailError`, with a stable `code`:

| Code             | Name               | When                                                                   | What you do                          |
| ---------------- | ------------------ | ---------------------------------------------------------------------- | ------------------------------------ |
| `ARKI_MAIL_E001` | `invalidConfig`    | No transport, two transports with one id, an empty sender, no SES SDK. | Fix the config.                      |
| `ARKI_MAIL_E002` | `invalidMessage`   | A queued mail without exactly one `to` recipient.                      | Give it one `to`.                    |
| `ARKI_MAIL_E005` | `unsupported`      | A field the transport cannot carry. Thrown before any request.         | Drop the field or pick another transport. |
| `ARKI_MAIL_E009` | `needsTransaction` | `enqueue` got the root database.                                       | Pass the open transaction.           |
| `ARKI_MAIL_E010` | `badQueuedData`    | A stored queue row cannot be read.                                     | Inspect and repair the row.          |

A broken internal check throws `ARKI_FAILURE_E008` from `invariant` in `@arki/failure`. One example: a built-in template gets a non-http(s) link past its schema. It is a bug in this package, so report it. Do not catch it.

Match on `code`, never on the message.

A template validator that throws or rejects returns canonical `schema.validator_defect` (`ValidatorDefect` from `@arki/failure`). Rendering, composing, sending and enqueueing preserve this defect; it must not be retried as ordinary bad input.

Queued mail also returns the journal's exact canonical ID generation failures when secure entropy is unavailable or fails; no job is inserted.

## Limits

- **Delivery is uncertain after a timeout.** When a request times out, the network drops, or the answer cannot be read, the service may already have the mail. `send` returns `MailUncertain`, not success and not a clean failure. `failover` does not try a second provider then, because it could deliver a duplicate. Retry with the same idempotency key, or accept the risk.
- Only a `MailRejected` proves the mail was not taken.
- Delivery through `@arki/mail/pg` is at least once. Resend drops a repeat within 24 hours. Other services may deliver a retry twice.
- Quota counts are advisory. Two replicas can both send the last mail of a quota.
- A queued mail has exactly one `to` recipient and at most 256 KiB (`maxBytes`). Attachments count, stored as base64 (about a third larger than the file), so raise `maxBytes` to queue a book.
- Attachments travel base64-encoded in each service's own field. Cloudflare refuses a whole mail over 25 MiB; the other services set their own size limits.
- `text` is required on every template.

The boundary, in a test:

```ts run expect
import { z } from 'zod';

import { defineTemplate, mailer, MailUncertain } from '@arki/mail';
import { mailSink } from '@arki/mail/testing';

const sink = mailSink();
const mail = mailer({ transport: sink, from: 'hello@pizza.example' });
const ping = defineTemplate({
  name: 'ping',
  input: z.object({}),
  subject: () => 'Is this thing on?',
  text: () => 'It is. Carry on.',
});

sink.failNext(MailUncertain({ transport: 'sink', detail: 'request timed out' }));
const result = await mail.send(ping, {}, { to: 'ada@example.com' });

if (MailUncertain.is(result)) console.log('may have been delivered:', result.data.detail);
```

```text
may have been delivered: request timed out
```

## Public imports

| Import                                      | What it gives you                                                                            |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `@arki/mail`                                | `mailer`, `defineTemplate`, `renderTemplate`, `failover`, `logTransport`, quota stores, the failures, `MailError`. |
| `@arki/mail/templates/auth`                 | Ready sign-in templates: `magicLink`, `verifyEmail`, `resetPassword`, `signInCode`.          |
| `@arki/mail/http/resend`                    | The Resend transport.                                                                        |
| `@arki/mail/http/unosend`                   | The Unosend transport.                                                                       |
| `@arki/mail/http/cloudflare`                | The Cloudflare Email transport.                                                              |
| `@arki/mail/http/mailpit`                   | The Mailpit transport, for local development.                                                |
| `@arki/mail/node/ses`                       | The Amazon SES transport (Node or Bun).                                                      |
| `@arki/mail/react`                          | `renderReact`: use a React Email component as a template body.                               |
| `@arki/mail/react/templates/magic-link`     | A ready React magic-link mail.                                                               |
| `@arki/mail/react/templates/magic-link-minimal` | A plainer React magic-link mail.                                                         |
| `@arki/mail/pg`                             | `mailOutbox`: queue a mail in your database transaction.                                     |
| `@arki/mail/pg/testing`                     | `mailQueueAssertions` for tests of the queue.                                                |
| `@arki/mail/dot`                            | `mail`, the `@arki/dot` unit. It loads without `@arki/journal`.                              |
| `@arki/mail/outbox`                         | `mailOutboxPlugin` and `mailJobs`, the job plugin that sends queued mail (needs `@arki/journal`). |
| `@arki/mail/testing`                        | `mailSink` and `transportContract` for tests.                                                |

## Documentation

- [Agent guide](docs/agent-guide.md): tasks and rules for agents.
- [Runtime support](docs/runtimes.md).
- [llms.txt](llms.txt): the import map.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).
