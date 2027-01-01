---
'@arki/mcp': patch
---

Every plain throw now has a stable code. `fromRpc` and `fromRouter` throw an `McpTypeError` while they build the tools: `ARKI_MCP_E001` (invalid policy), `E002` (a declared error not from `errorMap`), `E003` (a definition code unlike its key), `E004` (a streaming output), `E005` (a repeated tool name) and `E006` (a lazy router). New exports from `@arki/mcp`: `MCP_ERROR_CODES`, `McpErrorCode` and `McpTypeError`. The same calls throw under the same conditions, and `instanceof TypeError` stays true. Messages now start with the code.

no demo impact: same throw conditions and classes; only codes were added.
