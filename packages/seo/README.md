# @arki/seo

> robots.txt, sitemap.xml, llms.txt, page metadata and JSON-LD for web apps.

Build the files search engines read (robots.txt, sitemap.xml, llms.txt), the meta tags for each page, and JSON-LD (schema.org data that tells search engines what a page is). Use it in any web app; the React and TanStack Start entries are optional.

## Install

```sh
npm install @arki/seo
# or
bun add @arki/seo
# or
pnpm add @arki/seo
```

The root entry needs nothing else. For the React entries, install the peers they use:

```sh
bun add react react-dom @arki/ui @arki/icons @tanstack/react-router
# npm install react react-dom @arki/ui @arki/icons @tanstack/react-router
```

`@arki/seo/react` needs all five. `@arki/seo/tanstack-start` needs only `react`. Without a peer, the import fails with a module-not-found error.

## Quick start

Build a `robots.txt` body and a sitemap from the root entry. It needs no React.

```ts
import { renderRobotsTxt, renderUrlset } from '@arki/seo';

export const robots = renderRobotsTxt({ baseUrl: 'https://pizzeria.example', disallow: ['/api/', '/auth/'] });

export const sitemap = renderUrlset([
  { url: 'https://pizzeria.example/', lastModified: new Date('2026-11-05'), changeFrequency: 'weekly', priority: 1 },
]);
```

`robotsTxtResponse` and `sitemapResponse` build a complete `Response` for a route.

## When not to use this

- You need a full CMS or an SEO audit tool. This package builds metadata, text files and JSON-LD. It does not crawl or score a site.
- You do not use React and need the JSON-LD components. Only `@arki/seo` (the root entry) works without React.
- You need one sitemap over 50,000 URLs. Split it into shards and use `renderSitemapIndex`.

## Runtime support

Runs on Node, Bun, Deno, browsers and Hermes. Full table: [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Add a `robots.txt` route (TanStack Start):

```ts skip="needs TanStack Start and a running app"
import { createFileRoute } from '@tanstack/react-router';

import { robotsTxtResponse } from '@arki/seo';

export const Route = createFileRoute('/robots.txt')({
  server: { handlers: { GET: () => robotsTxtResponse({ baseUrl: 'https://pizzeria.example' }) } },
});
```

Add a sitemap route. `sitemapResponse` takes the same entries as `renderUrlset`, as `{ entries }`:

```ts skip="needs TanStack Start and a running app"
import { createFileRoute } from '@tanstack/react-router';

import { sitemapResponse } from '@arki/seo';

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () => sitemapResponse({
          entries: [{ url: 'https://pizzeria.example/', changeFrequency: 'weekly', priority: 1 }],
        }),
    },
  },
});
```

Set the title and description of a page, and add FAQ JSON-LD:

```tsx skip="needs TanStack Start and a running app"
import { createFileRoute } from '@tanstack/react-router';

import { FAQSchema } from '@arki/seo/react';
import { Meta } from '@arki/seo/tanstack-start';

export const Route = createFileRoute('/')({
  head: () => ({ meta: Meta({ title: 'Analytical Pizza', description: 'Pizza, computed. Ovens open at noon.' }) }),
  component: () => (
    <FAQSchema faqs={[{ question: 'When do you open?', answer: 'At noon.' }]} />
  ),
});
```

## Which one to use

- Use `Meta()` from `@arki/seo/tanstack-start` for page metadata in TanStack Start. It returns the `meta` array for `head()`.
- Use `createToolMetadata` from `@arki/seo` for page metadata in a framework that takes a metadata object (Next.js style: `title`, `description`, `alternates`, `openGraph`, `twitter`). Despite the name, it works for any page, not only tool pages.
- Use the JSON-LD components from `@arki/seo/react` to describe a page. Use `JsonLdScript` for a schema without a ready component.

## Failure behaviour

Nothing here throws for bad input, and nothing returns a failure value. The builders return strings and `Response` objects, so there are no failure codes to handle.

| Case | What happens | What you do |
| --- | --- | --- |
| A sitemap entry has an invalid `Date` | The entry is listed without `<lastmod>`. | Fix the date if you want `<lastmod>`. |
| Data for `JsonLdScript` holds `<` | It is escaped, so the data cannot close the script tag. | Nothing. |

## Limits

- One sitemap holds at most 50,000 URLs (the Google limit). `renderSitemapIndex` points at shard sitemaps.
- `robotsTxtResponse` caches for one day by default. `sitemapResponse` caches for one hour by default.
- `renderRobotsTxt` blocks `/api/` and `/auth/` for every crawler by default, and allows six AI crawlers by default. Pass `disallow` or `allowAiBots` to change them.
- `Scripts` from `@arki/seo/tanstack-start` does nothing: it renders nothing. TanStack Start injects scripts itself, so do not use it.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/seo` | The builders for robots.txt, sitemaps and llms.txt, `createToolMetadata`, and the types. No React. |
| `@arki/seo/react` | The JSON-LD components, `JsonLdScript` and the SEO content sections. |
| `@arki/seo/tanstack-start` | `Meta` for `head().meta`, plus the `Head` and `Scripts` helpers. |

## Documentation

- [API reference](docs/api.md): every exported value, by import path.
- [Agent guide](docs/agent-guide.md): the model, the task map, the rules and the errors.
- [Runtime support](docs/runtimes.md)
- [llms.txt](llms.txt): the import map for agents.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version and the runtime.
