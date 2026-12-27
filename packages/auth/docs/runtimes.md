# Runtime support

Where @arki/auth is tested, and what runs where.

`@arki/auth` and `@arki/auth/password` are pure: no engine, no database, no Node built-ins. The password hash is scrypt in pure JavaScript (`@noble/hashes`). The smoke script loads `.`, `./ids`, `./zod`, `./password` and `./workspaces` through the export map and checks them. `./seal` is pure too: WebCrypto only (X25519, HKDF, AES-GCM). The seal smoke script proves it on Node, Bun, Deno and the browser; it does not run on Hermes, which has no WebCrypto X25519.

`./ids` and `./workspaces` are pure too: `./ids` declares its ids with `defineId` (`@arki/contracts`), and the workspace database parts live on `./pg/workspaces`. `./zod` is pure and needs Zod. The smoke scripts run on Node, Bun, Deno and in a browser against the built package.

ID generators return their inferred ID or `IdGenerationFailure` from `@arki/contracts`. Narrow with `isFailure` before using the value, and declare `ID_GENERATION_FAILURES` at managed boundaries. ID types and schemas still describe successful strings only. Table defaults bridge failures to Drizzle's exception protocol; owned DB transactions recover the canonical failure.

Every other entry is Node and Bun.

`./react` and `./react/templates` are the exception. They load only inside a bundler, because they render `@arki/ui` source. `package.json` lists them in `arki.bundlerOnly`, so the release smoke checks them with a Vite build, not a plain Node import.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->
