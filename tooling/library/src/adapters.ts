/** Entry names that adapt to a platform or an optional peer (RFC `arki-structure` P3). */
export const ADAPTERS = new Set([
  'node',
  'browser',
  'react',
  'native',
  'react-native',
  'dot',
  'foreman',
  'drizzle',
  'otel',
  'testing',
  'tanstack-start',
  'orpc',
  'pg',
  'libsql',
  'sqlite',
  'vite',
  'server',
  'cli',
  'zod',
  'tanstack',
  // `@arki/tanstack-start/error-reporting/*` needs its optional Sentry SDK peers (`@sentry/*`).
  'error-reporting',
  'mastra',
  'http',
  'containers',
  'playwright',
  'msw',
  'connections',
  'redis',
  'kurrentdb',
  'file',
  'eslint',
  'contract',
  'auth',
  'eval',
  'stdio',
  'openai',
  'transformers',
  'google',
  'mistral',
  'bedrock',
  // `@arki/mail/outbox` needs its optional peers `@arki/journal` and `@arki/dot`.
  'outbox',
]);

/** True when the export subpath (`./react`, `./comparison/server`) is an adapter entry: its first segment is in {@link ADAPTERS}. */
export function isAdapterSubpath(subpath: string): boolean {
  return ADAPTERS.has(subpath.replace(/^\.\//, '').split('/')[0] ?? '');
}
