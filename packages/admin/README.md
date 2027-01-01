# @arki/admin

> The contract between an app and Foreman: signed reads and actions, receipts and keys.

`@arki/admin` lets your app answer signed requests from Foreman: it lists the **modules** (reads and actions) your app offers and runs them when Foreman asks.

Use it when your app is run through Foreman. Foreman is the operator console for a fleet of arki apps: one web screen where an operator sees each app's health, reads its data (queues, jobs, counters) and runs approved actions such as "retry this job". Foreman is a separate service. This package is the app's half of the conversation. Foreman holds two keys of its own (one to read, one to run actions), and every request it sends is signed with one of them. Your app holds one key of its own and signs every answer.

Contents:

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Mount it in a TanStack app](#mount-it-in-a-tanstack-app)
- [Mount it in a Dot app](#mount-it-in-a-dot-app)
- [Modules every target serves](#modules-every-target-serves)
- [Receipts](#receipts)
- [Failure behaviour](#failure-behaviour)
- [Schemas and helpers](#schemas-and-helpers)
- [Public imports](#public-imports)
- [Observability](#observability)
- [Limits](#limits)
- [Documentation](#documentation)
- [Support](#support)

## Install

```sh
bun add @arki/admin zod @arki/failure
# or
npm install @arki/admin zod @arki/failure
```

`zod` writes the schemas of your reads. `@arki/failure` is used in the quick start to check a returned failure. `@arki/http` is an optional peer: install it only for `@arki/admin/http`. `drizzle-orm` comes as a dependency, pinned to the same version as `@arki/db`, for `@arki/admin/pg`.

To switch the routes on in a real app, in order:

1. Make the app's own key pair ([Generate keys](#generate-keys)) and give the public key to Foreman.
2. Get Foreman's read key and execute key (public keys) from whoever runs Foreman. If you run Foreman yourself, make them the same way.
3. Set the `FOREMAN_*` variables ([Turn it on](#turn-it-on)).
4. Mount the route ([TanStack](#mount-it-in-a-tanstack-app) or [Dot](#mount-it-in-a-dot-app)).

## Quick start

A module with one read, a route that answers signed requests, and a client that plays Foreman's part. It prints the modules the app offers.

```ts run expect
import { z } from 'zod';

import { createForemanClient, generateForemanKeyPair } from '@arki/admin/client';
import { defineModule, defineRead } from '@arki/admin/module';
import { createForemanRoute, memoryForemanStore } from '@arki/admin/server';
import { isFailure } from '@arki/failure';

// Three Ed25519 key pairs: the app's own identity, and the two keys Foreman uses to call it.
const [appKeys, readKeys, executeKeys] = await Promise.all([
  generateForemanKeyPair(),
  generateForemanKeyPair(),
  generateForemanKeyPair(),
]);

// One module with one read: "how many orders today?".
const today = defineRead({
  id: 'shop.today',
  summary: 'Orders today',
  permission: 'shop:read',
  input: z.object({}),
  output: z.object({ orders: z.number() }),
  load: async () => ({ orders: 12 }),
});
const shop = defineModule({ id: 'shop', version: '1.0.0', reads: { today }, actions: {} });

// The app side: a route that answers only signed requests.
const route = createForemanRoute(() => ({
  env: {
    NODE_ENV: 'production',
    FOREMAN_APP_ID: 'shop',
    FOREMAN_APP_KEY: appKeys.privateKey,
    FOREMAN_READ_KEY: readKeys.publicKey,
    FOREMAN_EXECUTE_KEY: executeKeys.publicKey,
  },
  app: { version: '1.0.0' },
  store: memoryForemanStore(),
  context: () => ({}),
  health: () => ({ status: 'ok', checks: [] }),
  modules: [shop],
}));

// Foreman's side: a client that signs with the read key. Here it calls the route directly.
const foreman = createForemanClient({
  target: { aud: 'shop:prod', baseUrl: 'https://shop.test', appKey: appKeys.publicKey },
  readKey: readKeys.privateKey,
  fetch: async (input, init) => route(new Request(input, init)),
});
const manifest = await foreman.manifest();
console.log(isFailure(manifest) ? manifest.code : manifest.modules.map(m => m.id));
```

```text
[ "core.health", "core.manifest", "core.receipts", "shop" ]
```

### Turn it on

Set all four variables, or none. With none set, `/api/foreman/*` answers 404 and the app boots as before. With only some set, the first request throws `ARKI_ADMIN_E014`.

| Variable              | What                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `FOREMAN_APP_ID`      | App slug. With the environment it forms the audience, e.g. `pizzeria:prod`.                            |
| `FOREMAN_ENVIRONMENT` | Optional `prod`, `staging` or `dev`. Overrides what `foremanEnvironmentFromNodeEnv(NODE_ENV)` returns. |
| `FOREMAN_APP_KEY`     | The app's private identity key. It signs every response. Keep it secret.                               |
| `FOREMAN_READ_KEY`    | Foreman's read public key. `_NEXT` holds the new key while rotating.                                   |
| `FOREMAN_EXECUTE_KEY` | Foreman's execute public key. Must differ from the read key. `_NEXT` as above.                         |
| `FOREMAN_WRITES`      | `on` allows executes. Unset or `off` refuses every execute.                                            |

Spread `foremanEnvShape` from `@arki/admin/env` into the app's env schema; the validated env is a `ForemanEnv` as is. `FOREMAN_WRITES=on` also needs a receipt store (see [Receipts](#receipts)). Without one, every execute is refused with `ARKI_ADMIN_E017`.

## When not to use this

- The app does not talk to Foreman. The package has no other job.
- You need a public API for end users. These routes accept only signed requests from Foreman.
- You run one instance and want `FOREMAN_WRITES=on` with `memoryForemanStore`. A restart forgets the nonces. Use a KV or Postgres store.

## Runtime support

Node, Bun and Deno. The package uses the Fetch `Request` and `Response` types and Web Crypto, and no Node built-ins. See [docs/runtimes.md](docs/runtimes.md) for the table and the test dates.

## Common tasks

### Generate keys

Every key is an Ed25519 key in base64url text. A private key is PKCS#8; a public key is the raw 32 bytes. `generateForemanKeyPair()` makes both. The app makes one pair for itself: the private half goes in `FOREMAN_APP_KEY`, and the public half goes to Foreman. Foreman's own read and execute keys arrive as public keys, to put in `FOREMAN_READ_KEY` and `FOREMAN_EXECUTE_KEY`.

```ts run
import { generateForemanKeyPair } from '@arki/admin/client';

const app = await generateForemanKeyPair();
console.log(`FOREMAN_APP_KEY=${app.privateKey}`); // keep this secret; it signs every answer
console.log(`app public key (give it to Foreman): ${app.publicKey}`);
```

### Show a screen without Foreman code

A panel names a renderer that Foreman already bundles. This read answers with number cards, and Foreman draws them. More in [Generic panels](#generic-panels).

```ts run expect
import { z } from 'zod';

import { boardOutputSchema, PANEL_RENDERER } from '@arki/admin/panels';
import { defineModule, defineRead, describeModule } from '@arki/admin/module';

const today = defineRead({
  id: 'shop.today',
  summary: 'How the shop is doing today',
  permission: 'shop:read',
  input: z.object({}),
  output: boardOutputSchema,
  load: async () => ({
    cards: [{ key: 'orders', label: 'Orders', group: 'Sales', value: 12, format: 'count' as const, tone: 'ok' as const }],
  }),
});
const shop = defineModule({
  id: 'shop',
  version: '1.0.0',
  reads: { today },
  actions: {},
  panels: [{ id: 'today', renderer: PANEL_RENDERER.board, read: 'today', actions: [] }],
});

const description = await describeModule(shop);
console.log(description.panels?.map(panel => panel.renderer));
```

```text
[ "arki.board" ]
```

### Refuse a request with your own code

A module can refuse with a code of its own. Foreman shows the code and the HTTP status, and a lost answer settled later through a receipt still carries them.

```ts run expect
import { moduleError } from '@arki/admin/module';

const refusal = moduleError('SHOP_E001', 409, 'Order ord_1 is already shipped.', 'Reload the order and check its state.');
console.log(refusal.status, refusal.code);
```

```text
409 SHOP_E001
```

## Mount it in a TanStack app

`createForemanRoute` is the mount every app uses. It builds the handler on the first request, never at import. One store holds the nonces and the receipts, and the receipts are namespaced by the app's audience (`FOREMAN_APP_ID:environment`).

```ts skip="fragment: uses the app own env, kv and queues"
// A sketch: `env`, `kv`, `queues` and `queueForemanModule` are your app's own.
import { createForemanRoute } from '@arki/admin/server';

export const foremanRoute = createForemanRoute(() => ({
  env, // validated env that includes foremanEnvShape and NODE_ENV
  app: { version, commit: env.SOURCE_COMMIT },
  store: kv, // any @arki/kv KV, pgForemanStore (./pg), or memoryForemanStore
  context: () => ({}),
  health: async () => ({ status: 'ok', checks: [] }), // or your own health check
  modules: [queueForemanModule({ queues })],
}));

// The route file for `/api/foreman/$`:
export const Route = createFileRoute('/api/foreman/$')({
  server: { handlers: { ANY: ({ request }) => foremanRoute(request) } },
});
```

A DOT app graph passes its services: `createForemanRoute((services: Services) => ({ ... }))` and `ANY: ({ request, context }) => foremanRoute(request, context.services)`. The handler is built once per services object.

| Store                                                 | When                                                                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@arki/kv` `KV`                                       | The app has a KV.                                                                                                                                             |
| `pgForemanStore({ db, table })` from `@arki/admin/pg` | The app has Postgres but no KV. Add `foremanStoreTable()` to the schema and migrate. Expiries use the database clock.                                         |
| `memoryForemanStore()`                                | One instance, no KV, no database. A restart forgets the nonces, so a captured request can be replayed until its signature expires. Keep `FOREMAN_WRITES` off. |
| `null`                                                | No store in this process (development without a KV). The route answers 404 while the keys are unset and throws `ARKI_ADMIN_E014` once they are set.           |

`createForemanHandlerFromEnv` is still there for an app that wires the nonces and receipts itself.

If your app still serves the old `/api/fleet` route (protocol 1, `fleetRoutes`), keep it until your Foreman speaks protocol 2. New apps do not need it.


## Mount it in a Dot app

Dot is the arki app framework (`@arki/dot`). `foreman()` is an entrypoint of a feature. It takes the same options as `createForemanHandlerFromEnv`, built from the feature's `needs`.

```ts skip="fragment: needs a Dot app with a kv, a database and a journal"
import { foreman } from '@arki/admin/dot';
import { defineFeature } from '@arki/dot/feature';
import { journalReceiptStore } from '@arki/journal/foreman';

export const operations = defineFeature('operations')
  .needs({ kv: kvPlugin.provides.kv, db: database.provides.db }) // handles; service<T>() also works
  .entrypoints({
    kind: 'routes',
    ...foreman(({ kv, db }: { kv: KV; db: Db }) => ({
      env,
      environment: 'prod',
      app: { version },
      nonces: kv,
      receipts: journalReceiptStore({
        j,
        journal,
        db,
        tables: { receipts: foremanReceipts },
        meta: { actorId: 'foreman' },
      }),
      health: () => healthOf(db),
      modules: [queueModule()],
      context: () => ({}),
    })),
  });
```

The entrypoint lands under the `routes` key, so the same feature cannot also hold an `endpoints()` entrypoint. Give Foreman its own feature. The four `/api/foreman` routes show up in `dot explain`; module actions are in the manifest.


## Modules every target serves

Reads, actions and signals take any Standard Schema (Zod, Valibot, ArkType, hand-written). The manifest JSON Schema comes from the schema itself: use a library that can emit JSON Schema, or wrap the schema with `withJsonSchema` from `@arki/schema`. A schema that cannot is an error at define time, naming the read or action.

Output is only as narrow as its schema. Zod and Valibot objects drop keys they do not declare; an ArkType object keeps them unless it declares `'+': 'delete'`. If a `load` returns a whole database row, use a schema that drops undeclared keys, or pick the fields yourself, so a secret column never reaches the admin client.

### Generic panels

A panel names a renderer that Foreman bundles; a manifest never ships code. `@arki/admin/panels` holds the answer shapes of the two generic ones, so a module gets a finished screen without Foreman code of its own:

- `arki.board` (`PANEL_RENDERER.board`): number cards under group headings. A read returns `boardOutputSchema`: each card has a `format` (`count`, `usd`, `percent`, `duration`) and a `tone` (`ok`, `warn`, `bad`, `idle`). `value: null` means not measured and shows a dash.
- `arki.rows` (`PANEL_RENDERER.rows`): a table. A read returns `rowsOutputSchema`: `columns` (key, label, format), `rows`, `total` and the `empty` text. The read's input becomes a filter bar. Each action the panel lists becomes a button on every row that holds all of the action's required input keys, with the row's values as the input. An action with no required input becomes one button above the table.

Use the schema itself as the read's `output`, so the app and Foreman parse the same shape.

```ts skip="fragment: z and defineRead are not imported"
import { z } from 'zod';

import { defineModule, defineRead } from '@arki/admin/module';
import { boardOutputSchema, PANEL_RENDERER } from '@arki/admin/panels';

const today = defineRead({
  id: 'shop.today',
  summary: 'How the shop is doing today',
  permission: 'shop:read',
  input: z.object({}),
  output: boardOutputSchema,
  load: async () => ({
    cards: [{ key: 'orders', label: 'Orders', group: 'Sales', value: 12, format: 'count', tone: 'ok' }],
  }),
});
const shop = defineModule({
  id: 'shop',
  version: '1.0.0',
  reads: { today },
  actions: {},
  panels: [{ id: 'today', renderer: PANEL_RENDERER.board, read: 'today', actions: [] }],
});
```

`core.health` has two reads, `core.health.status` and `core.health.checks`, in the v1 `fleetHealthSchema` shape. `core.manifest.get` returns the same manifest as `GET /api/foreman/manifest`. `core.receipts.get` is there when the app passes `receipts`. Both attachments add them for you (`withCoreModules`).


## Receipts

Foreman never sends an execute twice. When an answer is lost, it asks the app what happened: `core.receipts.get({ executionId })`, signed with the read key (scope `core:read`).

The handler records every execute under the permit's `executionId`:

1. It claims the id: a `pending` receipt, stored before the action runs.
2. It runs the action.
3. It settles the receipt before it sends the response: `applied` (with `result`, the data the execute answered, and `resultHash`, `sha256:<hex>` over canonical JSON) or `failed` (with the same `{ code, message }` the wire carried, never the app's internal message).

| `core.receipts.get` answers | Means                                                   | Foreman reads it as |
| --------------------------- | ------------------------------------------------------- | ------------------- |
| `applied`                   | The action ran and returned.                            | succeeded           |
| `failed`                    | The action threw (or its input was invalid).            | failed              |
| `pending`                   | Still running, or the process died before it recorded.  | still unknown       |
| `not_applied`               | No receipt. Final only after Foreman's 5-minute window. | not found           |

A second execute with the same id never runs the action again. It gets the stored result or error, `ARKI_ADMIN_E018` while the receipt is `pending`, or `ARKI_ADMIN_E010` when the id belongs to another action. A store that cannot take the claim refuses the execute with `ARKI_ADMIN_E017` before the action runs. A store that cannot settle is logged; the true answer still goes out and the receipt stays `pending`.

An action that ran but returned data its own schema rejects (`ARKI_ADMIN_E005`) did apply: it is recorded `applied` with `result: null`.

**Plain app: `kvReceiptStore(kv, { namespace })`** (`@arki/admin/server` or `./receipts`). Takes the claim with `setIfNotExists`, then keeps the receipt with `set`. Receipts live 30 days by default (`ttlSeconds`); less than Foreman's 300-second window throws `ARKI_ADMIN_E014`. Keep each action atomic: an action that throws after a partial write is still recorded `failed`. `namespace` is the app's audience (`slug:environment`, e.g. `pizzeria:prod`) and is part of every key, so apps or environments sharing one KV cannot read each other's receipts. It is required; a value that is not an audience throws `ARKI_ADMIN_E014`.

**DOT app with a journal: `journalReceiptStore(...)`** (`@arki/journal/foreman`). Add the table and migrate:

```ts skip="@arki/journal is not a dependency of this package"
// schema.ts
import { foremanReceiptTables } from '@arki/journal/foreman';

export const { receipts: foremanReceipts } = foremanReceiptTables(); // table `foreman_receipts`
```

Then build the store once at boot with the app's `j`, composed `journal`, root `db`, the table and the `meta` its events record. Each claim and settle is a journal event on the `foreman_receipt` entity (`ForemanReceiptClaimed`, `ForemanReceiptSettled`), committed on its own: the claim before the action, the settle before the response.


## Failure behaviour

Expected outcomes come back as failure values: check them with `failure.code`. A mistake in your setup throws an `AdminError` with a code from `ADMIN_ERROR_CODES`: match the code, never the message. The signed client (`createForemanClient`), the Coolify clients, `fetchFleetSnapshot` and `parseWebhookHint` return failures and do not throw.

| Export                     | Code                          | When it happens, and what to do                                                                           |
| -------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------- |
| `AdminUnauthenticated`     | `admin.unauthenticated`       | The request failed authentication. The app log names the failed check.                        |
| `AdminScopeDenied`         | `admin.scope_denied`          | The signed scopes do not cover the permission of the read or action.                          |
| `AdminWritesDisabled`      | `admin.writes_disabled`       | The app runs with `FOREMAN_WRITES=off`, so it refuses every execute.                          |
| `AdminStaleApproval`       | `admin.stale_approval`        | The approval pinned a different action contract than the app runs now.                        |
| `AdminUnknownCapability`   | `admin.unknown_capability`    | No route, read or action with that id on the app, or no resource at that Coolify path.        |
| `AdminReceiptsUnavailable` | `admin.receipts_unavailable`  | An execute was refused before it ran, because no receipt could be recorded.                   |
| `AdminExecutionInProgress` | `admin.execution_in_progress` | An execute with this execution id is still running, or stopped before it recorded an outcome. |
| `AdminInvalidRequest`      | `admin.invalid_request`       | The input does not match the schema of the read or action.                                    |
| `AdminProtocolUnsupported` | `admin.protocol_unsupported`  | The other side does not speak the protocol version this side needs.                           |
| `AdminTargetMismatch`      | `admin.target_mismatch`       | A response did not prove it came from the expected target, so the client refused it.          |
| `AdminUnreachable`         | `admin.unreachable`           | The target or Coolify could not be reached, or answered a redirect or server error.           |
| `AdminInvalidOutput`       | `admin.invalid_output`        | A response is outside the contract: not protocol JSON, or a shape that fails its schema.      |
| `AdminHandlerFailed`       | `admin.handler_failed`        | The app's own read, preview or execute code failed. Details stay in the app's log.            |
| `AdminModuleRefused`       | `admin.module_refused`        | The app refused with an error its module declared. Its code and HTTP status are in `data`.    |
| `AdminError` | `ARKI_ADMIN_E001`, `ARKI_ADMIN_E002`, `ARKI_ADMIN_E003` | Thrown. A module, read, action, signal or panel breaks the contract, repeats an id, or names a read or action that does not exist. Fix the field the message names. |
| `AdminError` | `ARKI_ADMIN_E004`, `ARKI_ADMIN_E005` | Thrown. Input does not match its schema, or app code returned data its output schema rejects. Fix the input or the output. |
| `AdminError` | `ARKI_ADMIN_E006` | Thrown. No Web Crypto, so `schemaHash` cannot run. Use a runtime with `globalThis.crypto.subtle`. |
| `AdminError` | `ARKI_ADMIN_E014` | Thrown. Keys, audience or other setup is invalid, including a partial set of `FOREMAN_*` variables. Fix what the message names. |

`adminFailureOfWire(wireCode, detail)` turns an `ARKI_ADMIN_E0NN` wire code back into its failure. It returns `undefined` for a code that is not a protocol code. The other `ARKI_ADMIN_E0NN` codes are the wire form of the failures above. Every code, with its fix, is in the [agent guide](docs/agent-guide.md#errors).


A module can refuse a request with its own coded error. Admin does not need to know what the code means.

```ts skip="the example throws on purpose"
import { moduleError } from '@arki/admin/module';

throw moduleError('ARKI_JOURNAL_E002', 409, 'Job job_1 is not dead.', 'Reload the job and check its state.');
```

Actions may declare a `failures` tuple of canonical `@arki/failure` definitions and return those failures from `execute`. `runExecute` preserves the original failure and its exact inferred type. The dispatcher validates failures with the canonical serializer, records a failed receipt, and returns the failure code and HTTP status; it hides server messages and private causes. Undeclared or invalid failures become a supervised defect.

`moduleError(code, status, message, remediation)` takes the module's own `code`, an HTTP `status` from 400 to 599, a `message` and a one-sentence `remediation`. A literal status outside 400 to 599 does not compile. Any other status outside that range, or an empty code, throws `ARKI_ADMIN_E014`. Server error messages stay private. A plain `Error` answers `ARKI_ADMIN_E015` and its text stays in the app's log. `isModuleError(error)` and the `ModuleError` type are exported from `@arki/admin/module`.

The dispatcher answers a `ModuleError` with the module's own status and code, and the client reads them back. A failed receipt keeps both, so a lost answer settled later through `core.receipts.get` still says `ARKI_JOURNAL_E002`, not a generic code. The wire and receipt `code` is therefore a string: one of `ADMIN_ERROR_CODES`, or a module's own. `@arki/journal/foreman` (`ARKI_JOURNAL_E001` to `E005`) and `@arki/queue/foreman` (`ARKI_QUEUE_E014` to `E016`) use it.

`redactSecrets` also lives in `@arki/admin/module`. A module runs error text through it before it reaches the wire.


`createFleetHandler` answers a provider error as `502 { "error": "snapshot_failed" }` and a snapshot outside the contract as `500 { "error": "invalid_snapshot" }`. The cause goes to the log (`DEBUG=arki:admin:fleet`), never to the caller.

## Schemas and helpers

These are for callers that build or check protocol messages themselves.

| Export | Import path | Use |
| --- | --- | --- |
| `describeModule` | `@arki/admin/module` | Returns a module as JSON: JSON Schemas for every input and output, and a `schemaHash` per read, action and signal. |
| `moduleDescriptionSchema`, `readDescriptionSchema`, `signalDescriptionSchema`, `panelDescriptionSchema` | `@arki/admin/module` | Parse a module, a read, a signal and a panel as an app's manifest reports them. Foreman uses them, because the wire is untrusted. |
| `riskClassSchema` | `@arki/admin/module` | How dangerous a capability is: `read`, `low`, `medium` or `high`. |
| `jsonValueSchema`, `jsonObjectSchema` | `@arki/admin/module` | Accept any JSON value, or any JSON object. |
| `settledReceiptSchema`, `storedReceiptSchema` | `@arki/admin/receipts` | An applied or failed receipt, or also a pending one. |
| `signRequest` | `@arki/admin/client` | Signs one request envelope. `createForemanClient` uses it for every call. |

## Public imports

| Import | What it gives you | Optional peer |
| --- | --- | --- |
| `@arki/admin` | The fleet snapshot schemas, types and constants (protocol 1). | none |
| `@arki/admin/module` | Define a module with its reads, actions and signals, and refuse with `moduleError`. | none |
| `@arki/admin/core` | `withCoreModules`: the health, manifest and receipts modules every target serves. | none |
| `@arki/admin/env` | Read the `FOREMAN_*` variables into a config. | none |
| `@arki/admin/server` | The app's route and handler, and the nonce stores. | none |
| `@arki/admin/receipts` | Receipt schemas and `kvReceiptStore`. | none |
| `@arki/admin/pg` | A Postgres store for nonces and receipts. | `drizzle-orm` |
| `@arki/admin/client` | Foreman's side: the signed client and `generateForemanKeyPair`. | none |
| `@arki/admin/dot` | `foreman()`, an entrypoint for a Dot feature. | none |
| `@arki/admin/http` | `fleetRoutes`, the old protocol 1 route `/api/fleet`. Only for apps that still serve it. | `@arki/http` |
| `@arki/admin/panels` | The answer shapes of the generic screens Foreman bundles. | none |
| `@arki/admin/connections/coolify` | A read-only client for Coolify (the hosting dashboard), for apps that show deploy state in Foreman. | none |

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                   | When                                                                               | Attributes                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `admin.action.execute` | each approved execute this app runs, from the receipt claim to the settled receipt | `admin.action`, `admin.receipt` (`applied`, `failed`, `pending`, `replayed`, `unclaimed`), `failure.code` on failure |

Under `foreman()` or `@arki/http` the span sits under the request's `http.request` span. The input, the result, the execution id, the approver and keys are never attributes.

Metrics: `admin.executions` (counter; `action`, `receipt`, `outcome`).

Not instrumented: signature checks, the manifest, reads and previews (read-only answers; the transport's `http.request` span covers them); `fetchFleetSnapshot` and the client (a `fetch` call, which the app's HTTP instrumentation owns).


## Limits

- One proposal covers 1 target by default (`DEFAULT_MAX_TARGETS`). An action can raise `maxTargets` to at most 5 (`MAX_TARGETS_LIMIT`).
- A receipt lives 30 days by default. A `ttlSeconds` below 300 (Foreman's receipt window) throws `ARKI_ADMIN_E014`.
- `moduleError` takes an HTTP status from 400 to 599. Any other status throws `ARKI_ADMIN_E014`.


## Documentation

- [Agent guide](docs/agent-guide.md): tasks, step by step, and the error table.
- [Runtime support](docs/runtimes.md).
- [llms.txt](llms.txt): the map for agents.
- [CHANGELOG](CHANGELOG.md).

## Support

Report bugs and ask questions at https://github.com/arki-labs/arki/issues.

## License

MIT
