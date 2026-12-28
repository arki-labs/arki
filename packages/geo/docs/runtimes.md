# Runtime support: @arki/geo

The maths in `@arki/geo` is pure and runs on Node, Bun, Deno, browsers and Hermes. `@arki/geo/geocoding` runs on Node, Bun and Deno only, because `node-geocoder` needs Node's `readline`. `@arki/geo/react` and `@arki/geo/react/google-maps` need React 18 or later.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | pass   | v22.13.1              | 2026-11-05 |
| bun     | pass   | 1.4.2                 | 2026-11-05 |
| deno    | pass   | 2.9.8                 | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17     | 2026-11-05 |

- `./geocoding` runs on node, bun, deno (`scripts/smoke/geocoding.mjs`).

<!-- runtimes:end -->

