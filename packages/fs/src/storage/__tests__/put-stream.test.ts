/**
 * `putStream`: a file of many GB is stored without sitting whole in memory, and a failed stream leaves nothing.
 * The local adapter writes real files in a real temp folder. The S3 adapter's real SDK talks to an owned local
 * HTTP server that answers the multipart calls, so the parts, the completion and the abort are seen as sent.
 */
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { invariant, isFailure, orThrow, UnexpectedDefect } from '@arki/failure';

import { FILE_ERROR_CODES, FileStorageError } from '../../files/errors.js';
import { StorageCancelled } from '../failures.js';
import { createLocalStorageAdapter } from '../local-adapter.js';
import { createS3StorageAdapter, STREAM_PART_BYTES } from '../s3-adapter.js';

const MIB = 1024 * 1024;

/** `total` bytes in chunks of 1 MiB, each byte its position modulo 251, so a misplaced chunk changes the content. */
async function* bytes(total: number, failAfter?: number): AsyncGenerator<Uint8Array> {
  for (let sent = 0; sent < total; sent += MIB) {
    // A real source waits for its data; this lets the event loop run between chunks the same way.
    await Promise.resolve();
    if (failAfter !== undefined && sent >= failAfter) throw new Error('the source broke');
    const chunk = new Uint8Array(Math.min(MIB, total - sent));
    for (let index = 0; index < chunk.length; index++) chunk[index] = (sent + index) % 251;
    yield chunk;
  }
}

async function whole(total: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of bytes(total)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

describe('putStream on the local adapter', () => {
  let folder = '';
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'arki-fs-put-stream-'));
  });
  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
  });
  const storage = () => createLocalStorageAdapter({ provider: 'local', basePath: folder, baseUrl: 'http://localhost' });

  it('stores every byte of a stream and reports the size written', async () => {
    const stored = orThrow(await storage().putStream('exports/big.zip', bytes(5 * MIB + 7)));
    expect(stored.size).toBe(5 * MIB + 7);
    expect(orThrow(await storage().get('exports/big.zip'))?.equals(await whole(5 * MIB + 7))).toBe(true);
  });

  it('leaves no object and no temp file when the stream fails half way', async () => {
    expect(isFailure(await storage().putStream('exports/broken.zip', bytes(5 * MIB, 2 * MIB)))).toBe(true);
    expect(orThrow(await storage().exists('exports/broken.zip'))).toBe(false);
    const left = await readdir(path.join(folder, 'exports'));
    expect(left.filter(name => name.endsWith('.tmp'))).toEqual([]);
  });

  it('keeps the old bytes and answers StorageCancelled when the call is cancelled', async () => {
    orThrow(await storage().put('exports/kept.zip', Buffer.from('old')));
    const controller = new AbortController();
    async function* cancelling() {
      await Promise.resolve();
      yield new Uint8Array(10);
      controller.abort(new Error('stop'));
      yield new Uint8Array(10);
    }
    expect(StorageCancelled.is(await storage().putStream('exports/kept.zip', cancelling(), { signal: controller.signal }))).toBe(true);
    expect(orThrow(await storage().get('exports/kept.zip'))?.toString()).toBe('old');
  });
});

