import type { KvOptions } from './index.js';
import { debugKV } from './debug.js';
import { env } from './env.js';
import { KV_INITIALIZATION_ERROR_CODES, KVInitializationError } from './errors.js';
import { KV } from './index.js';

/**
 * Build a `KV` from the environment. Nothing connects until the first command.
 *
 * The URL comes from `KV_URL`. Each option you leave out comes from the environment too:
 * `namespace` from `KV_NAMESPACE`, `rateLimitPrefix` from `RATE_LIMIT_PREFIX`,
 * `allowUnverifiedTls` from `KV_ALLOW_UNVERIFIED_TLS`.
 *
 * Without `KV_URL` it returns `null` outside production, so an app can run without Redis
 * in development and tests. Call it once (in an app singleton), not at module load.
 *
 * @throws KVInitializationError (`KV_INIT_E001`) in production when `KV_URL` is missing.
 * @throws KVInitializationError (`KV_INIT_E003`) in production when the client cannot be created.
 */
export function createKV(options: Omit<KvOptions, 'url'> = {}): KV | null {
  debugKV.debug('[factory] Creating KV (env: {env})', { env: env.NODE_ENV });

  if (!env.KV_URL) {
    if (env.NODE_ENV === 'production') {
      throw new KVInitializationError({
        code: KV_INITIALIZATION_ERROR_CODES.urlRequiredInProduction,
        message: 'KV_URL must be defined in production.',
        remediation: 'Set KV_URL in the production environment.',
      });
    }
    debugKV.warn('[factory] KV_URL not defined. Running without KV store (development mode).');
    return null;
  }

  try {
    const instance = new KV({
      url: env.KV_URL,
      namespace: options.namespace ?? env.KV_NAMESPACE,
      rateLimitPrefix: options.rateLimitPrefix ?? env.RATE_LIMIT_PREFIX,
      allowUnverifiedTls: options.allowUnverifiedTls ?? env.KV_ALLOW_UNVERIFIED_TLS,
      commandTimeoutMs: options.commandTimeoutMs,
    });
    debugKV.debug('[factory] KV instance created');
    return instance;
  } catch (error) {
    if (env.NODE_ENV === 'production') {
      throw new KVInitializationError({
        code: KV_INITIALIZATION_ERROR_CODES.creationFailed,
        message: 'Failed to create KV instance.',
        remediation: 'Check that KV_URL is a valid KV connection URL.',
        cause: error,
      });
    }
    debugKV.error(error instanceof Error ? error : new Error(String(error)), {
      note: 'Failed to create KV instance. Running without KV (development mode).',
    });
    return null;
  }
}
