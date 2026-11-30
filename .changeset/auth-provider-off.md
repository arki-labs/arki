---
"@arki/auth": patch
---

A runtime can turn an enabled social provider off with `providers.<name>: null`. The auth boots without it and logs a warning. Missing or empty credentials still fail at boot with `ARKI_AUTH_E001`, so only a deliberate `null` turns a provider off. The new `auth.capabilities` is what the server serves: its `social` list leaves out the providers turned off, and `supportsIdToken` is `false` for them. Send it to the browser so the UI offers only what works in that environment; `authClient.capabilities` still lists every declared provider. `@arki/auth/zod` adds `socialMethodSchema`, for an oRPC procedure that returns that list.

no demo impact: no demo declares a social provider.
