/**
 * Mistakes in how this package is used are thrown with a stable `code`.
 * Match on the code, never on the message.
 *
 * A malformed suite is a `SpecError` and a run that cannot finish is a `BenchRunError`; these
 * codes cover the rest. Bad samples and run options are thrown as a {@link BenchRangeError} (a
 * `RangeError`), a metric value of the wrong type as a {@link BenchTypeError} (a `TypeError`), and a
 * failed case or an internal fault as a {@link BenchError}. All three carry `code` and `remediation`.
 */

/** Stable error codes of `@arki/bench`. */
export const BENCH_ERROR_CODES = {
  /**
   * `summarize`, `summarizeValues`, `compareBlocks`, `compareMedians` or `compareRuns` got no samples, or a sample whose time, count or value is not a finite number in range.
   *
   * @fix Pass at least one sample, with `ns` ≥ 0 and `ops` > 0 (or finite values), as a run produces them.
   * @verify bun run test -- src/core/stats.test.ts
   */
  invalidSamples: 'ARKI_BENCH_E001',
  /**
   * A run option is out of range: a `budget` field, `timeoutMs`, or `processes`.
   *
   * @fix Use the range the message names, or leave the option out to use the profile's default.
   * @verify bun run test -- src/core/engine.test.ts
   */
  invalidRunOption: 'ARKI_BENCH_E002',
  /**
   * A `metric` case's `collect()` returned something that is not a finite number ≥ 0.
   *
   * @fix Return the cost as a finite number ≥ 0 (a metric is a cost: lower is better).
   * @verify bun run test -- src/core/engine.test.ts
   */
  invalidMetricValue: 'ARKI_BENCH_E003',
  /**
   * A case threw, rejected or hung on an input while it was checked or timed.
   *
   * @fix Fix the case so it runs on every input, or raise `timeoutMs` for slow async work. The `cause` holds the original error.
   * @verify bun run test -- src/core/engine.test.ts
   */
  caseFailed: 'ARKI_BENCH_E004',
  /**
   * An internal check of `@arki/bench` failed. This is a bug in the package, not in your suite.
   *
   * @fix Report the command and the suite as an issue on `arki-labs/arki`.
   * @verify bun run test
   */
  internal: 'ARKI_BENCH_E005',
} as const;

/** The code of a {@link BenchError}, {@link BenchRangeError} or {@link BenchTypeError}. */
export type BenchErrorCode = (typeof BENCH_ERROR_CODES)[keyof typeof BENCH_ERROR_CODES];

/** A coded failed case or internal fault of `@arki/bench`. */
export class BenchError extends Error {
  readonly code: BenchErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: BenchErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'BenchError';
    this.code = code;
    this.remediation = remediation;
  }
}

/** A coded sample or run option out of range. It is a `RangeError`. */
export class BenchRangeError extends RangeError {
  readonly code: BenchErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: BenchErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'BenchRangeError';
    this.code = code;
    this.remediation = remediation;
  }
}

/** A coded value of the wrong type. It is a `TypeError`. */
export class BenchTypeError extends TypeError {
  readonly code: BenchErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: BenchErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'BenchTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}
