---
"@arki/auth": patch
---

Add `useSignInForm` to `@arki/auth/react`: every piece of state and every action of the sign-in form (mode, email, password, status, error text by refusal reason, resend countdown, social pending provider, field ids and the focus ref for the inbox heading), with no markup. `SignInForm` is now a skin over it, with the same markup and behaviour, so an app can draw a fully custom form without re-implementing any rule. `createSignInHandlers` takes a new optional `errorTo`, passed to the engine as `errorCallbackURL` on magic-link and social sign-in, so an expired or used link lands back on the app's sign-in page with `?error=…`. Without `errorTo` nothing changes.

no demo impact: no demo draws the sign-in form or sets `errorTo`.
