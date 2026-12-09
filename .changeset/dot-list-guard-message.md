---
'@arki/dot': patch
---

The compiler error for a unit at the wrong place in a list now says why: `DOT: a unit in this list cannot be mounted here: a service it needs comes later, or a key it provides is already taken`. It used to say only that the unit "cannot be mounted at its position". Only the message changed; the same code is refused.

no docs impact: `docs/quickstart.md` quotes the new message in the same change.
no demo impact: the demos do not quote this message.
