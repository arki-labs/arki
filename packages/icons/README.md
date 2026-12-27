# @arki/icons

> Phosphor, Iconify, brand and flag icons behind one React import.

Gives your React app icons from several sets with one package. Phosphor icons come by default. Use it when you want Phosphor plus a shared size, weight and colour for every icon, and the other sets when you need them.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Vite plugin: `@arki/icons/vite`](#vite-plugin-arkiiconsvite)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

This package depends on `@iconify/json` (the full Iconify dataset), so any Iconify set works without a second install. Expect a larger `node_modules`.

```sh
bun add @arki/icons react
```

```sh
npm install @arki/icons react
```

`react` must be version 19. `vite` (version 7 or 8) is an optional peer, needed only for the [Vite plugin](#vite-plugin-arkiiconsvite). Install it yourself if you use that plugin. Nothing else needs setup.

## Quick start

```tsx
import { MagnifyingGlass } from '@arki/icons';
import { PhosphorIconDefaults } from '@arki/icons/phosphor/defaults';

export function SearchButton() {
  return (
    <PhosphorIconDefaults defaults={{ size: 20, weight: 'regular', color: 'currentColor' }}>
      <button aria-label="Search">
        <MagnifyingGlass />
      </button>
    </PhosphorIconDefaults>
  );
}
// Renders a 20px regular-weight magnifying glass inside the button.
```

`@arki/icons` exports the Phosphor icons. `PhosphorIconDefaults` sets the size, colour and weight for every Phosphor icon below it. Without it, Phosphor uses its own defaults.

## When not to use this

- You want one icon from one set. Import `@phosphor-icons/react` or `lucide-react` directly. This package adds the defaults provider and the other sets, not new icons.
- You need the smallest possible bundle. One Phosphor icon costs about the same as the direct import, but the Iconify data in `node_modules` is large.
- Your bundler cannot import CSS files. `@arki/icons/flags` imports a stylesheet.

## Runtime support

Runs in the browser and on the server, as compiled JavaScript. `@arki/icons/spinners` needs a bundler. The full table is in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Show a country flag

`Flag` loads its picture from `/flags/<size>/<code>.svg` on your own server. Copy the files once, or the picture is broken:

```sh
cp -r node_modules/flagpack-core/lib/flags public/flags
```

```tsx
import { Flag } from '@arki/icons/flags';

export function Country() {
  return <Flag code="RO" size="m" />;
}
```

### Show a brand mark

A brand mark is plain data, so you draw the SVG yourself.

```tsx
import { siGithub } from '@arki/icons/brands';

export function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill={`#${siGithub.hex}`} role="img" aria-label={siGithub.title}>
      <path d={siGithub.path} />
    </svg>
  );
}
```

### Change the weight in one region

`PhosphorIconScope` keeps the size and colour from the provider above and changes only what you pass.

```tsx
import { Heart } from '@arki/icons';
import { PhosphorIconScope } from '@arki/icons/phosphor/defaults';

export function Footer() {
  return (
    <PhosphorIconScope overrides={{ weight: 'bold' }}>
      <Heart />
    </PhosphorIconScope>
  );
}
```

### Use any Iconify icon by name

`Icon` loads the icon from the Iconify API over the network unless you registered it with `addIcon`.

```tsx
import { Icon } from '@arki/icons/wc';

