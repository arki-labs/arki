---
'@arki/queue': minor
---

`initQueue.context` reads the job context type from a function instead of a type argument. `initQueue.context<TContext>()` is gone: write `initQueue.context(createContext)`, where the context type is what `createContext` returns (awaited). Pass the factory the worker builds the context with, or one that names the context, `(context: AppContext) => context`. It is read for its type only and never called. `initQueue.create()` no longer takes a type argument; its context is empty.

Upgrade: docs/upgrades/0.4.2-to-0.5.0.md
