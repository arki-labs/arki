# @arki/ui

## 0.3.2

### Patch Changes

- 5cb5fc8: `DialogContent` and `SheetContent` give their Close button a 44 px square tap area on screens narrower than 768 px. A negative margin takes the padding back, so the 16 px icon stays where it was. Wider screens are unchanged.

  no docs impact: the Close button's props and markup are unchanged; only its tap area on phones grows.
  no demo impact: the demos show the same button in the same place.

## 0.3.1

### Patch Changes

- c07c33e: A modal `Sheet` opened from inside another sheet now makes the parent sheet's content `inert` too, not only the page. Before, Tab and a screen reader's cursor could leave the inner sheet for the sheet underneath, because the inner sheet's portal sits inside the parent's portal. Closing either sheet, in either order, frees exactly what it held.

  no docs impact: the sheet's docs already say a modal sheet holds the reader; this makes it true for nested sheets.
  no demo impact: the demos open no sheet from a sheet.

- 83ef63c: Sidebar: add optional label props so apps can translate the built-in English text. `Sidebar` takes `mobileTitle` and `mobileDescription`, `SidebarTrigger` takes `collapseLabel` and `expandLabel`, `SidebarRail` takes `label`. Defaults are the old English strings. no docs impact: props are optional and self-describing. no demo impact: defaults unchanged.
- 78643df: A modal `Sheet` now holds the reader. While it is open, the page behind it is `inert` (Tab, a screen reader's cursor and the pointer cannot reach it) and the popup carries `aria-modal="true"`. Closing frees the page before focus returns to the opener; a sheet opened from a sheet keeps the page inert until both close. `modal={false}` and `'trap-focus'` sheets leave the page as it was.

## 0.3.0

### Minor Changes

- 4864038: The resizable components run on react-resizable-panels 4, and `Calendar` runs on react-day-picker 10. Both components take the library's own props, so the library changes reach callers. Upgrade steps: `docs/upgrades/0.2.3-to-0.3.0.md`.

  no docs impact: the upgrade guide is the docs change.
  no demo impact: demos pick up the new versions from the catalog.

- f67155f: The hooks under `@arki/ui/hooks/*` no longer wrap `@mantine/hooks`, `usehooks-ts` or `@rehooks/local-storage`. `useDebouncedValue`, `useDebouncedCallback`, `useDebouncedState`, `useToggle`, `usePagination`, `useMediaQuery`, `useLocalStorage` (with `writeStorage` and `deleteFromStorage`), `useCopyToClipboard` and `useTimeout` are small hooks written in this package, with the same names and call shapes. `useToggle` still accepts an updater function. `usePagination` now exports the `PaginationOptions` and `PaginationItem` types. `useLocalStorage` uses a new change event, so another library writing through `@rehooks/local-storage` will not refresh it in the same tab. Unused `react-spring`, `react-tweet` and `@reecelucas/react-use-hotkeys` are removed.

  no docs impact: the agent guide's hooks line now says which hook still re-exports a library.
  no demo impact: no demo imports these hooks.

- e2f2315: `useTheme()` now returns `colorScheme`: `'dark'` when the resolved theme's classes include `dark`, otherwise `'light'` (`undefined` outside a provider). A named theme such as `evening: ['dark', 'evening']` in `themeClasses` used to look light to any part that compared `resolvedTheme === 'dark'` (a code editor's theme); read `colorScheme` instead. `ThemeProvider`'s `themes` prop and `useTheme().themes` are now `readonly string[]`, so an `as const` list shared with `themeScript` passes as it is.

  Upgrade: code that mutates `useTheme().themes` must copy it first (`[...themes]`).

  Docs: the agent guide's theme section shows a named dark theme and `colorScheme`.
  no demo impact: no demo shows the theme hook's return value.

### Patch Changes

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- 737a1fb: The small hooks follow the React Compiler rules, so the compiler no longer skips them:

  - `useDebouncedCallback` keeps one function for the life of the component. A new `delay` applies from the next call. Before, a new `delay` made a new function.
  - `useLocalStorage` keeps the first `defaultValue` it was given while nothing is stored. Before, it kept the one from the render where the stored value last changed.
  - `useTimeout` runs the latest callback through `useEffectEvent`. Its behaviour is unchanged.

  no docs impact: the docs do not describe these details.
  no demo impact: the demos do not depend on them.

