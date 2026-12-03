---
'@arki/ui': minor
---

The hooks under `@arki/ui/hooks/*` no longer wrap `@mantine/hooks`, `usehooks-ts` or `@rehooks/local-storage`. `useDebouncedValue`, `useDebouncedCallback`, `useDebouncedState`, `useToggle`, `usePagination`, `useMediaQuery`, `useLocalStorage` (with `writeStorage` and `deleteFromStorage`), `useCopyToClipboard` and `useTimeout` are small hooks written in this package, with the same names and call shapes. `useToggle` still accepts an updater function. `usePagination` now exports the `PaginationOptions` and `PaginationItem` types. `useLocalStorage` uses a new change event, so another library writing through `@rehooks/local-storage` will not refresh it in the same tab. Unused `react-spring`, `react-tweet` and `@reecelucas/react-use-hotkeys` are removed.

no docs impact: the agent guide's hooks line now says which hook still re-exports a library.
no demo impact: no demo imports these hooks.
