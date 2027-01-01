---
'@arki/chat-ui': patch
---

`useToolRegistry` outside a `ToolRegistryProvider` now throws `ChatUiError` with code `ARKI_CHAT_UI_E001`. It is still an `Error` with the same message text. `CHAT_UI_ERROR_CODES`, `ChatUiErrorCode` and `ChatUiError` are exported from `@arki/chat-ui/tool-registry`. `ToolComponent`'s `status` now reads `ToolCallStatus` (the same union). `src/laws.test-d.ts` proves the laws the types hold.

no demo impact: only a missing provider reaches the new code, and it still throws.