- 434b721: `RadioGroupItem`: the checked dot now sits in the centre of the circle. Its indicator had no size, so the dot was centred on the top-left corner.
- e5fcea5: `DialogContent` takes an `overlay` option. Pass props for the overlay (`overlay={{ className: 'bg-black/10' }}`, merged over the default `bg-black/50`) or `overlay={false}` to render no overlay. A dialog that previews the page behind it no longer needs app CSS aimed at `data-slot="dialog-overlay"`. Without the option the dialog renders exactly as before. The agent guide names the option under "Open a dialog from a button".

  no demo impact: no demo changes how a dialog dims the page.

- 2a96ccf: Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.
- Updated dependencies [4864038]
- Updated dependencies [7aab7c5]
  - @arki/icons@0.2.3

## 0.2.3

### Patch Changes

- 9bcf01c: Depends on `@arki/icons` 0.2.2. `@arki/ui` 0.2.2 pinned `@arki/icons` 0.2.1, so an app with `@arki/icons` 0.2.2 installed two copies of it.

  no docs impact: only the published @arki/icons pin moves from 0.2.1 to 0.2.2; no API, behaviour or doc text changes.
  no demo impact: the demos import @arki/ui and @arki/icons from the workspace, so they already run on icons 0.2.2.

## 0.2.2

### Patch Changes

- ddde326: `PopoverContent` takes an `anchor` option, passed to Base UI's `Popover.Positioner`. It places the
  panel against an element other than the trigger: an element, a ref, a virtual element or a function
  returning one. `--anchor-width` then reads that element's width, so a small trigger can open a panel
  as wide as the row it sits in. Unset, the trigger stays the anchor, as before.

  Docs: `docs/components.md` (Overlays) names the option.
  no demo impact: no demo opens a popover against another element.

## 0.2.1

### Patch Changes

- f367180: `ThemeProvider` with `disableTransitionOnChange` no longer throws inside a timer when something else removed its temporary style node first.
- 6f882ec: Clean up lint errors in the UI components without changing how they look or behave.
- 0ce4f23: Each package README now records what it instruments, including why these packages need no spans.
- 937e762: Outside values no longer crash a page:

  - `ResizablePanelGroup` with `autoSaveId`, and `ToolPanelGroup`, read the saved layout through a schema. A saved layout of the wrong shape, or for a different number of panels, is ignored and the default layout is used; the next save replaces it.
  - `PanelExpandButton` restore no longer throws when a panel mounted or unmounted while another was maximized; the collapsed panels expand instead.
  - `MathInput` and `ComplexInput` render a `NaN` value (for example 0/0) instead of failing with "Too many re-renders".
  - `DatePicker` shows the calendar day of any valid `Date`, including the largest one.
  - `Calendar` falls back to the browser time zone for an unknown `timeZone` (logged at DEBUG under `arki:ui:calendar`), ignores a `month`, `defaultMonth`, `today`, `startMonth` or `endMonth` that is an Invalid Date or within a month of the ends of the Date range, and treats a range with such an end as no range.

  `zod`, `@arki/schema` and `@arki/failure` are new dependencies.

- 933ac99: Ship compiled JavaScript. Every `exports` entry now points `import`, `browser` and `default` at `dist/src/*.js` (JSX compiled with the automatic `react/jsx-runtime`, `'use client'` kept) instead of raw `src/*.ts(x)`, so Vite pre-bundles the package and Node or Vitest can load it without compiling `node_modules`. Together with the `@arki/icons` change, 83 of 84 entries load in plain Node; `./spinners` still needs a bundler, because `react-spinners` is CommonJS without named exports. Export names and the API are unchanged, so this is a patch.

  no docs impact: consumers import the same subpaths; only the files they resolve to changed.
  no demo impact: no demo imports a changed name.

- 0ce4f23: Declares the engines it supports and documents them in the README.
- Updated dependencies [89d0ca0]
- Updated dependencies [933ac99]
- Updated dependencies [0ce4f23]
- Updated dependencies [2a9dea1]
  - @arki/icons@0.2.1

