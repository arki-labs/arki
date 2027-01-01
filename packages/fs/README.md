# @arki/fs

> Upload, store and serve files on S3, R2 or local disk, with a database table that tracks every file.

Use `@arki/fs` to put files in a bucket and keep one database row for each file. You get storage adapters for S3, Cloudflare R2 and local disk, small local file helpers, and the **files table**: an upload flow where the database knows every file before any byte is written.

Contents: [Install](#install) · [Quick start](#quick-start) · [Common tasks](#common-tasks) · [Failure behaviour](#failure-behaviour) · [Limits](#limits) · [Public imports](#public-imports) · [Documentation](#documentation)

## Install

```sh
bun add @arki/fs
# npm install @arki/fs
```

The storage adapters and local helpers need nothing else. The files table needs more peers, depending on the entry you use:

| Entry | Extra packages to install |
| --- | --- |
| `@arki/fs/pg` or `@arki/fs/sqlite` | `@arki/db`, `drizzle-orm` |
| `@arki/fs/orpc` | `@orpc/contract`, `@orpc/server` |

```sh
bun add @arki/db drizzle-orm @orpc/contract @orpc/server
# npm install @arki/db drizzle-orm @orpc/contract @orpc/server
```

## Quick start

Store a file on local disk and read it back. This needs no database and no bucket.

```ts skip="uses Node file APIs; the docs checker has no Node types, run it with bun"
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isFailure } from '@arki/failure';
import { createLocalStorageAdapter } from '@arki/fs/storage';

const storage = createLocalStorageAdapter({
  provider: 'local',
  basePath: await mkdtemp(join(tmpdir(), 'arki-fs-')),
  baseUrl: 'http://localhost:3000/files',
});

const stored = await storage.put('notes/hello.txt', Buffer.from('hello'), { contentType: 'text/plain' });
if (isFailure(stored)) throw new Error(stored.code);

const bytes = await storage.get('notes/hello.txt');
if (bytes === null || isFailure(bytes)) throw new Error('missing');

console.log(stored.url, bytes.toString()); // http://localhost:3000/files/notes/hello.txt hello
```

## When not to use this

- You need to store small values or cache entries. This package stores files and tracks every one in a table.
- You need a CDN, image resizing or a media pipeline. This package signs uploads and downloads. It does not transform bytes.
- You need one atomic commit across the database and the store. There is none. A sweep (a cleanup job you schedule) closes the gap.
- You need to upload a file larger than 5 GB. An upload is a single PUT.

## Runtime support

`@arki/fs/files` runs in Node, Bun, Deno, browsers and Hermes. The storage and database entries run on the server. Full table: [docs/runtimes.md](docs/runtimes.md).

## Common tasks

### Use S3 or R2 instead of disk

Every adapter has the same methods: `put`, `get`, `delete`, `deleteMany`, `exists`, `getUrl`, `getSignedUrl`, `getMetadata` and `list`. The S3 and R2 adapters also sign upload URLs. `exists()` returns a failure if the store cannot be reached, so check it with `isFailure`.

```ts skip="needs an R2 bucket and its credentials"
import { createR2Storage } from '@arki/fs/storage';

const storage = createR2Storage({
  accountId: process.env.R2_ACCOUNT_ID ?? '',
  accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
  bucket: 'uploads',
});

const url = await storage.getSignedUrl('notes/hello.txt', { expiresIn: 300 });
console.log(url);
```

### Let browsers upload files with a files table

The flow is `createUpload`, then a PUT to the bucket, then `confirmUpload`, then `url`, then `remove`. Two rules shape it. The server picks every object key; the client never does. A file is not `ready` until the server has looked at the stored object.

The server side (the table, the storage and the oRPC router) is in [docs/files-table.md](docs/files-table.md). With that in place, the browser uploads in one call:

```ts skip="needs the server set up as in docs/files-table.md"
import type { ContractRouterClient } from '@orpc/contract';

import { isFailure } from '@arki/failure';
import { filesContract, filesUploadClient } from '@arki/fs/orpc';
import { uploadFile } from '@arki/fs/files';

type AppClient = ContractRouterClient<{ files: typeof filesContract }>;

export async function attach(orpc: AppClient, blob: Blob, onPercent: (percent: number) => void) {
  const file = await uploadFile(filesUploadClient(orpc.files), blob, {
    onProgress: (sent, total) => onPercent(total === 0 ? 100 : Math.round((sent / total) * 100)),
  });
  return isFailure(file) ? file : file.id; // keep the FileId, never a URL
}
```

### Read a file back and clean up

Store the `FileId`, never a URL. Ask for a short-lived URL each time with `storage.url(viewer, fileId)`. Every call takes the owner id; by default only the owner can read and remove. Abandoned uploads and removals are finished by a sweep job that you schedule. See [docs/files-table.md](docs/files-table.md) for both.

## Which one to use

- Use `@arki/fs/storage` when you only need to put and get files.
- Use `@arki/fs/pg` or `@arki/fs/sqlite` when you want a database row for every file, owner checks and expiring URLs.
- Use `@arki/fs/testing` in tests: `memoryUploadAdapter()` plays the bucket and the browser's PUT.

## Failure behaviour

Static bad configuration throws `FileStorageError`; it is a bug in your set-up. Expected outcomes are returned as failure values from `@arki/failure`, never thrown. Check with `isFailure(result)`. Failures from the `files` entry can also be revived in the browser with `reviveRpcError`.

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `FileUnavailable` (`@arki/fs/files`) | `fs.file_unavailable` | The file is missing, not yours, or the policy refused. These look the same on purpose, so nobody can probe which files exist. | Show a placeholder. |
| `UploadPending` (`@arki/fs/files`) | `fs.upload_pending` | `confirmUpload` ran before the PUT landed. | Confirm again a moment later. |
| `FileWrongState` (`@arki/fs/files`) | `fs.file_wrong_state` | The file is not ready, is being deleted, or the confirm window passed. | Start a new upload. |
| `UploadMismatch` (`@arki/fs/files`) | `fs.upload_mismatch` | The stored size, type or hash differs from the request. The row is now deleting. | Upload again. |
| `StorageUnavailable` (`@arki/fs/storage`) | storage failure code | A read or sign could not reach the store. | Retry later. |
| `StorageRejected` (`@arki/fs/storage`) | storage failure code | The provider or database refused for good. | Fix the request or the set-up. |
| `StorageNotFound` (`@arki/fs/storage`) | storage failure code | A local path or object does not exist. | Treat as missing. |
| `StorageWriteUncertain` (`@arki/fs/storage`) | storage failure code | A write was sent and its result is unknown. The library never replays a write. | Check the object or row before you retry. |
| `StorageCancelled` (`@arki/fs/storage`) | storage failure code | Your abort signal fired. Earlier steps stay done. | Stop, or start again. |

A store that breaks its protocol (no `UploadId` from `CreateMultipartUpload`) gives `UnexpectedDefect`, with a private cause coded `ARKI_FS_E008`. `createUpload` can also return an id-generation failure from `@arki/contracts`. The sweep (`cleanupOrphans`) returns a failure when it cannot confirm a delete; the row keeps its cleanup duty, so a later sweep tries again. Local filesystem rules are in [docs/local-filesystem.md](docs/local-filesystem.md).

## Limits

- An upload is one PUT. S3 caps one PUT at 5 GB.
- A PUT URL lives `uploadTtlSeconds` (default 300). A GET URL lives `urlTtlSeconds` (default 300) and never more than `maxUrlTtlSeconds` (default 3600). A longer request is rejected, not clamped.
- An issued GET URL cannot be revoked. It works until it expires.
- `verify: 'hash'` downloads the object and holds it in memory to compute the SHA-256.
- MIME is the declared type, not a sniffed format.
- The local adapter cannot sign uploads, so `fileStorage` refuses it. Use MinIO or a dev R2 bucket, or `memoryUploadAdapter()` in tests.
- What the files table does not promise is listed in [docs/files-table.md](docs/files-table.md#not-promised).

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/fs/files` | File ids, wire schemas, failures, error codes and `uploadFile`. Runs everywhere. |
| `@arki/fs/pg` | The files table, `fileStorage` and the sweep on Postgres. |
| `@arki/fs/sqlite` | The same table and sweep on SQLite (libSQL). |
| `@arki/fs/orpc` | `filesContract`, `filesRouter` and `filesUploadClient`. |
| `@arki/fs/testing` | `memoryUploadAdapter` for tests. |
| `@arki/fs/storage` | The adapters `createS3StorageAdapter`, `createR2Storage` and `createLocalStorageAdapter`, plus the `Storage*` failures. Use this one. |
| `@arki/fs/storage/index` | The same as `@arki/fs/storage`. |
| `@arki/fs/storage/local-adapter` | `createLocalStorageAdapter` alone. |
| `@arki/fs/storage/r2` | `createR2Storage` alone. |
| `@arki/fs/storage/s3-adapter` | `createS3StorageAdapter` alone. |
| `@arki/fs/storage/types` | The adapter types such as `StorageAdapter` and `SignedUploadAdapter`. |
| `@arki/fs/s3` | The older Flystorage `initializeStorage` handle. |
| `@arki/fs/env` | The validated storage environment variables. |
| `@arki/fs/local/read-file` | `readFile`. |
| `@arki/fs/local/read-first-line` | `readFirstLine`. |
| `@arki/fs/local/write` | `writeToTheFileEnd`. |
| `@arki/fs/local/delete` | `deleteAsync` and `deleteSync`. |
| `@arki/fs/local/glob` | `glob`, `globIterate` and `globStream`. |
| `@arki/fs/local/dir` | `getParentDirName`. |

## Documentation

- [Files table](docs/files-table.md): server set-up, options, guarantees, bucket CORS, the sweep and SQLite.
- [Local filesystem rules](docs/local-filesystem.md): what the local adapter refuses and how it fails.
- [Runtime support](docs/runtimes.md), [Observability](docs/observability.md), [Benchmarks](docs/benchmarks.md).
- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [API reference](docs/api.md): every export.
- [Upgrade guide 0.1.3 to 0.2.0](docs/upgrades/0.1.3-to-0.2.0.md)
- [`llms.txt`](llms.txt): the short map an agent reads first.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the adapter (S3, R2 or local), the database and the failure `code`.
