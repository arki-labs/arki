// Smoke test of ./server: the idempotency middleware replays the stored answer for a repeated key.
// Server engines only (package.json "arki.entryRuntimes": node, bun, deno).

import { oc } from "@orpc/contract";
import { createRouterClient, implement } from "@orpc/server";
import { z } from "zod";

import { offlineSafe } from "@arki/offline/orpc";
import * as offlineServer from "@arki/offline/server";

const contract = {
  posts: {
    create: offlineSafe(oc.input(z.object({ title: z.string() }))),
  },
};

let handlerRuns = 0;
const rows = new Map();
const store = {
  find: async (key, path, userId) => rows.get(`${key}|${path}|${userId}`) ?? null,
  store: async (key, path, userId, response) =>
    void rows.set(`${key}|${path}|${userId}`, response),
};
const impl = implement(contract).$context().use(offlineServer.idempotency(store));
const router = impl.router({
  posts: {
    create: impl.posts.create.handler(() => ({
      id: `post_${String(++handlerRuns)}`,
    })),
  },
});
const context = {
  headers: new Headers({ "Idempotency-Key": "key-1", "Offline-Actor": "usr_1" }),
  session: { user: { id: "usr_1" } },
};
const client = createRouterClient(router, { context });
await client.posts.create({ title: "a" });
const second = await client.posts.create({ title: "a" });

const checks = [
  ["idempotency replays the stored answer", `${handlerRuns}:${second.id}`, "1:post_1"],
  [
    "the repositories and table builder are exported",
    ["IdempotencyRepository", "SqliteIdempotencyRepository", "createIdempotencyTable", "idempotencyKeys"]
      .map((name) => typeof offlineServer[name])
      .join(","),
    "function,function,function,object",
  ],
];

const runtime =
  typeof Deno !== "undefined"
    ? `deno ${Deno.version.deno}`
    : typeof Bun !== "undefined"
      ? `bun ${Bun.version}`
      : `node ${globalThis.process?.version ?? ""}`;

let failed = 0;
for (const [name, actual, expected] of checks) {
  if (actual !== expected) {
    failed++;
    console.error(
      `FAIL ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

const summary = `${runtime}: ${checks.length - failed}/${checks.length} smoke checks passed`;
if (failed > 0) {
  console.error(summary);
  globalThis.process?.exit(1);
  throw new Error(summary);
}
console.log(summary);
globalThis.process?.exit(0);
