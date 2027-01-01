---
'@arki/failure': minor
---

`defineFailure` refuses a literal code with no dot at compile time: `defineFailure('ok')`, `defineFailure('')` and `defineFailure('nodot')` no longer compile, so law 5 is held by the types. A code is `<package>.<snake_case>`, such as `post.not_found`. A plain `string` code and a generic wrapper that passes a code through still compile, and the runtime check (`ARKI_FAILURE_E001` for `''` and `ok`) stays for them. The returned definition keeps its `code` literal type, data schema and `Def.is` narrowing.

Upgrade: docs/upgrades/0.4.4-to-0.5.0.md
