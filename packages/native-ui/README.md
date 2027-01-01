# @arki/native-ui

> React Native components styled with NativeWind, built on rn-primitives.

Gives your React Native app ready buttons, dialogs, menus, forms and more, styled with Tailwind class names. Use it when your Expo or React Native app uses NativeWind. The components are the [React Native Reusables](https://reactnativereusables.com/) set, built on [rn-primitives](https://github.com/roninoss/rn-primitives) for accessibility. The package also ships small helpers for class names, strings and colours.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/native-ui nativewind@5.0.0-preview.4 react-native-css tailwindcss @tailwindcss/postcss react-native-reanimated react-native-gesture-handler react-native-svg @rn-primitives/portal phosphor-react-native
```

```sh
npm install @arki/native-ui nativewind@5.0.0-preview.4 react-native-css tailwindcss @tailwindcss/postcss react-native-reanimated react-native-gesture-handler react-native-svg @rn-primitives/portal phosphor-react-native
```

You also need `react` 19 and `react-native` (an Expo app has both). `phosphor-react-native` is only for the `Icon` component. Tested with Expo SDK 57 on Hermes. This package uses NativeWind 5 (preview) with Tailwind v4.

Then set up NativeWind, in this order. The Quick start shows each file.

1. Add the NativeWind plugin to `metro.config.js`.
2. Add `postcss.config.js`.
3. Add `global.css` with your colour tokens.
4. Import `global.css` once in your entry file, and render `<PortalHost />` once at the end of your root component.

## Quick start

Step 1: `metro.config.js`.

```js skip="needs an Expo project, which this docs check does not have"
const { getDefaultConfig } = require('expo/metro-config');
const { withNativewind } = require('nativewind/metro');

module.exports = withNativewind(getDefaultConfig(__dirname));
```

Step 2: `postcss.config.js`.

```js skip="a config file, not run by this docs check"
module.exports = {
  plugins: { '@tailwindcss/postcss': {} },
};
```

Step 3: `global.css`. It defines every colour token the components use and maps it onto Tailwind. Change the colours to match your brand. The dark values apply when the phone is in dark mode.

```css
@import 'tailwindcss';
@import 'nativewind/theme';

/* Tailwind only sees classes it can scan. This line makes it scan the components.
   The path goes from this file to node_modules. Change it if your file lives elsewhere. */
@source './node_modules/@arki/native-ui/dist';

:root {
  --radius: 0.5rem;
  --background: #ffffff;
  --foreground: #09090b;
  --card: #ffffff;
  --card-foreground: #09090b;
  --popover: #ffffff;
  --popover-foreground: #09090b;
  --primary: #18181b;
  --primary-foreground: #fafafa;
  --secondary: #f4f4f5;
  --secondary-foreground: #18181b;
  --muted: #f4f4f5;
  --muted-foreground: #71717a;
  --accent: #f4f4f5;
  --accent-foreground: #18181b;
  --destructive: #dc2626;
  --border: #e4e4e7;
  --input: #e4e4e7;
  --ring: #a1a1aa;
}

@media (prefers-color-scheme: dark) {
  :root {
    --background: #09090b;
    --foreground: #fafafa;
    --card: #0f0f12;
    --card-foreground: #fafafa;
    --popover: #0f0f12;
    --popover-foreground: #fafafa;
    --primary: #fafafa;
    --primary-foreground: #18181b;
    --secondary: #27272a;
    --secondary-foreground: #fafafa;
    --muted: #27272a;
    --muted-foreground: #a1a1aa;
    --accent: #27272a;
    --accent-foreground: #fafafa;
    --destructive: #b91c1c;
    --border: #27272a;
    --input: #27272a;
    --ring: #52525b;
  }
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
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}
```

Step 4: add `nativewind-env.d.ts` next to your `tsconfig.json`, so `className` type-checks.

```ts
/// <reference types="react-native-css/types" />
```

Step 5: your entry file imports the CSS, and your root component renders `PortalHost` last. Dialogs, popovers, menus and selects draw through it.

```tsx skip="needs a React Native runtime and NativeWind, which this docs check does not start"
import { PortalHost } from '@rn-primitives/portal';
import { registerRootComponent } from 'expo';
import { View } from 'react-native';

import './global.css';
import { Button } from '@arki/native-ui/components/button';
import { Text } from '@arki/native-ui/components/text';

function App() {
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Button variant="outline" onPress={() => {}}>
        <Text>Save</Text>
      </Button>
      <PortalHost />
    </View>
  );
}

