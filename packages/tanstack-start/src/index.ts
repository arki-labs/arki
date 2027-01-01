/**
 * @arki/tanstack-start
 *
 * Shared utilities and patterns for TanStack Start applications.
 * This package provides reusable components and utilities for building
 * full-stack React applications with TanStack Start and Bun.
 */

export { createAppConfig, type AppConfig } from './app.config.js';
export { createRouter, type RouterConfig } from './router.js';
export { AnalyticsScript, type AnalyticsConfig } from './scripts.js';
/** The codes and the class of the errors the oRPC helpers throw when used wrong. */
export { TANSTACK_START_ERROR_CODES, TanstackStartError, type TanstackStartErrorCode } from './errors.js';
