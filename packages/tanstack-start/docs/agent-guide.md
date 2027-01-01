# @arki/tanstack-start for agents

The long form of [llms.txt](../llms.txt). When they disagree, the entry files under `src/` win.

## The model

1. The package wires an Arki app on TanStack Start: router defaults, server entry, error reporting, PWA, devtools, and typed oRPC client utils and hooks.
2. Each `exports` key is one entry. Browser entries and Node entries are separate. The `exports` map says which is which.
3. `createOrpcUtils(contract, client)` builds TanStack Query utils from the contract value. Keys come from oRPC itself, so the cache is shared with `createTanstackQueryUtils`.
4. `useKeysetQuery` pages a list over the `pageInput` / `page` contract of `@arki/contracts`. `useOptimisticMutation` records typed cache edits and runs them with rollback.
5. `startServer(app)` is the server entry of a Dot app. `tanstackStart()` from `./dot` is its entrypoint plugin. `startServer(() => app)` builds the app at boot instead, for an app whose build reads the env.
6. `./vite` holds three Vite plugins that move work from request time to build time.

## Task map

### Use the typed oRPC client

1. Import the contract value from a browser-safe module.
2. Call `createORPCReact(rpcContract, { url })` for a default link, or `createOrpcUtils(rpcContract, client)` with your own link.
3. Read `orpc.posts.create['~op'].name` for an operation's name.

### Page a list with a cursor

1. Call `useKeysetQuery(orpc.posts.list, args)`.
2. Branch on `status`. Call `loadMore(n)` when it is `canLoadMore`.
3. To prime it in a route loader, use `keysetOptions(utils, args)` with `queryClient.infiniteQuery`.

### Edit the cache before the server answers

1. Call `useOptimisticMutation(utils, { apply })`.
2. In `apply`, call `cache.update`, `cache.updateKeyset` or `cache.invalidate`. Do not await.

### Fix a redirect that points at http

1. Call `withForwardedProto(incoming)` once, before the locale middleware.

```ts run
import { withForwardedProto } from '@arki/tanstack-start/server';

const proxied = new Request('http://pizzeria.example/menu', {
  headers: { 'x-forwarded-proto': 'https' },
});

console.log(withForwardedProto(proxied).url);
```

### Add the Vite helpers

1. Add `zodCompiled()` for a compiled zod validator in the server bundle.
2. Pass `codeSplittingOptions: oneChunkPerRoute` to `tanstackStart`.
3. Add `startVite()` when the app uses any `@arki/*` package: it bundles them into the SSR build, because some publish TypeScript source that Node will not load from `node_modules`. It also covers the `/api/fleet` snapshot route.

### Start error reporting

1. Call `initErrorReportingClient({ dsn })` at the top of the client entry, before the router import. It returns at once: the SDK loads after the page's `load` event and an idle moment, and errors from before that (through `captureException` or uncaught) are kept, up to 50, and sent when it loads.
2. Call `initErrorReportingServer({ dsn })` at the top of the server entry, before other imports.
3. Report a caught error with `captureException(error, hint)` from `./error-reporting/bridge`. It returns the event id, or `undefined` when error reporting is off. An error kept while the SDK loads gets its id at once and is sent under it later, so an error page can show the id as its reference.
4. A view transition the browser skipped is never sent. When a second transition starts (a second click, a page change during an animation), the browser rejects the first one's `ready` promise with an `AbortError` that names the transition, and TanStack Router does not catch it. The page still updated, so it is not a bug. Other `AbortError`s and other transition errors are still sent.

### See why a request failed in development

1. Create `devTrace()` when `NODE_ENV` is not `production`. Add it to `configure()` as a channel next to `stdout`.
2. Pass it to `startServer(app, { trace })` and to `withServerErrorOverlay(handler, { trace })`.
3. Open the failing page. A boot failure or a thrown error shows the cause chain, the fix hint and the request's log lines. Press **Copy for agent** and paste the report.
4. For a request that did not render a page (an oRPC call, a cron), read `GET /__arki/trace` or the devtools "Server trace" tab. Find a request by its `x-request-id` header with `GET /__arki/trace/<id>`.

## Rules that bite

- `startServer({ trace })` throws when `NODE_ENV` is `production`. Pass `undefined` there.

- The contract module must not pull server code. Its schemas ship to the browser.
- A contract key named `key`, `queryOptions` or one with `.` is refused when the utils are built.
- `useKeysetQuery` guards SSR on `loadingFirstPage`, not on `isLoading`.
- `loadMore` does nothing unless `status` is `canLoadMore`. It never rejects.
- Do not use `useOptimisticMutation` and `useOfflineMutation` for one action. The action is sent twice.
- `apply` must be synchronous. An `async` apply, or one that returns a Promise, does not compile.
- Call the error-reporting init before the router and business imports. Order matters.
- `withForwardedProto` trusts `X-Forwarded-Proto` as sent.
- The PWA setup precaches from `.output/public`. Read `precache N entries` in the build log. Zero means the glob found nothing.

## Errors

| Code                              | Meaning                                                         | What to do                                                       |
| --------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| `ARKI_TANSTACK_START_PLUGIN_E001` | The cron mount's `secret()` returned an empty value.            | Set the env var `secret` reads on the server, not at build time. |
| `ARKI_TANSTACK_START_PLUGIN_E002` | `cors()` returned an origin that is not `scheme://host[:port]`. | Remove any path or trailing slash from each origin.              |
| `ARKI_TANSTACK_START_E001`        | `createOrpcUtils` got a client with no procedure the contract has. | Build the client from the same contract.                      |
| `ARKI_TANSTACK_START_E002`        | `isomorphicRpcLink`'s request rpc has no procedure at the path. | Return the server router client of the same contract, or `null`. |
| `ARKI_TANSTACK_START_E003`        | `useOptimisticMutation`'s `apply` is async.                     | Make `apply` a plain function. Do async work in the procedure.   |

The `E001` to `E003` errors are a `TanstackStartError`, which is a `TypeError`. Import `TANSTACK_START_ERROR_CODES` from the root entry and match on `code`. A contract key the utils would shadow is refused by `operations()` from `@arki/contracts`, with its own code.

## Verify

```sh
bun run typecheck
bun run test
bun run test:docs

# In an app that mounts tanstackStart(): the plugin graph, then the booted app's health.
dot explain --json | jq '.data'
dot doctor --json | jq '.data'
```
