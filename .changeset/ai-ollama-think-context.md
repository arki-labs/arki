---
'@arki/ai': minor
---

`createLLMProvider` takes `think` and `contextLength` for the Ollama provider, as `OllamaService` already does. `think: false` stops a thinking model (qwen, gemma) from reasoning before a structured answer, which cost minutes per call on extraction; `contextLength` sends `num_ctx`, so a long prompt is not cut to the daemon's default window. Any other provider refuses both.

docs: `docs/reference.md` names the two options.
no demo impact: no demo builds an Ollama provider with these options.
