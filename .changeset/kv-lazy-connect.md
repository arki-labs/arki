---
'@arki/kv': patch
---

Creating a `KV` no longer opens a Redis connection: the rate-limiter client now connects on first use, as the docs promised.

docs impact: README and `docs/agent-guide.md` describe the connection timing.
no demo impact: no demo shows this.
