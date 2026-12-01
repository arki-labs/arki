---
"@arki/icons": patch
---

`phosphorPerIcon()` now lists every per-icon module in `optimizeDeps.include` during `vite dev`. Vite's startup scan reads source before the plugin rewrites icon imports, so it never saw the per-icon paths. The first page that showed a new icon made Vite rebuild its dependency cache under a new version tag, and a tab that was already open then ran two copies of React: hooks failed with "Cannot read properties of null (reading 'useMemoCache')". The cost is about 2 s, once, when the dependency cache is cold. The browser still loads only the icons a page imports. `vite build` is unchanged.

no demo impact: demos build with `vite build`, which this does not touch.
