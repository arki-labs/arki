# @arki/ui

> React components built on Base UI and styled with Tailwind v4 theme tokens.

Gives you buttons, forms, dialogs, menus, tables and charts that follow one set of colour tokens, with light and dark mode built in. Use it when your React app uses Tailwind v4 and you want ready, accessible components. Each component is its own import.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)
- [Documentation](#documentation)

## Install

```sh
bun add @arki/ui react react-dom tailwindcss
```

```sh
npm install @arki/ui react react-dom tailwindcss
```

`react` and `react-dom` must be version 19. `tailwindcss` must be version 4. Add the Tailwind plugin for your bundler too, for example `@tailwindcss/vite`. `@arki/ui` installs `@arki/icons` and `@arki/date` for you.

Then set up, in this order:

1. Create one CSS file with your colour tokens (Quick start, step 1).
2. Import that file once in your app (step 2).
3. Add light and dark mode (step 3).

Other `@arki` UI packages (`@arki/chat-ui`, `@arki/code-editor`, `@arki/content-react`) need steps 1 and 2 first. Link them to this section.

## Quick start

### Step 1: write the CSS file

The components read the standard shadcn token names. Paste this whole file as `src/styles.css`. It defines every token the components use, in light and dark, and maps them onto Tailwind. Change the colours to match your brand.

```css
@import 'tailwindcss';

/* Tailwind only sees classes it can scan. This line makes it scan the components.
   The path goes from this file to node_modules. Change it if your file lives elsewhere. */
@source '../node_modules/@arki/ui/src';

@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.5rem;
  --background: hsl(0 0% 100%);
  --foreground: hsl(240 10% 4%);
  --card: hsl(0 0% 100%);
  --card-foreground: hsl(240 10% 4%);
  --popover: hsl(0 0% 100%);
  --popover-foreground: hsl(240 10% 4%);
  --primary: hsl(240 6% 10%);
  --primary-foreground: hsl(0 0% 98%);
  --secondary: hsl(240 5% 96%);
  --secondary-foreground: hsl(240 6% 10%);
  --muted: hsl(240 5% 96%);
  --muted-foreground: hsl(240 4% 46%);
  --accent: hsl(240 5% 96%);
  --accent-foreground: hsl(240 6% 10%);
  --destructive: hsl(0 72% 51%);
  --destructive-foreground: hsl(0 0% 98%);
  --border: hsl(240 6% 90%);
  --input: hsl(240 6% 90%);
  --ring: hsl(240 5% 65%);
  --chart-1: hsl(12 76% 61%);
  --chart-2: hsl(173 58% 39%);
  --chart-3: hsl(197 37% 24%);
  --chart-4: hsl(43 74% 66%);
  --chart-5: hsl(27 87% 67%);
  --sidebar: hsl(0 0% 98%);
  --sidebar-foreground: hsl(240 5% 26%);
  --sidebar-primary: hsl(240 6% 10%);
  --sidebar-primary-foreground: hsl(0 0% 98%);
  --sidebar-accent: hsl(240 5% 96%);
  --sidebar-accent-foreground: hsl(240 6% 10%);
  --sidebar-border: hsl(220 13% 91%);
  --sidebar-ring: hsl(240 5% 65%);
  /* Used by Callout. */
  --success: hsl(142 71% 29%);
  --warning: hsl(32 95% 36%);
  --info: hsl(217 91% 45%);
  --success-surface: hsl(142 76% 95%);
  --warning-surface: hsl(48 96% 93%);
  --info-surface: hsl(214 100% 96%);
  --destructive-surface: hsl(0 86% 97%);
}

.dark {
  --background: hsl(240 10% 4%);
  --foreground: hsl(0 0% 98%);
  --card: hsl(240 10% 6%);
  --card-foreground: hsl(0 0% 98%);
  --popover: hsl(240 10% 6%);
  --popover-foreground: hsl(0 0% 98%);
  --primary: hsl(0 0% 98%);
  --primary-foreground: hsl(240 6% 10%);
  --secondary: hsl(240 4% 16%);
  --secondary-foreground: hsl(0 0% 98%);
  --muted: hsl(240 4% 16%);
  --muted-foreground: hsl(240 5% 65%);
  --accent: hsl(240 4% 16%);
  --accent-foreground: hsl(0 0% 98%);
  --destructive: hsl(0 63% 45%);
  --destructive-foreground: hsl(0 0% 98%);
  --border: hsl(240 4% 16%);
  --input: hsl(240 4% 16%);
  --ring: hsl(240 5% 40%);
  --chart-1: hsl(220 70% 50%);
  --chart-2: hsl(160 60% 45%);
  --chart-3: hsl(30 80% 55%);
  --chart-4: hsl(280 65% 60%);
  --chart-5: hsl(340 75% 55%);
  --sidebar: hsl(240 6% 10%);
  --sidebar-foreground: hsl(240 5% 96%);
  --sidebar-primary: hsl(224 76% 48%);
  --sidebar-primary-foreground: hsl(0 0% 100%);
  --sidebar-accent: hsl(240 4% 16%);
  --sidebar-accent-foreground: hsl(240 5% 96%);
  --sidebar-border: hsl(240 4% 16%);
  --sidebar-ring: hsl(240 5% 40%);
  --success: hsl(142 69% 58%);
  --warning: hsl(45 93% 58%);
  --info: hsl(213 94% 68%);
  --success-surface: hsl(142 40% 12%);
  --warning-surface: hsl(40 50% 12%);
  --info-surface: hsl(217 40% 14%);
  --destructive-surface: hsl(0 40% 14%);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-info: var(--info);
  --color-success-surface: var(--success-surface);
  --color-warning-surface: var(--warning-surface);
  --color-info-surface: var(--info-surface);
  --color-destructive-surface: var(--destructive-surface);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}
```

Two optional extras:

- `@import '@arki/ui/styles/animations.css';` adds the progress bar and shimmer animations and a `.disable-transitions` class. Put it under the `tailwindcss` import.
- `@import '@arki/ui/styles/nav.css';` adds the crossfade between pages (view transitions).

Without the animations file, `Progress` and `Skeleton` still render but do not animate.

### Step 2: import the CSS file once

Add `import './styles.css';` at the top of your app entry (or your root route). Your bundler then loads the file.

### Step 3: add light and dark mode

`themeScript()` sets the right class before the first paint, so the page does not flash. `ThemeProvider` keeps the choice in React and saves it in `localStorage`. Put `suppressHydrationWarning` on `<html>`, because the script changes its class before React loads.

```tsx
import type { ReactNode } from 'react';

import { ThemeProvider } from '@arki/ui/theme';
import { themeScript } from '@arki/ui/theme/script';

export function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript() }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
```

The default themes are `light`, `dark` and `system`. `system` follows the visitor's operating-system setting. If you change `themes`, `attribute`, `storageKey` or `defaultTheme`, pass the same values to both `ThemeProvider` and `themeScript()`, or the page flashes.

### Step 4: use a component

Each component is its own import. The page below shows a card with a button.

```tsx
import { Button } from '@arki/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@arki/ui/card';
import { cn } from '@arki/ui/cn';

export function Example() {
  return (
    <Card className={cn('max-w-md')}>
      <CardHeader>
        <CardTitle>Tidal Mug</CardTitle>
      </CardHeader>
      <CardContent>
        <Button>Add to cart</Button>
      </CardContent>
    </Card>
  );
}
```

## When not to use this

- Your app does not use Tailwind v4. The components are styled with Tailwind classes and have no stylesheet of their own.
- You need a headless library to style yourself. Use `@base-ui/react` directly. This package is the styled layer on top of it.
- You mix two themes in one app. These components read one set of tokens.
- You build for React Native. Use `@arki/native-ui`.

## Runtime support

Browser only, through a bundler such as Vite. Ships compiled JavaScript, and `src/` too so Tailwind can scan it. The full table is in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Add a theme switch

```tsx
import { Button } from '@arki/ui/button';
import { useTheme } from '@arki/ui/theme';

export function ThemeSwitch() {
  const { resolvedTheme, setTheme } = useTheme();
  return <Button onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>Toggle theme</Button>;
}
```

### Show a dialog

```tsx
import { Button } from '@arki/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@arki/ui/dialog';

export function About() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>About</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>About</DialogTitle>
          <DialogDescription>Opens over the page and closes with Escape.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
```

### Replace the colours with your own theme

Change the values under `:root` and `.dark` in `src/styles.css`. Any shadcn-compatible theme from ui.shadcn.com/themes works. Keep the `@theme inline` block as it is. Add the seven status tokens (`success`, `warning`, `info` and the four `*-surface` names) if the theme lacks them, because `Callout` reads them.

## Failure behaviour

A bug in how you compose components throws a `UiError` with a stable `code`. Bad styling setup shows as wrong colours and never throws. Components never return failure values.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `UiError` (from `@arki/ui/errors`) from `useFormField`, `useSidebar` and the hooks of `Chart`, `Carousel`, `ControlGroup`, `Timeline` | `ARKI_UI_E001` | A compound part renders outside its parent (for example `useSidebar` outside `SidebarProvider`). | Fix the component tree. Do not catch the error. |
| Wrong or missing colours | none | A token is missing, or the `@source` line does not reach `@arki/ui/src`. | Check the `@source` path and that every token in step 1 exists. |
| `useTheme()` returns `theme: undefined` and a `setTheme` that does nothing | none | No `ThemeProvider` above the component. `Toaster` then uses `system`. | Wrap the app in `ThemeProvider`. |
| Theme falls back silently | none | `localStorage` is blocked (writes drop, the theme lasts until reload). A stored name is not in `themes` (becomes `defaultTheme`). System detection is missing or throws (`system` becomes `light`). | Pass every theme name in `themes`. |
| `useAsyncMemo` returns `failure` | none | The promise you gave it rejected. | Show the failure and call `retry()`. |

Other `hooks/*` do not throw for bad input. On the server, `useMediaQuery` and the `useIs*` hooks return `false`, and `useViewport` returns a 1024 by 768 desktop. `useViewport` returns that same desktop on the first client render, then reads the real window after mount, so hydration matches the server.

## Limits

- Tailwind only sees classes it can scan. If `@source` does not point at the installed `@arki/ui/src`, components render with no styling and no error.
- Load one theme per app. Two token files in one stylesheet make the later file win for every shared name, so components mix two palettes.
- `katex` does not load KaTeX's stylesheet. Import `katex/dist/katex.min.css` yourself, or maths renders unstyled.
- Imports must name a subpath. `import { Button } from '@arki/ui'` fails: the package has no root entry.
- Some components rely on browser APIs (`matchMedia`, `ResizeObserver`). Render them on the client. In tests, use a DOM environment.
- The server renders `defaultTheme`. React state first matches the server render, even after `themeScript()` has fixed the page.
- `setTheme` only accepts a name in `themes`. With the default themes, `setTheme('sepia')` stores `system`, not `sepia`. Add `'sepia'` to `themes` first.
- `useViewport` calls anything under 640px mobile and under 1024px tablet. `useIsMobile` calls anything under 768px mobile. At 700px, `useViewport().isMobile` is `false` and `useIsMobile()` is `true`. Pick one family per component.
- `useAsyncMemo` drops a result when its dependencies change before it resolves. It does not cancel the request.
- Some overlays use the `animate-in` and `animate-out` classes from the `tw-animate-css` package. Without it they open with no animation. To get it, run `bun add tw-animate-css` and add `@import 'tw-animate-css';` under the `tailwindcss` import.

## Public imports

There is no root import. Every component is its own subpath: `@arki/ui/button`, `@arki/ui/dialog`, `@arki/ui/select`, `@arki/ui/table`, `@arki/ui/chart`. [`llms.txt`](./llms.txt) lists every export. The [component reference](./docs/components.md) says what each is for.

| Subpath | What it is |
| --- | --- |
| `@arki/ui/button`, `@arki/ui/toggle`, `@arki/ui/toggle-group`, `@arki/ui/toolbar`, `@arki/ui/control-group` | Buttons, toggles and bars of controls. |
| `@arki/ui/form`, `@arki/ui/input`, `@arki/ui/input-base`, `@arki/ui/input-otp`, `@arki/ui/textarea`, `@arki/ui/textarea-with-autosize`, `@arki/ui/select`, `@arki/ui/checkbox`, `@arki/ui/radio-group`, `@arki/ui/switch`, `@arki/ui/slider`, `@arki/ui/label`, `@arki/ui/date-picker`, `@arki/ui/color-picker` | Form fields and form wiring. |
| `@arki/ui/math-input`, `@arki/ui/complex-input`, `@arki/ui/math-input/complex-input`, `@arki/ui/math-input/index` | A maths keypad field. `complex-input`, `math-input/complex-input` and `math-input/index` are aliases of the same code. Use `math-input` and `complex-input`. |
| `@arki/ui/dialog`, `@arki/ui/alert-dialog`, `@arki/ui/drawer`, `@arki/ui/sheet`, `@arki/ui/popover`, `@arki/ui/hover-card`, `@arki/ui/tooltip`, `@arki/ui/command`, `@arki/ui/sonner` | Overlays and toasts. |
| `@arki/ui/dropdown-menu`, `@arki/ui/context-menu`, `@arki/ui/menubar`, `@arki/ui/navigation-menu`, `@arki/ui/breadcrumb`, `@arki/ui/pagination`, `@arki/ui/tabs`, `@arki/ui/sidebar` | Menus and navigation. |
| `@arki/ui/card`, `@arki/ui/glass-card`, `@arki/ui/panel`, `@arki/ui/surface`, `@arki/ui/separator`, `@arki/ui/scroll-area`, `@arki/ui/resizable`, `@arki/ui/tool-panels`, `@arki/ui/aspect-ratio`, `@arki/ui/accordion`, `@arki/ui/collapsible` | Layout and surfaces. |
| `@arki/ui/table`, `@arki/ui/chart`, `@arki/ui/badge`, `@arki/ui/avatar`, `@arki/ui/alert`, `@arki/ui/callout`, `@arki/ui/progress`, `@arki/ui/skeleton`, `@arki/ui/spinners`, `@arki/ui/timeline`, `@arki/ui/carousel`, `@arki/ui/calendar`, `@arki/ui/katex` | Data display. |
| `@arki/ui/cn`, `@arki/ui/utils`, `@arki/ui/slot`, `@arki/ui/as-child`, `@arki/ui/scroll-to-top`, `@arki/ui/copy-text`, `@arki/ui/errors` | Helpers. `utils` is an alias of `cn`. `copy-text` copies a string to the clipboard. `errors` holds `UI_ERROR_CODES`, `UiErrorCode` and `UiError`. |
| `@arki/ui/styles/animations.css`, `@arki/ui/styles/nav.css` | Optional CSS: animations, and the page crossfade. |
| `@arki/ui/theme`, `@arki/ui/theme/script` | `ThemeProvider` and `useTheme`; and `themeScript` for the page head. |
| `@arki/ui/hooks/debounce`, `@arki/ui/hooks/local-storage`, `@arki/ui/hooks/media-query`, `@arki/ui/hooks/hotkeys`, `@arki/ui/hooks/copy-to-clipboard`, `@arki/ui/hooks/timeout`, `@arki/ui/hooks/toggle`, `@arki/ui/hooks/pagination`, `@arki/ui/hooks/async-memo`, `@arki/ui/hooks/is-client`, `@arki/ui/hooks/long-press`, `@arki/ui/hooks/touch`, `@arki/ui/hooks/use-viewport`, `@arki/ui/hooks/use-swipe-gesture`, `@arki/ui/hooks/use-touch-feedback` | React hooks. |

## Design rules

1. Style with semantic classes: `bg-background`, `bg-card`, `text-muted-foreground`, `border-border`. Do not use raw colours.
2. Use one theme per app. Never mix two token sets.
3. Give app-specific colours new token names. Do not redefine a shared name.
4. If a component needs a token that is not in step 1, define it in your own theme file.

## Related packages

- `@arki/icons`: icon sets behind one React entry point. Installed with `@arki/ui`.
- `@arki/date`: dates and times. Installed with `@arki/ui`.
- `@arki/native-ui`: the same idea for React Native.

## Documentation

- [docs/agent-guide.md](./docs/agent-guide.md): the model, a task map, the rules that bite, and how to verify.
- [docs/components.md](./docs/components.md): what each export is for.
- [docs/benchmarks.md](./docs/benchmarks.md): bundle size against other React component libraries.
- [docs/runtimes.md](./docs/runtimes.md): where it runs.
- [llms.txt](./llms.txt): the short form for agents.

## Support

Report bugs and questions at <https://github.com/arki-labs/arki/issues>.

## License

MIT. See [LICENSE](./LICENSE).
