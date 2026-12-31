AGENTS.md = laws, docs/agent-guide.md = tasks, llms.txt = map.

# @arki/html

Load skill `arki-library-principles` before changing this package.

## Laws

1. Only the parser, the selectors and the node helpers: no fetching, so a caller that reads HTML installs no HTTP client for it.
2. HTML is parsed by parse5, the way a browser parses it. Never add a second parser: htmlparser2 parses differently and brings an older domutils with it.
3. Helpers take and return plain domhandler nodes. No wrapper object, no chain.
4. A helper that answers yes or no returns `boolean`, never a type guard, unless false really means "not that type" (see `matchesSelector`).
5. A new helper comes with a test in `src/index.test.ts` on HTML that is broken the way real pages are, and a row in `src/index.test-d.ts`.

## Changing this package

- New helper: `src/index.ts` with a JSDoc line, a test, a type test, a row in the README `Public imports` table, and `bun ../../tooling/library/src/llms.ts --write`.
- A dependency major (parse5, css-select, domutils, domhandler): run the tests and the bench suite with `--profile quick`; the bench checks the output is still the same as cheerio's.
- Add a changeset. A breaking change is `minor` while the version is below 1.0.

## Verify

```sh
bun run typecheck
bun run lint
bun run test
bun run test:docs
bun run build && bun run test:runtimes
```
