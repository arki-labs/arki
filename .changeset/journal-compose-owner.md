---
'@arki/journal': patch
---

`j.compose` takes an optional `owner`, the composing module's `import.meta.url`. A dev server (Vite, Nitro) can run `journal.root.ts` again after an edit while `initJournal()` stays cached. Before, that second `compose({ workflows })` threw `BAD_DEFINITION` ("compose workflows once per initJournal()") and the app stopped loading. Now a compose from the same owner replaces the earlier workflows, and the old journal's release no longer empties the new registry. A compose from another owner, or with no owner, is still refused. Same meaning as `owner` in `@arki/log`'s `configure`.

no docs impact: agent guide rule 2 and llms.txt updated in this change. no demo impact: no demo composes workflows in a plain app.
