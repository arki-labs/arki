# @arki/mcp

> Turn oRPC procedures into MCP tools that keep their middleware.

Mark some procedures of your oRPC contract as MCP tools. You get tools that an AI client can call, and each call passes the same checks as an HTTP call. Use it when you already have an oRPC API and want an MCP server for it. MCP (Model Context Protocol) is the standard way for an AI client to call your tools.

## Install

```sh
bun add @arki/mcp @orpc/server @orpc/contract zod
# npm install @arki/mcp @orpc/server @orpc/contract zod
```

`@modelcontextprotocol/server` comes with `@arki/mcp`. You use it in the quick start to serve the tools.

## Quick start

This file marks one procedure as a tool, builds the tools, serves them over MCP and lists them with a request.

```ts
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { oc } from '@orpc/contract';
import { createRouterClient, implement } from '@orpc/server';
import { z } from 'zod';

import { asTool } from '@arki/mcp/contract';
import { fromRpc } from '@arki/mcp/orpc';

// 1. A contract procedure, marked as a read-only public tool.
const orderInput = z.object({ id: z.string() });
const orderStatus = asTool(oc.input(orderInput).output(z.object({ status: z.string() })), {
  description: 'Read the status of one pizza order.',
  access: 'public',
  effect: 'read',
});
const contract = { orderStatus };
const root = implement(contract);
const router = root.router({ orderStatus: root.orderStatus.handler(({ input }) => ({ status: `${input.id}: baking` })) });

// 2. The tools. The name is `<feature>_<procedure in snake case>`: `pizzeria_order_status`.
const tools = fromRpc({ feature: 'pizzeria', contract, router }, { client: () => createRouterClient(router) });

// 3. The MCP server. Register each tool by hand; a new server per request lets you bind the caller to that request.
const handler = createMcpHandler(() => {
  const server = new McpServer({ name: 'pizzeria', version: '1.0.0' });
  const tool = tools.pizzeria_order_status;
  server.registerTool(tool.name, { description: tool.description, inputSchema: orderInput }, (args, ctx) =>
    // The host builds this from the real request. None of it comes from the tool arguments.
    tool.invoke(args, { principal: null, signal: ctx.mcpReq.signal, budget: { maxChars: 8000 } }),
  );
  return server;
});

// 4. `handler.fetch` takes a plain Request and returns a Response. Mount it on any HTTP server.
const response = await handler.fetch(
  new Request('http://localhost/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  }),
);
console.log(response.status); // 200
```

Words used above:

- `access`: who may see the tool in a list (`public` or a role). It describes listing only.
- `effect`: what the tool does (`read` or a write kind). Hosts can use it to ask for approval.
- `principal`: the signed-in caller, or `null`.
- `budget`: the most characters one result may hold.
- `ToolCall`: the trusted context for one call (principal, abort signal, budget, an optional `approve` hook). It comes from the host, never from the tool arguments.

## When not to use this

- Your API is not oRPC. `fromRpc` reads contracts; `fromRouter` reads routers without a contract.
- You want a tool to be the security boundary. `access` and `hidden` describe listing. The procedure middleware must still authorize each call.
- You need a ready server with a principal-filtered tool list and OAuth. This package gives callable tools; your app serves them as in the quick start.

## Runtime support

Node, Bun and Deno. Not a browser tab or React Native. Full table: [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Use a router without a contract. `fromRouter` reads the router itself and returns an undeclared 4xx error as `Refused`:

```ts skip="fragment: continues the quick start; needs its router"
import { fromRouter } from '@arki/mcp/orpc';

const tools = fromRouter({ feature: 'pizzeria', router }, { client: () => createRouterClient(router) });
```

Show who the caller is. Build `ToolCall.principal` from the request in the `createMcpHandler` callback, where the quick start has `principal: null`. Your procedure middleware reads it as in an HTTP call.

Ask for approval. Pass `approve` in the `ToolCall`. A tool marked `confirm: 'elicit'` calls it. If the hook is missing or says no, the call fails closed with `ApprovalRequired`.

## Failure behaviour

A tool that refuses a call returns a failure value; it does not throw. `McpTool.run` returns the output or the failure. `McpTool.invoke` turns the same outcome into a `CallToolResult` with `isError: true` and the text `code: message remediation`. `fromRpc` and `fromRouter` throw an `McpTypeError` while they build the tools when a policy is invalid, a declared error is not canonical, a tool name repeats, an output streams or a router is lazy. That is a bug in your set-up. It is a `TypeError` with a stable `code` (`ARKI_MCP_E001` to `ARKI_MCP_E006`, listed in `MCP_ERROR_CODES`) and a `remediation`. Match on the code.

| Failure (import from `@arki/mcp/orpc`) | Code | When | What you do |
| --- | --- | --- | --- |
| `Forbidden` | `mcp.forbidden` | The principal lacks the required access, or the gateway refused it. | Sign in with the right access. |
| `ApprovalRequired` | `mcp.approval_required` | The tool needs approval and the `approve` hook is missing or said no. | Provide the hook, or have the user approve. |
| `InvalidInput` | `mcp.invalid_input` | Input validation refused the arguments. | Fix the arguments. |
| `Cancelled` | `mcp.cancelled` | The call was cancelled through its `signal`. | Stop. |
| `ResultTooLarge` | `mcp.result_too_large` | The text plus the structured content is longer than `maxChars`. | Raise `budget.maxChars`, or return less. |
| `InvalidResult` | `mcp.internal` | The result is not JSON. | Return JSON from the procedure. |
| `Refused` | `mcp.refused` | `fromRouter` only: the procedure threw a 4xx `ORPCError` that it does not declare, such as `NOT_FOUND`. | Read the code and message in its data. |

A declared contract error comes back as its own failure. Any other error becomes a scrubbed `UnexpectedDefect`. A router without a contract throws `ORPCError` by code, so `fromRouter` returns an undeclared 4xx as `Refused` and only a 5xx or a plain throw as a defect.

## Limits

- A result is capped by `ToolCall.budget.maxChars`. A tool `budget` can only be smaller. The size counts the text and the structured content together.
- Streaming outputs are rejected.
- `confirm: 'elicit'` calls the host `approve` hook. The adapter does not claim one-use, durable or replay-safe approval.
- Tool names match `<feature>_<name>`: a lower-case prefix, an underscore, then the rest.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/mcp` | Types only: `Access`, `Effect`, `McpTool`, `ToolCall`, `ToolName`. |
| `@arki/mcp/contract` | `asTool`, which marks a contract procedure as a tool. Safe in a browser. |
| `@arki/mcp/orpc` | `fromRpc` (from a contract), `fromRouter` (from a router), and the failures with `ADAPTER_FAILURES`. |

## Documentation

- [Contract annotations](docs/contracts.md): `asTool`, `fromRpc`, the trusted `ToolCall` and the result envelope.
- [Runtime support](docs/runtimes.md)
- [Agent guide](docs/agent-guide.md): the model, the task map, the rules and the errors.
- [llms.txt](llms.txt): the import map for agents.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version and the failure `code`.
