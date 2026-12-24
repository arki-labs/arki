---
'@arki/lock': minor
---

Two peer ranges move a major. `ioredis` is now `^6.2.0` for the Redis lock store. `fast-check` is now `^5.0.1` for the property-test helpers; in fast-check 5, `fc.assert` always returns a promise. Upgrade steps: `docs/upgrades/0.2.3-to-0.3.0.md`.

no docs impact: the upgrade guide is the docs change.
no demo impact: demos pick up the new versions from the catalog.
