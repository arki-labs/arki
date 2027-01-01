---
'@arki/tanstack-start': minor
---

An `apply` passed to `useOptimisticMutation` or `optimisticMutationOptions` that returns a Promise (an `async` apply) no longer compiles, so law 4 is held by the types. The error names the law. A sync apply still infers as before, and may return any other value. A function already typed `=> void` that is async anyway is still refused at run time (`ARKI_TANSTACK_START_E003`). `OptimisticOptions` gains a fourth type parameter, `TApplied`, which defaults to `void` and is inferred.

Upgrade: docs/upgrades/0.6.1-to-0.7.0.md
no demo impact: no demo uses an async apply.
