/**
 * @arki/ai - Comprehensive AI, RAG, and Vector Search Library
 * Provides reusable AI infrastructure for all Arki projects
 */

// Core types and interfaces
export type {
  VectorScrollPage,
  VectorSearchProvider,
  VectorSearchResult,
  SearchMode,
  SearchResult,
  SearchSettings,
  RAGServiceConfig,
  StreamingHandler,
  RAGConfig,
  DocumentChunk,
  CacheEntry,
  AnalyticsEvent,
} from './types.js';

// Error handling
export {
  AIError,
  EmbeddingError,
  VectorSearchError,
  GenerationError,
  ValidationError,
  ConfigurationError,
  ToolOutputError,
  AIUsageError,
  AI_ERROR_CODES,
  isAIError,
  getErrorMessage,
} from './errors.js';
export type { AIErrorCode } from './errors.js';

// Expected failures, returned (not thrown)
export {
  AllProvidersFailed,
  BudgetExceeded,
  Cancelled,
  CIRCUIT_OPEN_REASONS,
  CircuitOpen,
  ConnectionLost,
  ContentFiltered,
  FlowNodeFailed,
  FlowStepLimitReached,
  FlowTimedOut,
  IncompleteGeneration,
  InputBlocked,
  InvalidOutput,
  isProviderFailure,
  KeywordSearchUnavailable,
  NoProviderConfigured,
  PROVIDER_FAILURES,
  PROVIDER_PROBLEMS,
  ProviderFailed,
  ProviderUnauthorized,
  ProviderUnavailable,
  RateLimited,
  UngroundedOutput,
  VectorStoreUnavailable,
} from './failures.js';
export type { ProviderFailure } from './failures.js';

// Input validation
export {
  qdrantConfigSchema,
  vectorProviderConfigSchema,
  searchSettingsSchema,
  searchOptionsSchema,
  ragServiceConfigSchema,
  aiServiceConfigSchema,
  generationOptionsSchema,
  documentSchema,
  documentsSchema,
  chatMessageSchema,
} from './validation-schemas.js';
export {
  // Types
  type QdrantConfig,
  type VectorProviderConfig,
  type SearchOptions,
  type AIServiceConfig,
  type GenerationOptions,
  type Document,
  type ChatMessage,
} from './validation.js';

// Vector search providers and interfaces
export {
  QdrantVectorProvider,
  MockVectorProvider,
  createVectorSearchProvider,
  createVectorIndex,
  runVectorReconciliation,
  ROW_CAP_PER_RUN,
  TOMBSTONE_CAP_PER_RUN,
  type VectorIndex,
  type VectorIndexOptions,
  type MismatchedRow,
  type OrUnavailable,
  type ReconcileCaps,
  type ReconcileCounts,
  type ReconcileDeps,
  type ReconcileRow,
  type ReconcileStore,
  type TombstoneStore,
  type VectorPointPayload,
  type VectorProviderType,
  type VectorSearchConfig,
  type QdrantSearchFilter,
} from './vector-search/index.js';

// Semantic search service and utilities
export {
  SemanticSearchService,
  SearchAnalyticsCollector,
  InMemorySearchCache,
  RedisSearchCache,
  type SemanticSearchConfig,
  type KeywordSearchProvider,
  type SearchAnalytics,
  type SearchMetrics,
  type SearchCache,
  type RedisSearchClient,
  searchAnalyticsExportSchema,
  type SearchAnalyticsExport,
} from './semantic-search/index.js';

