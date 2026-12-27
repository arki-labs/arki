# Runtime support

Where @arki/mail is tested.

The core, `templates/auth` and the `http/*` transports use only `fetch` and run on Node, Bun and Deno. `node/ses` needs Node or Bun. `react` needs the `react`, `react-email` and `@react-email/render` peers. `pg` and `dot` need `@arki/journal`, `drizzle-orm` and `@arki/dot`.

<!-- runtimes:start -->

| Runtime | Result | Version tested | Date (UTC) |
| ------- | ------ | -------------- | ---------- |
| node    | pass   | v22.13.1       | 2026-11-05 |
| bun     | pass   | 1.4.2          | 2026-11-05 |
| deno    | pass   | 2.9.8          | 2026-11-05 |
| browser | n/a    | -              | 2026-11-05 |
| hermes  | n/a    | -              | 2026-11-05 |

<!-- runtimes:end -->
