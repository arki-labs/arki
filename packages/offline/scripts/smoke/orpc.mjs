// Smoke test of ./orpc: the offline-safe marker and the idempotency key id. The entry holds no server
// code, so it runs wherever oRPC does. oRPC needs Web Streams (TransformStream), which React Native
// lacks, so this entry runs on Node, Bun, Deno and browsers only (package.json "arki.entryRuntimes").

import { oc } from "@orpc/contract";
import { z } from "zod";

import * as offlineOrpc from "@arki/offline/orpc";

const marked = offlineOrpc.offlineSafe(oc.input(z.object({ n: z.number() })));

const checks = [
  ["offlineSafe marks the contract", marked["~orpc"].meta.offlineSafe, true],
  [
    "the entry holds no server code",
    typeof offlineOrpc.idempotency === "undefined" &&
      typeof offlineOrpc.IdempotencyRepository === "undefined",
    true,
  ],
  [
    "idempotencyKeyId makes an id its schema accepts",
    offlineOrpc.idempotencyKeyId.schema.safeParse(
      offlineOrpc.idempotencyKeyId.create(),
    ).success,
    true,
  ],
];

const runtime =
  typeof HermesInternal !== "undefined"
    ? "hermes"
    : typeof Deno !== "undefined"
      ? `deno ${Deno.version.deno}`
      : typeof Bun !== "undefined"
        ? `bun ${Bun.version}`
        : typeof navigator !== "undefined" &&
            navigator.userAgent &&
            !navigator.userAgent.includes("Node")
          ? `browser ${navigator.userAgent}`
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
  if (typeof globalThis.process !== "undefined") globalThis.process.exit(1);
  throw new Error(summary);
}
console.log(summary);
// Timers of the query client and the queue keep some engines alive after the checks end.
if (typeof globalThis.process !== "undefined") globalThis.process.exit(0);
