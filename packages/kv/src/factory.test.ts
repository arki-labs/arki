/**
 * `createKV` is the one way to build a `KV` from the environment. An app must run without Redis in
 * development (it gets `null`), but a production start without `KV_URL` must fail with a catchable,
 * coded error, never a silent `null` and never a process exit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KV_INITIALIZATION_ERROR_CODES } from './errors.js';

const loadFactory = async (env: Record<string, string | boolean | undefined>) => {
  vi.resetModules();
  vi.doMock('./env.js', () => ({ env: { NODE_ENV: 'development', RATE_LIMIT_PREFIX: 'rl', ...env } }));
  return import('./factory.js');
};

describe('createKV', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    expect(exitSpy).not.toHaveBeenCalled();
    exitSpy.mockRestore();
    vi.doUnmock('./env.js');
  });

  it('throws the coded initialization error in production without KV_URL', async () => {
    const { createKV } = await loadFactory({ NODE_ENV: 'production' });
    expect(() => createKV({ namespace: 'pizzeria' })).toThrowError(
      expect.objectContaining({
        name: 'KVInitializationError',
        code: KV_INITIALIZATION_ERROR_CODES.urlRequiredInProduction,
      }),
    );
  });

  it('returns null in development without KV_URL', async () => {
    const { createKV } = await loadFactory({});
    expect(createKV()).toBeNull();
  });

  it('builds a client from KV_URL without connecting', async () => {
    const { createKV } = await loadFactory({ KV_URL: 'redis://127.0.0.1:1', KV_NAMESPACE: 'from-env' });
    const kv = createKV({ rateLimitPrefix: 'limits', commandTimeoutMs: 50 });
    expect(kv).not.toBeNull();
    await kv?.close();
  });
});
