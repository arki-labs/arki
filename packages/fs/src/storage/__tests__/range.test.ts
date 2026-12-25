/** `getRange` on the local adapter: real files in a real temp folder. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { orThrow } from '@arki/failure';

import { createLocalStorageAdapter } from '../local-adapter';

let folder = '';
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'arki-fs-range-'));
});
afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('getRange', () => {
  it('reads the asked bytes, cuts an end past the file and answers empty past the start', async () => {
    const storage = createLocalStorageAdapter({ provider: 'local', basePath: folder, baseUrl: 'http://localhost' });
    orThrow(await storage.put('digits.txt', Buffer.from('0123456789')));
    expect(orThrow(await storage.getRange('digits.txt', { start: 2, end: 5 }))?.toString()).toBe('2345');
    expect(orThrow(await storage.getRange('digits.txt', { start: 8, end: 100 }))?.toString()).toBe('89');
    expect(orThrow(await storage.getRange('digits.txt', { start: 50, end: 60 }))?.length).toBe(0);
    expect(orThrow(await storage.getRange('missing.txt', { start: 0, end: 3 }))).toBeNull();
  });
});
