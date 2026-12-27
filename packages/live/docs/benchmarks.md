# Benchmarks

<!-- bench:start -->

Numbers pending an idle publish run (`bun run bench --profile publish --write-readme`); none is recorded yet.

What `bench/live.bench.ts` measures, each case checked against its contract before it is timed:

- Fan-out: one commit to 1, 100 and 1 000 streams, cursor sealing included, at the hub and through the endpoint and client. The overload cap is never reached.
- A reconnect storm: 1 000 streams resuming from one cursor.
- Freshness per strategy (deterministic counts): origin queries per commit, wasted fetches, staleness, for live queries with table hints and with scoped hints (per-tenant grants through the real hub projection; the run fails above 3.0 queries per commit or on any cross-tenant fetch), a TanStack DB query collection, invalidate-everything and `refetchInterval` polling, on 20 and 200 tenants with a hot table.
- Writer overhead on PGlite: single-row, bulk and multi-table commits, a one-row insert into a 20 000-row table (the scoped-trigger cost lane), and one statement over 1, 1 000 and 100 000 rows of 200 tenants, with no triggers, the table triggers and the scoped triggers.

Not measured: an Electric collection (it needs logical replication and the Electric service) and a parser race against `@microsoft/fetch-event-source` (not in the workspace catalog).
<!-- bench:end -->
