# @arki/content-build

## 0.2.2

### Patch Changes

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

## 0.2.1

### Patch Changes

- 4f24c6d: Each package README now records what it instruments, including why these packages need no spans.
- 744896d: Add the agent guide, AGENTS.md and the missing README sections, and fix the doc errors in these packages.
- 2a9dea1: Reading time leaves inline `<svg>` blocks out in one pass. A post with many `<svg` tags and no `</svg>` after them read on to the end from each tag. It removes the same blocks as before.
- 763b232: Declares the engines it supports and documents them in the README.

## 0.2.0

### Minor Changes

- c6b4949: The jobs packages return failures and stop failing silently. Breaking in 0.x.

  - **`@arki/queue`.** A queue worker that fails to start in the background is logged at error level, and `stop()` and `app.dispose()` return the new `QueueWorkerStartFailed` failure (`queue.worker_start_failed`). Before, it was logged at debug level only. `outbox.schedule` returns `InvalidInput` for args that are not plain JSON or are over `maxArgsBytes`; before, it threw `OUTBOX_E003`, which is removed from `OUTBOX_ERROR_CODES`. `CronPatterns.everySeconds`, `everyMinutes`, `everyHours`, `everyDays` and `monthly` refuse `NaN` and fractions. The internal shape checks use `@arki/schema`.
  - **`@arki/offline`.** `createOfflineMutationQueue` takes `retry` (an `@arki/resilience` `Backoff`, default exponential from 1 s to 30 s, at most 5 retries) in place of `maxRetries` and `backoff`. `stop()` now cancels the wait of a running drain. `offline.dispose()` is new and removes the queue's window listeners. `persistNow()` resolves the new `QueryCachePersistFailed` failure (`offline.query_cache_persist_failed`) when IndexedDB refuses the write; before, it rejected with the raw browser error. A stored query cache that does not match its shape is dropped and refetched, not restored. New dependency: `@arki/resilience`.
  - **`@arki/content-build`.** `compileMarkdown` sanitizes raw HTML by default (GitHub rules: no `<script>`, no event handlers, no `javascript:` links). Pass `trustedHtml: true` to keep it as written. Remote cover images time out after 15 s and stop at 20 MiB (`timeoutMs`, `maxBytes`). New dependency: `rehype-sanitize`.

- b861716: Add `compileMarkdown` to `@arki/content-build/config`: compiles plain GitHub markdown (not MDX) to HTML with GFM, GitHub heading ids, autolinked headings and highlighted code, and returns the headings for a table of contents. A `rewriteLink` option rewrites, drops or keeps each link.

### Patch Changes

- `sharp` moves to `^0.35.5`. Version 0.34 has no prebuilt binary that installs under Node 26, so installing `@arki/content-build` tried to compile sharp from source and failed.
- e132ad3: Object checks on unknown values now use `is(value, recordSchema)` from `@arki/schema` instead of hand-written `typeof value === 'object'` guards. Behaviour is unchanged.
