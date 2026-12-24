/**
 * The blog the session browser test runs: its oRPC contract and the tables it reads. Shared by the browser half
 * (`session.pg.test.ts`, which calls the procedures over HTTP) and the server half (`session.server.ts`, which
 * implements them on real Postgres).
 */
import { oc } from '@orpc/contract';
import { z } from 'zod';

import type { LiveMeta, TableTag } from '../index.js';
import { live } from '../index.js';

/** The Postgres versions the test runs on, each in its own container. */
export const IMAGES = ['postgres:16-alpine', 'postgres:18-alpine'] as const;

const tag = (table: string): TableTag => ({ schema: 'public', table });
export const POSTS = tag('posts');
export const SECRETS = tag('secrets');

export const createPostInput = z.object({ id: z.string(), title: z.string() });

const base = oc.$meta<LiveMeta>({});
export const contract = base.router({
  posts: {
    list: base.meta(live({ reads: [POSTS] })).output(z.array(z.string())),
    create: oc.$meta<{ readonly offlineSafe: true }>({ offlineSafe: true }).input(createPostInput),
  },
  secrets: { list: base.meta(live({ reads: [SECRETS] })).output(z.array(z.string())) },
});
