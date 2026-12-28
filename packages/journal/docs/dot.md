# Dot

Use the journal inside a Dot app (Dot is the arki app framework, package `@arki/dot`).

Contents:

  - [A `defineFeature` feature](#a-definefeature-feature)


`@arki/journal/dot` connects the journal to an `@arki/dot` app. It exports two adapters, one infra unit for projections and one application contribution. `@arki/dot` is an optional peer. The core entry never imports it.

- `journal(...)`: the infra part, for `.infra()`. It publishes `services.journal`, so features can write through it.
- `journalWorker(...)`: the only entrypoint, for `.entrypoints()`. It runs effects, taps and async projections between `start` and `stop`. With `jobs` it also runs queue rows.
- `journalProjections(...)`: a feature's projections, for its `.infra(...)`.
- `journalHandlers(core, { effects, taps, workflows })`: a feature's reactions, for its `.usecases(factories, …)`. An effect is application code, not an entrypoint.
- `needsOf((_: Deps) => ['mailer'])`: the deps an effect, tap or workflow picks from its feature, typed from the selector's parameter.

**Not a Dot app.** List the handlers in one `journal.root.ts`. Start and stop the worker yourself.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// src/journal.root.ts — the one place that lists handlers.
export const journal = j.compose({ projections: [customerStats], effects: [orderMail], services: { mailer } });

// src/server.ts
const worker = journal.worker(db);
await worker.start();
// On shutdown:
await worker.stop();
```

**Dot app.** Each feature lists its own projections with `journalProjections` and its own reactions with `journalHandlers`. The app lists its features once, in `.features([...])`. Both adapters read that list. There is no root file.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// src/features/orders/feature.ts
export const core = defineFeature('orders')
  .needs({ mailer: mailerInfra.provides.mailer }) // typed handle; service<Mailer>() also works
  .infra(journalProjections(customerStats));
export const orders = core.usecases({}, journalHandlers(core, { effects: [orderMail(core)] })).entrypoints();

// src/app.ts
export const app = defineApp('shop')
  .infra(db())
  .infra(mailer())
  .infra(journal({ j }))
  .features([orders, billing])
  .entrypoints(journalWorker());

// The gateway binds the door once per request, in its context factory. A procedure calls `context.run`.
const run = services.journal.bind(services.db, { actorId: user.id });
await run(payOrder, input);
```

- `journal(...)` boots before the features. It reads their `journalProjections` and `journalHandlers` declarations, not their booted services, so a feature can `need` the journal and write through it, even in its own `boot`.
- `journal({ j })` has typed handles before any app is built. Name the journal once, `const appJournal = journal({ j })`, mount it with `.infra(appJournal)`, and need it by handle: `.needs({ journal: entrypointOnly(appJournal.provides.journal) })`. `Provided<typeof appJournal.provides.journal>` is the composed journal's type.
- This works because a write never needs an effect's services. A write runs the inline projections, which get only the transaction, and queues each effect's job. The journal is composed with `services: 'worker'`. `journalWorker()` gives each effect and tap its services when it runs it.
- `journal(...)` needs the root database under the `db` key. A transaction there is a compile error.
- `journalWorker()` starts one worker on `start` and stops it on `stop`. Each app that mounts it gets its own worker, also when two apps share one `journalWorker()` value. Options: `pollMs`, `batchSize`, `leaseSeconds`, `listen`, `taps`, `jobs`. `jobs` is a `JobsSource`: it names the services the runner needs and builds a `JobRunner` once the features have booted. `@arki/queue/dot` ships one, `outboxJobs({ needs, context })`. A `jobs` source adds a `<job>.consume` action per job to the worker's manifest, under the unit `journal-worker`. A process that serves no worker still writes. Its jobs wait for a process that serves one.
- An effect picks its deps with `needsOf((_: Deps) => keys)`: a need that is not `entrypointOnly`, a private infra service or a domain service of the feature that lists it. A dep the feature lacks is a compile error. A missing service fails that feature's boot, and the message names it.
- Two features may use the same need name for two different services. Each effect gets the service of its own feature.
- Every effect is an action in the app manifest (`binding: 'journal'`, id `<name>.run`). Projections are never listed: they run inside the write.
- Two features with the same projection, effect, tap or workflow name fail the boot. The message names the duplicate and both features.
- A feature without `journalHandlers` adds nothing. That is allowed.
- An app that composed its journal itself passes it: `journal({ journal })`. Serve `journalWorker()` if it has effects, taps or async projections. Feature declarations are not read in this mode.
- A second journal uses Dot's `rename`: `rename(journal({ journal: reports }), { journal: 'reportsJournal' }, 'reports-journal')`.
- A task or a workflow step runs a command with `ctx.run` in both modes. It needs no closure over the journal.

### A `defineFeature` feature

A feature declares its handlers by layer. The journal reads them from the feature value before anything boots and folds them into one declaration per feature, so `journal(...)` and `journalWorker()` work as above.

Application code is organised by business behaviour. A behaviour file in `usecases/` holds the decision (the command) and the reactions it owns:

```text
orders/
  model/order.ts             event schemas, the entity and its fold
  usecases/place-order.ts    placeOrder (the command) and sendReceipt (its effect)
  infra/placed-count.ts      the read-model projection
  entrypoints/procedures.ts  transport: context.run(placeOrder, input)
  feature.ts
```

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// usecases/place-order.ts
export const placeOrder = j.command('orders.place', placeOrderInput, { writes: [OrderPlaced] }, async (input, { write }) => {
  const written = await write(order, input.id, () => [OrderPlaced({ customerId: input.customerId, total: input.total })]);
  return isFailure(written) ? written : { id: input.id };
});

// reactions/send-receipt.ts — `import type { Deps }` only, so there is no import cycle.
import type { Deps } from '../feature';

export const sendReceipt = j.effect('send-receipt', order, needsOf((_: Deps) => ['mailer']), {
  OrderPlaced: (event, { mailer, signal }) =>
    mailer.sendReceipt({ orderId: event.entityId, idempotencyKey: `receipt:${event.id}`, signal }),
});

// entrypoints/procedures.ts — a procedure runs a command; no command list.
export const procedures = (impl: typeof rpcImplementer) => ({
  place: impl.place.use(asActor).handler(({ context, input, errors }) => orThrowCommand(context.run(placeOrder, input), errors)),
});

// feature.ts
export const core = defineFeature('orders')
  .needs({
    db: entrypointOnly(database.provides.db),
    journal: entrypointOnly(appJournal.provides.journal),
  })
  .infra(mailer, journalProjections(placedCount)); // projections keep read models: infra

export type Deps = DepsOf<typeof core>; // the stage before `.usecases()`: what a reaction may ask for

const logic = core.usecases({}, journalHandlers(core, { effects: [sendReceipt] }));
export const rpcImplementer = implement(ordersRpcContract).with(logic);
export const orders = logic.entrypoints(rpc(ordersRpcContract, rpcImplementer, procedures));
```

- `journalProjections(...projections)` is an infra unit that boots nothing; its unit is `<feature>/journal-projections`.
- `journalHandlers(core, { effects, taps, workflows })` is an application contribution, the second argument of `.usecases(factories, …)`. It binds once, at the feature's boot, to what a usecase sees: the needs that are not `entrypointOnly`, the private infra and the domain services. It is never a `context.usecases` member, so a procedure cannot call an effect.
- `needsOf((_: Deps) => ['mailer'])` picks the deps. Its types come from the selector's annotation, with no type arguments. `needsOf` calls the selector once to read the keys and never reads its argument. An `entrypointOnly` key or a key the feature lacks is a compile error. A key missing at runtime fails the feature's boot and names the key.
- A reaction file is a plain exported value: `export const sendReceipt = j.effect(…)`. It imports `Deps` as a type only, so the feature may import it in either order.
- A domain service types its deps from the `.infra()` stage, never from `Deps`. It is part of `Deps`, so TypeScript reports TS7022 on the feature.
- A task that runs a command names a system actor: `ctx.run(cmd, input, { actorId: 'system' })`.
- `journalWorker()` is the only journal entrypoint. Entrypoints still see only the usecases and the `entrypointOnly` needs.
- Duplicate names are refused across features, naming both.
- A reaction that serves several behaviours gets its own business-named file in `usecases/`. A reaction that crosses features belongs to the consuming feature. Keeping a command and its reactions in one file assigns ownership. It never limits who subscribes, and it never implies one transaction.

**The event map.** `dot explain --as event-map` prints, per event, who writes it, then what folds, projects, reacts to, starts or waits for it. Each line gives the timing, the owner feature, the deps and the retry policy:

```text
OrderPlaced
  written by command place-order  [orders: orders/entrypoints/rpc.ts]
  fold order  [same transaction]
  projection order-count  [same transaction]  owner orders
  effect send-receipt  [after commit, at least once]  owner orders; deps mailer; retry default, 7 retries
  workflow checkout@1 starts  [after commit, at least once]  owner payments; deps none; retry per step
  workflow reserve-stock@1 starts  [same transaction]  owner payments; deps none; retry per step
```

After the events, the text lists each workflow's command nodes (with their `undo`) and event waits, each procedure file with the commands it imports, and the files the scan could not read.

Most of the map comes from declarations when the app is configured: the `writes` of each command, the fold, the projections, the handlers' events, `startOn` with its timing, and a workflow's `.command` and `.waitFor` nodes. Nothing is collected at runtime. Commands are not registered anywhere (a procedure imports one and calls `context.run(command, input)`), so the `entrypoint to command` edges come from a scan:

- The scan reads every file under an `entrypoints` folder below `src/features`, relative to the folder `dot` runs in. Pass `journal({ j, entrypointRoot: 'src/modules' })` for another root. Test, spec and `.d.ts` files are skipped.
- It reads each file's relative `import` statements (`import type` is skipped), imports those modules, and keeps the exports that are journal commands (a `name`, a `writes` list of events and a `handler`). A named import keeps those names, a namespace import keeps every export.
- A command that is imported and never called still gets an edge. A path alias or a package specifier is not followed. A module that fails to import is listed under "Not scanned" and the rest of the map is drawn.
- A workflow `.step` that calls `ctx.run` cannot be drawn. The workflow node lists its `.step` names as `opaqueSteps`, and the text prints them. Use a `.command` node for a command that must show on the map.
- The scan needs `node:fs`, so it lives in the Node-only entry `@arki/journal/event-map`. The portable `@arki/journal/projection` has the types, `render` and `eventMapMermaid`.

**The console page.** `dot dev` serves the same graph as an "Event map" page (the journal registers its projection with `console: { title: 'Event map' }` and `@arki/journal/event-map` exports `consolePage`). It draws commands, events, then reactions, workflows and waits from left to right, with the entrypoint files that call each command at the far left. Click a node to see its owner feature, timing, delivery, deps, retry policy and entrypoint files, and to highlight the edges in and out. Filter by feature, search by name, and read the scan's `problems` in a box above the map. It works offline. `dot explain --as event-map --page --json` returns the HTML in `data.page`. The page is drawn from the document `dot explain --as event-map` prints, so the two cannot disagree.

With `--json` the output is one graph for the whole app: `nodes` (`event`, `entity`, `projection`, `effect`, `tap`, `workflow`, `feature`, `command`, `entrypoint`) and `edges` that read subject to object (`writes`, `folds`, `projects`, `reacts`, `waits-for`, `runs`, `calls`, `owned-by`), each edge to an event with its `timing` and `delivery`, and each workflow edge with its `node`, `label` and `undo`. A workflow without `startOn` is listed under "Started by no event".

**The Mermaid file.** `eventMapMermaid(document)` draws the same graph as `flowchart LR` text, in an order that depends only on the graph. Keep the file in your docs and let a test hold it fresh:

```ts skip="fragment: part of a test, with an app and its manifest in scope"
import { checkEventMapFile, project } from '@arki/journal/event-map';
import { eventMapMermaid } from '@arki/journal/projection';

it('keeps docs/event-map.mmd fresh', async () => {
  const mermaid = eventMapMermaid(await project(configured.manifest));
  const checked = await checkEventMapFile({
    file: 'docs/event-map.mmd',
    mermaid,
    update: process.env['EVENT_MAP_UPDATE'] === '1',
  });
  expect(checked).toEqual({ state: 'fresh' });
});
```

A stale file fails the test and the report shows the diff (`checked.diff`). To regenerate, run `EVENT_MAP_UPDATE=1 bun run test`; the run that writes the file still fails, so an update never passes in CI. Commit the new file.

**The actor.** `actorRun(select)` from `@arki/journal/orpc` is a middleware that adds `context.run`, the journal's runner bound to the request's database and actor. The app's `select` says who the actor is; the journal assumes no session shape.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// core/orpc.ts
export const asActor = actorRun((context: { session: Session | null; journal: AppJournal }) => {
  if (!context.session) throw new ORPCError('UNAUTHORIZED');
  return { actorId: context.session.user.id };
});

// a procedure, after the feature's bind(core) put `journal` and `db` on the context
export const pay = o.pay.use(asActor).handler(({ context, input }) => context.run(payOrder, input));
```

The procedure must have `journal` and a `db` the journal can write through on its context, or `.use(asActor)` does not compile. Binding the actor is not authorization: the command still checks what the actor may do.
