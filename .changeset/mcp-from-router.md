---
'@arki/mcp': patch
---

`@arki/mcp/orpc`: `fromRouter({ feature, router }, { context })` serves a router-first oRPC router (no contract) as MCP tools. Each call runs the procedure through `call` from `@orpc/server` with the context the host builds from the trusted `ToolCall`, so every middleware applies as over HTTP. Tools are named `<feature>_<whole path in snake case>`, read `meta.mcp` or a `policy(meta, path)` the app passes, and carry `path` and `procedure`. A new failure, `Refused` (`mcp.refused`), returns an undeclared 4xx `ORPCError` with its code, message and data; `fromRpc` is unchanged. `@orpc/server` is now an optional peer.

docs: README public imports and failure table, agent guide task "Serve a router-first router", llms.txt by task.
no demo impact: no demo serves MCP tools.