## 0.2.0

### Minor Changes

- 1511bbd: Adds the hooks from `@arki/react-hooks` as `@arki/ui/hooks/*`, one subpath per hook: `hooks/debounce`, `hooks/local-storage`, `hooks/media-query`, `hooks/hotkeys`, `hooks/copy-to-clipboard`, `hooks/timeout`, `hooks/toggle`, `hooks/pagination`, `hooks/async-memo`, `hooks/is-client`, `hooks/long-press`, `hooks/touch`, `hooks/use-viewport`, `hooks/use-swipe-gesture`, `hooks/use-touch-feedback`. The code is unchanged. `@arki/ui` no longer depends on `@arki/react-hooks`; that package is retired. To upgrade, replace `@arki/react-hooks/<name>` with `@arki/ui/hooks/<name>`.

  demo impact: drop-studio's `arki.deps.json` lists `@arki/react-hooks` only as a transitive dependency of `@arki/ui` (no direct import); drop that entry on its next upgrade. faultline: none.

- a225249: Breaking: `@arki/ui/design-system` is removed, and `@arki/ui` no longer depends on `@arki/design-systems`. The components read the standard shadcn token names, so any shadcn-compatible theme works; the README shows a minimal setup. Migrate: import design-system ids and helpers from the package that defines your themes instead.

  no demo impact: no demo imports `@arki/ui/design-system`.

- dd8839f: New `@arki/ui/styles/nav.css`: the page navigation crossfade (a view transition scoped to the `nav` type). It moved here from `@arki/design-systems/transitions/nav.css`. Migrate: change the `@import` path in your global stylesheet.

  no demo impact: no demo imports the navigation transition stylesheet.

- 74a447e: Adds the theme from `@arki/theme` as `@arki/ui/theme` (`ThemeProvider`, `useTheme`) and `@arki/ui/theme/script` (`themeScript`, `themeDetectionFn`, `THEME_STORAGE_KEY`). The code is unchanged, plus the unreleased `themeClasses` option: a theme can set several classes on the root element, and changing the theme removes them all. `@arki/ui` no longer depends on `@arki/theme`; that package is retired. To upgrade, replace `@arki/theme` with `@arki/ui/theme` and `@arki/theme/script` with `@arki/ui/theme/script`.

  demo impact: drop-studio's and faultline's `arki.deps.json` list `@arki/theme`; rename their imports and drop that entry on their next upgrade.

- ebc681b: `useAsyncMemo` now returns `{ value, isPending, failure, retry }` instead of the bare value. A rejected promise becomes `failure` instead of an unhandled rejection, and `retry()` runs the factory again. `useViewport` returns the server desktop default on the first client render and reads the real window after mount, so a phone no longer hydrates different markup. `DatePicker` shows the placeholder for an invalid `Date`. `useFormField` names `<Form>` or `<FormField>` as the missing parent (the field context default is now `null`). Touch-feedback errors log through `@arki/log` at debug (`arki:ui:touch`). New subpath `@arki/ui/copy-text` (`copyText`, moved from `@arki/chat-ui` so `Pre` and `CodeBlock` share one clipboard helper). Chart tooltip and legend items are typed, no `any`.

### Patch Changes

- fb2103b: Fix runtime failures that plain input could trigger.

  - `@arki/string`: `words`, `wordCount` and every count built on them scan text in linear steps. One regex with a repeating group overflowed the engine's stack on Node for megabytes of text such as `a-a-a-`. Results on ordinary text are unchanged.
  - `@arki/chat-ui`: the `CodeBlock` copy button awaits the clipboard write. A refused write shows "Copy failed" for 2 seconds instead of an unhandled rejection.
  - `@arki/content-react`: a markdown image with no alt text renders as a decorative image (`alt=""`) instead of throwing during render, and an image with no source renders nothing. The code-block copy button shows a failed state when the clipboard is refused or missing. `useSearch` adds `isError` and `retry()`.
  - `@arki/ui`: the sidebar logs through `@arki/log` instead of `debug`, so importing it no longer reads `process.env.DEBUG` (Deno without env permission threw at import). Its debug output now follows the app's `@arki/log` configuration. A refused cookie write no longer throws; the sidebar just does not remember its state.

