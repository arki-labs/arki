---
"@arki/http": patch
---

`publicFetch` and `safeFetchBytes` now close their pinned connection gracefully once a response body is read to its end, and destroy it only when the body is abandoned (a redirect, the size cap, an error). Destroying it right after a bodiless HTTP/2 answer (a 304 to a conditional GET, a 204) left undici's client counting the request as open, and under Bun its late stream close failed undici's internal `assert(client[kPending] === 0)` as an uncaught exception that ended the process. Node never showed it. A regression test runs a local HTTP/2 server; run it under Bun with `bun --bun vitest run src/tests/public-fetch-http2.test.ts`.

no docs impact: the documented behaviour (the body is read, the connection released) is unchanged.
no demo impact: the demos make no outbound public fetch.
