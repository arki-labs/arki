---
'@arki/ui': minor
---

`useTheme()` now returns `colorScheme`: `'dark'` when the resolved theme's classes include `dark`, otherwise `'light'` (`undefined` outside a provider). A named theme such as `evening: ['dark', 'evening']` in `themeClasses` used to look light to any part that compared `resolvedTheme === 'dark'` (a code editor's theme); read `colorScheme` instead. `ThemeProvider`'s `themes` prop and `useTheme().themes` are now `readonly string[]`, so an `as const` list shared with `themeScript` passes as it is.

Upgrade: code that mutates `useTheme().themes` must copy it first (`[...themes]`).

Docs: the agent guide's theme section shows a named dark theme and `colorScheme`.
no demo impact: no demo shows the theme hook's return value.
