import type { StandardSchemaV1 } from '@arki/schema';
import { z } from '@arki/contracts';
import { is } from '@arki/schema';

/**
 * Custom error classes for @arki/ai
 */

/**
 * Base error class for all AI-related errors. Read `code` to tell them apart.
 * @fix Read `code` and `cause`, then fix the call or the configuration that the subclass names.
 * @verify bun run test -- src/errors.test.ts
 */
export class AIError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public override readonly cause?: unknown
  ) {
    super(message);
    this.name = 'AIError';
    Object.setPrototypeOf(this, AIError.prototype);
  }
}

/**
 * Error thrown when embedding generation fails
 * @fix Check the embedding provider's key, model and dimensions, and that the service answers.
 * @verify bun run test -- src/errors.test.ts
 */
export class EmbeddingError extends AIError {
  constructor(message: string, cause?: unknown) {
    super(message, 'EMBEDDING_ERROR', cause);
    this.name = 'EmbeddingError';
    Object.setPrototypeOf(this, EmbeddingError.prototype);
  }
}

/**
 * Error thrown when vector search operations fail
 * @fix Check that the vector store (for example Qdrant at `QDRANT_URL`) is up and the collection exists.
 * @verify bun run test -- src/errors.test.ts
 */
export class VectorSearchError extends AIError {
  constructor(message: string, cause?: unknown) {
    super(message, 'VECTOR_SEARCH_ERROR', cause);
    this.name = 'VectorSearchError';
    Object.setPrototypeOf(this, VectorSearchError.prototype);
  }
}

/**
 * Error thrown when AI generation fails
 * @fix Check the provider's key and model, and that the service (for example Ollama) answers.
 * @verify bun run test -- src/errors.test.ts
 */
export class GenerationError extends AIError {
  constructor(message: string, cause?: unknown) {
    super(message, 'GENERATION_ERROR', cause);
    this.name = 'GenerationError';
    Object.setPrototypeOf(this, GenerationError.prototype);
  }
}

/**
 * Error thrown when input validation fails
 * @fix Read `validationErrors`, then change the input so each field passes its schema.
 * @verify bun run test -- src/errors.test.ts
 */
export class ValidationError extends AIError {
  constructor(
    message: string,
    public readonly validationErrors?: { field: string; message: string }[]
  ) {
    super(message, 'VALIDATION_ERROR');
    this.name = 'ValidationError';
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

/**
 * Error thrown when API configuration is invalid
 * @fix Set the environment variable or option the message names, then start again.
 * @verify bun run test -- src/errors.test.ts
 */
export class ConfigurationError extends AIError {
  constructor(message: string) {
    super(message, 'CONFIGURATION_ERROR');
    this.name = 'ConfigurationError';
    Object.setPrototypeOf(this, ConfigurationError.prototype);
  }
}

/**
 * A tool returned a result that does not match its `output` schema. The runtime throws it in
 * place of the result, so the model never sees the bad value.
 * @fix Change the `execute` of the named tool so its result matches its `output` schema.
 * @verify bun run test -- src/runtime/ai-sdk-runtime.test.ts
 */
export class ToolOutputError extends AIError {
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(
    /** The tool's name. */
    readonly tool: string,
    /** What the output schema rejected. */
    readonly issues: readonly StandardSchemaV1.Issue[],
  ) {
    super(
      `Tool "${tool}" returned a result that does not match its output schema: ${issues.map(issue => issue.message).join('; ')}`,
      'TOOL_OUTPUT_ERROR',
    );
    this.name = 'ToolOutputError';
    this.remediation = `Change the execute of tool "${tool}" so it returns a value that matches its output schema.`;
    Object.setPrototypeOf(this, ToolOutputError.prototype);
  }
}

/** Stable codes of the {@link AIUsageError}s `@arki/ai` throws when it is called or set up the wrong way. */
export const AI_ERROR_CODES = {
  /**
   * `createLLMProvider` got a `baseURL` with a provider that cannot use one. Only `openai` and `ollama` take a `baseURL`.
   *
   * @fix Drop `baseURL`, or set `provider` (or `LLM_PROVIDER`) to `openai` or `ollama`.
   * @verify cd packages/ai && bun run vitest run src/errors.test.ts
   */
  baseUrlProvider: 'ARKI_AI_E001',
  /**
   * `createLLMProvider` got `think` or `contextLength` with a provider other than Ollama. Only Ollama reads them.
   *
   * @fix Drop `think` and `contextLength`, or set `provider` (or `LLM_PROVIDER`) to `ollama`.
   * @verify cd packages/ai && bun run vitest run src/errors.test.ts
   */
  ollamaOnlySetting: 'ARKI_AI_E002',
  /**
   * A fake model from `createFakeLLMProvider` got more calls than its `answers` list holds. The code under test made a
   * call the test did not expect.
   *
   * @fix Add an answer for each call the code should make, or fix the code so it stops making the extra call.
   * @verify cd packages/ai && bun run vitest run src/errors.test.ts
   */
  unscriptedCall: 'ARKI_AI_E003',
} as const;

/** The code of an {@link AIUsageError}: one of the values of {@link AI_ERROR_CODES}. */
export type AIErrorCode = (typeof AI_ERROR_CODES)[keyof typeof AI_ERROR_CODES];

/** What to do about each {@link AIErrorCode}, in one sentence. */
const USAGE_REMEDIATION: Readonly<Record<AIErrorCode, string>> = {
  ARKI_AI_E001: 'Drop baseURL, or use the openai or ollama provider.',
  ARKI_AI_E002: 'Drop think and contextLength, or use the ollama provider.',
  ARKI_AI_E003: 'Script one answer per expected call, or stop the code under test from making the extra call.',
};

/**
 * A coded mistake in how `@arki/ai` is called or set up: an option that does not fit the provider, or a test
 * fake with too few answers. It is a bug in the caller, so it is thrown. It extends
 * {@link AIError}, so `isAIError` holds; `code` is one of {@link AI_ERROR_CODES} and `remediation` says what to do.
 */
export class AIUsageError extends AIError {
  /** Stable machine-readable code, one of {@link AI_ERROR_CODES}. */
  declare readonly code: AIErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: AIErrorCode, message: string) {
    super(`${code}: ${message}`, code);
    this.name = 'AIUsageError';
    this.remediation = USAGE_REMEDIATION[code];
    Object.setPrototypeOf(this, AIUsageError.prototype);
  }
}

/**
 * Type guard to check if error is an AIError
 */
export function isAIError(error: unknown): error is AIError {
  return error instanceof AIError;
}

/** Anything with a string `message`: an `Error`, a failure, or a plain object from a foreign library. */
const withMessage = z.object({ message: z.string() });

/**
 * Safe error message extraction
 */
export function getErrorMessage(error: unknown): string {
  if (is(error, withMessage)) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'An unknown error occurred';
}

/**
 * Error logging interface (to be implemented by consumer)
 */
export type ErrorLogger = {
  logError(error: AIError): void;
  logWarning(message: string, context?: Record<string, unknown>): void;
}