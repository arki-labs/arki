# @arki/content-build

> Turn a folder of markdown files into typed collections at build time.

Write posts, legal pages, FAQs and changelog entries as files, and this package turns them into typed data your app imports. It is built on `content-collections`. Use it with `@arki/content` (reads the data) and `@arki/content-react` (renders it).

## Install

```sh
bun add @arki/content-build
```

`vite` (7 or 8) is an optional peer. Only `@arki/content-build/vite` needs it. Without it, importing `@arki/content-build/vite` fails with a module-not-found error; run `bun add -d vite` to fix it. The `arki-content` CLI works without `vite`.

## Quick start

Set up a blog in 4 steps.

1. Put each post in its own folder, as `src/content/posts/<slug>/index.mdx`. The folder may also hold the cover image and a `components/` folder.
2. Start the file with this frontmatter:

```md
---
title: Hello
description: A first post
image: ./cover.png
publishedAt: 2026-01-01
author:
  name: Ada
tags: [intro]
---

Welcome to the blog.
```

3. Create `content.config.ts` in the app folder:

```ts skip="fragment: lives in the app's content.config.ts and needs the app's content folders"
import { marketing } from '@arki/content-build/presets';

export default marketing;
```

4. Build the content, with the CLI or the Vite plugin. Run the CLI from the folder that holds `content.config.ts`:

```sh
arki-content generate
```

```ts skip="fragment: lives in the app's vite.config.ts"
import { contentPlugin } from '@arki/content-build/vite';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [contentPlugin()] });
```

The build writes `.content-collections/generated`. Import the data from the `content-collections` module (the Vite plugin sets up this alias) and sort it with `contentQueries` from `@arki/content`. The `marketing` config expects `src/content/posts`, `legal`, `faq` and `changelog` folders; a folder that does not exist gives an empty collection.

## When not to use this

- You need to read feeds, search posts or sort collections at run time. Use `@arki/content`.
- You need to render content in React. Use `@arki/content-react`.
- You need MDX for text with `<` and `{` in prose. Use `compileMarkdown`, which is plain markdown.

## Runtime support

Build-time tooling for Node, Bun and Deno. Full table: [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Compile a markdown string to HTML and read its headings:

```ts
import { compileMarkdown } from '@arki/content-build/config';

const { html, headings } = await compileMarkdown('# Hello\n\nSome text.');

console.log(headings.map(heading => heading.text));
console.log(html.includes('<h1'));
```

Embeds: an `.mdx` file can embed a GitHub issue, a pull request or a tweet. The build never fetches them. Run `arki-content snapshot` after you add or change an embed. It saves each one under `src/content/.embeds/`. Commit those files.

## Compiling plain markdown

`compileMarkdown` compiles GitHub-flavoured markdown to HTML. Use it for markdown written for GitHub, such as package READMEs and docs. MDX would fail on `<` and `{` in prose; plain markdown keeps them as text.

```ts skip="fragment: document comes from a content-collections transform"
import { compileMarkdown } from '@arki/content-build/config';

const { html, headings } = await compileMarkdown(document.content, {
  rewriteLink: href => (href.startsWith('./') ? `/docs/${href.slice(2).replace(/\.md$/, '')}` : undefined),
});
```

- `html`: the compiled page. Tables and task lists are kept. Raw HTML is sanitized with GitHub's rules (no `<script>`, no event handlers, no `javascript:` links). Pass `trustedHtml: true` to keep raw HTML as written, for markdown your own team wrote.
- `headings`: `{ depth, text, id }` for every heading, in order. Ids match GitHub's, so `#anchor` links keep working.
- Code blocks are highlighted by `rehype-pretty-code` with light and dark themes. Each token carries `--shiki-light` and `--shiki-dark` CSS variables; the app's CSS picks one.
- `rewriteLink(href)` runs on every link: return a new `href`, `null` to drop the link and keep its text, or `undefined` to keep it.

## Public imports

| Import                        | What                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@arki/content-build/config`  | `defineContentConfig`, `defineCollection`, `compileMarkdown`, `compileMDX`, `addIdToHeadings`, `resolveImageBlurDataURL` and their types.               |
| `@arki/content-build/presets` | The collections `posts`, `legals`, `faqs`, `changelogs`, the `marketing` config that holds all four, and the types `Post`, `Legal`, `Faq`, `Changelog`. |
| `@arki/content-build/vite`    | `contentPlugin`, a Vite plugin that builds `content.config.ts` into `.content-collections/generated`.                                                   |
| `arki-content` (bin)          | `arki-content generate` builds the content. `arki-content snapshot` fetches the GitHub issues, pull requests and tweets that the content embeds.        |

## Failure behaviour

This is build tooling. It throws and exits non-zero instead of returning failure values. Every thrown error is a `ContentBuildError` with a stable `code` (`ARKI_CONTENT_BUILD_E001` to `E009`, listed in `CONTENT_BUILD_ERROR_CODES`) and a one-sentence `remediation`. The [agent guide](docs/agent-guide.md#errors) lists each code.

| Failure | When | What you do |
| --- | --- | --- |
| Build error listing one line per file | A content file fails to read, parse, validate or transform. | Fix the files named. `vite build` fails on it; `vite dev` logs it and rebuilds on change. |
| `arki-content` exit 1 | A content file or a snapshot fetch failed. | Read the printed lines and fix them. |
| `arki-content` exit 2 | Wrong usage. | Use `generate` or `snapshot`, from the folder that holds `content.config.ts`. |

## Limits

- `compileMarkdown` is plain GitHub-flavoured markdown. It is not MDX.
- Raw HTML in markdown is sanitized unless you pass `trustedHtml: true`.
- `arki-content snapshot` fetches embeds from the network. The build itself never fetches them. It reads the committed snapshots under `src/content/.embeds/`.
- The content builds once per process. The Vite plugin builds it once even though Vite starts a build for each environment.

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [`llms.txt`](llms.txt): the short map an agent reads first.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the Vite version and the failing content file.
