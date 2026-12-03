---
'@arki/auth': minor
---

The auth env preset (`@arki/auth/env`) drops `RESEND_API_KEY` and declares `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN` instead, both optional, for `cloudflare()` from `@arki/mail/http/cloudflare`. Breaking in 0.x: an app that read `env.RESEND_API_KEY` from the preset must read the Cloudflare keys, or declare `RESEND_API_KEY` itself. See `docs/upgrades/0.7.1-to-0.8.0.md`.

Docs: README env example and `docs/examples/fixture.ts`.
no demo impact: no demo reads the preset's mail key.
