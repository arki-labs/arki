/**
 * Mistakes and dead ends that `@arki/embeddings` throws carry a stable `code`.
 * Match on the code, never on the message.
 *
 * Almost every outcome of this package is a returned failure (see `./failures.ts`).
 * A throw happens only where the caller's interface has no room for a failure value,
 * such as the `@arki/testing/ai` judge embedder that `fromArkiEmbedder` returns.
 */

/** Stable error codes of `@arki/embeddings`. */
export const EMBEDDINGS_ERROR_CODES = {
  /**
   * The embedder behind `fromArkiEmbedder` returned a failure, and the judge embedder of `@arki/testing/ai` can only return vectors, so the failure is thrown. The error's `cause` is the failure value.
   *
   * @fix Read `error.cause.code` and fix that failure: start or pull the model, wait out a rate limit, or pass the judge an embedder that works offline such as `fakeEmbedder`.
   * @verify bun run test -- src/testing/testing.test.ts
   */
  judgeEmbedFailed: 'ARKI_EMBEDDINGS_E001',
} as const;

/** The code of an {@link EmbeddingsError}. */
export type EmbeddingsErrorCode = (typeof EMBEDDINGS_ERROR_CODES)[keyof typeof EMBEDDINGS_ERROR_CODES];

/** A coded error thrown by `@arki/embeddings`. It carries `code`, `remediation` and, when a failure caused it, that failure as `cause`. */
export class EmbeddingsError extends Error {
  readonly code: EmbeddingsErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: EmbeddingsErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'EmbeddingsError';
    this.code = code;
    this.remediation = remediation;
  }
}
