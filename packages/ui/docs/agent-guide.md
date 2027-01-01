# @arki/ui for agents

Read this before adding or changing a component. The [README](../README.md) is the overview.

## The model

- A component is a styled wrapper over a Base UI primitive. It takes the primitive's props and adds classes.
- Colours come from the standard shadcn token names (plus the status colours and `-surface` tints). The same component works with any theme that defines them.
- Tailwind generates the CSS in the app, not in this package. The app must scan `@arki/ui/src` with `@source`.
- Every component is its own subpath. There is no root import.

```text
app theme tokens  ->  Tailwind classes  ->  @arki/ui component  ->  app
```

## Task map

### Show a card with a button

```tsx
import { Button } from '@arki/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@arki/ui/card';

export function Welcome() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome</CardTitle>
      </CardHeader>
      <CardContent>
        <Button variant="outline" size="sm">
          Get started
        </Button>
      </CardContent>
    </Card>
  );
}
```

### Open a dialog from a button

```tsx
import { Button } from '@arki/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@arki/ui/dialog';

export function DeleteDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive">Delete</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this item?</DialogTitle>
          <DialogDescription>This cannot be undone.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
```

`DialogContent` dims the page with `bg-black/50`. Pass `overlay={{ className: 'bg-black/10' }}` to change the overlay, or `overlay={false}` to render none.

### Show a toast

Mount `Toaster` once near the root. Call `toast` from anywhere.

```tsx
import { Button } from '@arki/ui/button';
import { toast, Toaster } from '@arki/ui/sonner';

export function Saved() {
  return (
    <>
      <Button onClick={() => toast('Saved')}>Save</Button>
      <Toaster />
    </>
  );
}
```

### Merge class names

```ts run expect
import { cn } from '@arki/ui/cn';

console.log(cn('px-2 py-1', 'px-4'));
```

```text
py-1 px-4
```

### Use a hook

Hooks live under `hooks/*`, one subpath each. Only `hooks/hotkeys` re-exports a library (`react-hotkeys-hook`); the rest are small hooks written here; every one is safe to render on the server.

```tsx
import { useDebouncedValue } from '@arki/ui/hooks/debounce';

export function useSearchTerm(raw: string): string {
  const [term] = useDebouncedValue(raw, 250);
  return term;
}
```

### Add light and dark mode to an app

Run `themeScript()` in `<head>` before React, so the first paint has the right class. Wrap the app in `ThemeProvider`.

```tsx
import type { ReactNode } from 'react';

import { ThemeProvider } from '@arki/ui/theme';
import { themeScript } from '@arki/ui/theme/script';

export function Shell({ children }: { children: ReactNode }) {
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

`system` is a theme name, not a result: the provider turns it into `light` or `dark` with `prefers-color-scheme`. For a custom name such as `sepia`, pass the same `themes` list to `ThemeProvider` and `themeScript`. For `attribute="data-theme"`, pass it to both too; the `dark` class is still toggled, so Tailwind `dark:` keeps working.

A named theme can also be dark: `themeClasses: { evening: ['dark', 'evening'] }` puts both classes on the page and a dark `color-scheme`. Pass the same `themes` and `themeClasses` (one `as const` object) to `ThemeProvider` and `themeScript`. For a part that only knows light and dark, such as a code editor, read `useTheme().colorScheme`, not `resolvedTheme === 'dark'`.

### Add a component

Create `src/<name>.tsx` with a one-line summary comment first. Wrap a Base UI primitive, use `cva` for variants, `cn` for classes and semantic tokens for colour. Add the `exports` row, regenerate `llms.txt`, add it to the README table. Check it in atelier, workbench and arena.

## Rules that bite

- There is no root import. `import { Button } from '@arki/ui'` fails.
- If components look unstyled, the app's `@source` line is missing or wrong.
- Never mix two design systems in one app.
- `katex` needs `katex/dist/katex.min.css` loaded by the app.
- `useFormField`, `useSidebar` and the other compound hooks throw outside their parent.
- Use semantic tokens only. A raw colour breaks in another system.
- `useTheme()` outside a provider returns `theme: undefined`. That is not an error.
- `ThemeProvider` and `themeScript` must get the same options, or the page flashes. `setTheme` of a name not in `themes` stores `defaultTheme`.

## Errors

The compound hooks throw a `UiError` from `@arki/ui/errors`. It has `code` and `remediation`, and the message names the missing parent. Match on `code`, never on the message.

| Code | When | Fix |
| --- | --- | --- |
| `ARKI_UI_E001` | A compound part renders outside its parent: `useFormField` outside `<Form>` or `<FormField>`, `useSidebar` outside `SidebarProvider`, or a part of `Chart`, `Carousel`, `ControlGroup` or `Timeline` outside its root. | Render the part inside the parent the message names. Do not catch the error. |

## Verify

```sh
bun run typecheck && bun run lint && bun run test:docs
bun ../../tooling/library/src/llms.ts --check
```
