---
'@arki/ai': patch
---

`generateStructuredResult` with tools now lets the model call them on every provider. The tool steps go without the response format, because Ollama turns that format into a decoding grammar, and a model bound to it could never call a tool. When the model's last answer is already the schema's JSON, that answer is used. Otherwise one more call, bound to the schema with `toolChoice: 'none'`, writes the answer from the conversation. The reported usage covers every call.

docs: agent guide, Rules that bite: tools run without the response format, and the answer may cost one more call.
no demo impact: no demo uses tools with structured output.
