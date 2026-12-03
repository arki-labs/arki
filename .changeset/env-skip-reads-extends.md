---
'@arki/env': patch
---

With validation skipped (`SKIP_ENV_VALIDATION=1`), keys declared by `extends` now read from
`process.env` like the env's own keys. Before, `createEnv` returned only the env's own keys, so an
app read `undefined` for every key its auth, db or kv env declared, and a Docker build stage that
passed such a secret as a build argument still saw it as missing.

no docs impact: the README already says skipped values pass through raw.
no demo impact: no demo builds with validation skipped.
