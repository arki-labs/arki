---
'@arki/ai': patch
---

`AnthropicService.generateStructuredData` and `generateStructuredDataFromMessages` take an optional `onUsage` callback. It is called once for every call the provider answered with a `CallUsage`: the AI SDK's own `LanguageModelUsage` (input, output, cache read and cache write tokens), the id of the model that served the answer, and the provider's response id. An answer that did not match the schema, or was cut off, was billed too, so it is reported even though the call returns a failure. A call that got no answer (a local rate limit, a network or HTTP error) is not reported. Use it to record what each call cost. The two methods now share one exported options type, `AnthropicStructuredOptions`. Without the option nothing changes.

no docs impact: the option and its type are described by their JSDoc.
no demo impact: no demo calls Anthropic structured generation.
