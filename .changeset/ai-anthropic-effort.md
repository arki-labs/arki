---
'@arki/ai': patch
---

`AnthropicService.generateStructuredData` and `generateStructuredDataFromMessages` take an optional `effort` (`low`, `medium`, `high`, `xhigh`, `max`, typed from the Anthropic SDK). It sets how much a model thinks before it answers. Models that cannot turn thinking off, such as Sonnet 5.5, spend most of their output on it at the default `high`, so a lower effort makes a call faster and cheaper. Without it nothing changes.

no docs impact: the option is described by its JSDoc.
no demo impact: no demo calls Anthropic structured generation.
