---
'@arki/ts': patch
---

Every plain throw now has a stable code. The `@arki/ts/testing` helpers throw a `TsError`: `ARKI_TS_E001` (`expectImportPure` got no entry paths), `E002` (its runtime did not start), `E003` (an import read the environment or threw), `E004` (an import did not finish cleanly) and `E005` (`runtimeImportGraph` cannot resolve a relative import). New exports from `@arki/ts`: `TS_ERROR_CODES`, `TsErrorCode` and `TsError`. The same calls throw under the same conditions, `TsError` is still an `Error`, and messages now start with the code. `AGENTS.md` tags the law the types hold, and `src/laws.test-d.ts` proves it.

no demo impact: test helpers only; same throw conditions, still an `Error`, only codes were added.
