/**
 * The example shop, as one list: what it talks to, what it does, and how requests get in. Each part can use only the
 * parts above it.
 */
import { defineApp } from '@arki/dot';

import { api } from './entrypoints/api';
import { jobRunner } from './entrypoints/job-runner';
import { website } from './entrypoints/website';
import { features } from './features';
import { database } from './infra/database';
import { jobQueue } from './infra/job-queue';
import { mailer } from './infra/mailer';
import { payments } from './infra/payments';
import { sessions } from './infra/sessions';

export const app = defineApp('shop')
  // What the shop talks to. Each one is a file in `infra/`.
  .infra(
    database, // stores orders and sessions
    sessions, // keeps visitors signed in
    mailer, // sends email
    payments, // takes card payments
    jobQueue, // jobs to run later
  )
  // What the shop does: the list in `features.ts`, only `orders`.
  .features(features)
  // How requests get in.
  .entrypoints(
    api, // answers the website’s data calls
    website, // serves the pages, which call `api`
    jobRunner, // runs the queued jobs
  );
