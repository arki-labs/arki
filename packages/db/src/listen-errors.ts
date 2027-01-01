/**
 * Mistakes in how `listenOnPool` (`@arki/db/pg`) is set up are thrown with a stable `code`.
 * Match on the code, never on the message.
 *
 * These are bugs in the calling code (an option of your own), so they are thrown when the
 * listener is built, not returned. A listener that cannot start is a returned failure instead:
 * `ListenUnavailable`.
 */

/** Stable error codes of the Postgres listener of `@arki/db/pg`. */
export const DB_LISTEN_ERROR_CODES = {
  /**
   * `listenOnPool` got a `retryMs` or `healthMs` that is not a positive, finite number of milliseconds.
   *
   * @fix Pass a number above 0, such as `retryMs: 1000`, or leave the option out for its default.
   * @verify bun run test -- src/pg-listen.test.ts
   */
  invalidDuration: 'ARKI_DB_LISTEN_E001',
} as const;

/** The code of a {@link DbListenError}. */
export type DbListenErrorCode = (typeof DB_LISTEN_ERROR_CODES)[keyof typeof DB_LISTEN_ERROR_CODES];

/**
 * A coded mistake in the options of `listenOnPool`. It is a `RangeError`, so `instanceof RangeError`
 * checks written before the codes still hold.
 */
export class DbListenError extends RangeError {
  readonly code: DbListenErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: DbListenErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'DbListenError';
    this.code = code;
    this.remediation = remediation;
  }
}
