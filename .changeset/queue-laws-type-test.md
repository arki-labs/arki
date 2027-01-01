---
'@arki/queue': patch
---

A literal job name with a colon (`q.job.name('mail:welcome')`) no longer compiles; a name in a `string` still meets the runtime check (`ARKI_QUEUE_E020`). `src/laws.test-d.ts` proves the laws the types hold, and `AGENTS.md` tags them.

no docs impact: the docs already forbid a colon in a job name.
