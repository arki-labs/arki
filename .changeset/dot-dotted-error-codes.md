---
'@arki/dot': minor
---

Every error code you match on is now dotted. `DotLifecycleError`, `FeatureError` and `DotManifestError` carry a `dot.*` `code` (for example `dot.provider_mounted_later`) instead of `ARKI_DOT_E###`. `DotLifecycleErrorCode`, `FEATURE_ERROR_CODES`, `DOT_MANIFEST_ERROR_CODE`, diagnostic issue codes and the `dot` command's `underlyingCode` follow. The `ARKI_DOT_E###` id stays as a search id at the start of each kernel message and in the docs.

Upgrade: docs/upgrades/0.11.3-to-0.12.0.md
