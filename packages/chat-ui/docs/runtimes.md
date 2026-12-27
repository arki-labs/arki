# @arki/chat-ui: runtime support details

Runs in browsers, with React 18 or 19. Components render on the server too, and every file is marked `'use client'`. The package ships TypeScript and TSX source, so your bundler must compile it. It is not for Node scripts without a bundler.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | n/a    | -                     | 2026-11-05 |
| bun     | n/a    | -                     | 2026-11-05 |
| deno    | n/a    | -                     | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | n/a    | -                     | 2026-11-05 |

<!-- runtimes:end -->
