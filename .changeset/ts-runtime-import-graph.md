---
'@arki/ts': minor
---

New `runtimeImportGraph(entryPath)` on `@arki/ts/testing`: the local files and packages a TypeScript module reaches at run time, with type-only imports skipped. A test checks the result against an allow-list, for example that an API contract the browser imports reaches no table, no server package and no Node built-in.

Docs: README exports table and errors, llms.txt, agent guide.
no demo impact: no demo checks import graphs.
