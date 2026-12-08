---
'@arki/ai': patch
---

`OllamaService` takes `contextLength` (Ollama's `num_ctx`). Without it the daemon loads recent models at their full trained context, so a 23 GB model reserves about 27 GB and two models evict each other; batch jobs with short prompts can now load them small.
