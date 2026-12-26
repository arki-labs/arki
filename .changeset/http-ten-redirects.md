---
'@arki/http': patch
---

`safeFetchBytes` and `publicFetch` follow up to ten redirects, up from five. The eleventh returns `RedirectLimit`. Podcast hosts chain six or more through tracking and CDN hops before the audio. Every hop still resolves its host and passes the public-address check, so a late hop to a private address is refused with `UnsafeUrl`.

no docs impact: the README does not state the number.
no demo impact: no demo follows a redirect chain.
