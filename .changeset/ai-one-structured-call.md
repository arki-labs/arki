---
'@arki/ai': minor
---

Typed JSON has one call: `generateStructuredResult(prompt, schema, options?)`. It returns `{ value, usage, provider, model }` or a returned `ProviderFailure` (`ai.rate_limited`, `ai.invalid_output` for broken JSON or a schema mismatch, `ai.incomplete`, `ai.content_filtered`, `ai.provider_failed`, `ai.cancelled` and the rest). `generateStructuredData` is removed from `StructuredLLMProvider`, `createLLMProvider`, `createModelRouter`, the fake provider and the `OllamaService`, `OpenAIService` and `AnthropicService` classes; those three classes gain `generateStructuredResult` with the call's token usage. `StructuredLLMProvider` now declares `generateStructuredResult` (with `tools` and `maxSteps`), so a hand-written provider implements that method instead. The `StructuredGenerator` class and the `@arki/ai/ai-service/structured-generation` import path are removed; its schemas stay as `CommonSchemas` in `@arki/ai/zod`. Telemetry spans and rate-limiter keys named `*.generateStructuredData` are now `*.generateStructuredResult`.

Upgrade: docs/upgrades/0.5.0-to-0.6.0.md
