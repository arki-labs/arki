---
'@arki/http': minor
---

`safeFetchBytes` takes `userAgent`. It is sent on every hop, also after a redirect to another origin, where the other headers (such as `Authorization`) are still dropped. A server that fetches publishers' feeds and audio can now name itself on the whole redirect chain.

docs: `README.md` names the option.
no demo impact: no demo calls `safeFetchBytes` with a `User-Agent`.
