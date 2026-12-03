/**
 * `createDb({ url })` must not need `DB_URL`. An app that passes its own URL
 * (the `db({ url })` plugin, `dot dev` pointing at a local database) has no
 * `DB_URL` to give, and reading the pool settings used to validate it anyway.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('createDb', () => {
  const saved = {
    DB_URL: process.env['DB_URL'],
    DATABASE_URL: process.env['DATABASE_URL'],
    DB_POOL_MAX: process.env['DB_POOL_MAX'],
    DB_POOL_IDLE_TIMEOUT: process.env['DB_POOL_IDLE_TIMEOUT'],
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.resetModules();
  });

  it('opens a pool from `url` alone when DB_URL and DATABASE_URL are unset', async () => {
    delete process.env['DB_URL'];
    delete process.env['DATABASE_URL'];
    vi.resetModules();
    const { createDb } = await import('./factory.js');

    const url = 'postgres://user:pass@127.0.0.1:1/override';
    const db = createDb({ relations: {}, url });

    expect(db.$client.options.connectionString).toBe(url);
    await db.$client.end();
  });

  it('lets `pool` override the env pool settings for one database, keeping the rest from the env', async () => {
    process.env['DB_POOL_MAX'] = '20';
    process.env['DB_POOL_IDLE_TIMEOUT'] = '30000';
    vi.resetModules();
    const { createDb } = await import('./factory.js');

    const db = createDb({ relations: {}, url: 'postgres://user:pass@127.0.0.1:1/pool', pool: { max: 3, min: 0 } });

    expect(db.$client.options).toMatchObject({ max: 3, min: 0, idleTimeoutMillis: 30_000 });
    await db.$client.end();
  });

  it('throws a configuration Error that names DB_URL, before any pool exists, when neither `url` nor DB_URL is set', async () => {
    delete process.env['DB_URL'];
    delete process.env['DATABASE_URL'];
    vi.resetModules();
    const { createDb } = await import('./factory.js');

    expect(() => createDb({ relations: {} })).toThrow(/DB_URL/);
  });
});
