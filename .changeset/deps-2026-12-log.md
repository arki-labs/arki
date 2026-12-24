---
'@arki/log': minor
---

`@opentelemetry/api-logs` is a peer dependency for the OpenTelemetry sink. Its range is now `^0.223.0`. In this line the `Logger` interface has a required `enabled()` method. Upgrade steps: `docs/upgrades/0.4.1-to-0.5.0.md`.

no docs impact: the upgrade guide is the docs change.
no demo impact: demos pick up the new versions from the catalog.
