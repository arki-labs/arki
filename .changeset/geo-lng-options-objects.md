---
'@arki/geo': minor
---

Longitude is spelled `lng` everywhere. `toStandardCoordinates` no longer reads `{ lat, lon }`, and `fromStandardCoordinates` no longer has the `'latLon'` format. `reverseGeocode` takes `{ lat, lng }` and `batchGeocode` takes `{ concurrency }` in an options object. In `GeocodingConfig`, every provider key is optional, and a provider you leave out is disabled.

Upgrade: docs/upgrades/0.3.1-to-0.4.0.md
