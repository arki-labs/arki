---
'@arki/auth': patch
---

Two new options. `workspaces.lifecycle: 'app'` closes the engine's `/organization/create`, `/organization/update` and `/organization/delete` routes (they answer 404), for an app that creates, renames and deletes workspaces in its own code with its own limits. `runtime().turnstile: { secretKey, paths }` checks a Cloudflare Turnstile token (header `x-captcha-response`) before the named engine routes, such as `/sign-up/email`.

Docs: README section "App-owned workspaces and a bot check on sign-up", and a task in `docs/agent-guide.md`.
no demo impact: no demo uses workspaces with an app-owned lifecycle or a sign-up bot check.