/** An owned S3 endpoint: keeps parts per upload, builds the object on completion, forgets it on abort. */
async function ownedBucket(options: { uploadId?: boolean } = {}) {
  const objects = new Map<string, Buffer>();
  const uploads = new Map<string, Map<number, Buffer>>();
  const calls: string[] = [];
  const read = async (request: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      invariant(Buffer.isBuffer(chunk), 'node:http gives Buffer chunks');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  };
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://owned');
      const key = url.pathname;
      const uploadId = url.searchParams.get('uploadId');
      const body = await read(request);
      if (request.method === 'POST' && url.searchParams.has('uploads')) {
        calls.push('create');
        uploads.set('upload-1', new Map());
        response.writeHead(200, { 'content-type': 'application/xml' });
        response.end(
          options.uploadId === false
            ? '<InitiateMultipartUploadResult><Bucket>owned</Bucket><Key>k</Key></InitiateMultipartUploadResult>'
            : '<InitiateMultipartUploadResult><Bucket>owned</Bucket><Key>k</Key><UploadId>upload-1</UploadId></InitiateMultipartUploadResult>',
        );
        return;
      }
      if (request.method === 'PUT' && uploadId !== null) {
        const partNumber = Number(url.searchParams.get('partNumber'));
        calls.push(`part ${partNumber}`);
        uploads.get(uploadId)?.set(partNumber, body);
        response.writeHead(200, { etag: `"part-${partNumber}"` });
        response.end();
        return;
      }
      if (request.method === 'POST' && uploadId !== null) {
        calls.push('complete');
        const parts = uploads.get(uploadId) ?? new Map<number, Buffer>();
        objects.set(key, Buffer.concat([...parts.entries()].toSorted(([left], [right]) => left - right).map(([, part]) => part)));
        response.writeHead(200, { 'content-type': 'application/xml' });
        response.end('<CompleteMultipartUploadResult><ETag>"whole"</ETag></CompleteMultipartUploadResult>');
        return;
      }
      if (request.method === 'DELETE' && uploadId !== null) {
        calls.push('abort');
        uploads.delete(uploadId);
        response.writeHead(204);
        response.end();
        return;
      }
      if (request.method === 'PUT') {
        calls.push('put');
        objects.set(key, body);
        response.writeHead(200, { etag: '"single"' });
        response.end();
        return;
      }
      response.writeHead(400);
      response.end();
    })();
  });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  invariant(address !== null && typeof address !== 'string', 'Owned server must have an IP port.');
  const endpoint = `http://127.0.0.1:${address.port}`;
  const storage = createS3StorageAdapter({
    provider: 's3',
    bucket: 'owned',
    region: 'us-east-1',
    endpoint,
    baseUrl: endpoint,
    accessKeyId: 'owned',
    secretAccessKey: 'owned',
  });
  const stored = () => [...objects.values()];
  return { storage, calls, stored };
}

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

describe('putStream on the S3 adapter', () => {
  it('uploads a big stream in parts of STREAM_PART_BYTES and completes it into one object', async () => {
    const bucket = await ownedBucket();
    const total = 2 * STREAM_PART_BYTES + 3 * MIB;
    const stored = orThrow(await bucket.storage.putStream('exports/big.zip', bytes(total), { contentType: 'application/zip' }));
    expect(stored).toMatchObject({ size: total, etag: '"whole"' });
    expect(bucket.calls).toEqual(['create', 'part 1', 'part 2', 'part 3', 'complete']);
    expect(bucket.stored()).toHaveLength(1);
    expect(bucket.stored()[0]?.equals(await whole(total))).toBe(true);
  });

  it('sends a stream smaller than one part as one plain PUT', async () => {
    const bucket = await ownedBucket();
    expect(orThrow(await bucket.storage.putStream('small.txt', bytes(1000))).size).toBe(1000);
    expect(bucket.calls).toEqual(['put']);
  });

  it('aborts the multipart upload when the stream fails, so no object and no paid parts stay', async () => {
    const bucket = await ownedBucket();
    const result = await bucket.storage.putStream('exports/broken.zip', bytes(3 * STREAM_PART_BYTES, STREAM_PART_BYTES + MIB));
    expect(isFailure(result)).toBe(true);
    expect(bucket.calls).toEqual(['create', 'part 1', 'abort']);
    expect(bucket.stored()).toEqual([]);
  });

  it('returns UnexpectedDefect with ARKI_FS_E008 as its cause when the store answers CreateMultipartUpload with no UploadId', async () => {
    const bucket = await ownedBucket({ uploadId: false });
    const result = await bucket.storage.putStream('exports/big.zip', bytes(STREAM_PART_BYTES + MIB));
    invariant(UnexpectedDefect.is(result), 'a store that breaks its protocol is a defect');
    invariant(result.cause instanceof FileStorageError, 'the cause is the coded error');
    expect(result.cause.code).toBe(FILE_ERROR_CODES.badStoreResponse);
    expect(bucket.calls).toEqual(['create']);
    expect(bucket.stored()).toEqual([]);
  });
});
