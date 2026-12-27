# @arki/code-editor

> A CodeMirror 6 code editor for React, with 13 themes and a theme picker.

Gives your React page an editable code box with syntax colours for 10 languages. Use it when users edit JSON, YAML, SQL or code in the browser. The editor reads no global state: you pass the value and the theme in.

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
bun add @arki/code-editor @arki/ui @arki/icons react react-dom
```

```sh
npm install @arki/code-editor @arki/ui @arki/icons react react-dom
```

`react` must be version 18 or 19. `CodeEditor` works with no CSS setup. `ThemePicker` is styled with `@arki/ui`, so before you use it, set up `@arki/ui` first: do steps 1 and 2 of its [Install and Quick start](https://github.com/arki-labs/arki/blob/main/packages/ui/README.md#install). Then add `@source '../node_modules/@arki/code-editor/src';` to the same CSS file, so Tailwind scans the picker (the path goes from your CSS file to `node_modules`). `@arki/ui` and `@arki/icons` ship TypeScript source, so build with a bundler such as Vite.

## Quick start

```tsx skip="needs a React DOM and a bundler"
import { CodeEditor } from '@arki/code-editor/editor';
import { getTheme } from '@arki/code-editor/themes';

export function JsonField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return <CodeEditor value={value} onChange={onChange} language="json" theme={getTheme('github-dark').extension} lineNumbers />;
}
// Renders an editable JSON box with line numbers and the GitHub dark colours.
```

The themes are plain data, so this part runs anywhere:

```ts
import { getTheme, themes } from '@arki/code-editor/themes';

export const dark = themes.filter(theme => theme.variant === 'dark').map(theme => theme.id);
export const label = getTheme('nord').label; // 'Nord'
```

## When not to use this

- You need a full IDE with language servers. This is a text editor with syntax colours.
- You do not use React. Use CodeMirror directly.

## Runtime support

Browsers, through a bundler. The `themes` entry also loads under Node, Bun and Deno. See [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Let the user pick a theme

`ThemePicker` is controlled: you hold the theme id and pass it in.

```tsx skip="needs a React DOM and a bundler"
import { useState } from 'react';

import { CodeEditor } from '@arki/code-editor/editor';
import { ThemePicker } from '@arki/code-editor/theme-picker';
import { getTheme, type EditorThemeId } from '@arki/code-editor/themes';

export function Playground() {
  const [themeId, setThemeId] = useState<EditorThemeId>('github-dark');
  const [code, setCode] = useState('{"hello": "world"}');
  return (
    <div>
      <ThemePicker value={themeId} onChange={setThemeId} />
      <CodeEditor value={code} onChange={setCode} language="json" theme={getTheme(themeId).extension} />
    </div>
  );
}
```

### Show code that cannot be edited

```tsx skip="needs a React DOM and a bundler"
import { CodeEditor } from '@arki/code-editor/editor';

export function Example() {
  return <CodeEditor value="select 1;" language="sql" readOnly />;
}
```

## Failure behaviour

Nothing here throws. One input has a silent fallback: an unknown theme id gives the `github-dark` theme.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `getTheme(id)` returns `github-dark` from `@arki/code-editor/themes` | none | The id is not one of the 13 theme ids. Typed ids cannot do this. A saved setting or other untyped text can. | Check saved ids against `themeMap` before you call `getTheme`. |

## Limits

- Highlighting works for `json`, `yaml`, `xml`, `markdown`, `typescript`, `javascript`, `css`, `html`, `python` and `sql`. `toml` and `text` are accepted and shown without highlighting. The default `language` is `text`.
- The `theme` prop takes a CodeMirror extension, not a theme id. Pass `getTheme(id).extension`.

## Public imports

| Import | What it is |
| --- | --- |
| `@arki/code-editor/editor` | `CodeEditor` and the types `CodeEditorProps` and `CodeEditorLanguage`. |
| `@arki/code-editor/themes` | The theme list, `getTheme(id)` and the theme types. |
| `@arki/code-editor/theme-picker` | `ThemePicker`, a popover to choose a theme. |

### `CodeEditor` props

| Prop | Type | Default |
| --- | --- | --- |
| `value` | `string` | required |
| `onChange` | `(value: string) => void` | none |
| `language` | `CodeEditorLanguage` | `'text'` |
| `readOnly` | `boolean` | `false` |
| `placeholder` | `string` | none |
| `className` | `string` | none |
| `ariaLabel` | `string` | none |
| `theme` | CodeMirror `Extension` | CodeMirror's own light theme |
| `lineNumbers` | `boolean` | `false` |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [`llms.txt`](llms.txt): the short map an agent reads first.
- [docs/runtimes.md](docs/runtimes.md): where it runs.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the browser and the bundler.
