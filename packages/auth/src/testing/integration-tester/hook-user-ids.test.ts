// Fixture setup needs concrete IDs; abort setup if secure generation fails.
import { orThrow } from '@arki/failure';
/**
 * The tester uses the users the hooks return
 *
 * An app that creates test users by signing them up through its auth system does not choose
 * their ids: the auth system does. The tester's `onSetup` and `onUserCreate` hooks hand back
 * the users as stored, and every helper (`getUser`, `asUser`, `asAdmin`, `createUser` and the
 * callers they build) must use those ids. Otherwise a test signs in as an id that has no row.
 * These tests run against a real Postgres (a container, unless a global connection string is set).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AnyRelations } from 'drizzle-orm';
import type { NodePgDatabase, NodePgTransaction } from 'drizzle-orm/node-postgres';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createUserId } from '../../ids.js';
import { initDb } from '@arki/db/builder';

import type { TestUser } from './types';
import { initTester } from './tester-builder';

const widgets = pgTable('widgets', { id: serial('id').primaryKey(), name: text('name').notNull() });
const schema = { widgets };

type Handle = NodePgDatabase<AnyRelations> | NodePgTransaction<AnyRelations>;
type Context = { db: Handle };
type Caller = { whoAmI(): TestUser['id'] | null };

/** The proposals the tester starts from: ids the "auth system" below never keeps. */
const proposed: TestUser = { id: orThrow(createUserId()), email: 'proposed@example.com', name: 'Proposed' };

/** Every user the stand-in auth system stored, by email: the ids it decided. */
const stored = new Map<string, TestUser>();

/** Stands in for a sign-up: the auth system makes the id, not the caller. */
function signUp(user: TestUser): TestUser {
  const storedUser = { ...user, id: orThrow(createUserId()) };
  stored.set(storedUser.email, storedUser);
  return storedUser;
}

const t = initTester
  .context<Context>()
  .caller<Caller>()
  .create({
    schema,
    migrationsFolder: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__/migrations'),
    createDatabase: connectionString => initDb.schema(schema).create({ connectionString, isDev: true }).db,
    createRepositories: (_db: Handle) => ({}),
    createContext: ({ db }) => ({ db }),
    createCaller: ({ user }) => ({ whoAmI: () => user?.id ?? null }),
    defaultUsers: {
      user: { ...proposed, email: 'user@example.com' },
      moderator: { ...proposed, email: 'moderator@example.com' },
      admin: { ...proposed, email: 'admin@example.com' },
    },
    onSetup: ({ users }) =>
      Promise.resolve({ user: signUp(users.user), moderator: signUp(users.moderator), admin: signUp(users.admin) }),
    onUserCreate: ({ user }) => Promise.resolve(signUp(user)),
  });

const tester = t.tester.create();

function storedId(email: string): TestUser['id'] | undefined {
  return stored.get(email)?.id;
}

describe('hooks decide the user ids', () => {
  beforeAll(async () => {
    await tester.setup();
  });

  afterAll(async () => {
    await tester.teardown();
  });

  it('uses the default users onSetup returned', () => {
    for (const role of ['user', 'moderator', 'admin'] as const) {
      const user = tester.getUser(role);
      expect(user.id).not.toBe(proposed.id);
      expect(user.id).toBe(storedId(user.email));
    }
  });

  it('signs callers in as the stored default users', () => {
    const { user, caller } = tester.asUser();
    expect(caller.whoAmI()).toBe(storedId('user@example.com'));
    expect(user.id).toBe(storedId('user@example.com'));
    expect(tester.asAdmin().caller.whoAmI()).toBe(storedId('admin@example.com'));
  });

  it('uses the user onUserCreate returned', async () => {
    const { user, caller } = await tester.createUser();
    const id = storedId(user.email);
    expect(id).toBeDefined();
    expect(user.id).toBe(id);
    expect(caller.whoAmI()).toBe(id);
  });
});
