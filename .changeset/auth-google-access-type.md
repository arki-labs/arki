---
"@arki/auth": patch
---

Add `runtime().providers.google.accessType`. Set it to `'offline'` and Google sends a refresh token when the user consents, so an app keeps calling Google APIs for the user after the one-hour access token expires. Before, the option did not exist and Google sent no refresh token. Any value other than `'offline'` or `'online'` fails at boot with `ARKI_AUTH_E001`.

no demo impact: the demos sign in with Google but call no Google API afterwards.
