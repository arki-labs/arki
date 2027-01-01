---
'@arki/env': patch
---

`import '@arki/env/node/register'` now throws `EnvError` with code `ARKI_ENV_E001` when the env files cannot be loaded. It is still an `Error`, with the same problem list and the `EnvFilesFailed` failure as its `cause`. `ENV_ERROR_CODES`, `EnvErrorCode` and `EnvError` are exported from `@arki/env`, `@arki/env/core` and `@arki/env/node`. `src/laws.test-d.ts` proves the laws the types hold.

no demo impact: only a failed boot load reaches the new code, and it still stops the process.
