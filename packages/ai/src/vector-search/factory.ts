/**
 * Factory for creating Vector Search Providers
 */

import type { EmbeddingSpace } from '@arki/embeddings';

import { invariant } from '@arki/failure';

import type { VectorSearchProvider } from '../types.js';
import type { QdrantConfig } from '../validation.js';
import { debugVector } from '../debug.js';
import { MockVectorProvider } from './providers/mock.js';
import { QdrantVectorProvider } from './providers/qdrant.js';

export type VectorProviderType = 'mock' | 'qdrant';

export type VectorProviderConfig = {
  type: VectorProviderType;
  /** The embedding space every vector in the store belongs to; its `dimensions` sizes the collection. */
  space: EmbeddingSpace;
  config?: unknown; // Provider-specific config
};

export type QdrantProviderConfig = {
  type: 'qdrant';
  config: QdrantConfig;
} & VectorProviderConfig;

export type MockProviderConfig = {
  type: 'mock';
  config?: never;
} & VectorProviderConfig;

export type ProviderConfig = QdrantProviderConfig | MockProviderConfig;

/**
 * Factory function to create vector search providers
 */
export function createVectorProvider<TMetadata = Record<string, unknown>>(
  config: ProviderConfig,
): VectorSearchProvider<TMetadata> {
  debugVector.debug('[Factory] Creating vector search provider (type: {type})', { type: config.type });

  switch (config.type) {
    case 'qdrant': {
      // The type makes `config` required for qdrant, so a missing one is a bug in the caller's types.
      invariant(config.config, () => 'createVectorProvider: the qdrant provider needs a config');
      debugVector.debug('[Factory] Initializing Qdrant provider');
      return new QdrantVectorProvider<TMetadata>(config.config, { space: config.space });
    }

    case 'mock': {
      debugVector.debug('[Factory] Initializing Mock provider');
      return new MockVectorProvider<TMetadata>({ space: config.space });
    }

    default: {
      // Type-safe exhaustive check
      const _exhaustive: never = config;
      void _exhaustive; // Mark as used
      debugVector.debug('[Factory] Unknown provider type');
      invariant(false, () => 'createVectorProvider: unknown provider type');
    }
  }
}

/**
 * Helper function to create a Qdrant provider
 */
export function createQdrantProvider<TMetadata = Record<string, unknown>>(
  config: QdrantConfig,
  space: EmbeddingSpace,
): QdrantVectorProvider<TMetadata> {
  debugVector.debug('[Factory] Creating Qdrant provider via helper function');
  return new QdrantVectorProvider<TMetadata>(config, { space });
}

/**
 * Helper function to create a Mock provider for testing
 */
export function createMockProvider<TMetadata = Record<string, unknown>>(
  space: EmbeddingSpace,
): MockVectorProvider<TMetadata> {
  debugVector.debug('[Factory] Creating Mock provider via helper function');
  return new MockVectorProvider<TMetadata>({ space });
}
