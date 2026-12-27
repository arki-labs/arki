# @arki/emails

## 0.6.4

### Patch Changes

- @arki/journal@0.6.2

## 0.6.3

### Patch Changes

- 68cba94: A template can take `headers: (data, context) => ({ ... })`: headers built from the input, such as a per-recipient `List-Unsubscribe`. They are merged over `defaults.headers`.
- The optional peer `@react-email/render` accepts `^2.0.6` again (it was narrowed to `^2.3.2`). `@react-email/components` 1.0.12, which `@daveyplate/better-auth-ui` and so `@arki/auth` install, pins render 2.0.6, and npm refused to install both. `renderReact` passes its test on 2.0.6.
- Updated dependencies [2bdee2f]
  - @arki/dot@0.11.3
  - @arki/journal@0.6.1
  - @arki/resilience@0.3.6

## 0.6.2

### Patch Changes

- 8255d28: A mail can carry files. `MailContent` gains `attachments?: readonly MailAttachment[]`, where a `MailAttachment` is `{ filename, content: Uint8Array, contentType }`, exported from the root entry. Pass attachments to `sendRaw`, or return them from a template's new optional `attachments` renderer. Every transport carries them: Resend and Unosend as base64 `attachments` with `content_type`, Mailpit as `Attachments`, Cloudflare as base64 `attachments` with `type` and `disposition`, SES as `Content.Simple.Attachments`. The log transport logs only each file's name, type and size. A file name that is empty or holds a path separator or a control character, or an empty `contentType`, is the returned `MailInvalidMessage`. The Postgres outbox stores attachment bytes as base64 and reads them back as bytes; they count against `maxBytes`. `@arki/mail` now depends on `@arki/string` for its portable base64 encoder.

  no demo impact: no demo sends attachments.

- 2a96ccf: Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.
- 062093a: Docs only: the README and agent guide examples send through `cloudflare()` (Cloudflare Email Sending) instead of `resend()`. The `resend()` transport is unchanged.

  no demo impact: docs only.

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- Updated dependencies [b06a9aa]
- Updated dependencies [2a96ccf]
- Updated dependencies [766dc71]
- Updated dependencies [c5a3bf7]
- Updated dependencies [c0637e6]
- Updated dependencies [c0637e6]
- Updated dependencies [71f1190]
- Updated dependencies [c299e51]
- Updated dependencies [4864038]
- Updated dependencies [982b6d5]
- Updated dependencies [4864038]
  - @arki/dot@0.11.2
  - @arki/journal@0.6.0
  - @arki/resilience@0.3.5

## 0.6.1

### Patch Changes

- a094fe4: Stop publishing type-test files (`src/**/*.test-d.ts`). The `!src/**/*.test.*` exclude does not match them, because the name is `.test-d.ts`, not `.test.ts`.

  no docs impact: only the published file list in package.json changed.
  no demo impact: no runtime file changed, only what the package ships.

- Updated dependencies [5e3897a]
- Updated dependencies [ef1e7b5]
- Updated dependencies [f74068b]
- Updated dependencies [ba9c07e]
- Updated dependencies [a094fe4]
- Updated dependencies [843e6d3]
  - @arki/journal@0.5.1
  - @arki/dot@0.11.1
  - @arki/resilience@0.3.4

## 0.6.0

### Minor Changes

