# Runtime support: @arki/mcp

The package runs on Node, Bun and Deno. Deno works when the code is bundled, because Deno cannot read `catalog:` versions. It is not for a browser tab or React Native: a server does not run there.

A client pinned to protocol `2026-07-28` gets the modern protocol. A default client gets `2025-11-25` through the handler's built-in `legacy: 'stateless'` fallback. No separate legacy server package is needed.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | n/a | - | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->

