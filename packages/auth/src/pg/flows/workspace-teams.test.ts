/**
 * A new workspace starts with no teams.
 *
 * WHY: the engine's default is to make a team named after each new workspace and put its creator on
 * it. Nobody asked for that team, yet it shows in every team list and switcher, and anything shared
 * with it reaches only its creator. Teams are made on purpose, or not at all, so the last one can
 * be deleted too.
 *
 * Real objects: the auth engine on PGlite; the person signs up through it; the workspace and its
 * teams are made and listed through its own `/organization/*` endpoints.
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

describe('a new workspace', () => {
  it('has no teams until someone makes one, and can go back to none', async () => {
    const { auth, dispose } = await testAuth(definition, { tables: allTables });
    try {
      const signedUp = await post(auth, '/sign-up/email', { email: 'ada@notes.test', password: PASSWORD, name: 'Ada' });
      const ada = cookiesOf(signedUp);
      const created = await post(auth, '/organization/create', { name: 'Acme', slug: 'acme' }, { cookie: ada });
      const organizationId = String(Reflect.get(new Object(await created.json()), 'id'));
      const listTeams = async () => {
        const response = await get(auth, `/organization/list-teams?organizationId=${organizationId}`, { cookie: ada });
        expect(response.status).toBe(200);
        const teams: unknown = await response.json();
        return teams;
      };

      await expect(listTeams()).resolves.toEqual([]);

      const team = await post(auth, '/organization/create-team', { name: 'Core', organizationId }, { cookie: ada });
      expect(team.status).toBe(200);
      await expect(listTeams()).resolves.toEqual([expect.objectContaining({ name: 'Core' })]);

      // And back to none: the only team can be deleted.
      const teamId: unknown = Reflect.get(new Object(await team.json()), 'id');
      const removed = await post(auth, '/organization/remove-team', { teamId, organizationId }, { cookie: ada });
      expect(removed.status).toBe(200);
      await expect(listTeams()).resolves.toEqual([]);
    } finally {
      await dispose();
    }
  });
});
