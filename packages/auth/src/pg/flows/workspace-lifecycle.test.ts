/**
 * `workspaces.lifecycle: 'app'` closes the engine's create, rename and delete routes.
 *
 * WHY: an app that owns workspace creation has rules the engine does not know: a limit per person, one free trial,
 * an erase job that removes stored files before the rows go. Left open, `/organization/create` lets any signed-in
 * person make workspaces past those rules, and `/organization/delete` drops the rows while the files stay. So with
 * `'app'` those routes answer 404 for everyone, in every spelling of the path the engine would still route.
 *
 * Real objects: the auth engine on PGlite; the person signs up through it. The workspace is written the way an app
 * that owns the lifecycle writes it: its own insert into the workspace tables.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { cookiesOf, get, PASSWORD, post } from '../../__fixtures__/http.js';
import { allTables } from '../../__fixtures__/tables.js';
import { defineAuth } from '../../definition.js';
import { testAuth } from '../../testing/index.js';

const definitionFor = (lifecycle: 'engine' | 'app') =>
  defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'], verifyEmail: 'none', workspaces: { teams: false, lifecycle } });

async function ownerOfAppWorkspace() {
  const { auth, db, dispose } = await testAuth(definitionFor('app'), { tables: allTables });
  const signedUp = await post(auth, '/sign-up/email', { email: 'ada@notes.test', password: PASSWORD, name: 'Ada' });
  const cookie = cookiesOf(signedUp);
  const userId = String(Reflect.get(Reflect.get(new Object(await signedUp.json()), 'user'), 'id'));
  const organizationId = 'org_app_made' as const;
  await db.insert(allTables.Organization).values({ id: organizationId, name: 'Acme', slug: 'acme', createdAt: new Date() });
  await db.insert(allTables.Member).values({ id: 'mem_app_made', organizationId, userId, role: 'owner', createdAt: new Date() });
  return { auth, db, dispose, cookie, organizationId };
}

describe("workspaces.lifecycle: 'app'", () => {
  it('refuses a workspace made through the engine, in every spelling of the path', async () => {
    const { auth, db, dispose, cookie } = await ownerOfAppWorkspace();
    try {
      for (const path of ['/organization/create', '/organization/create/', '/organization/create//', '/organization//create', '/ORGANIZATION/CREATE']) {
        const answer = await post(auth, path, { name: 'Side door', slug: `side-door-${path.length}` }, { cookie });
        expect(answer.status, path).toBe(404);
      }
      const made = await db.select().from(allTables.Organization).where(eq(allTables.Organization.name, 'Side door'));
      expect(made).toEqual([]);
    } finally {
      await dispose();
    }
  });

  it('refuses rename and delete by the owner, and keeps the workspace as it was', async () => {
    const { auth, db, dispose, cookie, organizationId } = await ownerOfAppWorkspace();
    try {
      const renamed = await post(auth, '/organization/update', { organizationId, data: { name: 'Renamed' } }, { cookie });
      const deleted = await post(auth, '/organization/delete', { organizationId }, { cookie });
      expect([renamed.status, deleted.status]).toEqual([404, 404]);
      const rows = await db.select().from(allTables.Organization).where(eq(allTables.Organization.id, organizationId));
      expect(rows.map(row => row.name)).toEqual(['Acme']);
    } finally {
      await dispose();
    }
  });

  it('keeps set-active open for a member and refuses it for a workspace the person is not in', async () => {
    const { auth, dispose, cookie, organizationId } = await ownerOfAppWorkspace();
    try {
      const own = await post(auth, '/organization/set-active', { organizationId }, { cookie });
      expect(own.status).toBe(200);
      const stranger = await post(auth, '/sign-up/email', { email: 'eve@notes.test', password: PASSWORD, name: 'Eve' });
      const foreign = await post(auth, '/organization/set-active', { organizationId }, { cookie: cookiesOf(stranger) });
      expect(foreign.status).toBe(403);
      const session = await get(auth, '/get-session', { cookie: cookiesOf(stranger) });
      expect(Reflect.get(Reflect.get(new Object(await session.json()), 'session'), 'activeOrganizationId')).toBeNull();
    } finally {
      await dispose();
    }
  });
});

describe("workspaces.lifecycle: 'engine' (the default)", () => {
  it('still lets a signed-in person make a workspace through the engine', async () => {
    const { auth, dispose } = await testAuth(definitionFor('engine'), { tables: allTables });
    try {
      const signedUp = await post(auth, '/sign-up/email', { email: 'ada@notes.test', password: PASSWORD, name: 'Ada' });
      const created = await post(auth, '/organization/create', { name: 'Acme', slug: 'acme' }, { cookie: cookiesOf(signedUp) });
      expect(created.status).toBe(200);
    } finally {
      await dispose();
    }
  });
});
