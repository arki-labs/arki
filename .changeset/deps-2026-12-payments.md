---
'@arki/payments': minor
---

The Stripe provider pins Stripe API version `2026-12-16.endive` (Stripe SDK 23.4). Stripe objects and webhook payloads follow that version, and Stripe error messages in `healthCheck().details` now include the request id. Upgrade steps: `docs/upgrades/0.6.0-to-0.7.0.md`.

no docs impact: the upgrade guide is the docs change.
no demo impact: demos pick up the new versions from the catalog.
