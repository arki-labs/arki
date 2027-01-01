import { describe, expect, it } from 'vitest';

import { UnexpectedDefect } from '@arki/failure';

import { createLLMProvider } from './ai-service/factory.js';
import {
  AI_ERROR_CODES,
  AIError,
  AIUsageError,
  ConfigurationError,
  EmbeddingError,
  GenerationError,
  ValidationError,
  VectorSearchError,
  isAIError,
} from './errors';
import { createFakeLLMProvider } from './testing/index.js';

describe('AIError family', () => {
  it('gives each subclass its own code so a caller can branch without parsing the message', () => {
    expect(new EmbeddingError('x').code).toBe('EMBEDDING_ERROR');
    expect(new VectorSearchError('x').code).toBe('VECTOR_SEARCH_ERROR');
    expect(new GenerationError('x').code).toBe('GENERATION_ERROR');
    expect(new ValidationError('x').code).toBe('VALIDATION_ERROR');
    expect(new ConfigurationError('x').code).toBe('CONFIGURATION_ERROR');
  });

  it('keeps the cause and survives instanceof after transpilation', () => {
    const cause = new Error('socket closed');
    const error = new GenerationError('failed', cause);
    expect(error.cause).toBe(cause);
    expect(error).toBeInstanceOf(AIError);
    expect(isAIError(error)).toBe(true);
    expect(isAIError(new Error('plain'))).toBe(false);
  });
});

/** `anthropic` takes no `baseURL`. */
const anthropicWithBaseUrl = () => createLLMProvider({ provider: 'anthropic', baseURL: 'https://example.test/v1' });

describe('AIUsageError codes', () => {
  it('throws ARKI_AI_E001 when a provider that takes no baseURL gets one', () => {
    // WHY: agents fix errors by code; a plain Error gave them only the message.
    expect(anthropicWithBaseUrl).toThrow(AIUsageError);
    expect(anthropicWithBaseUrl).toThrow(AIError);
    expect(anthropicWithBaseUrl).toThrow(
      expect.objectContaining({ code: AI_ERROR_CODES.baseUrlProvider, remediation: expect.stringContaining('baseURL') }),
    );
    expect(() => createLLMProvider({ provider: 'openai', model: 'x', baseURL: 'https://example.test/v1' })).not.toThrow();
  });

  it('throws ARKI_AI_E002 when think or contextLength goes to a provider other than Ollama', () => {
    expect(() => createLLMProvider({ provider: 'openai', model: 'gpt-4o-mini', contextLength: 8192 })).toThrow(
      expect.objectContaining({ code: 'ARKI_AI_E002' }),
    );
    expect(() => createLLMProvider({ provider: 'ollama', model: 'x', contextLength: 8192 })).not.toThrow();
  });

  it('gives a fake model call with no scripted answer ARKI_AI_E003', async () => {
    const llm = createFakeLLMProvider({ answers: ['only one'] });
    expect(await llm.generateText('first')).toBe('only one');
    const extra = await llm.generateText('second');
    expect(UnexpectedDefect.is(extra) && extra.cause).toMatchObject({ code: AI_ERROR_CODES.unscriptedCall });
  });
});
