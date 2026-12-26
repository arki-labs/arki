---
'@arki/auth': minor
---

`@arki/auth/seal`: `sealToken` and `unsealToken` take an optional `{ context }` that is bound into the AES-GCM associated data, so a sealed value copied to another row or column does not open. Sealed values now carry a key id (`sealed:v2:<key id>:...`, read with `sealedKeyId`, computed with `sealKeyId`), and `unsealToken` takes a list of private keys, so a worker can hold the old and the new key during a rotation. `sealed:v1:` values still open (without a context check); older versions of the package cannot read `sealed:v2:` values.
