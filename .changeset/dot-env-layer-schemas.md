---
"@arki/dot": patch
---

`dot env check`, `ls`, `set`, `encrypt` and `run` now find the env schema of an app whose env files sit at its root and whose layers each declare part of it. Without `--schema`, and with no `src/env.ts` or `env.ts` in the app folder, they read every `<layer>/src/env.ts` one folder down (`backend/`, `start/`, `worker/`) and merge the keys. Before, they found no schema in that layout, so `check` passed a plaintext `secret()` value in a tracked file. A layer that fails to import is reported in the `schema_unavailable` finding; the other layers still count.

no demo impact: no demo runs `dot env` on a layered app.