- fcc97e9: `ThemeProvider` now shows a stored theme after hydration. Its first render read `localStorage` in the browser but not on the server, and React keeps mismatched attributes during hydration, so a theme switcher stayed on the server's default (for example "Auto" while Lamplight was active). The provider now renders the default on both sides, reads the stored theme and the OS preference in a layout effect before the first paint, and leaves the pre-paint script's classes alone until then. No docs impact: behaviour now matches what the theme docs already describe. No demo impact: no demo covers theme hydration.
- ff85471: Go to Definition works on mapped keys again. Handle maps (`unit.provides.x`, feature handles), `PolicyTree`, `SessionValues`, `CronPolicy.respond`, `ChartConfig.theme`, `Operations` and the oRPC utils tree now map `[K in keyof T as K & string]` instead of `[K in keyof T & string]`. The old form cut the link from each key back to its declaration, so the editor found no definition. Types are otherwise unchanged.
- Updated dependencies [b31c52d]
- Updated dependencies [cd41ee3]
- Updated dependencies [5d55e12]
  - @arki/icons@0.2.0

## 0.1.6

### Patch Changes

- d0ba607: Replaces the `"./*"` wildcard in `exports` with one explicit entry per public module. Every import path that worked before still works, so nothing breaks. New tools can now list and check the exact set of entries.
- 53ef944: Docs standard: README sections, AGENTS.md, llms.txt, agent guide and checked doc examples.

  Removes two `exports` entries that pointed at files that do not exist: `.` (`src/index.ts`) and `./toast` (`src/toast/index.ts`). Importing either already failed, so no working import changes. Use the per-component subpaths, for example `@arki/ui/button` and `@arki/ui/sonner`.

- Updated dependencies [a9a32c0]
- Updated dependencies [d0ba607]
- Updated dependencies [0f148f1]
- Updated dependencies [53ef944]
- Updated dependencies [8e0a3c0]
- Updated dependencies [53ef944]
- Updated dependencies [53ef944]
- Updated dependencies [d0ba607]
- Updated dependencies [53ef944]
  - @arki/react-hooks@0.1.2
  - @arki/icons@0.1.2
  - @arki/theme@0.2.2
  - @arki/design-systems@0.1.3

## 0.1.5

### Patch Changes

- 15a99f5: Callout uses the semantic `info`, `warning`, `success` and `destructive` surface and border colors, and the button focus ring uses `ring-ring`, so both follow the active design system.
- Updated dependencies [3c2cc9d]
- Updated dependencies [e115648]
- Updated dependencies [11f2ba7]
- Updated dependencies [15a99f5]
  - @arki/date@0.2.0
  - @arki/design-systems@0.1.2

## 0.1.4

### Patch Changes

- Declare `class-variance-authority` and `debug` as dependencies. Both were imported but undeclared; inside the monorepo hoisting hid it, and the first external install (Drop Studio, clean clone) failed to resolve `class-variance-authority` from `button.tsx`.
- Updated dependencies [d06e5a7]
  - @arki/date@0.1.0

## 0.1.3

### Patch Changes

- Initial public release of Wave 4 — Frontend. Source-first packages: TypeScript source is the runtime entry, declarations ship in `dist/`, a bundler (Vite, TanStack Start, Next.js, Bun) is required.

  `@arki/design-systems` now ships the shared systems only (`atelier`, `workbench`, `arena`, `tribunal`, `gallery`); product-named systems moved out of the public package. `@arki/ui`, `@arki/icons` and `@arki/react-hooks` declare `react` as a peer dependency.

  Needed by the Drop Studio demo (`arki-labs/drop-studio`), the first external consumer of the storefront stack.

- Updated dependencies
  - @arki/theme@0.2.1
  - @arki/icons@0.1.1
  - @arki/react-hooks@0.1.1
  - @arki/design-systems@0.1.1

## 0.1.2

### Patch Changes

- Updated dependencies
  - @arki/date@0.0.2

## 0.1.1

### Patch Changes

- Updated dependencies
  - @arki/date@1.0.0