registerRootComponent(App);
// Shows an outlined "Save" button in the middle of the screen.
```

Import each component from its own path (`@arki/native-ui/components/button`), as above. The package root imports every component, which pulls them all into your bundle.

The helpers need no React Native, so this block runs.

```ts
import { cn } from '@arki/native-ui/lib/cn';
import { getInitials, truncate } from '@arki/native-ui/lib/utils';
import { hexToRgba } from '@arki/native-ui/lib/colors';

export const demo = {
  classes: cn('px-2 py-1', 'px-4'), // 'py-1 px-4'
  initials: getInitials('Ada Lovelace'), // 'AL'
  short: truncate('A long pizza menu title', 10),
  overlay: hexToRgba('#FF0000', 0.5), // 'rgba(255, 0, 0, 0.5)'
};
```

## When not to use this

- You build for the web. These components render with React Native and `rn-primitives`. Use `@arki/ui` for the web.
- You do not use NativeWind. The components style themselves with `className` strings and need it.
- You want to edit component source in your own repo. This package ships compiled code. Copy the file from React Native Reusables instead.

## Runtime support

React Native with Expo or Metro, on Hermes. The component entries import `react-native`, so they do not load in plain Node, Deno or a browser. The helpers in `lib/cn`, `lib/utils` and `lib/colors` run on any runtime. Details and test results are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Show an icon

`Icon` wraps a Phosphor React Native icon. Import the icon from `phosphor-react-native` and pass it with the `as` prop.

```tsx skip="needs a React Native runtime and NativeWind, which this docs check does not start"
import { ArrowRight } from 'phosphor-react-native';

import { Icon } from '@arki/native-ui/components/icon';

export function Next() {
  return <Icon as={ArrowRight} size={16} className="text-primary" />;
}
```

### Change how one component looks

Pass a `className`. The component merges it with its own classes, and your classes win.

```tsx skip="needs a React Native runtime and NativeWind, which this docs check does not start"
import { Button } from '@arki/native-ui/components/button';
import { Text } from '@arki/native-ui/components/text';

export function BigButton() {
  return (
    <Button className="h-14 rounded-full bg-destructive">
      <Text className="text-lg">Delete</Text>
    </Button>
  );
}
```

### Join class names

```ts
import { cn } from '@arki/native-ui/lib/cn';

