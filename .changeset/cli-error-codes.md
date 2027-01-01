---
'@arki/cli': patch
---

Every plain throw now has a stable code. `defineCli` throws a `CliTypeError` for a mistake in the program: `ARKI_CLI_E001` (an input that is not an object schema), `E002` (`args` names a missing key), `E003` (an input key that is a global flag), `E004` (an array positional before the last one) and `E005` (an alias used twice at one level). `--input-file -` with no `io.stdin` is still returned as `cli.invalid_input`, and its issue message now starts with `ARKI_CLI_E006`. New exports from `@arki/cli`: `CLI_ERROR_CODES`, `CliErrorCode` and `CliTypeError`. The same calls throw under the same conditions, `instanceof TypeError` stays true, and messages now start with the code. `AGENTS.md` tags the laws the types hold, and `src/laws.test-d.ts` proves them.

no demo impact: same throw conditions and classes, exit codes and envelope unchanged; only codes were added.
