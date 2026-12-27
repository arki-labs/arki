# @arki/log

> Structured logging for every JavaScript runtime, with no dependencies.

`@arki/log` writes log records with named fields, and sends them where you choose. Libraries only log. Your app configures logging once, in its entry file. Importing the package does nothing.

> **Read this first.** Until your app calls `configure()`, nothing is printed below `warn`. If `log.info(...)` shows nothing, you have not configured logging yet. The quick start shows the setup.

## Install

```sh
bun add @arki/log
# or
npm install @arki/log
```

The core has no peers. Only `@arki/log/otel` needs `@opentelemetry/api` and `@opentelemetry/api-logs`; install them when you use it.

## Quick start

Configure once, then log. This prints one line, and the password never reaches it.

```ts run
import { configure, getLogger, redact } from '@arki/log';
import { stdout } from '@arki/log/node';

configure({
  channels: { stdout: stdout() },
  default: { level: 'info', channels: ['stdout'] },
  processors: [redact(['password'])],
});

getLogger('app:auth').info('user {userId} signed in', { userId: 'u_1', password: 'secret' });
// prints a line with userId u_1 and the password censored
```

Before `configure()` runs, only `warn` and above are kept (the first 64 records), and they are written when `configure()` runs.

## When not to use this

- You need log shipping, rotation or retention. Use a sink that hands records to your platform, or a log agent.
- You need a logger that ends the process. `fatal` only writes.
- You want console output with no setup. An unconfigured app writes nothing below `warn`.

## Runtime support

Runs on Node, Bun, Deno, browsers and React Native (Hermes). `@arki/log/node` needs Node-compatible modules. Tested versions are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

A real app: read the level from the environment, keep context across `await`, and turn some categories down.

```ts
import { configure, getLogger, redact } from '@arki/log';
import { asyncContext, fromEnv, stdout } from '@arki/log/node';

export const logging = configure(
  {
    ...fromEnv(), // LOG_LEVEL=debug, DEBUG=arki:kv:*
    context: asyncContext(),
    resource: { 'service.name': 'checkout', 'service.version': '1.4.0' },
    channels: { stdout: stdout() },
    default: { level: 'info', channels: ['stdout'] },
    categories: { arki: { level: 'warn' } },
    processors: [redact(['password', 'headers.authorization'])],
  },
  { owner: import.meta.url }, // a dev server that runs this module again replaces the setup
);

getLogger('arki:kv').debug('connecting to {host}', { host: 'db.example.com' });
```

Test what your code logs (needs `vitest`): see Testing below. Keep records in memory instead of printing, in your own test:

```ts run
import { createLogging, memorySink, redact } from '@arki/log';

const logging = createLogging();
const sink = memorySink();
logging.configure({
  channels: { memory: sink },
  default: { level: 'info', channels: ['memory'] },
  processors: [redact(['password'])],
});
logging.getLogger('app:auth').info('user {userId} signed in', { userId: 'u_1', password: 'secret' });
console.log(sink.records.length); // 1
```

### Which one to use

- `getLogger(category)`: get a logger. Use it everywhere.
- `log.with({ ... })`: bind fields to one logger.
- `log.child('name')`: add a part to the category.
- `log.to('channel')`: send the next records to one channel only.
- `log.withTrace({ traceId, spanId })`: stamp a trace id on one logger.
- `withContext({ ... }, fn)`: add fields to every record made inside `fn`, including across `await` (needs `asyncContext()`).
- `shareContext`: pass the same context to several loggers or processes.

## Loggers and categories

- `getLogger('arki:kv')` returns a logger for a `:`-separated category. Loggers obey a `configure()` that runs later.
- `log.child('redis')` extends the category: `arki:kv:redis`.
- `log.with({ pool: 'main' })` returns a logger with bound fields. The original is unchanged.
- `log.withTrace({ traceId, spanId })` stamps a trace on every record.
- `log.to('audit')` sends the next records to those channels only.
- A category uses the rule of its nearest configured ancestor (`arki:kv:redis` → `arki:kv` → `arki` → `default`). A rule replaces, it never adds, so no record is written twice.

## Levels

Six levels with OpenTelemetry severity numbers: `trace` 1, `debug` 5, `info` 9, `warn` 13, `error` 17, `fatal` 21. Methods: `trace`, `debug`, `info`, `warn`, `error`, `fatal`, `log(level, template, fields?)` and `isEnabled(level)`. `fatal` only writes; it never ends the process.

## Templates and fields

