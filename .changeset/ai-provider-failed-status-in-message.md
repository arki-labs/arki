---
'@arki/ai': patch
---

`ProviderFailed`'s message names the HTTP status when the provider answered with one: `anthropic/claude-sonnet-5-5 could not answer (HTTP 400)`. Before, a request the provider rejected and an outage logged the same line, so a log could not show that retrying would not help. The code and the data (`status`) are unchanged.

no docs impact: the agent guide's failure table already describes `ai.provider_failed`; its row now mentions the status.
no demo impact: no demo shows this failure's message.
