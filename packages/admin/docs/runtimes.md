# Runtime support

Where `@arki/admin` runs, and the dates it was tested.

The handler uses the Fetch `Request` and `Response` types and Web Crypto (`globalThis.crypto.subtle`). `schemaHash` throws `ARKI_ADMIN_E006` when Web Crypto is missing. The entry `@arki/admin` carries no Node built-ins and no secrets.

<!-- runtimes:start -->

| Runtime | Result | Version tested | Date (UTC) |
| ------- | ------ | -------------- | ---------- |
| node    | pass   | v22.13.1       | 2026-11-05 |
| bun     | pass   | 1.4.2          | 2026-11-05 |
| deno    | pass   | 2.9.8          | 2026-11-05 |
| browser | n/a    | -              | 2026-11-05 |
| hermes  | n/a    | -              | 2026-11-05 |

<!-- runtimes:end -->
