---
'@arki/ai': patch
---

Add `createModelRouter`: one `LLMProviderWithUsage` over several models in order of preference. The next route answers only when the one before is out (rate limited, down, key refused). `regions` keeps every route outside the allowed regions from ever being called (data residency); none left returns `NoProviderConfigured`. `beforeCall` and `afterCall` hooks let an app check and record spend per call, with `priceOf` of each answer.

Docs: agent guide task "Route between a local and a hosted model", linked from `llms.txt`.
no demo impact: no demo routes between models.
