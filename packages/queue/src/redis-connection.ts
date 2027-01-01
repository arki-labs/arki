import type { RedisOptions } from 'bullmq';

import { QUEUE_CONFIG_ERROR_CODES, QueueConfigError } from './errors.ts';

export type QueueConnection = string | (RedisOptions & { host: string; port: number });

/** Parse Redis URLs without dropping authentication, TLS, or database selection. */
export function parseRedisConnection(connection: QueueConnection): RedisOptions {
  if (typeof connection !== 'string') return connection;

  const url = new URL(connection);
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    throw new QueueConfigError({
      code: QUEUE_CONFIG_ERROR_CODES.unsupportedConnectionScheme,
      message: 'Queue connection must use redis:// or rediss://',
      remediation: 'Write the connection as redis://host:port/db, or rediss:// for TLS.',
    });
  }
  if (url.search || url.hash) {
    throw new QueueConfigError({
      code: QUEUE_CONFIG_ERROR_CODES.unsupportedConnectionOptions,
      message: 'Queue connection URL query and fragment options are unsupported',
      remediation: 'Remove the ?query and #fragment; pass other Redis options as a RedisOptions object.',
    });
  }
  const port = url.port === '' ? 6379 : Number(url.port);
  if (!url.hostname || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new QueueConfigError({
      code: QUEUE_CONFIG_ERROR_CODES.invalidConnectionAddress,
      message: 'Queue connection requires a host and a valid port',
      remediation: 'Give the URL a host and, if you set a port, a whole number from 1 to 65535.',
    });
  }
  const database = url.pathname.slice(1);
  if (database !== '' && (!/^\d+$/.test(database) || !Number.isSafeInteger(Number(database)))) {
    throw new QueueConfigError({
      code: QUEUE_CONFIG_ERROR_CODES.invalidConnectionDatabase,
      message: 'Queue connection database must be a non-negative safe integer',
      remediation: 'End the URL with /N, N a non-negative whole number, or leave the path empty for database 0.',
    });
  }
  return {
    host: url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname,
    port,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: database === '' ? 0 : Number(database),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
