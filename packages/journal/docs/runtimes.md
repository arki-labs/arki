# Runtime support

The core and `@arki/journal/errors` hold no driver. They load on Node, Bun, Deno and in the browser. `bun run test:runtimes` proves that. The write path needs a Drizzle database on Postgres, so it runs where your driver runs (Node, Bun). `@arki/journal/testing` runs an in-memory PGlite for tests. `@arki/journal/kurrentdb` runs where `@kurrent/kurrentdb-client` runs (gRPC: Node and Bun); its tests use Node.
