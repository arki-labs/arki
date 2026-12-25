---
'@arki/auth': minor
---

`AuthTables` takes an optional `TwoFactor` table. When it is set, `engineSchema` maps it to the engine's `twoFactor` model, so an app can pass better-auth's `twoFactor` plugin in `plugins` without the engine failing with "Missing tables twoFactor".
