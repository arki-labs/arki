---
"@arki/ai": minor
---

`GenerateOptions` gets `telemetry?: { functionId }`. The id names the call's `gen_ai` span (`gen_ai.agent.name`), so a trace can tell one AI call from another. Left unset, the name stays `<provider>.<operation>`, so nothing changes for existing callers. The type is the AI SDK's own `TelemetryOptions['functionId']`. `metadata` is not offered: AI SDK 7's `TelemetryOptions` has no such field.

`classifyConnection(textA, textB, provider, config, options)` takes the same `telemetry` in a fifth argument. The internal `aiTelemetry` helper now takes `(defaultFunctionId, telemetry)`; it is not exported from the package, so nothing outside `@arki/ai` changes.

no docs impact beyond the README observability note; no demo impact: additive option.
