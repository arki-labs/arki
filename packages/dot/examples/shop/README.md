# The example shop

A small shop written for the arki.dev pages to quote. It is real arki code: `bun run typecheck` checks every file,
and the files marked "refused on purpose" prove each refusal with `// @ts-expect-error`. The app never imports it,
so it is not bundled. The infra parts are stand-ins that keep their data in memory, so nothing needs installing.
