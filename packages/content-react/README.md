# @arki/content-react

> React components for content pages: MDX, articles, changelogs, embeds and post search.

Draws your blog posts, changelog and legal pages in React from the data `@arki/content-build` produces. Use it when your site has content written in Markdown or MDX and you want ready article, changelog and search parts.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [What it gives you, by job](#what-it-gives-you-by-job)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/content-react @arki/content @arki/content-build @arki/ui react react-dom
```

```sh
npm install @arki/content-react @arki/content @arki/content-build @arki/ui react react-dom
```

`react` must be version 18 or 19. `@arki/content-build` turns your Markdown files into data. `@arki/content` sorts that data and builds the search index. The components are styled with `@arki/ui`, and they ship TypeScript source, so use a bundler such as Vite. `nuqs`, `use-intl` and the other helpers install themselves.

Then set up, in this order:

1. Set up `@arki/ui` first: do steps 1 and 2 of its [Install and Quick start](https://github.com/arki-labs/arki/blob/main/packages/ui/README.md#install). Then add `@source '../node_modules/@arki/content-react/src';` to the same CSS file (the path goes from your CSS file to `node_modules`).
2. Set up your content with `@arki/content-build`: write a `content.config.ts` that exports the `marketing` preset, and add its Vite plugin. See its README.
3. Run `arki-content generate`. This writes the `content-collections` module that the Quick start imports.

## Quick start

One file shows a post. It reads the generated `content-collections` module, sorts it with `contentQueries` from `@arki/content`, and renders one post with `Article`.

```tsx skip="needs the content-collections module that @arki/content-build generates"
import * as generated from 'content-collections';

import { contentQueries } from '@arki/content';
import { Article } from '@arki/content-react';

const { posts } = contentQueries(generated);

export function PostPage({ slug }: { slug: string }) {
  const post = posts.find(entry => entry.slug === slug);
  if (post === undefined) return <p>Post not found</p>;
  return <Article post={post} />;
}
// <PostPage slug="hello-world" /> shows the title, cover image, author, reading time, tags and the body of that post.
```

`Article` reads `title`, `image`, `author`, `publishedAt`, `readingTime`, `tags` and `content.mdx`. A `Post` from `@arki/content-build` has all of them.

## When not to use this

- You do not use `@arki/ui`. These components use its tokens and parts.
- You need to compile MDX. Use `@arki/content-build`.
- You need feeds, sorting or a search index. Use `@arki/content`.

## Runtime support

Browsers and React server rendering, through a bundler. It does not load in plain Node. See [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Add a search box

`useSearch` asks your server for posts as the reader types. It waits 300 ms after the last key and cancels a request still in flight. First, add the route it calls: `GET /posts/search?query=...`. It must return a JSON list of posts. This handler works in any framework that gives you a `Request` and takes a `Response`.

```ts skip="needs the content-collections module that @arki/content-build generates"
import * as generated from 'content-collections';

import { contentQueries, createPostSearchIndex, searchPosts } from '@arki/content';

const { posts } = contentQueries(generated);
const index = createPostSearchIndex(posts);

export function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('query') ?? '';
  return Response.json(searchPosts(index, query));
}
```

Then use the hook:

```tsx skip="needs the /posts/search route above"
import { useSearch } from '@arki/content-react';

export function SearchBox() {
  const { query, result, search, isLoading, failure, retry } = useSearch();
  return (
    <>
      <input value={query} onChange={event => search(event.target.value)} />
      {isLoading ? <p>Searching</p> : null}
      {failure === undefined ? null : <button onClick={retry}>Retry</button>}
      <ul>{result.map(post => <li key={post.url}>{post.title}</li>)}</ul>
    </>
  );
}
```

### Tell the two search failures apart

`failure.code` says why the search failed.

```tsx skip="needs the /posts/search route above"
import { useSearch } from '@arki/content-react';

export function SearchStatus() {
  const { failure } = useSearch();
  if (failure === undefined) return null;
  return failure.code === 'content_react.search_unavailable' ? <p>Search is offline</p> : <p>The server answered badly</p>;
}
```

## What it gives you, by job

- Render a post: `Article`, `Mdx`, `ContentSection`, `Preview`, `mdxComponents`.
- Show dated entries: `ChangelogTimeline`, `ChangelogPagination`, `ChangelogCard`, `Timeline`, `PostsTimeline`. `searchParamsParsers` and `searchParamsCache` hold the page state of the changelog (they use `nuqs`).
- Parts used inside MDX: `Pre`, `FileTree`, `Notification`, `MarkdownImage`, `DateTime`, `EmbeddedCard`, `GitHubIssue`, `GitHubPullRequest`, `StaticTweet`.
- Search and process text: `useSearch` searches posts. `useProcessor` turns markdown text into React nodes.

## Failure behaviour

`useSearch` returns failures as values and does not throw. `result` is empty when one happens. `Preview` shows a retry button when markdown fails to render.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `SearchUnavailable` (`failure` from `useSearch`) | `content_react.search_unavailable` | The network failed, or `/posts/search` answered with a non-ok status. | Call `retry()`. If it keeps failing, check the route. |
| `SearchResponseMalformed` (`failure` from `useSearch`) | `content_react.search_response_malformed` | The body is not JSON, or not a list of posts. | Make the route return a JSON list of posts. |

## Limits

- `useSearch` needs a `/posts/search` route that returns a JSON list of posts. Common tasks shows one.
- Every export comes from one entry, `@arki/content-react`. Your bundler tree-shakes what you do not use.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/content-react` | Every component and hook in the list above. |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [`llms.txt`](llms.txt): the short map an agent reads first.
- [docs/runtimes.md](docs/runtimes.md): where it runs.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version and the failure `code`.
