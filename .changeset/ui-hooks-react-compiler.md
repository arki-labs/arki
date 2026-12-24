---
'@arki/ui': patch
---

The small hooks follow the React Compiler rules, so the compiler no longer skips them:

- `useDebouncedCallback` keeps one function for the life of the component. A new `delay` applies from the next call. Before, a new `delay` made a new function.
- `useLocalStorage` keeps the first `defaultValue` it was given while nothing is stored. Before, it kept the one from the render where the stored value last changed.
- `useTimeout` runs the latest callback through `useEffectEvent`. Its behaviour is unchanged.

no docs impact: the docs do not describe these details.
no demo impact: the demos do not depend on them.
