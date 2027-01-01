---
'@arki/mail': patch
---

The one plain `TypeError` left in `@arki/mail` is now a coded check. The built-in layout refuses a non-http(s) button link with `invariant` from `@arki/failure` (`ARKI_FAILURE_E008`). The template schemas check the link first, so only a bug in the package can reach it.

no demo impact: the check cannot fire through the public API, because every template schema refuses a non-http(s) link first.
