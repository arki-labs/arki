---
'@arki/async': patch
---

Republish so the package pins the current `@arki/clock`, `@arki/failure` and `@arki/schema`. 0.3.1 pinned clock 0.2.1, failure 0.4.0 and schema 0.3.1 exactly, so an app that also used a newer one of those installed two copies of each.

no docs impact: no API or behaviour change; only the published dependency pins move to the current versions.
