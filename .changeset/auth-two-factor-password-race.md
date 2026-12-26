---
'@arki/auth': patch
---

`createSignInHandlers`: a password sign-in that still needs a two-factor code no longer also navigates to `redirectTo`, which raced the code page and left the user signed out on the sign-in page.
