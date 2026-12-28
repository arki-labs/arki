# @arki/content

Read and write RSS and Atom feeds, search posts and sort blog collections.

Use it when you run a blog or docs site and need feeds, search or sorted posts. It pairs with `@arki/content-build`, which turns your markdown files into the collections this package reads. It has no framework dependency.

## Install

```sh
bun add @arki/content
```

## Quick start

`parseFeed` reads RSS or Atom text. It returns a failure value for bad input and never throws. `generateRss` writes a feed back out.

```ts
import { isFailure } from '@arki/failure';
import { parseFeed } from '@arki/content/rss';
import { generateRss } from '@arki/content/rss/generate';

const xml = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Example</title><link>https://example.com</link><description>Notes</description>
  <item><title>Hello</title><link>https://example.com/hello</link><guid>hello</guid></item>
</channel></rss>`;

const feed = parseFeed(xml);
if (isFailure(feed)) throw new Error(feed.code);

console.log(feed.title, feed.items.length);
console.log(generateRss(feed).includes('<title>Hello</title>'));
```

Search a set of posts:

```ts
import { createPostSearchIndex, searchPosts } from '@arki/content';

const index = createPostSearchIndex([
  {
    url: '/posts/hello',
    title: 'Hello world',
    description: 'A first post',
    publishedAt: new Date('2026-01-01'),
    readingTime: '1 min read',
    image: { url: '/hello.png' },
    tags: ['intro'],
    content: { raw: 'Welcome to the blog.' },
  },
]);

console.log(searchPosts(index, 'welcome').map(result => result.title));
```


## When not to use this

- You need to compile MDX or markdown. Use `@arki/content-build`.
- You need components to render content. Use `@arki/content-react`.
- You need full text search over a large corpus. This index lives in memory.

## Common tasks

Write a blog feed for an RSS route. `posts` comes from `contentQueries` (below).

```ts skip="fragment: posts come from the app's generated collections"
import { buildPostFeed } from '@arki/content';

const xml = buildPostFeed(posts, { appTitle: 'Example', appDomain: 'example.com', appLink: 'https://example.com' });
```

Save the search index at build time, load it in the browser:

```ts
import { createPostSearchIndex, loadPostSearchIndex, searchPosts } from '@arki/content';

const post = {
  url: '/posts/hello',
  title: 'Hello world',
  description: 'A first post',
  publishedAt: new Date('2026-01-01'),
  readingTime: '1 min read',
  image: { url: '/hello.png' },
  tags: ['intro'],
  content: { raw: 'Welcome to the blog.' },
};

const saved = JSON.stringify(createPostSearchIndex([post])); // build time: write this to a file
const index = loadPostSearchIndex(saved); // browser: read the file, then load it
console.log(searchPosts(index, 'welcome').length);
```

Sort the collections your app generated. `content-collections` is the module `@arki/content-build` generates; see its README to set it up. Only the collections your app has get keys.

```ts skip="fragment: needs the content-collections module that @arki/content-build generates"
import * as generated from 'content-collections';
import { contentQueries } from '@arki/content';

export const { posts, postBySlug, changelogs, legals, faqs } = contentQueries(generated);
```

## Runtime support

Runs anywhere with web APIs; the test run used a browser. Full table: [docs/runtimes.md](docs/runtimes.md).

## What it does

- `parseFeed(xml, options?)` reads RSS 2.0 and Atom. It returns a `Feed` or one of `FeedTooLarge`, `FeedMalformed`, `FeedUnsupported`, `FeedLimitExceeded`. DOCTYPE and entity declarations are refused.
- `generateRss`, `generateAtom`, `generateFeed` write a `Feed` as text.
- `buildPostFeed` and `buildChangelogFeed` make an RSS 2.0 feed from posts or changelog entries.
- `createPostSearchIndex`, `loadPostSearchIndex`, `searchPosts` wrap MiniSearch. The index can be saved with `JSON.stringify` at build time and loaded in the browser.
- `contentQueries` sorts posts and changelogs newest first, legals by title and FAQs by order. It returns sorted copies.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/content` | Feed builders, post search, `contentQueries` |
| `@arki/content/rss` | `parseFeed`, feed types, feed failures |
| `@arki/content/rss/generate` | `generateRss`, `generateAtom`, `generateFeed` |

## Failure behaviour

`parseFeed` never throws. It returns a failure value for bad input; check it with `isFailure` from `@arki/failure`.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `FeedTooLarge` | `content.feed_too_large` | The text is over `maxBytes`. | Raise `maxBytes`, or reject the feed. |
| `FeedMalformed` | `content.feed_malformed` | The text is not valid XML, or has a DOCTYPE. | Reject the feed. |
| `FeedUnsupported` | `content.feed_unsupported` | The XML is not RSS 2.0 or Atom. | Reject the feed. |
| `FeedLimitExceeded` | `content.feed_limit_exceeded` | The feed has more than `maxItems` items. | Raise `maxItems`, or reject the feed. |

## Limits

`parseFeed` reads at most 10 MiB of text and 10,000 items by default. Pass `maxBytes` or `maxItems` to change them.

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [`llms.txt`](llms.txt): the short map an agent reads first.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version and the failure `code`.
