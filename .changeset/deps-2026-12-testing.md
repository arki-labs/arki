---
'@arki/testing': minor
---

`msw` is a peer dependency for `@arki/testing/msw`. Its range is now `^3.0.13`. `setupMswServer` keeps its options: `onUnhandledRequest` still takes `error`, `warn` or `bypass` and is passed to msw 3 as `onUnhandledFrame`. The re-exported `http`, `HttpResponse`, `delay` and `passthrough` now come from msw 3. Upgrade steps: `docs/upgrades/0.4.1-to-0.5.0.md`.

no docs impact: the upgrade guide is the docs change.
no demo impact: demos pick up the new versions from the catalog.
