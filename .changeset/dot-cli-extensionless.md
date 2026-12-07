---
'@arki/dot': patch
---

`dot doctor`, `dot explain`, `dot dev` and `dot env` now load a TypeScript app under Node when its relative imports have no extension (`./core/auth/config`), name a folder (`./units` for `units/index.ts`) or name the `.js` of a `.ts` file. The CLI registers a `module.registerHooks` resolve hook (Node 22.15+) that only retries after Node's own resolution fails. A file Node cannot strip (`.tsx`, enums, TypeScript in `node_modules`) still returns `dot.app_import_failed`, now with a `causeRemediation` that says to run the CLI under Bun.
