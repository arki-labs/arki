---
'@arki/auth': minor
---

New `authCookiePrefix(definition)`: the prefix of an app's auth cookies (`auth-<app key>`). A phone app passes it as the Expo client's `cookiePrefix`; without it the client keeps only `better-auth.*` cookies and drops the session after every sign-in.