```ts
import { inspect } from 'node:util';

import { getLogger } from '@arki/log';

const log = getLogger('app:orders');
const err = new Error('card declined');
const big = { items: [1, 2, 3] };

log.info('user {userId} signed in', { userId: 'usr_ada' });

const order = log.with({ orderId: 'ord_1' });
order.info('charged {orderId}', { amount: 42 }); // orderId is bound

log.error('payment failed', { error: err }); // `error`, `err` or `cause` becomes record.error
log.error(err); // the template is the error's message
log.debug('state {state}', () => ({ state: inspect(big) })); // runs only when debug is on
log.emit({ level: 'info', eventName: 'payment.accepted', body: { amount: 42 } });
```

A template field with no value is a compile error: `log.info('user {userId} signed in', { user: 'usr_ada' })` does not compile because `userId` is missing.

A failure value from `@arki/failure` is a field like any other: `log.warn('lookup failed', { failure })`. It prints `code`, `message`, `status`, `data` and `remediation`, plus `causes`: the cause chain, nearest first, through nested failures and thrown errors. The list stops at a cycle or after 64 links, the same limit as `findCause`. `@arki/log` knows a failure by its `'~failure'` brand, so it still has no dependencies. `serializeFailure(failure)` returns the same plain fields.

The template is never turned into a string on the hot path. Formatters render it after redaction, so a secret cannot end up in the message text. `{{` and `}}` are literal braces.

A custom formatter can reuse the same rules: `renderTemplate(template, fields)` fills each `{name}` from the fields and leaves a placeholder with no value as `{name}`. `serializeError(error)` turns an `Error` into plain fields: `name`, `message`, `stack`, `code`, its own fields, the `cause` chain and `AggregateError.errors`, with depth and cycles bounded.

## Context

- Bound: `log.with(fields)`.
- Scoped: `await withContext({ requestId }, () => handle(req))`. Async code needs `asyncContext()` from `@arki/log/node` in `configure()`.
- Shared: `shareContext({ region: 'eu-central' })`, app-wide.

## Channels, sinks, formatters, processors

- Core sinks: `consoleSink({ format? })`, `memorySink()`, `lineSink(write, { format? })`.
- Node sinks (`@arki/log/node`): `stdout({ format? })`, `stderr({ format? })`, `file({ path, format? })`. They buffer lines and flush synchronously on process exit.
- Formatters: `json()` (the default), `pretty({ colors? })`, `logfmt()`.
- Processors: `redact(paths, { censor? })`, `maskSecrets(values, { censor? })`, `enrich(fn)`, `dropWhen(predicate)`. `maskSecrets` hides known secret values at any path (pass `secretValues` from `@arki/env/node`); values shorter than 8 characters are not masked. A processor changes a record with `updateRecord(record, changes)`.
- A sink may set its own `level` and `processors`. Logging never throws into the code that logs: a failing sink loses only its own copy, and the failure is reported once on `console.error`.

## Wrappers

- `fingersCrossed(sink, { triggerAt: 'error', captureFrom: 'debug', maxRecords: 200, scope: 'context' })`: keeps records in a ring and writes them only when an error arrives.
- `buffer(sink, { maxRecords, flushIntervalMs, overflow: 'drop-oldest' | 'drop-newest' })`: batches records.
- `deduplicate(sink, { windowMs, key? })`: writes the same record once per window, then a summary.

## The handle

```ts
import { configure, memorySink } from '@arki/log';

const sink = memorySink();
const logging = configure({ channels: { memory: sink }, default: { level: 'info', channels: ['memory'] } });
await logging.flush();
await logging.reconfigure({ channels: { memory: sink }, default: { level: 'debug', channels: ['memory'] } });
await logging.close({ timeoutMs: 5000 }); // flush, close every sink, unconfigured again
```

A second `configure()` throws `ARKI_LOG_E001`; use `reconfigure`. The exception is `configure(config, { owner })` called again with the same `owner`: a dev server (Vite, Nitro) that runs the entry module again after an edit, in the same process, without running its `import.meta.hot` dispose hooks. Pass `{ owner: import.meta.url }` at the entry, and the re-run replaces the setup and makes the old handle stale. `createLogging()` returns a private instance. Declare `interface Register { logging: typeof logging }` in `declare module '@arki/log'` to type-check channel names in `to()`.

Flush, close and retired-sink cleanup are best effort: a failed flush still closes its sink, and each sink cleans up independently. Rejected async writes and deferred descriptor failures are observed without rejecting application work. A close timeout bounds the wait; cleanup continues afterward. Logging does not guarantee record delivery. `withContext` invokes its callback once and preserves its value, promise or thrown error even if the context provider fails.

