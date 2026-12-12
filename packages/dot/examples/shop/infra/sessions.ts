import { infra } from '@arki/dot';

import { database } from './database';

/** Keeps visitors signed in. It stores each session in the database, so it needs the database. */
export const sessions = infra({
  name: 'sessions',
  needs: { db: database.provides.db },
  provides: {
    sessions: ({ db }) => ({
      signIn: (email: string) => {
        const token = crypto.randomUUID();
        db.sessions.set(token, { token, email });
        return token;
      },
      /** Who sent the request, from its `session` cookie; null when signed out. */
      customerOf: (request: Request) => {
        const token = /(?:^|;\s*)session=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
        const session = token === undefined ? undefined : db.sessions.get(token);
        return session === undefined ? null : { email: session.email };
      },
    }),
  },
});
