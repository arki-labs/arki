/**
 * The app can refuse an invitation and a join: `beforeInvitationCreate` and `beforeInvitationAccept`.
 *
 * WHY: an app may keep its own limit on who joins a workspace, such as the seats it was paid for. The check must sit
 * inside the engine's own invite and accept steps, or a client could call the engine's endpoints directly and walk
 * past it. A refusal is an expected outcome, so the app returns a failure; the client must get its status, code and
 * message, to say in plain words what to do. A refused invite makes nothing, and a refused join leaves the
 * invitation open for a later try.
 *
 * Real objects: the auth engine on PGlite; people sign up through it; the workspace, the invitation and the join go
 * through its own `/organization/*` endpoints.
 */
import { describe, expect, it } from 'vitest';

import { defineFailure } from '@arki/failure';

import { cookiesOf, get, PASSWORD, post } from '../../__fixtures__/http.js';
import { allTables } from '../../__fixtures__/tables.js';
import { defineAuth } from '../../definition.js';
import { testAuth } from '../../testing/index.js';

const definition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password'],
  verifyEmail: 'none',
  workspaces: { teams: true },
});

const NoSeatLeft = defineFailure('notes.no_seat_left', { status: 402, message: 'Buy a seat to invite someone.' });
const WorkspaceFull = defineFailure('notes.workspace_full', { status: 409, message: 'This workspace is full.' });

const signUp = async (auth: Parameters<typeof post>[0], email: string, name: string) =>
  cookiesOf(await post(auth, '/sign-up/email', { email, password: PASSWORD, name }));

/** An auth whose invitation hooks note what they were told, and refuse while `refuse` says so. */
async function notesAuth() {
  const told: unknown[] = [];
  const refuse = { invite: false, join: false };
  const { auth, dispose } = await testAuth(definition, {
    tables: allTables,
    on: {
      beforeInvitationCreate: event => {
        told.push({ invite: event });
        return refuse.invite ? NoSeatLeft() : undefined;
      },
      beforeInvitationAccept: event => {
        told.push({ join: event });
        return refuse.join ? WorkspaceFull() : undefined;
      },
    },
  });
  const ada = await signUp(auth, 'ada@notes.test', 'Ada');
  // Bob signs in verified: the engine lets only a verified address accept an invitation.
  const bobSignedIn = await auth.testing.signIn({ email: 'bob@notes.test' });
  const bob = bobSignedIn.headers.get('cookie') ?? '';
  const created = await post(auth, '/organization/create', { name: 'Acme', slug: 'acme' }, { cookie: ada });
  const organizationId = String(Reflect.get(new Object(await created.json()), 'id'));
  const invite = () =>
    post(
      auth,
      '/organization/invite-member',
      { email: 'bob@notes.test', role: 'member', organizationId },
      { cookie: ada },
    );
  const pending = async () => {
    const response = await get(auth, `/organization/list-invitations?organizationId=${organizationId}`, {
      cookie: ada,
    });
    const list: unknown = await response.json();
    return list;
  };
  return { auth, dispose, ada, bob, organizationId, told, refuse, invite, pending };
}

describe('the app refuses an invitation or a join', () => {
  it('answers a refused invite with the failure and makes no invitation', async () => {
    const notes = await notesAuth();
    try {
      notes.refuse.invite = true;
      const refused = await notes.invite();
      expect(refused.status).toBe(402);
      await expect(refused.json()).resolves.toEqual(
        expect.objectContaining({ code: 'notes.no_seat_left', message: 'Buy a seat to invite someone.' }),
      );
      await expect(notes.pending()).resolves.toEqual([]);
      expect(notes.told).toEqual([
        { invite: { organizationId: notes.organizationId, email: 'bob@notes.test', inviterId: expect.any(String) } },
      ]);

      notes.refuse.invite = false;
      const invited = await notes.invite();
      expect(invited.status).toBe(200);
    } finally {
      await notes.dispose();
    }
  });

  it('answers a refused join with the failure and keeps the invitation open, so a later join works', async () => {
    const notes = await notesAuth();
    try {
      const invited = await notes.invite();
      const invitationId = String(Reflect.get(new Object(await invited.json()), 'id'));

      notes.refuse.join = true;
      const refused = await post(
        notes.auth,
        '/organization/accept-invitation',
        { invitationId },
        { cookie: notes.bob },
      );
      expect(refused.status).toBe(409);
      await expect(refused.json()).resolves.toEqual(
        expect.objectContaining({ code: 'notes.workspace_full', message: 'This workspace is full.' }),
      );
      await expect(notes.pending()).resolves.toEqual([
        expect.objectContaining({ id: invitationId, status: 'pending' }),
      ]);
      expect(notes.told).toContainEqual({
        join: { organizationId: notes.organizationId, invitationId, userId: expect.any(String) },
      });

      notes.refuse.join = false;
      const joined = await post(notes.auth, '/organization/accept-invitation', { invitationId }, { cookie: notes.bob });
      expect(joined.status).toBe(200);
    } finally {
      await notes.dispose();
    }
  });
});
