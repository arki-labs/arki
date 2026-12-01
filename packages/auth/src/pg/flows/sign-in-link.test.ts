/**
 * `auth.signInLink` is how an operator tool (Foreman's "impersonate") gets into a user's account:
 * a real magic link, minted by the engine's own magic-link code, handed back instead of mailed.
 * It must sign in exactly that user, once, and never reach the user's inbox, or the user would
 * get a sign-in mail they never asked for.
 */
import { describe, expect, it } from 'vitest';

import { cookiesOf, get, post } from '../../__fixtures__/http.js';
import { authTables } from '../../__fixtures__/tables.js';
import { defineAuth } from '../../definition.js';
import { lastMagicLink, testAuth } from '../../testing/index.js';

const definition = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['magicLink'] });
const passwordOnly = defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'] });

const signedIn = (response: Response) =>
  response.headers.getSetCookie().some(line => /session_token=[^;]+/.test(line) && !/max-age=0/i.test(line));

/** Ada signs up the way every user does: she asks for a link and opens it. */
async function signUpAda(auth: Parameters<typeof get>[0], mail: Parameters<typeof lastMagicLink>[0]) {
  await post(auth, '/sign-in/magic-link', { email: 'ada@notes.test' });
  await get(auth, lastMagicLink(mail, 'ada@notes.test'));
}

describe('signInLink', () => {
  it("signs the operator in as the user, once, and sends the user no mail", async () => {
    const { auth, mail, dispose } = await testAuth(definition, { tables: authTables });
    try {
      await signUpAda(auth, mail);
      const mailsBefore = mail.sentTo('ada@notes.test').length;

      const link = await auth.signInLink({ email: 'Ada@Notes.test', callbackURL: '/today' });
      if (link === null) throw new Error('expected a link for an existing user');
      expect(mail.sentTo('ada@notes.test')).toHaveLength(mailsBefore);
      expect(link.expiresAt.getTime()).toBeGreaterThan(Date.now());

      const first = await get(auth, new URL(link.url));
      expect(signedIn(first)).toBe(true);
      expect(first.headers.get('location')).toMatch(/\/today$/);
      const principal = await auth.principal(new Headers({ cookie: cookiesOf(first) }));
      expect(principal?.user.email).toBe('ada@notes.test');

      expect(signedIn(await get(auth, new URL(link.url)))).toBe(false);
    } finally {
      await dispose();
    }
  });

  it('is null for an address with no account, and creates none', async () => {
    const { auth, db, dispose } = await testAuth(definition, { tables: authTables });
    try {
      expect(await auth.signInLink({ email: 'stranger@notes.test' })).toBeNull();
      expect(await db.select().from(authTables.User)).toHaveLength(0);
      expect(await db.select().from(authTables.Verification)).toHaveLength(0);
    } finally {
      await dispose();
    }
  });

  it('refuses an auth without magic links', async () => {
    const { auth, dispose } = await testAuth(passwordOnly, { tables: authTables });
    try {
      await expect(auth.signInLink({ email: 'ada@notes.test' })).rejects.toMatchObject({ code: 'ARKI_AUTH_E001' });
    } finally {
      await dispose();
    }
  });
});
