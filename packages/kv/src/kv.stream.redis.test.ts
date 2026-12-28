/**
 * Redis streams on `KV` against a real Redis (testcontainers; needs Docker). The rules that matter:
 * a read after an id never repeats that id, the stream stays about `maxLength` long, and one bad
 * entry is reported without blocking the good ones around it.
 */
import type { StartedRedisContainer } from '@testcontainers/redis';
import { RedisContainer } from '@testcontainers/redis';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { z } from '@arki/contracts';
import { orThrow } from '@arki/failure';

import { KvCancelled, KvCloseFailed, KvUnavailable } from './errors.js';
import { KV } from './index.js';

let container: StartedRedisContainer;
let probe: Redis;
let kv: KV;
let counter = 0;
const fresh = () => `stream-${++counter}-${Math.random().toString(36).slice(2)}`;
const note = z.object({ n: z.number() });
const entriesOf = <Entry>(read: { readonly entries: readonly Entry[] }) => read.entries;

beforeAll(async () => {
  container = await new RedisContainer('redis:7-alpine').start();
  probe = new Redis(container.getConnectionUrl());
  kv = new KV({ url: container.getConnectionUrl() });
}, 120_000);

afterAll(async () => {
  expect(await kv.close()).toBeUndefined();
  await probe.quit();
  await container.stop();
});

describe('streams', () => {
  it('appends and reads after an id, oldest first, never repeating that id', async () => {
    const key = fresh();
    const first = await orThrow(kv.streamAdd(key, { n: 1 }, { maxLength: 100 }));
    const second = await orThrow(kv.streamAdd(key, { n: 2 }, { maxLength: 100 }));
    const third = await orThrow(kv.streamAdd(key, { n: 3 }, { maxLength: 100 }));
    const read = await orThrow(kv.streamAfter(key, first, note, { limit: 10 }));
    expect(read.entries).toEqual([
      { id: second, value: { n: 2 } },
      { id: third, value: { n: 3 } },
    ]);
    expect(read.skipped).toEqual([]);
    expect(entriesOf(await orThrow(kv.streamAfter(key, third, note, { limit: 10 })))).toEqual([]);
    expect(entriesOf(await orThrow(kv.streamAfter(key, '0-0', note, { limit: 2 }))).map(entry => entry.value.n)).toEqual([1, 2]);
  });

  it('reads the latest entries, oldest first', async () => {
    const key = fresh();
    for (const n of [1, 2, 3, 4]) await orThrow(kv.streamAdd(key, { n }, { maxLength: 100 }));
    expect(entriesOf(await orThrow(kv.streamLatest(key, note, { limit: 2 }))).map(entry => entry.value.n)).toEqual([3, 4]);
    expect(entriesOf(await orThrow(kv.streamLatest(fresh(), note, { limit: 2 })))).toEqual([]);
  });

  it('keeps the stream about maxLength long', async () => {
    const key = fresh();
    for (let n = 0; n < 400; n += 1) await orThrow(kv.streamAdd(key, { n }, { maxLength: 100 }));
    const length = await probe.xlen(key);
    expect(length).toBeGreaterThanOrEqual(100);
    expect(length).toBeLessThan(400);
  });

  it('skips an entry that is not JSON or does not match, and reports its id', async () => {
    const key = fresh();
    const good = await orThrow(kv.streamAdd(key, { n: 1 }, { maxLength: 100 }));
    const notJson = await probe.xadd(key, '*', 'data', '{broken');
    const wrongShape = await orThrow(kv.streamAdd(key, { n: 'x' }, { maxLength: 100 }));
    const noField = await probe.xadd(key, '*', 'other', '1');
    const after = await orThrow(kv.streamAdd(key, { n: 2 }, { maxLength: 100 }));
    const read = await orThrow(kv.streamAfter(key, '0-0', note, { limit: 10 }));
    expect(read.entries.map(entry => entry.id)).toEqual([good, after]);
    expect(read.skipped).toEqual([notJson, wrongShape, noField]);
  });

  it('returns KvUnavailable and KvCancelled as values', async () => {
    const down = new KV({ url: 'redis://127.0.0.1:1', namespace: 'down', commandTimeoutMs: 200 });
    expect(KvUnavailable.is(await down.streamAdd('k', { n: 1 }, { maxLength: 10 }))).toBe(true);
    expect(KvUnavailable.is(await down.streamAfter('k', '0-0', note, { limit: 1 }))).toBe(true);
    expect(KvCancelled.is(await kv.streamAdd('k', { n: 1 }, { maxLength: 10, signal: AbortSignal.abort() }))).toBe(true);
    const closed = await down.close();
    expect(closed === undefined || KvCloseFailed.is(closed)).toBe(true);
  }, 30_000);
});
