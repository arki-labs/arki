---
'@arki/dot': patch
---

`dot new` scaffolds apps on the current `@arki/*` releases: contracts 0.4.4, env 0.2.2, log 0.4.1, db 0.7.0, journal 0.5.1, failure 0.4.2 and ui 0.2.3. It still pinned older ones (db ^0.5.1, failure ^0.3.0), which below 1.0 do not match the current releases.

no docs impact: the README and guides do not list template versions; the upgrade guide takes this note.
no demo impact: demos use the workspace packages.
