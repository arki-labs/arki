/**
 * `sendInvitation`: the invited person is told about a workspace invitation.
 *
 * WHY: an invitation nobody hears about is a dead end. The app needs the invitation's id (its link
 * carries it), the invited address, the workspace's name and who asked, on every invite and every
 * re-sent invite. When the mail cannot go out, the invitation stays, so a re-send can still reach
 * the person.
 *
 * Real objects: the auth engine on PGlite; people sign in through it; the workspace and the
 * invitation are made through its own `/organization/*` endpoints. `sendInvitation` is the app's
 * binding: here it keeps what it was given, as an app's mailer keeps what it sends.
 */
import { describe, expect, it } from 'vitest';

import type { WorkspaceInvitation } from '../types.js';
import { cookiesOf, PASSWORD, post } from '../../__fixtures__/http.js';
import { allTables } from '../../__fixtures__/tables.js';
import { defineAuth } from '../../definition.js';
import { testAuth } from '../../testing/index.js';

const definition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password'],
  verifyEmail: 'none',
  workspaces: { teams: true },
});

const signUp = async (auth: Parameters<typeof post>[0], email: string, name: string) =>
  cookiesOf(await post(auth, '/sign-up/email', { email, password: PASSWORD, name }));

describe('sendInvitation', () => {
  it('gets the id, the address, the workspace and the inviter, on every invite and re-send', async () => {
    const told: WorkspaceInvitation[] = [];
    const { auth, dispose } = await testAuth(definition, {
      tables: allTables,
      sendInvitation: invitation => {
        told.push(invitation);
        return Promise.resolve();
      },
    });
    try {
      const ada = await signUp(auth, 'ada@notes.test', 'Ada');
      const created = await post(auth, '/organization/create', { name: 'Acme', slug: 'acme' }, { cookie: ada });
      const organizationId: unknown = Reflect.get(new Object(await created.json()), 'id');

      const invited = await post(
        auth,
        '/organization/invite-member',
        { email: 'Bob@Notes.test', role: 'member', organizationId },
        { cookie: ada },
      );
      expect(invited.status).toBe(200);
      const invitationId: unknown = Reflect.get(new Object(await invited.json()), 'id');

      expect(told).toEqual([
        expect.objectContaining({
          id: invitationId,
          email: 'bob@notes.test',
          role: 'member',
          organization: { id: organizationId, name: 'Acme' },
          inviter: { name: 'Ada', email: 'ada@notes.test' },
          expiresAt: expect.any(Date),
        }),
      ]);

      const resent = await post(
        auth,
        '/organization/invite-member',
        { email: 'bob@notes.test', role: 'member', organizationId, resend: true },
        { cookie: ada },
      );
      expect(resent.status).toBe(200);
      expect(told.map(invitation => invitation.id)).toEqual([invitationId, invitationId]);
    } finally {
      await dispose();
    }
  });

  it('keeps the invitation when the app cannot tell the person, and a re-send tells them', async () => {
    let transportUp = false;
    const told: WorkspaceInvitation[] = [];
    const { auth, dispose } = await testAuth(definition, {
      tables: allTables,
      sendInvitation: invitation => {
        if (!transportUp) return Promise.reject(new Error('The mail transport is down.'));
        told.push(invitation);
        return Promise.resolve();
      },
    });
    try {
      const ada = await signUp(auth, 'ada@notes.test', 'Ada');
      const created = await post(auth, '/organization/create', { name: 'Acme', slug: 'acme' }, { cookie: ada });
      const organizationId: unknown = Reflect.get(new Object(await created.json()), 'id');
      const invite = (resend: boolean) =>
        post(
          auth,
          '/organization/invite-member',
          { email: 'bob@notes.test', role: 'member', organizationId, resend },
          { cookie: ada },
        );
      // The engine logs the throw and still answers: the invitation is made.
      const first = await invite(false);
      expect(first.status).toBe(200);
      const invitationId: unknown = Reflect.get(new Object(await first.json()), 'id');
      expect(told).toEqual([]);

      transportUp = true;
      const resent = await invite(true);
      expect(resent.status).toBe(200);
      expect(told.map(invitation => invitation.id)).toEqual([invitationId]);
    } finally {
      await dispose();
    }
  });
});
