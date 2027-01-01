/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, no URL before the row commits, `ready` only after the server read the object: an order of I/O, a runtime behaviour;
 * - law 3, beyond "results carry their failures": TypeScript does not type what a function throws;
 * - law 6, an unconfirmed write is `StorageWriteUncertain` and never retried: which failure a write returns is a runtime choice;
 * - law 7, `exists()` is no proof and `deleting` never goes back to `ready`: a row state machine held by SQL guards;
 * - law 8, nothing private in logs and telemetry: what a string holds is not in the types;
 * - law 9, every error code has JSDoc: held by `arki-library-check` (rule `ERR_E001`);
 * - law 10, types written once: a review and lint rule, not a compile error;
 * - laws 11 and 12, no deleted exports and minor bumps below 1.0: release process rules.
 */
import { describe, it } from 'vitest';

import type { AnyRelations } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { PgAsyncDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

import type { IdOf } from '@arki/contracts';
import { defineId } from '@arki/contracts';
import { pgColumns } from '@arki/db/pg';
import { sqliteColumns } from '@arki/db/sqlite';
import { isFailure } from '@arki/failure';

import type { UploadTicket } from './files/schemas.ts';
import type { FileId } from './files/types.ts';
import type { FileStorage } from './pg/index.ts';
import type { SignedUploadAdapter } from './storage/types.ts';
import { filesTable, fileStorage } from './pg/index.ts';
import { filesTable as sqliteFilesTable, fileStorage as sqliteFileStorage } from './sqlite/index.ts';

// Compile-time only: tsc checks this file, vitest does not run it.
const userId = defineId('usr_');
const filesOfUsers = filesTable(pgColumns(), { owner: userId });
declare const storage: FileStorage<typeof filesOfUsers>;
declare const alice: IdOf<typeof userId>;
declare const id: FileId;
declare const adapter: SignedUploadAdapter;
declare const pgDb: PgAsyncDatabase<PgQueryResultHKT, AnyRelations>;
declare const libsqlDb: LibSQLDatabase<AnyRelations>;
const sqliteFiles = sqliteFilesTable(sqliteColumns(), { owner: userId });
const limits = { maxSize: 1_000_000, allowedMime: ['image/*'] };

describe('the laws the compiler holds', () => {
  it('law 2: a client asks for an upload by MIME type and size, and names a file by its FileId, never by a key', async () => {
    const results = [
      await storage.createUpload(alice, { mime: 'text/plain', size: 1 }),
      // @ts-expect-error -- `UploadRequest` has no `key`: the server derives it from the row
      await storage.createUpload(alice, { mime: 'text/plain', size: 1, key: 'avatars/me.png' }),
      await storage.url(alice, id),
      // @ts-expect-error -- `url` takes a `FileId`, not a storage key
      await storage.url(alice, 'avatars/me.png'),
      await storage.remove(alice, id),
      // @ts-expect-error -- `remove` takes a `FileId`, not a storage key
      await storage.remove(alice, 'avatars/me.png'),
    ];
    return [results, filesOfUsers];
  });

  it('law 3: every result carries its failures, so it is not usable before the check', async () => {
    const ticket = await storage.createUpload(alice, { mime: 'text/plain', size: 1 });
    // @ts-expect-error -- the result may be a returned failure, not yet a ticket
    const unchecked: UploadTicket = ticket;
    if (isFailure(ticket)) return;
    const checked: UploadTicket = ticket;
    return [unchecked, checked];
  });

  it('law 4: a missing file and a denied file are one failure code, so no caller can tell them apart', async () => {
    const link = await storage.url(alice, id);
    const code = isFailure(link) ? link.code : undefined;
    const probes = [
      code === 'fs.file_unavailable',
      // @ts-expect-error -- there is no separate "not found" code to probe with
      code === 'fs.file_not_found',
      // @ts-expect-error -- there is no separate "denied" code to probe with
      code === 'fs.file_denied',
    ];
    void probes;
  });

  it('law 5: `fileStorage` takes the root database, and a transaction does not compile', async () => {
    fileStorage(pgDb, adapter, { files: filesOfUsers, bucket: 'uploads', limits });
    sqliteFileStorage(libsqlDb, adapter, { files: sqliteFiles, bucket: 'uploads', limits });
    await pgDb.transaction(async tx => {
      // @ts-expect-error -- a Postgres transaction has `rollback()`: storage I/O never runs inside one
      fileStorage(tx, adapter, { files: filesOfUsers, bucket: 'uploads', limits });
      await Promise.resolve();
    });
    await libsqlDb.transaction(async tx => {
      // @ts-expect-error -- a libSQL transaction has `rollback()` (and no `batch`): storage I/O never runs inside one
      sqliteFileStorage(tx, adapter, { files: sqliteFiles, bucket: 'uploads', limits });
      await Promise.resolve();
    });
  });
});
