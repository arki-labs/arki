/**
 * The app runs first when a workspace or a team is deleted, and can stop it.
 *
 * WHY: the engine deletes a workspace in several steps outside one transaction: its members, its teams, its
 * invitations, then the workspace row. An app row that still points into the workspace (a `restrict` foreign key)
 * fails the last step, and the workspace is left with no members and nobody able to delete it. So the app erases
 * what it keeps in the workspace first (`beforeWorkspaceDelete`, `beforeTeamDelete`), and when it cannot, its throw
 * must stop the delete before the engine deletes anything.
 *
 * Real objects: the auth engine on PGlite; the person signs up through it; the workspace and its team are made,
 * listed and deleted through its own `/organization/*` endpoints.
 */
import { describe, expect, it } from 'vitest';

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

type Deleting = { readonly workspace: string; readonly team?: string };

/** An auth whose delete hooks note what they were told, and refuse while `refuse.now` is true. */
async function notesAuth() {
  const told: Deleting[] = [];
  const refuse = { now: false };
  const refusal = new Error('The app still holds rows in this workspace.');
  const { auth, dispose } = await testAuth(definition, {
    tables: allTables,
    on: {
      beforeWorkspaceDelete: ({ organizationId }) => {
        told.push({ workspace: organizationId });
        if (refuse.now) throw refusal;
      },
      beforeTeamDelete: ({ organizationId, teamId }) => {
        told.push({ workspace: organizationId, team: teamId });
        if (refuse.now) throw refusal;
      },
    },
  });
  const signedUp = await post(auth, '/sign-up/email', { email: 'ada@notes.test', password: PASSWORD, name: 'Ada' });
  const ada = cookiesOf(signedUp);
  const created = await post(auth, '/organization/create', { name: 'Acme', slug: 'acme' }, { cookie: ada });
  const organizationId = String(Reflect.get(new Object(await created.json()), 'id'));
  const team = await post(auth, '/organization/create-team', { name: 'Core', organizationId }, { cookie: ada });
  const teamId = String(Reflect.get(new Object(await team.json()), 'id'));
  const workspaces = async () => {
    const response = await get(auth, '/organization/list', { cookie: ada });
    const list: unknown = await response.json();
    return list;
  };
  const teams = async () => {
    const response = await get(auth, `/organization/list-teams?organizationId=${organizationId}`, { cookie: ada });
    const list: unknown = await response.json();
    return list;
  };
  return { auth, dispose, ada, organizationId, teamId, told, refuse, workspaces, teams };
}

describe('deleting a workspace or a team', () => {
  it('tells the app first, with the ids, then deletes', async () => {
    const notes = await notesAuth();
    try {
      const { auth, ada, organizationId, teamId } = notes;
      const removed = await post(auth, '/organization/remove-team', { teamId, organizationId }, { cookie: ada });
      expect(removed.status).toBe(200);
      await expect(notes.teams()).resolves.not.toContainEqual(expect.objectContaining({ id: teamId }));

      const deleted = await post(auth, '/organization/delete', { organizationId }, { cookie: ada });
      expect(deleted.status).toBe(200);
      await expect(notes.workspaces()).resolves.toEqual([]);

      expect(notes.told).toEqual([{ workspace: organizationId, team: teamId }, { workspace: organizationId }]);
    } finally {
      await notes.dispose();
    }
  });

  it('deletes nothing when the app refuses: the workspace keeps its members and the team stays', async () => {
    const notes = await notesAuth();
    try {
      const { auth, ada, organizationId, teamId } = notes;
      notes.refuse.now = true;

      const removed = await post(auth, '/organization/remove-team', { teamId, organizationId }, { cookie: ada });
      expect(removed.status).toBeGreaterThanOrEqual(400);
      await expect(notes.teams()).resolves.toContainEqual(expect.objectContaining({ id: teamId }));

      const deleted = await post(auth, '/organization/delete', { organizationId }, { cookie: ada });
      expect(deleted.status).toBeGreaterThanOrEqual(400);
      // Still listed for Ada: her membership was not deleted either.
      await expect(notes.workspaces()).resolves.toEqual([expect.objectContaining({ id: organizationId })]);
    } finally {
      await notes.dispose();
    }
  });
});
