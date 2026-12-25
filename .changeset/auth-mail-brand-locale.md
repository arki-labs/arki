---
'@arki/auth': patch
---

`mailBrand` can return a `locale`. The auth mail is sent with it, so a custom template reads it as `context.locale` and writes the magic link, verify and reset mails in the reader's language.
