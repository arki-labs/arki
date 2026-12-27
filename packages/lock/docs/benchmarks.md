# Benchmarks


There are no numbers in this README on purpose. Numbers in a README go stale, and a number from a busy machine misleads. The suite in `bench/` compares each store with the well-known library for the same job (`async-mutex`, `p-limit`, `pg-advisory-lock`, `proper-lockfile`, `redis-semaphore`, `redlock-universal`), and with the same work written by hand against the same database.

To measure, run this on an idle machine:

```sh
bun run bench --profile publish --write-readme
```

Do not run benchmarks in parallel, and do not quote a run from a loaded machine.

