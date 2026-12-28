---
'@arki/payments-native': minor
---

`getProOffering()` is replaced by `getOffering(id?)`. With no id it loads the current offering, as before. With an id it loads that offering from the offerings list, or returns the new failure `OfferingNotFound` (`payments_native.offering_not_found`). `getProOffering` is removed.

Upgrade: docs/upgrades/0.1.3-to-0.2.0.md