- f367180: `mailOutbox.enqueue` no longer throws a plain `Error` when the job holding an idempotency key is sent and deleted between the refused insert and the lookup. The key is free then, so it inserts again and returns `{ jobId, deduped: false }`. If other writers keep taking the key for three tries in a row, it returns the new `MailEnqueueContended` (`mail.enqueue_contended`, 503, `data.attempts`) and queues nothing; retry the write. `MailTooLarge`, `MailInvalidMessage` and `MailEnqueueContended` are now exported from `@arki/mail`, so callers can branch on them with `.is()`.
- 8b5cad6: `mailOutbox().enqueue` no longer fails the caller's write with a raw Postgres error on user data. It returns `MailInvalidMessage` and queues nothing when:

  - any field of the rendered mail holds a NUL character (U+0000), which the jsonb row refuses (SQLSTATE 22P05);
  - the `idempotencyKey` is empty, holds a NUL character (22021), or is over 256 characters (22001, the journal's `dedupe_key varchar(256)`), counted in code points.

  Breaking: `send`, `sendRaw` and `compose` also return `MailInvalidMessage` for a NUL character in any field, so `send` and `enqueue` agree. No mail can carry it.

- 7035f16: A lone surrogate (such as `'\ud800'` alone) in any field of a message is `MailInvalidMessage`, like a NUL character: it is not text, and the outbox's jsonb column refused it with a raw Postgres 22P02. `enqueue` also returns `MailInvalidMessage` for an `idempotencyKey` holding a lone surrogate (the driver stored it as U+FFFD, so two keys shared one dedupe slot) and for an `expiresAt` that is an Invalid Date (was a raw `RangeError`).

  Breaking: `send` and `sendRaw` now return `MailInvalidMessage` for a message with a lone surrogate instead of sending it.

- 10fe795: `KVLike.get` now takes any Standard Schema of number (`StandardSchemaV1<unknown, number>`) instead of a Zod type; an `@arki/kv` client still fits. `QueuedArgs` in `@arki/mail/pg` is a plain TS type and the queue row schemas are internal, so `.`, `./pg` and `./outbox` name no Zod types.
- 9d345d6: Settings no request can use now fail when the transport, mailer or outbox is built, as `MailError` `ARKI_MAIL_E001`, instead of every send reading as `mail.uncertain` ("the mail may have been sent") or a raw error:

  - an `apiKey` (Resend, Unosend), `apiToken` (Cloudflare) or SES `credentials.accessKeyId` / `sessionToken` holding a line break, a NUL character or a character above U+00FF (`fetch` refuses such a header before sending). The message never echoes the key.
  - a Mailpit `baseUrl` that is not an http(s) URL without credentials; an empty Cloudflare `accountId` or one with a lone surrogate (was a raw `URIError`); an SES `region` that is not a host name label.
  - a `quotaPerMonth` that is not a whole number of at least 0 (NaN silently ignored the budget), and an outbox `maxBytes` that is not a whole number above 0.

  Breaking: `send` and `sendRaw` return `MailInvalidMessage` for an `idempotencyKey` holding a line break, a NUL character or a character above U+00FF, on every transport (Resend sends it as a header, and `failover` may pick Resend). Use a Latin-1 key, such as a hash.

### Patch Changes

- 4f24c6d: Declares the engines it supports and documents them in the README.
- 93d1ea9: Every `send` and `sendRaw` runs in a `mail.send` span, and every provider request in a `mail.<provider>.send` span under it (`mail.resend.send`, `mail.ses.send`, `mail.cloudflare.send`, `mail.unosend.send`, `mail.mailpit.send`), so a failover shows one span per attempt. Spans carry `mail.transport`, `mail.template`, `mail.provider` and `failure.code` on a failure; only `mail.uncertain` (a fault) sets the error status. Each counts in `mail.operations` (`operation`, `outcome`). Addresses, subjects, bodies and keys are never recorded. `@opentelemetry/api` is a new dependency.

  Docs: README `## Observability`.

- 2a9dea1: `mailSink().sentTo` reads each address in one pass. An address with a long run of `<` and no `>` made it read on from every `<`. It finds the same mailbox as before.
- 2a9dea1: `resend`, `mailpit`, `unosend`, `cloudflare` and `ses` check `timeoutMs` when built: a value that is not more than 0 and at most 2,147,483,647 throws `MailError` `ARKI_MAIL_E001`. It used to make every send reject with a raw `TypeError` or `RangeError`.
- Updated dependencies [53d25f7]
- Updated dependencies [8812b00]
- Updated dependencies [d5c71b1]
- Updated dependencies [4f24c6d]
- Updated dependencies [10fe795]
- Updated dependencies [46e88d2]
- Updated dependencies [2a9dea1]
- Updated dependencies [2400d21]
- Updated dependencies [5de1c76]
- Updated dependencies [d74e617]
- Updated dependencies [53d25f7]
- Updated dependencies [00e0373]
- Updated dependencies [53d25f7]
- Updated dependencies [7fc17aa]
- Updated dependencies [744896d]
- Updated dependencies [2a9dea1]
- Updated dependencies [f367180]
  - @arki/dot@0.11.0
  - @arki/journal@0.5.0
  - @arki/resilience@0.3.3

## 0.5.0

### Minor Changes

- c310ed0: BREAKING: mailOutboxPlugin and mailJobs move from @arki/mail/dot to @arki/mail/outbox; @arki/mail/dot no longer needs @arki/journal. `MailOutboxPluginOptions` moves with them. The README, the agent guide and `llms.txt` name the new entry; `docs/upgrades/0.4.0-to-0.5.0.md` shows the import change.

  no demo impact: drop-studio imports only `mail` from `@arki/mail/dot`, whose path does not change; it now loads without `@arki/journal`. faultline uses only the root entry. Neither demo queues mail.

## 0.4.0

### Minor Changes

- 7c8ab60: `@arki/kv` data methods return typed failures instead of rejecting with the raw Redis error. `get` and `mget` take a schema (any Standard Schema) and return the checked value, `undefined` for a missing key, or `KvValueInvalid`. Every method returns `KvUnavailable` when Redis is down, slow (`commandTimeoutMs`, default 5000) or drops the reply, and `KvCancelled` when the `signal` option aborts; after a failed write the effect is unknown. `mset` now applies its TTL, and `setIfNotExists` writes the same stored format as `set`, so `get` reads it back. `close()` returns `KvCloseFailed` instead of logging to the console. TLS certificates for a `rediss://` URL are now verified; skipping the check needs `allowUnverifiedTls: true` (or `KV_ALLOW_UNVERIFIED_TLS`). A rate limiter made while Redis is not ready is listed in `degradedRateLimiters` and is rebuilt on Redis once the connection is ready. Every command runs under a `kv.<command>` span. The consumers follow: `@arki/admin` `ReceiptKV`, `@arki/embeddings` `kvCacheStore`, `@arki/geo` `GeocodingCache` and `@arki/mail` `QuotaStore`/`kvQuotaStore` take the new `get(key, schema)` and failure-returning methods; a cache or quota failure is logged and read as a miss.

  `@arki/kv` no longer exports `RateLimitExceededError`: nothing in kv threw it. `getRateLimiter(...).consume()` rejects with the limiter's own `RateLimiterRes`, which `@arki/kv` now re-exports; check it with `instanceof` and read `msBeforeNext`. `get` and `mget` now return a schema failure that is not a wrong shape (an async schema, a validator defect) as the failure itself; before, it was returned as if it were the stored value.

### Patch Changes

- Updated dependencies [fac706c]
- Updated dependencies [7be13e9]
  - @arki/dot@0.10.0
  - @arki/journal@0.4.1
  - @arki/resilience@0.3.2

## 0.3.0

### Minor Changes

- ba05496: A message built from user-typed text, a hung service and a caller's cancel are told apart. Breaking in 0.x.

  - `checkMessage`, and so `send`, `sendRaw`, `compose` and `enqueue`, return `MailInvalidMessage` (`mail.invalid_message`) for no recipient, an empty address, a line break in an address, subject or header, or a reserved header. They no longer throw `ARKI_MAIL_E002`; `E002` now means only "a queued mail without exactly one `to`". `SendFailure` gains it; `sendRaw` returns `SendRawFailure`.
  - `enqueue` returns `MailTooLarge` (`mail.too_large`) for a message over `maxBytes`, in place of throwing `E010`. `E010` now means only an unreadable stored row.
  - Every HTTP transport and `ses` take `timeoutMs` (default 30 s) and run each request under it joined with the caller's signal. `MailUncertain.data.reason` says `cancelled`, `timeout`, `network` or `unreadable`.
  - `MailRejected.data.retryAfterMs` carries the service's `Retry-After`; the outbox waits at least that long before the next try.
  - Service answers, queue rows and the KV counter are read with schemas. `narrow.ts` and the hand-written guards in `pg/args.ts` are gone; `mailMessageSchema` is locked to `MailMessage` by a type test.

### Patch Changes

- 440c75f: Dot's kernel atom is now a **unit**, and its constructor says its role. Breaking (0.x, so a minor):

  - The builder has three steps, always in this order: `defineApp(name).infra(...).features([...]).entrypoints(...)`. `.use()`, `.useAll()` and `.serve()` are removed: write `.use(x)` as `.infra(x)`, `.useAll(list)` as `.infra(...list)`, and `.serve(x)` as `.entrypoints(x)`. `.infra(a, b)` checks the list in order, like separate calls.
  - `plugin({...})` → `infra({...})` for infrastructure (a database, a cache, a mailer, an outside client). `.infra(...)` mounts it.
  - A unit served from `.entrypoints(...)` is now `entrypoint({...})`.
  - `driven(features => plugin({...}))` → `infra.fromFeatures(features => unit({...}))`; `driver(features => plugin({...}))` → `entrypoint.fromFeatures(features => unit({...}))`. `unit({...})` is the role-less atom and belongs only inside `fromFeatures`.
  - `@arki/dot/plugin` → `@arki/dot/unit`. Every `Plugin*` type is now `Unit*` (`Unit`, `AnyUnit`, `UnitNeeds`, `UnitPhases`, ...); `Driver` / `Driven` → `EntrypointBinder` / `InfraBinder`; `DotPluginError` → `DotUnitError`; `testPlugin` → `testUnit`; `initPlugins` → `initUnits` (its factory method `.plugin` → `.infra`); a feature's `.plugins()` → `.units()`; the context key `$plugin` → `$unit`.
  - `UnitRole` is `'infra' | 'feature' | 'entrypoint'` (was `'feature' | 'driving'`, with infra unlabelled). Every mounted unit has a role, and the manifest shows it.
  - The builder checks the side: `.infra()` refuses an entrypoint, and `.entrypoints()` refuses an infra or feature unit, at compile time. An erased graph fails `configure()` with the new `ARKI_DOT_E033` (`DotLifecycleErrorCode.UnitOnWrongSide`).
  - OpenTelemetry attributes: `dot.plugin.*` → `dot.unit.*` and `dot.app.plugin.count` → `dot.app.unit.count`. Update dashboards and alerts that query them.
  - `dot explain --graph` groups the hexagon as `infra` / `features` / `entrypoints`.
  - Domain logic with no usecases is still a feature: `defineFeature('orders').needs({...}).provides({...}).entrypoints()`. The quickstart now teaches this shape.

  Not yet renamed: the manifest and diagnostics JSON keys (`plugins`, `plugin`, `registeringPlugin`). A follow-up renames them. `@arki/dot/plugin` and `plugin` stay as aliases of `@arki/dot/unit` and `infra` inside the monorepo until then, and will be removed before this ships.

  The adapters move to the new names and the new steps (`@arki/tanstack-start`'s `tanstackStart(...)` is now built with `entrypoint`, so it mounts only with `.entrypoints(...)`, as before).

  demo impact: drop-studio's and faultline's Dot code uses `plugin(...)` and `@arki/dot/plugin`; rename on their next upgrade.

- e132ad3: Hand-written object guards now come from `@arki/schema` (`is(value, recordSchema)` or `plainObjectSchema`), per A-39. Replaced: the `isRecord`/`isPlainObject`/`isObject` helpers in `dot`, `cli`, `http`, `expr`, `lock`, `mail`, `embeddings` (its internal `isRecord`, not a public export), `testing` and `payments`, plus inline `typeof x === 'object' && x !== null` checks on unknown values. Behaviour is the same, except that the inline checks and `lock`'s guard no longer let arrays through. `@arki/expr` and `@arki/lock` now depend on `@arki/schema`.
- Updated dependencies [8e6970d]
- Updated dependencies [f49d490]
- Updated dependencies [7c10c0a]
- Updated dependencies [ce53dcc]
- Updated dependencies [f6b9ab1]
- Updated dependencies [14b61bb]
- Updated dependencies [289ba73]
- Updated dependencies [84d246f]
- Updated dependencies [4f41f91]
- Updated dependencies [8e5d9df]
- Updated dependencies [8201ea8]
- Updated dependencies [289ba73]
- Updated dependencies [84d246f]
- Updated dependencies [0403c69]
- Updated dependencies [8e5d9df]
- Updated dependencies [86250e6]
- Updated dependencies [84d246f]
- Updated dependencies [270aa2e]
- Updated dependencies [bdfd204]
- Updated dependencies [11c5bc2]
- Updated dependencies [440c75f]
- Updated dependencies [84d246f]
- Updated dependencies [df44e0d]
- Updated dependencies [8e5d9df]
- Updated dependencies [e444104]
- Updated dependencies [a1da735]
- Updated dependencies [84d246f]
- Updated dependencies [49517e2]
- Updated dependencies [ce53dcc]
- Updated dependencies [8e5d9df]
- Updated dependencies [84d246f]
- Updated dependencies [88daaeb]
- Updated dependencies [cb5b666]
- Updated dependencies [c1ed2a3]
- Updated dependencies [6fd5ff9]
- Updated dependencies [b435e76]
- Updated dependencies [b435e76]
- Updated dependencies [8e5d9df]
- Updated dependencies [fdec626]
- Updated dependencies [b438186]
- Updated dependencies [17e86d3]
- Updated dependencies [b435e76]
  - @arki/journal@0.4.0
  - @arki/dot@0.9.0
  - @arki/resilience@0.3.1

## 0.2.0

### Minor Changes

- 31ec526: Renamed from `@arki/emails` to `@arki/mail`. Import from `@arki/mail` and its subpaths instead; there is no compatibility package. The debug logger category is now `arki:mail` (`DEBUG=arki:mail`) and error messages start with `[arki/mail]`.
- 7c05d9a: Add nominal domain kinds to `defineId(prefix, { kind })`, preserving canonical
  schema output through `IdOf` and DB columns without changing stored strings.
  The one-argument declaration remains compatible. Migrate each domain and its
  consumers together using the canonical schema at raw boundaries.

  Replace Journal's private Cuid2 generation with modern, supervised declarations.
  Public `jobId`, Journal write/worker/workflow/operator methods, webhook scheduling,
  Queue outbox scheduling and Mail outbox scheduling can now return precise
  `IdGenerationFailure` outcomes. Handle returned failures before treating an
  operation as committed or acknowledged. Partial writes roll back and adapters
  preserve the original failure.

  Admin actions can declare canonical `failures` and infer their exact execute
  outcomes. Refusals produce failed receipts; undeclared or thrown failures are
  supervised without leaking private metadata. Receipt replay and clients support
  canonical server-error statuses. Dot outbox producers retain the complete
  scheduling outcome.

  See Contracts' `docs/upgrades/domain-ids.md` and Journal's
  `docs/upgrades/id-generation-failures.md` for migration details and remaining
  identity-branding scope.

- 4f074bd: Explicit client config. `createEmailClientFromEnv` is replaced by `createEmailClient(config)`, validated with Zod (`EmailClientConfigSchema`). The library no longer reads `process.env`: `isDev` is a required option (no `NODE_ENV` fallback), keys come only from the config, and missing or invalid config throws a clear error. `initEmails` defaults `isDev` to `false`; the deprecated `send(apiKey, payload)` now takes `{ isDev }`. Templates are renamed to neutral names (`arki-magic-link` to `magic-link`, `notion-magic-link` to `magic-link-minimal`) and the branded demo templates (stripe, vercel, plaid) are removed. `resend`, `@aws-sdk/client-sesv2` and `react-email` become optional peer dependencies, loaded on first use. `resend` providers no longer throw on network failure. Logger category is now `arki:mail`. Adds a shared provider contract test suite and a README with a provider table.
- 2c0b668: Make failure the acyclic validation foundation. Schema parsing now returns exact typed validation failures, and failure revival returns typed protocol/validator defects instead of throwing. Add validated versioned JSON envelopes; retain legacy envelope reads while rejecting non-JSON data and changing output transforms. oRPC error maps validate output-only wire data.

  Migrate consumers to check failures, propagate them through Journal event/write/replay and queue/mail operations, and use explicit exception bridges at foreign callbacks. Journal rejects invalid event entries before inserting them. See `@arki/failure/docs/upgrade-typed-validation.md` for breaking API and stored-data migration details.

- 71dea3e: Carry inferred failures through configure, boot, start, stop and dispose, with atomic service publication, rollback aggregation and supervised usecase invocation even without tracing. Configure now returns a typed outcome and remains synchronous with no I/O; logging activates during boot. Detached lifecycle callbacks must prove an undefined or concrete failure return rather than void.

  Breaking: check configure before accessing the manifest, inspect stop/dispose outcomes, and handle managed CLI preflight failures under `dot.preflight_failed` in `.error.data.{app,migrations,report,failure}` (exit 3). Successful JSON paths remain unchanged. See `docs/upgrade-phases.md` for phase-specific outcomes and migration steps.

  Cron oRPC adapters route canonical supervised defects through the existing failure policy before success mapping; business refusals keep their explicit responders.

  Database, mail, queue, resilience and Journal adapters retain their authored factory and lifecycle return types, including driver-specific service types.

- 195172e: A mail that is not sent is a returned failure from `@arki/failure`, not a `{ data, error }` result. `send`, `sendRaw`, `compose`, `render`, `renderTemplate` and every transport return the success value itself (`SentMail`, `MailMessage`, `MailContent`) or one of these failures, all exported from `@arki/mail`:

  - `MailInvalidInput` (`mail.invalid_input`, 422): the template's schema refused the input. `data`: `template`, `issues` (`{ path, message }`, plain keys).
  - `MailQuotaExhausted` (`mail.quota_exhausted`, 429): every transport is over its quota. `data`: `month`.
  - `MailRejected` (`mail.rejected`, 422): the service refused the mail. `data`: `transport`, `retryable` (429 and 5xx), `upstreamStatus`, `providerCode`, `detail`.
  - `MailUncertain` (`mail.uncertain`, 503): no readable answer (a timeout, a network failure, or a 2xx that could not be read), so the service may have taken the mail. `data`: `transport`, `detail`, `upstreamStatus`.
  - `MailExpired` (`mail.expired`, 410): a queued mail passed its `expiresAt`. `data`: `expiresAt`.

  Breaking:

  - `MailResult` and `MailFailure` are removed. Check a result with `isFailure` or a definition's `is` (`MailRejected.is(sent)`). `acceptance` is gone: `MailRejected` means the service did not take the mail, `MailUncertain` that it may have.
  - `ARKI_MAIL_E003`, `E004`, `E006`, `E007`, `E008` and `E011` are removed from `MAIL_ERROR_CODES`; `E008` (an unreadable answer) is now `MailUncertain`. `MailError` is only for misuse and is now built as `new MailError(code, message, options?)`; it no longer has `retryable`, `acceptance` or `failure`.
  - Misuse now throws `MailError` instead of being returned: `E002` (no recipient, a line break in a header or address, a reserved header), `E005` (a field the transport cannot carry, before any request) and `E001` when the SES SDK cannot load. The mailer passes a thrown `MailError` on; any other throw from a transport is still `MailUncertain`.
  - `mailSink().failNext(failure?)` takes a failure value, such as `MailRejected({ transport: 'sink', retryable: true })`; the default is a `MailRejected` that is not retryable.
  - `mailOutbox().enqueue` returns `MailInvalidInput` for bad input and queues nothing, instead of throwing `E003`. The runner retries only `MailUncertain` and a `MailRejected` with `data.retryable`; every other failure, and every `MailError`, is dead on its first try.
  - `zod` is now a dependency (the failures' data schemas).
  - `SendFailure` (what `send` can return in place of a sent mail) and `TransportFailure` (what a transport can return) are exported from `@arki/mail`.

- f663cc9: Typed templates, honest transports, failover, durable send and a Dot plugin. Breaking: the client API is replaced.

  - `mailer({ transport, from, redirectTo?, onEvent? })` replaces `initEmails` and `createEmailClient`. It has `send(template, input, { to })`, `sendRaw(message)`, `compose` and `render`. A failed send returns `{ data: null, error }` with a stable `code` (`ARKI_MAIL_E001`–`E011`), `retryable` and `acceptance`.
  - `defineTemplate({ name, input, subject, text, html? })` replaces `EmailBuilder`/`EmailProcedure`. `input` is any Standard Schema. Callers pass its input type, renderers get its output. `text` is required.
  - Transports replace providers. `resend()`, `unosend()`, `cloudflare()` live under `@arki/mail/http/*`, and `ses()` under `@arki/mail/node/ses`. They never make up a message id: it is `null` when the service gives none.
  - `failover([...])` replaces `quotaRouter`. When every transport is over quota, it sends nothing (`E004`); before, it sent anyway. A lone transport with a quota now obeys it too. It moves to the next transport only when a provider clearly refused the mail. After a timeout it does not, because a second provider would send a duplicate.
  - `logTransport()` replaces `isDev: true`.
  - `@arki/mail/pg`: `mailOutbox({ mailer, tables })` queues a mail as a journal queue row inside the caller's transaction. The journal worker sends, retries and dead-letters it. `@arki/mail/pg/testing` has `mailQueueAssertions`.
  - `@arki/mail/dot`: `mail(options | () => options)`, `mailOutboxPlugin({ tables })` and `mailJobs()` for `journalWorker({ jobs })`.
  - `@arki/mail/testing`: `mailSink()` and `transportContract()`. `@arki/mail/templates/auth`: `magicLink`, `verifyEmail`, `resetPassword` and `signInCode`.
  - Removed: `send(apiKey, payload)`, `createEmailClient`, `EmailClientConfigSchema`, the quota constants, `SendEmailPayload.react` and `scheduledAt`. Zod is no longer a runtime dependency.

- 61f9592: Cloudflare Email Service driver error-semantics hardening: a send where every
  recipient permanently bounced (nothing delivered or queued) now returns an
  error (`CloudflareEmailServicePermanentBounce`) instead of a success with a
  synthetic empty id; a partial bounce (≥1 delivered/queued) remains a success
  and is now a documented contract; an HTTP error status with a parseable CF
  error body now surfaces the CF error message + code (e.g. `code=10004`
  rate-limit) instead of the bare `HTTP <status>`, so callers can classify
  retryability.

### Patch Changes

- cbefc52: Dot plugins no longer pass a hard-coded `version` (the field was removed from `@arki/dot`).
- e12e20a: Add `@arki/mail/http/mailpit`: a transport that sends through Mailpit's HTTP JSON API, so a test or a local run can read the mail an app really sent. Additive.
- fe5a391: README follows the docs standard (install, quick start, limits with the uncertain-delivery boundary, failure behaviour), with `AGENTS.md` and an Errors section in the agent guide. The `mail.*` failures and `ARKI_MAIL_E*` codes gain `@fix` and `@verify` tags.

  no demo impact: documentation and doc-example changes only, runtime behaviour unchanged

- Updated dependencies [36f1f54]
- Updated dependencies [38e4bd7]
- Updated dependencies [483a022]
- Updated dependencies [932c9e4]
- Updated dependencies [c3aeda9]
- Updated dependencies [d71ae60]
- Updated dependencies [3064b6a]
- Updated dependencies [7c05d9a]
- Updated dependencies [115aa87]
- Updated dependencies [851b41b]
- Updated dependencies [2c0b668]
- Updated dependencies [d80a024]
- Updated dependencies [71dea3e]
- Updated dependencies [9281865]
- Updated dependencies [536d17d]
- Updated dependencies [74f08e5]
- Updated dependencies [953991a]
- Updated dependencies [397d1e6]
- Updated dependencies [f2e9f69]
- Updated dependencies [fce3e8c]
- Updated dependencies [baecec3]
- Updated dependencies [5bc6390]
- Updated dependencies [713535d]
- Updated dependencies [2ce7fe2]
- Updated dependencies [baecec3]
- Updated dependencies [acf8c9f]
  - @arki/journal@0.3.0

## 0.1.2

### Patch Changes

- Updated dependencies
  - @arki/contracts@0.0.2
  - @arki/log@0.0.2

## 0.1.1

### Patch Changes

- Updated dependencies
  - @arki/log@1.0.0