export const classes = cn('px-2 py-1', false && 'hidden', 'px-4'); // 'py-1 px-4'
```

## Failure behaviour

Helpers throw a `NativeUiError` when you give them text that is not a hex colour. It is a `RangeError` with a stable `code`; match on the code, never on the message. Components follow React Native: bad props are a type error, not a runtime failure.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `NativeUiError` from `hexToRgba`, `lightenColor`, `darkenColor` in `@arki/native-ui/lib/colors` | `ARKI_NATIVE_UI_E001` | The text is not a hex colour. | Check the value first with `isValidHexColor`, which returns a boolean. |
| `NativeUiError` from `lightenColor`, `darkenColor` | `ARKI_NATIVE_UI_E002` | The percent is not finite (`NaN`, `Infinity`). | Pass a finite percent, such as 0 to 100. |
| `NativeUiError` from `ToggleGroupItem` | `ARKI_NATIVE_UI_E003` | The item is rendered outside a `ToggleGroup`. | Render every item inside a `ToggleGroup`. |
| Unstyled or invisible components | none | `global.css` lacks the tokens, the `@source` line does not reach `@arki/native-ui/dist`, or the entry file does not import `global.css`. | Redo the Quick start steps. |
| Overlay does not appear | none | No `<PortalHost />` in the root component. | Render `<PortalHost />` once at the end of the root. |

No other helper throws on normal input.

## Limits

- Dark mode and theme tokens come from your `global.css`. This package defines no theme.
- `Icon` needs `phosphor-react-native` in your app and takes the icon in its `as` prop.
- The package root imports every component. Import from `@arki/native-ui/components/<name>` to keep the bundle small.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/native-ui` | Every component and helper. Imports all of them, so prefer the paths below. |
| `@arki/native-ui/components/accordion` | The `accordion` component and its parts. |
| `@arki/native-ui/components/alert` | The `alert` component and its parts. |
| `@arki/native-ui/components/alert-dialog` | The `alert-dialog` component and its parts. |
| `@arki/native-ui/components/aspect-ratio` | The `aspect-ratio` component and its parts. |
| `@arki/native-ui/components/avatar` | The `avatar` component and its parts. |
| `@arki/native-ui/components/badge` | The `badge` component and its parts. |
| `@arki/native-ui/components/button` | The `button` component and its parts. |
| `@arki/native-ui/components/card` | The `card` component and its parts. |
| `@arki/native-ui/components/checkbox` | The `checkbox` component and its parts. |
| `@arki/native-ui/components/collapsible` | The `collapsible` component and its parts. |
| `@arki/native-ui/components/context-menu` | The `context-menu` component and its parts. |
| `@arki/native-ui/components/dialog` | The `dialog` component and its parts. |
| `@arki/native-ui/components/dropdown-menu` | The `dropdown-menu` component and its parts. |
| `@arki/native-ui/components/hover-card` | The `hover-card` component and its parts. |
| `@arki/native-ui/components/icon` | The `icon` component and its parts. |
| `@arki/native-ui/components/input` | The `input` component and its parts. |
| `@arki/native-ui/components/label` | The `label` component and its parts. |
| `@arki/native-ui/components/menubar` | The `menubar` component and its parts. |
| `@arki/native-ui/components/native-only-animated-view` | The `native-only-animated-view` component and its parts. |
| `@arki/native-ui/components/popover` | The `popover` component and its parts. |
| `@arki/native-ui/components/progress` | The `progress` component and its parts. |
| `@arki/native-ui/components/radio-group` | The `radio-group` component and its parts. |
| `@arki/native-ui/components/select` | The `select` component and its parts. |
| `@arki/native-ui/components/separator` | The `separator` component and its parts. |
| `@arki/native-ui/components/skeleton` | The `skeleton` component and its parts. |
| `@arki/native-ui/components/switch` | The `switch` component and its parts. |
| `@arki/native-ui/components/tabs` | The `tabs` component and its parts. |
| `@arki/native-ui/components/text` | The `text` component and its parts. |
| `@arki/native-ui/components/textarea` | The `textarea` component and its parts. |
| `@arki/native-ui/components/toggle` | The `toggle` component and its parts. |
| `@arki/native-ui/components/toggle-group` | The `toggle-group` component and its parts. |
| `@arki/native-ui/components/tooltip` | The `tooltip` component and its parts. |
| `@arki/native-ui/lib/cn` | `cn(...classes)`: merges Tailwind classes; later classes win. |
| `@arki/native-ui/lib/utils` | `getInitials`, `truncate`, `formatFileSize`, `debounce`. |
| `@arki/native-ui/lib/colors` | `isValidHexColor`, `hexToRgba`, `lightenColor`, `darkenColor`. |

### Helpers in short

- `cn('px-2 py-1', 'px-4')` returns `'py-1 px-4'`. It uses `clsx` and `tailwind-merge`.
- `getInitials('John Doe')` returns `'JD'`. A single word gives its first two letters.
- `truncate(text, length)` shortens long text. `formatFileSize(bytes)` formats a byte count.
- `debounce(fn, delay)` returns the debounced function. Call `.cancel()` on it to drop the pending call, for example on unmount.
- `hexToRgba('#FF0000', 0.5)` returns `'rgba(255, 0, 0, 0.5)'`. `lightenColor(hex, percent)` and `darkenColor(hex, percent)` return a changed hex color.

## Documentation

- [API reference](docs/api.md): every exported value, by import path.
- [Agent guide](docs/agent-guide.md): the model, the task map, the rules and the errors.
- [docs/runtimes.md](docs/runtimes.md): where it runs.
- [llms.txt](llms.txt): the import map for agents.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, your React Native and NativeWind versions, and whether you run Expo.
