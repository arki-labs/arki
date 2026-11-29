/**
 * `workspaceReadersOf`, the visibility rule turned around, on a real auth and a real Postgres (PGlite).
 *
 * WHY: a job with no session (scoring, notifying) asks "who can see this row?" and a web read asks "which rows can
 * this person see?". If the two answers ever differ, a person is scored or notified on a row they cannot open, or
 * misses one they can. So for every row × person of a small world the reverse rule must give exactly the rows the
 * forward rule (`workspaceReadFilter`, across all of the person's contexts) and `canSeeRow` give, and all three must
 * match the expected table written out by hand: personal rows to their owner, whole-space rows to every member,
 * team rows to the team's members in that organization only, nothing to an outsider.
 *
 * Real objects: the auth engine on PGlite; every person signs in through it, and the organizations, teams,
 * invitations and team places are made through its own `/organization/*` endpoints. The scoped rows are the subject
 * under test (no product flow writes them), so they are inserted directly.
 */
import { and, eq, or } from 'drizzle-orm';
import { pgSchema, text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defineId } from '@arki/contracts';
import { pgColumns } from '@arki/db/pg';

import type { OrganizationId, TeamId, WorkspaceContext } from '../../workspaces.js';
import { post } from '../../__fixtures__/http.js';
import { authTables } from '../../__fixtures__/tables.js';
import { defineAuth } from '../../definition.js';
import { organizationId, teamId } from '../../id-declarations.js';
import { actingAs, testAuth } from '../../testing/index.js';
import { organizationIdSchema, teamIdSchema } from '../../zod.js';
import { canSeeRow, workspaceReadersOf, workspaceReadFilter } from './kernel.js';
import { createWorkspaceTables } from './schema.js';

const c = pgColumns(pgSchema('notes'));

/** The workspace tables with the ids the kernel's types name (`organization_…`, `team_…`). */
const workspaceTables = createWorkspaceTables(c, {
  fill: 'app',
  user: { id: authTables.User.id },
  ids: {
    organization: c.id(organizationId),
    member: c.id(defineId('mem_')),
    invitation: c.id(defineId('inv_')),
    team: c.id(teamId),
    teamMember: c.id(defineId('tmem_')),
  },
});

const scopedRows = pgSchema('notes').table('scoped_rows', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  organizationId: text('organization_id').$type<OrganizationId>(),
  teamId: text('team_id').$type<TeamId>(),
});

const config = {
  table: scopedRows,
  idColumn: scopedRows.id,
  userColumn: scopedRows.userId,
  orgColumn: scopedRows.organizationId,
  teamColumn: scopedRows.teamId,
};

const definition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password'],
  verifyEmail: 'none',
  workspaces: { teams: true },
});

/** What the organization endpoints answer that this test uses: the new row's id. */
const idAnswerSchema = z.object({ id: z.string() });
const idOf = async (response: Response) => idAnswerSchema.parse(await response.json()).id;

/** The same entries in any order, none repeated: the rules answer sets, and a pair found twice is a bug. */
function expectSameSet(actual: readonly string[], expected: readonly string[]) {
  expect(new Set(actual).size).toBe(actual.length);
  expect(actual).toHaveLength(expected.length);
  expect(actual).toEqual(expect.arrayContaining([...expected]));
}