// AI service utilities and providers
export {
  // OpenAI and Anthropic services
  OpenAIService,
  type OpenAIServiceConfig,
  type StreamOptions,
  AnthropicService,
  type AnthropicServiceConfig,
  type AnthropicStructuredOptions,
  type CallUsage,
  type SystemPart,
  // Local-first LLM service (default per @arki/ai/AGENTS.md LAW 1)
  OllamaService,
  type OllamaServiceConfig,
  type OllamaGenerationOptions,
  // New LLM provider services
  GroqService,
  createGroqService,
  type GroqServiceConfig,
  GoogleService,
  createGoogleService,
  type GoogleServiceConfig,
  MistralService,
  createMistralService,
  type MistralServiceConfig,
  OpenRouterService,
  createOpenRouterService,
  type OpenRouterServiceConfig,
  // Provider router for multi-provider rotation and fallback
  ProviderRouter,
  createProviderRouter,
  createDefaultProviderRouter,
  type ProviderRouterConfig,
  type ProviderRouterFailure,
  type ProviderRouterStreamOptions,
  type ResolvedLanguageModel,
  // Common LLM types
  type LLMProvider,
  type ProviderConfig,
  type ProviderHealth,
  type ProviderResult,
  type Message,
  type GenerateOptions,
  // Provider-agnostic factory and interface
  createLLMProvider,
  DEFAULT_ANTHROPIC_MODEL,
  LLM_PROVIDERS,
  resolveLlmModel,
  resolveLlmProvider,
  type Generation,
  type GenerationUsage,
  type LLMProviderConfig,
  type LLMProviderName,
  type LLMProviderWithUsage,
  type StructuredLLMProvider,
  type StructuredResultOptions,
  // Provider check
  DEFAULT_PROBE_TIMEOUT_MS,
  probeLLMProvider,
  type ProbeOptions,
  type ReadyProvider,
  // One model over several routes: local first, fallback on outage, region filter, spend hooks
  createModelRouter,
  type ModelRoute,
  type ModelRouterOptions,
  type PlannedModelCall,
  type SpentModelCall,
} from './ai-service/index.js';

// Environment configuration
export { env } from './env.js';

// Higher-level AI capabilities (provider-agnostic, schema-validated)
export {
  classifyIntent,
  type ClassifiedIntent,
  type IntentType,
  nameCluster,
  type ClusterName,
  type ClusterNamingContext,
  type ClusterType,
  analyzeContent,
  ContentAnalysisSchema,
  type ContentAnalysis,
  type ContentCategory,
  type ContentType,
  type EntityType,
  type ImportanceLevel,
  classifyConnection,
  type ConnectionClassification,
  type ConnectionType,
} from './capabilities/index.js';

// Flow orchestration utilities
export {
  Flow,
  FlowError,
  createFlow,
  type FlowConfig,
  type FlowEvent,
  type FlowFailure,
  type FlowNode,
} from './orchestration/index.js';

// Agent-runtime adapter layer (swappable tool-loop backends behind one neutral contract).
// P0 ships the AI-SDK backend; Mastra/LangGraph/TanStack adapters follow the same interface.
// See docs/arki/research/ai/adapter-layer-proposal.md
export {
  createAiSdkRuntime,
  defineAgentTool,
  fetchRuntimeEventStream,
  initialRuntimeUiState,
  readRuntimeEventStream,
  RUNTIME_FAILURES,
  runtimeEventReducer,
  toAiSdkToolSet,
  toRuntimeEventStreamResponse,
  type AgentRuntime,
  type RuntimeFailure,
  type AgentTool,
  type AgentToolExecuteOptions,
  type AiSdkRuntimeOptions,
  type RuntimeEvent,
  type RuntimeToolCall,
  type RuntimeUiState,
  type RuntimeUiStatus,
  type RuntimeUsage,
  type ToolFailure,
  type ToolLoopInput,
} from './runtime/index.js';

// Cost management utilities
export {
  // Types
  type BudgetConfig,
  type BudgetLimits,
  type BudgetPeriod,
  type CircuitBreakerState,
  type CircuitState,
  type CostCircuitConfig,
  type CostEstimate,
  type ModelPricing,
  type Price,
  type PriceBasis,
  type PricedCall,
  type KVStore,
  type SpendMetadata,
  type SpendRecord,
  type StandardBudgetPeriod,
  // Constants
  BUDGET_PERIODS,
  CIRCUIT_STATES,
  LLM_PRICING,
  DEFAULT_PRICING,
  DEFAULT_BUDGET_LIMITS,
  DEFAULT_CIRCUIT_CONFIG,
  BUDGET_PERIOD_DURATIONS,
  // Classes
  CostEstimator,
  BudgetManager,
  CostCircuitBreaker,
  UserCircuitBreakerManager,
  // Instances
  costEstimator,
  // Factory functions
  createCostEstimator,
  createBudgetManager,
  createCostCircuitBreaker,
  createUserCircuitBreakerManager,
  // Utility functions
  getModelPricing,
  hasKnownPricing,
  calculateLLMCost,
  priceOf,
  isLocalProvider,
  LOCAL_PROVIDERS,
  PRICE_BASES,
  estimateTokens,
  estimateTokensFromWords,
  getSupportedModels,
  getModelsByProvider,
} from './cost/index.js';
