# Runtime support

Where @arki/async is tested, and how.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | pass   | v22.13.1              | 2026-11-05 |
| bun     | pass   | 1.4.2                 | 2026-11-05 |
| deno    | pass   | 2.9.8                 | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17     | 2026-11-05 |

<!-- runtimes:end -->

## Notes

Pure ESM. Runtime dependencies are `@arki/clock`, `@arki/failure`, `@arki/schema` and the OpenTelemetry API. Hermes has no `Promise.withResolvers` or `AbortSignal.any`, so this package uses neither. Vitest and Jest fake timers work without setup.
