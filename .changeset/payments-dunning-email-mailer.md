---
'@arki/payments': minor
---

Dunning email goes through the app's `@arki/mail` mailer instead of calling Resend's REST API. `EmailProvider.create` and `CommunicationOrchestrationConfig.email` take `{ mail: Pick<Mailer, 'send'>, from?, timeoutMs? }`; `apiKey`, `fromEmail`, `fromName` and `apiBaseUrl` are gone. A mail failure maps to the same `payments.notification_provider_*` failures, named after the transport (such as `cloudflare`). `EmailProvider` has no `getDeliveryStatus` any more: a mailer only sends, so the service reports `null` for an email and delivery news comes from the webhook. `CommunicationSent.messageId` is `null` when the transport gives no id. Breaking in 0.x; see `docs/upgrades/0.6.0-to-0.7.0.md`. `@arki/payments` now depends on `@arki/mail`.

Docs: `docs/api-reference.md` channel providers.
no demo impact: no demo sends dunning email.
