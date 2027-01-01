---
'@arki/queue': minor
---

A job or schedule name whose type shows a colon (`q.job.name('mail:welcome')`, `` `mail:${id}` ``) no longer compiles, so law 5 is held by the types. A plain `string` and a generic wrapper that passes a name through still compile; the runtime check (`ARKI_QUEUE_E020`) stays for them. The missing-name remediation for schedules now suggests `.name("feature.task")` instead of a name with a colon.

Upgrade: docs/upgrades/0.4.2-to-0.5.0.md
