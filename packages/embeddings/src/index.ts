/**
 * `@arki/embeddings`: text → vectors behind one `Embedder` shape. Validated output, failures as
 * values. The root imports no provider SDK, no `process.env` and no `node:*`.
 */
export type {
  CacheStore,
  EmbedInput,
  EmbedMiddleware,
  EmbedOptions,
  Embedder,
  Embedding,
  EmbeddingBatch,
  EmbeddingModel,
  EmbeddingProviderName,
  EmbeddingSpace,
  EmbeddingsLogger,
  Instruction,
  Int8Calibration,
  NativeEmbeddings,
  NativeInput,
  NativeInputsRequest,
  NativeRequest,
  Purpose,
  Quantization,
  TokenCount,
  Usage,
} from './types.js';
export type { EmbedderOptions } from './embedder.js';
export { embedderOptionsSchema } from './embedder.js';
export type { EmbedManyOptions } from './embed.js';
export { embedManyOptionsSchema } from './embed.js';
export { embedOptionsSchema } from './embed.js';
export {
  Cancelled,
  ConfigurationFailure,
  InputTooLong,
  InvalidOutput,
  ModelUnavailable,
  RateLimited,
  SpaceMismatch,
  UnsupportedInput,
  isEmbedFailure,
} from './failures.js';
export type { EmbedFailure } from './failures.js';
/** Stable codes of what this package throws; each has `@fix` and `@verify` in its JSDoc. */
export { EMBEDDINGS_ERROR_CODES, EmbeddingsError } from './errors.js';
/** The code of an `EmbeddingsError`. */
export type { EmbeddingsErrorCode } from './errors.js';
export { isSameSpace, resolveSpace, spaceId } from './space.js';
export { createEmbedder } from './embedder.js';
export { embed, embedMany } from './embed.js';
export { embedStream } from './stream.js';
export type { EmbedStreamOptions } from './stream.js';
export { embedStreamOptionsSchema } from './stream.js';
export {
  E5_INSTRUCTION,
  EMBEDDINGGEMMA_INSTRUCTION,
  EMBEDDINGGEMMA_2_INSTRUCTION,
  GEMINI_EMBEDDING_2_INSTRUCTION,
  NO_INSTRUCTION,
  NOMIC_INSTRUCTION,
  QWEN3_INSTRUCTION,
} from './instructions.js';
export { cosine, l2Normalize, norm, truncate } from './vector.js';
export { calibrateInt8, hamming, quantize, unpackBits } from './quantize.js';
export { countTokens } from './tokens.js';
export { normalizeText } from './normalize.js';
export type { NormalizeTextOptions } from './normalize.js';
export { normalizeTextOptionsSchema } from './normalize.js';
export { withMiddleware } from './middleware.js';
export { withResilience } from './resilience.js';
export { memoryCacheStore, withCache } from './cache.js';
export { withTelemetry } from './telemetry.js';
