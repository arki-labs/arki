---
'@arki/schedule': minor
---

A durable schedule name whose type shows a colon (`defineSchedule({ name: 'billing:nightly', durable: true, ... })`) no longer compiles, so law 6 is held by the types. An in-process name may still hold `:`. A plain `string` name, a `boolean` durable flag and a generic wrapper that passes a name through still compile; the runtime check (`ARKI_SCHEDULE_E001`) stays for them.

Upgrade: docs/upgrades/0.2.3-to-0.3.0.md
no demo impact: no demo declares a durable schedule with ":" in its name.