export function Mug() {
  return <Icon icon="mdi:coffee" width={24} />;
}
```

## Vite plugin: `@arki/icons/vite`

`import { Heart } from '@arki/icons/phosphor'` reads the whole Phosphor index to get one component. The browser bundle tree-shakes the rest away; the server does not, and evaluates all 1,500 icons at cold start (about 300 ms under Bun). `phosphorPerIcon()` rewrites every named icon import at build time to the icon's own module, so the server loads only what it renders. The import in your code stays the same.

```ts
// vite.config.ts
import { phosphorPerIcon } from '@arki/icons/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [phosphorPerIcon()],
});
```

In `vite dev` the plugin also lists every per-icon module in `optimizeDeps.include`. Vite's startup scan runs before the rewrite, so without this the first page with a new icon would make Vite rebuild its dependency cache mid-session, and an open tab would then load two copies of React. The cost is about 2 s, once, when the dependency cache is cold. The browser still loads only the icons a page imports.

| Written                                                      | Built as                                                                                                        |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `import { Heart, Trash as Bin } from '@arki/icons/phosphor'` | `import { Heart } from '@phosphor-icons/react/dist/csr/Heart'; import { Trash as Bin } from '…/dist/csr/Trash'` |
| `import { HeartIcon } from '@phosphor-icons/react'`          | `import { HeartIcon } from '@phosphor-icons/react/dist/csr/Heart'`                                              |
| `import { IconContext } from '@arki/icons/phosphor'`         | `import { IconContext } from '@phosphor-icons/react/dist/lib/context'`                                          |
| `import { type IconWeight, IconProps } from …`               | unchanged                                                                                                       |

Rewritten statements keep their line count, so stack traces and source maps still point at the right line. `rewriteIconImports(code, icons)` and `phosphorIconNames()` are exported for scripts and tests. `vite` is an optional peer.

## Failure behaviour

Nothing here throws at runtime. A mistake shows up as a type error or as a missing picture.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| Type error on `@arki/icons` | none | You used a Phosphor name that does not exist. | Fix the name. The build tells you. |
| Broken `<img>` from `Flag` from `@arki/icons/flags` | none | A code slips past the types, or the SVG files are not in `public/flags/`. The component does not check that the file exists. | Copy the files (see Common tasks) and check the code. |
| Build error on a brand from `@arki/icons/brands` | none | You imported a name that Simple Icons removed. | Pick another brand. |
| Nothing shown by `Icon` from `@arki/icons/wc` | none | The icon data is not loaded yet, or the network is offline. | Show your own empty state. Register the icon with `addIcon` for offline use. |

## Limits

- `Flag` loads `/flags/<size>/<code>.svg` from your own server. The package does not copy the files. See Common tasks.
- `Icon` from `@arki/icons/wc` fetches icons you did not register with `addIcon` from the Iconify API, over the network.
- Phosphor icons read `IconContext`, so they re-render when the provider value changes. In a server component or a long list, import `@arki/icons/phosphor/ssr` instead. An `ssr` icon ignores `PhosphorIconDefaults` and uses Phosphor's own size and weight, and no error tells you.
- `@arki/icons` and `@arki/icons/phosphor` give the same icons. Use one path across your app.

## Public imports

| Import | What it is |
| --- | --- |
| `@arki/icons` | The Phosphor icons. Same as `@arki/icons/phosphor`. |
| `@arki/icons/index` | The same as `@arki/icons`. |
| `@arki/icons/phosphor` | Phosphor React components and `IconContext`. |
| `@arki/icons/phosphor/ssr` | Phosphor static variant, for server components. |
| `@arki/icons/phosphor-ssr` | The same as `@arki/icons/phosphor/ssr`. |
| `@arki/icons/phosphor/defaults` | Providers that set the size, colour and weight of every Phosphor icon below them. |
| `@arki/icons/flags` | `Flag`, a country flag from a two-letter code. |
| `@arki/icons/brands` | Brand marks from Simple Icons, such as `siGithub`. |
| `@arki/icons/brands/index` | The same as `@arki/icons/brands`. |
| `@arki/icons/wc` | Iconify icons by name, loaded as a web component. |
| `@arki/icons/spinners` | Names of the animated SVG spinners. |
| `@arki/icons/spinners/index` | The same as `@arki/icons/spinners`. |
| `@arki/icons/types` | The `IconSVG` type. |
| `@arki/icons/home` | `HomeIcon`, a Twemoji house as a plain SVG component. |
| `@arki/icons/vite` | The Vite plugin `phosphorPerIcon`. |

## Documentation

- [docs/agent-guide.md](./docs/agent-guide.md): the model, a task map, the rules that bite, and how to verify.
- [docs/benchmarks.md](./docs/benchmarks.md): bundle size against other icon libraries.
- [docs/runtimes.md](./docs/runtimes.md): where it runs.
- [llms.txt](./llms.txt): the short form for agents.

## Support

Report bugs and questions at <https://github.com/arki-labs/arki/issues>.

## License

MIT. See [LICENSE](./LICENSE). Icon sets keep their own licenses (Phosphor MIT, Iconify collections per set, Simple Icons CC0, flag-icons MIT).