describe('workspaceReadersOf agrees with workspaceReadFilter and canSeeRow', () => {
  let started: Awaited<ReturnType<typeof startWorld>>;

  async function startWorld() {
    const test = await testAuth(definition, {
      tables: { ...authTables, ...workspaceTables },
      schema: { scopedRows },
    });
    const person = async (name: string) => {
      const { headers, user } = await actingAs(test.auth, { email: `${name}@notes.test` });
      return { name, userId: user.id, headers };
    };
    type Person = Awaited<ReturnType<typeof person>>;
    const call = async (as: Person, path: string, body: Record<string, string>) => {
      const response = await post(test.auth, path, body, as.headers);
      if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
      return response;
    };
    const invite = async (owner: Person, invitee: Person, organizationId: string, role: 'admin' | 'member') => {
      const invitationId = await idOf(
        await call(owner, '/organization/invite-member', { email: `${invitee.name}@notes.test`, role, organizationId }),
      );
      await call(invitee, '/organization/accept-invitation', { invitationId });
    };

    const olga = await person('olga');
    const adam = await person('adam');
    const mia = await person('mia');
    const nik = await person('nik');
    const bob = await person('bob');
    const otto = await person('otto');

    // Acme: Olga owns it, Adam is an admin on no team, Mia is on Core, Nik is a member on no team. Lab has nobody.
    const acme = organizationIdSchema.parse(
      await idOf(await call(olga, '/organization/create', { name: 'Acme', slug: 'acme' })),
    );
    const core = teamIdSchema.parse(
      await idOf(await call(olga, '/organization/create-team', { name: 'Core', organizationId: acme })),
    );
    const lab = teamIdSchema.parse(
      await idOf(await call(olga, '/organization/create-team', { name: 'Lab', organizationId: acme })),
    );
    await invite(olga, adam, acme, 'admin');
    await invite(olga, mia, acme, 'member');
    await invite(olga, nik, acme, 'member');
    await call(olga, '/organization/add-team-member', { teamId: core, userId: mia.userId });
    // Beta: Bob owns it; Mia is a member there too, on its Ops team.
    const beta = organizationIdSchema.parse(
      await idOf(await call(bob, '/organization/create', { name: 'Beta', slug: 'beta' })),
    );
    const ops = teamIdSchema.parse(
      await idOf(await call(bob, '/organization/create-team', { name: 'Ops', organizationId: beta })),
    );
    await invite(bob, mia, beta, 'member');
    await call(bob, '/organization/add-team-member', { teamId: ops, userId: mia.userId });

    const rows = await test.db
      .insert(scopedRows)
      .values([
        { id: 'mia-own', userId: mia.userId, organizationId: null, teamId: null },
        { id: 'otto-own', userId: otto.userId, organizationId: null, teamId: null },
        { id: 'acme-wide', userId: olga.userId, organizationId: acme, teamId: null },
        { id: 'acme-core', userId: mia.userId, organizationId: acme, teamId: core },
        { id: 'acme-lab', userId: olga.userId, organizationId: acme, teamId: lab },
        { id: 'beta-wide', userId: bob.userId, organizationId: beta, teamId: null },
        { id: 'beta-ops', userId: bob.userId, organizationId: beta, teamId: ops },
      ])
      .returning();

    // Each person's contexts, as an app builds them from its membership reads: personal, then one per organization.
    const personal = (who: Person): WorkspaceContext => ({
      userId: who.userId,
      activeOrganizationId: null,
      activeTeamId: null,
      memberTeamIds: [],
      role: null,
    });
    const inOrg = (
      who: Person,
      activeOrganizationId: OrganizationId,
      role: WorkspaceContext['role'],
      memberTeamIds: TeamId[],
    ): WorkspaceContext => ({ ...personal(who), activeOrganizationId, memberTeamIds, role });
    const people = [
      { who: olga, contexts: [personal(olga), inOrg(olga, acme, 'owner', [])] },
      { who: adam, contexts: [personal(adam), inOrg(adam, acme, 'admin', [])] },
      { who: mia, contexts: [personal(mia), inOrg(mia, acme, 'member', [core]), inOrg(mia, beta, 'member', [ops])] },
      { who: nik, contexts: [personal(nik), inOrg(nik, acme, 'member', [])] },
      { who: bob, contexts: [personal(bob), inOrg(bob, beta, 'owner', [])] },
      { who: otto, contexts: [personal(otto)] },
    ];
    return { test, rows, people };
  }

  beforeAll(async () => {
    started = await startWorld();
  });
  afterAll(async () => {
    await started.test.dispose();
  });

  /** Every (row, person) pair the reverse rule finds, as `row:person`. */
  async function reversePairs() {
    const readers = workspaceReadersOf(config, workspaceTables);
    const found = await started.test.db
      .select({ rowId: scopedRows.id, readerId: readers.readerId })
      .from(scopedRows)
      .leftJoin(readers.members, readers.joinOn)
      .where(readers.visible);
    const nameOf = (userId: string) => started.people.find(({ who }) => who.userId === userId)?.who.name ?? userId;
    return found.map(pair => `${pair.rowId}:${nameOf(pair.readerId)}`);
  }

  /** Every (row, person) pair the forward rule finds, each person reading under all of their contexts. */
  async function forwardPairs() {
    const pairs: string[] = [];
    for (const { who, contexts } of started.people) {
      const seen = await started.test.db
        .select({ rowId: scopedRows.id })
        .from(scopedRows)
        .where(or(...contexts.map(ctx => workspaceReadFilter(config, ctx))));
      pairs.push(...seen.map(row => `${row.rowId}:${who.name}`));
    }
    return pairs;
  }

  /** The same pairs from `canSeeRow`, evaluated in memory. */
  function inMemoryPairs() {
    return started.people.flatMap(({ who, contexts }) =>
      started.rows.filter(row => contexts.some(ctx => canSeeRow(config, row, ctx))).map(row => `${row.id}:${who.name}`),
    );
  }

  const expected = [
    'mia-own:mia',
    'otto-own:otto',
    'acme-wide:olga',
    'acme-wide:adam',
    'acme-wide:mia',
    'acme-wide:nik',
    'acme-core:mia',
    'beta-wide:bob',
    'beta-wide:mia',
    'beta-ops:mia',
  ];

  it('finds exactly the readers the hand-written table names', async () => {
    expectSameSet(await reversePairs(), expected);
  });

  it('gives the same pairs as the forward rule and as canSeeRow', async () => {
    const reverse = await reversePairs();
    expectSameSet(await forwardPairs(), reverse);
    expectSameSet(inMemoryPairs(), reverse);
  });

  it('narrows to one person’s rows in every organization they belong to', async () => {
    const readers = workspaceReadersOf(config, workspaceTables);
    const mia = started.people.find(({ who }) => who.name === 'mia')?.who;
    if (!mia) throw new Error('Mia is not in the world');
    const seen = await started.test.db
      .select({ rowId: scopedRows.id })
      .from(scopedRows)
      .leftJoin(readers.members, readers.joinOn)
      .where(and(readers.visible, eq(readers.readerId, mia.userId)));
    expectSameSet(
      seen.map(row => row.rowId),
      ['mia-own', 'acme-wide', 'acme-core', 'beta-wide', 'beta-ops'],
    );
  });
});
