---
'@arki/ai': minor
---

`@arki/ai/testing`: `fakeToolCall(toolName, input)` scripts a step where the fake model calls a tool instead of answering. The tool runs for real, and the next scripted answer is the next step. Each `FakeCall` now also lists the `tools` the model was offered and the `toolResults` it saw, so an app can test an agent run (which tool it chose, what came back) without a real model.

docs: the `@arki/ai/testing` row in the package README names `fakeToolCall`.
no demo impact: no demo scripts tool calls.
