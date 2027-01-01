/**
 * What the `@arki/ts/testing` helpers throw carries a stable `code`, as a {@link TsError}.
 * Match on the code, never on the message.
 *
 * The helpers are test assertions, so a violation throws and fails the test under any runner.
 * The types never throw: a wrong use of a helper type is a compile error (TS2344, TS2589).
 * This file imports nothing, so it stays portable to every runtime.
 */

/** Stable error codes of `@arki/ts`. */
export const TS_ERROR_CODES = {
  /**
   * `expectImportPure` got no entry paths, so it would pass without checking anything.
   *
   * @fix Pass at least one absolute path of a module to import.
   * @verify bun run test -- src/testing.test.ts
   */
  noEntryPaths: 'ARKI_TS_E001',
  /**
   * `expectImportPure` could not start its subprocess: the runtime is not on `PATH`, or the run hit `timeoutMs`.
   *
   * @fix Install the runtime named in `runtime` (default `bun`) or put it on `PATH`, or raise `timeoutMs`.
   * @verify bun run test -- src/testing.test.ts
   */
  runtimeFailed: 'ARKI_TS_E002',
  /**
   * An import under `expectImportPure` wrote an error to stderr: it read the environment, validated it, or threw at module scope.
   *
   * @fix Read the subprocess output in the message, then move the module-scope work behind `once` or `lazyObject`.
   * @verify bun run test -- src/testing.test.ts
   */
  importNotPure: 'ARKI_TS_E003',
  /**
   * An import under `expectImportPure` did not finish cleanly: the subprocess exited early or with a non-zero code.
   *
   * @fix Remove the `process.exit` or the hanging work at module scope; the exit code is in the message.
   * @verify bun run test -- src/testing.test.ts
   */
  importIncomplete: 'ARKI_TS_E004',
  /**
   * `runtimeImportGraph` met a relative import that resolves to no `.ts` or `.tsx` file.
   *
   * @fix Fix the import path named in the message, or add the missing file.
   * @verify bun run test -- src/testing.test.ts
   */
  unresolvedImport: 'ARKI_TS_E005',
} as const;

/** The code of a {@link TsError}. */
export type TsErrorCode = (typeof TS_ERROR_CODES)[keyof typeof TS_ERROR_CODES];

/** A coded error thrown by the `@arki/ts/testing` helpers. It carries `code` and `remediation`. */
export class TsError extends Error {
  readonly code: TsErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: TsErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'TsError';
    this.code = code;
    this.remediation = remediation;
  }
}
