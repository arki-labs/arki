'use client';

import * as React from 'react';

import type { ToolCallStatus } from './types.js';
import { CHAT_UI_ERROR_CODES, ChatUiError } from './errors.js';

type ToolComponent = React.ComponentType<{
  args: Record<string, unknown>;
  result: unknown;
  status: ToolCallStatus;
}>;

type ToolRegistryContextValue = {
  getComponent: (toolName: string) => ToolComponent | undefined;
  register: (toolName: string, component: ToolComponent) => void;
}

const ToolRegistryContext = React.createContext<ToolRegistryContextValue | null>(null);

/**
 * Creates a tool registry — a mapping of tool names to React components.
 *
 * This is the "Generative UI" pattern: when the agent calls a tool,
 * the UI renders a purpose-built widget instead of raw JSON.
 *
 * @example
 * ```tsx
 * const registry = createToolRegistry({
 *   getWeather: WeatherWidget,
 *   searchFlights: FlightResultsCard,
 *   calculateMortgage: MortgageCalculator,
 * });
 *
 * <ToolRegistryProvider registry={registry}>
 *   <Thread runtime={runtime} />
 * </ToolRegistryProvider>
 * ```
 */
function createToolRegistry(tools: Record<string, ToolComponent>): ToolRegistryContextValue {
  const registry = new Map(Object.entries(tools));

  return {
    getComponent: (toolName: string) => registry.get(toolName),
    register: (toolName: string, component: ToolComponent) => {
      registry.set(toolName, component);
    },
  };
}

function ToolRegistryProvider({
  registry,
  children,
}: {
  registry: ToolRegistryContextValue;
  children: React.ReactNode;
}) {
  return <ToolRegistryContext.Provider value={registry}>{children}</ToolRegistryContext.Provider>;
}

/**
 * Access the tool registry to resolve tool names to components.
 *
 * @example
 * ```tsx
 * function ToolCallRenderer({ toolName, args, result, status }) {
 *   const { getComponent } = useToolRegistry();
 *   const Component = getComponent(toolName);
 *   if (Component) return <Component args={args} result={result} status={status} />;
 *   return <ToolCall toolName={toolName} status={status} />;
 * }
 * ```
 */
function useToolRegistry(): ToolRegistryContextValue {
  const context = React.useContext(ToolRegistryContext);
  if (!context) {
    throw new ChatUiError(
      CHAT_UI_ERROR_CODES.missingToolRegistryProvider,
      'useToolRegistry must be used within a ToolRegistryProvider',
      'Wrap the tree that renders tool calls in a ToolRegistryProvider.',
    );
  }
  return context;
}

export { createToolRegistry, ToolRegistryProvider, useToolRegistry, type ToolComponent };
/** The coded error `useToolRegistry` throws outside a provider, its code registry and code type. */
export { CHAT_UI_ERROR_CODES, ChatUiError } from './errors.js';
export type { ChatUiErrorCode } from './errors.js';
