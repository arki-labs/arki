# Runtime support

Where @arki/string is tested, and how.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | pass | V1 250829098.0.17 | 2026-11-05 |
<!-- runtimes:end -->

## Notes

The library uses only ECMAScript 2022 plus Unicode property escapes. It uses no `Buffer`, `atob`, `TextEncoder`, `node:` imports or ES2023 array-copy methods. The one feature check is `Intl.Segmenter`. When it is missing, an in-house fallback follows Unicode 18. ICU engines through Unicode 17 still split a leading Indic virama from the consonant after it, so a string with that sequence can measure differently on Hermes than on V8.