## Environment

Nothing reads the environment on import. `fromEnv()` from `@arki/log/node` reads, when called:

- `LOG_LEVEL`: the default level.
- `DEBUG`: `arki:kv:*,-arki:kv:noisy` turns matching categories to `debug`; `-` excludes.
- `NO_COLOR`.

## OpenTelemetry (`@arki/log/otel`)

- `otelTrace()`: a trace source for `configure({ trace })` that reads the active span when a record is built.
- `otelSink(loggerProvider)`: sends records to the OpenTelemetry Logs API.

`@opentelemetry/api` and `@opentelemetry/api-logs` are optional peer dependencies.

## Testing (`@arki/log/testing`)

```ts
// Needs vitest in your project: bun add -d vitest
import { test } from 'vitest';

import { getLogger } from '@arki/log';
import { fakeLog } from '@arki/log/testing';

async function refund(input: { amount: number }): Promise<void> {
  getLogger('app:refunds').error('refund over limit {amount}', { amount: input.amount });
}

test('refund over limit alerts', async () => {
  using log = fakeLog(); // captures every category at trace, restores on dispose

  await refund({ amount: 9000 });

  log.assertLogged({ level: 'error', template: 'refund over limit {amount}', fields: { amount: 9000 } });
  log.assertNotLogged({ level: 'warn' });
});
```

## Observability

No spans or metrics: `@arki/log` is the log signal, and a span per record would trace the tracer. `@arki/log/otel` joins records to traces instead:

- `otelTrace()` stamps each record built inside an active span with that span's trace id, span id and trace flags. A record built outside a span carries none.
- `otelSink(provider)` emits each record as an OpenTelemetry LogRecord: severity, the rendered message as the body (or the `emit()` body and event name), the fields plus `log.category`, `log.template` and the resource fields as attributes, the error as the exception, and the trace ids in the record's context, not as attributes.


## Failure behaviour

Logging never throws into the code that logs. A setup mistake (a bug or bad config) throws `LogError`. A failing sink loses only its own copy of the record. Context and trace-provider faults omit their metadata. Failures are reported once per provider on `console.error`; diagnostic failures are contained too.

A setup mistake throws `LogError` with a code and a `remediation`:

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `LogError` | `ARKI_LOG_E001` | `configure()` ran twice, unless both calls pass the same `owner` | Call it once; use `reconfigure()` on the handle |
| `LogError` | `ARKI_LOG_E002` | A rule or `to()` names an undefined channel | Add the channel to `configure({ channels })` |
| `LogError` | `ARKI_LOG_E003` | A level that does not exist | Use one of the six names or a number from 1 to 24 |
| `LogError` | `ARKI_LOG_E004` | `fakeLog()` while another fake is active | Restore the first fake |
| `LogError` | `ARKI_LOG_E005` | `reconfigure()` on a stale handle | Use the handle from the latest `configure()` |

Fix the setup. Do not catch a `LogError` and carry on: the next call fails the same way.

## Limits

- Before `configure()`, only `warn` and above are kept, and only the first 64 records. The 65th early `warn` is lost.
- `configure()` runs once per instance. A second call throws `ARKI_LOG_E001`, unless both calls pass the same `owner`.
- A failure value logged as a field prints at most 64 links of its cause chain, then `[MaxDepth]`. A cycle prints `[Circular]`.
- Async code keeps `withContext` fields only when `asyncContext()` from `@arki/log/node` is in `configure()`.
- `fatal` writes a record. It never ends the process.
- A processor changes a record. It cannot change the template text after formatters render it, so redact fields, not messages.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/log` | The logger, `configure`, `createLogging`, context helpers, levels, processors, formatters, core sinks and wrappers. |
| `@arki/log/node` | Node sinks (`stdout`, `stderr`, `file`), `fromEnv` and `asyncContext`. |
| `@arki/log/otel` | `otelTrace` and `otelSink`, which join records to OpenTelemetry traces and logs. |
| `@arki/log/testing` | `fakeLog`, a fake that captures records in tests. |

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks and rules for agents.
- [Runtime support](./docs/runtimes.md): tested runtimes and versions.
- [Benchmarks](./docs/benchmarks.md): speed against other loggers.
- [Using it in a Dot app](./docs/dot.md): one sentence on `@arki/dot`, then an example.
- [Upgrade 0.1.0 to 0.2.0](./docs/upgrades/0.1.0-to-0.2.0.md): what broke and how to migrate.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).

## License

MIT. See [LICENSE](./LICENSE).
