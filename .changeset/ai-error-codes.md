---
'@arki/ai': patch
---

Every plain throw now has a stable code. `createLLMProvider` throws an `AIUsageError` with `ARKI_AI_E001` (a `baseURL` with a provider other than `openai` or `ollama`) or `ARKI_AI_E002` (`think` or `contextLength` with a provider other than `ollama`). A `createFakeLLMProvider` model with no answer left throws `ARKI_AI_E003`. `createVectorProvider` checks its config with `invariant` (`ARKI_FAILURE_E008`). New exports from `@arki/ai`: `AI_ERROR_CODES`, `AIErrorCode` and `AIUsageError`. `AIUsageError` extends `AIError` and carries `code` and `remediation`. The same calls throw under the same conditions. Messages now start with the code.

no demo impact: same throw conditions; only codes were added.
