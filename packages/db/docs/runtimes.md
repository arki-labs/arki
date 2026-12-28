# Runtime support

Which runtime each `@arki/db` entry runs on, and the dates it was tested.

| Entry                                             | Node | Bun                                   | Deno | Browser | Hermes  |
| ------------------------------------------------- | ---- | ------------------------------------- | ---- | ------- | ------- |
| `@arki/db/transaction`, `@arki/db/orpc`           | yes  | yes                                   | yes  | yes     | blocked |
| `@arki/db/init` (node-postgres)                   | yes  | yes (Bun SQL via the `bun` condition) | no   | no      | no      |
| `@arki/db/runtime-local` (PGlite)                 | yes  | yes                                   | no   | no      | no      |
| `@arki/db/libsql`, `@arki/db/libsql/dot` (SQLite) | yes  | yes                                   | no   | no      | no      |
| `@arki/db/sqlite` (tables, `idColumns`)           | yes  | yes                                   | no   | no      | no      |

`@arki/db/transaction` and `@arki/db/orpc` are portable: they load no driver. The driver entries need a server runtime with sockets or a file system.

Hermes (React Native) is blocked. The oRPC dependency uses rest-destructured parameters, and Hermes does not run them. A skipped Hermes test is not evidence of support.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | n/a | - | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->
