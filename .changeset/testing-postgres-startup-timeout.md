---
'@arki/testing': minor
---

`postgres({ startupTimeoutMs })` sets how long the Postgres container may take to pass its health check. The default stays 120 000 ms (Testcontainers' default); a heavily loaded machine can pass a longer wait instead of failing the whole run.
