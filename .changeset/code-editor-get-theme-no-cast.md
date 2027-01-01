---
'@arki/code-editor': patch
---

`getTheme` falls back to `github-dark` without a type cast. The fallback theme is a named value checked with `satisfies ThemeConfig`, so a wrong fallback no longer compiles. No runtime change.

no demo impact: the same theme comes back for every id.
