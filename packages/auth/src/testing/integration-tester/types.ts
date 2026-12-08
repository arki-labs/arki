import type { AnyRelations } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgAsyncDatabase } from 'drizzle-orm/pg-core';

import type { UserId } from '../../ids.js';
import type { KV } from '@arki/kv';

export type TestUserRole = 'public' | 'user' | 'moderator' | 'admin';

export type TestUser = {
  id: UserId;
  email: string;
  name: string;
  permissions?: string[];
  roles?: string[];
}

export type TesterUserOverrides = Partial<Record<'user' | 'moderator' | 'admin', TestUser>>;

export type TesterUsers = {
  user: TestUser;
  moderator: TestUser;
  admin: TestUser;
}

export type TesterOptions = {
  users?: TesterUserOverrides;
  autoRollback?: boolean;
  randomSeed?: string;
  connectionString?: string;
  useUniqueDatabase?: boolean;
  redisConnectionString?: string;
  useUniqueRedisNamespace?: boolean;
}

export type CreateCallerArgs<TContext> = {
  context: TContext;
  role: TestUserRole;
  user: TestUser | null;
  responseHeaders: Headers;
}

/**
 * What the tester needs from the app's database handle type.
 *
 * The handle is what the app passes to its repositories and context: the root database or
 * a transaction (for example `Db | Transaction`). The one rule is that `transaction()` hands
 * its callback a handle. A root database type alone does not meet that rule, because its
 * callback receives a transaction; so the handle type must also admit the transaction. That
 * is what lets the tester swap the database for the test transaction without a cast.
 */
export type TesterDatabase<THandle> = {
  transaction<TResult>(callback: (tx: THandle) => Promise<TResult>): Promise<TResult>;
} & PgAsyncDatabase<NodePgQueryResultHKT, AnyRelations>;

export type IntegrationTesterConfig<
  TSchema extends Record<string, unknown>,
  TDatabase extends THandle,
  TRepositories,
  TCaller,
  TContext,
  THandle extends TesterDatabase<THandle>,
> = {
  schema: TSchema;
  migrationsFolder: string;

  /**
   * Open the app's database on `connectionString`. `TDatabase`, the type of `tester.db`, is
   * whatever this returns. Build it the way the app does in production (same relations), so
   * relational queries work in tests. The tester ends its `$client` pool on teardown.
   */
  createDatabase(connectionString: string): TDatabase;
  createContext(params: { db: THandle; repo: TRepositories; kv: KV | null; connectionString: string }): TContext;
  createCaller(args: CreateCallerArgs<TContext>): TCaller;
  createRepositories(db: THandle): TRepositories;
  defaultUsers: TesterUsers;

  /**
   * Optional hook called when `createUser()` makes a test user. Use it to store the user
   * (through the app's auth system) and any related records.
   *
   * The `user` passed in is a proposal. When the app decides the id (a real sign-up), return
   * the user as stored: the tester uses the returned user everywhere. Return nothing to keep
   * the proposal as it is.
   */
  onUserCreate?: (params: { user: TestUser; context: TContext }) => Promise<TestUser | void>;

  /**
   * Optional hook called during setup after database and context are ready,
   * but before default callers are created.
   * Use this to create default users in the database (via auth system).
   *
   * When the app decides the ids (a real sign-up), return the users as stored: the tester
   * uses them for `getUser()`, `asUser()`, `asModerator()` and `asAdmin()`. Return nothing to
   * keep `users` as passed.
   */
  onSetup?: (params: { context: TContext; users: TesterUsers }) => Promise<TesterUsers | void>;
}
