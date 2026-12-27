# @arki/mcp

## 0.1.4

### Patch Changes

- 5f5e36a: `@arki/mcp/orpc`: `fromRouter({ feature, router }, { context })` serves a router-first oRPC router (no contract) as MCP tools. Each call runs the procedure through `call` from `@orpc/server` with the context the host builds from the trusted `ToolCall`, so every middleware applies as over HTTP. Tools are named `<feature>_<whole path in snake case>`, read `meta.mcp` or a `policy(meta, path)` the app passes, and carry `path` and `procedure`. A new failure, `Refused` (`mcp.refused`), returns an undeclared 4xx `ORPCError` with its code, message and data; `fromRpc` is unchanged. `@orpc/server` is now an optional peer.

  docs: README public imports and failure table, agent guide task "Serve a router-first router", llms.txt by task.
  no demo impact: no demo serves MCP tools.

## 0.1.3

### Patch Changes

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- 2a96ccf: Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.

## 0.1.2

### Patch Changes

- ef1e7b5: oRPC moves to 1.16.5 and TanStack Query to 5.108.2, the versions the apps already run. The whole oRPC family is now pinned exactly: `@orpc/openapi` pins its siblings exactly, so a `^` range on the others let them float to 1.16.6 and installed a second copy of `@orpc/server`, `@orpc/client` and `@orpc/contract` beside it. No docs impact: no API changed. No demo impact: demos take the same catalog.

  no docs impact: no API changed, only dependency versions moved.
  no demo impact: demos take the same catalog.

- 7f4cae3: Stop publishing type-test files (`src/**/*.test-d.ts`). The `!src/**/*.test.*` exclude does not match them, because the name is `.test-d.ts`, not `.test.ts`.

  no docs impact: only the published file list in package.json changed.
  no demo impact: no runtime file changed, only what the package ships.

## 0.1.1

### Patch Changes

- 744896d: Add the README standard sections, `AGENTS.md` and an agent guide, and state that the package is published.
- 53d25f7: The README has an `## Observability` section: no spans of its own, because the app's oRPC instrumentation already spans each tool call. No code change.

## 0.1.0

### Minor Changes

- 2c57c1c: RPC error maps retain their original failure definitions for exact revival by another contract adapter. Use `rpcFailureDefinitions` to read these references; wire JSON remains unchanged.

  Add reusable browser-safe action contracts, server execution ownership and scoped
  OpenTelemetry helpers. Native RPC/HTTP adapters parse and encode once while
  sharing canonical failures and explicit exposure, principal and approval policies.

  Breaking: HTTP boundaries and auth policies return typed canonical failure values;
  update callers that inspect legacy strings or expect thrown refusals. Retry
  ownership is explicit. MCP adds browser-safe contract annotations and callable
  tools that reuse the gateway's typed native client, preserve canonical failures,
  and enforce access, approval and result budgets. Hosts provide approval authority;
  the full MCP server and durable confirmation store remain separate work.

### Patch Changes

- e132ad3: Object checks on unknown values now use `is(value, recordSchema)` from `@arki/schema` instead of hand-written `typeof value === 'object'` guards. Behaviour is unchanged.
- f3c95a0: The tool policy in `meta.mcp` is checked by a schema (`mcpPolicySchema`) instead of hand-written guards. Calls refused before the gateway (forbidden, approval required, cancelled) leave a debug log on `arki:mcp`. `@arki/log` and `zod` are now dependencies.
