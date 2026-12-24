---
'@arki/ai': patch
---

`generateConversation` and `streamConversation` on the Google, Groq, Mistral and OpenRouter services now send `options.systemPrompt` to the model, as the OpenAI and Anthropic services already did. Before, they dropped it, so callers had to put a `system` message in `messages`, which AI SDK 7 rejects.

no docs impact: the README does not describe the conversation methods; `GenerateOptions.systemPrompt` is documented in its type.
no demo impact: no demo calls `generateConversation` or `streamConversation`.
