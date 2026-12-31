# @arki/html for agents

The long form of [llms.txt](../llms.txt). When they disagree, `src/index.ts` wins.

## The model

1. `parseHtml(html)` parses with parse5 into domhandler nodes, as a browser does: a fragment gets `html`, `head` and `body`, a table gets its `tbody`, unclosed tags close where a browser closes them.
2. Selectors are css-select's: CSS selectors level 4 plus `:has` and `:contains`. jQuery's own `:first` and `:eq` are not selectors; take the first item of the list instead.
3. A list of selectors (`'h1, .title'`) matches in page order, so `firstIn` returns whichever comes first on the page.
4. Nodes are plain domhandler objects: read `element.attribs`, `element.children` and `element.parent` directly.

## Task map

### Read values from a page

1. `const document = parseHtml(html)`.
2. `elementsIn(selector, document)` for every match, `firstIn` for one, `firstText` for the text of one.
3. Search inside an element by passing it as the root: `elementsIn('a', row)`.

### Move code off cheerio

1. Replace `cheerio.load` with `parseHtml`.
2. Rewrite each chain with the table in the [README](../README.md#from-cheerio).
3. `.text()` on several elements joins their text: `elementsIn(selector, document).map(element => textContent(element)).join('')`.
4. Check the old and the new code give the same output on saved pages before deleting the cheerio version.

### Strip parts of a page

1. `removeAll('sup, style, .noprint', document)` removes every match with what it holds.
2. `replaceElement(br, new Text('\n'))` turns an element into text.
3. Work on `copyOf(element)` when the page must stay as it was.

## Rules that bite

- `elementsIn` and `firstIn` never match the root itself.
- `append` and `prepend` add siblings, not children.
- Changes are in place: use `copyOf(element)` to strip a copy and keep the page.
- `matchesSelector` is not a type guard. Check `isTag(node)` first when the code needs an `Element`.

## Errors

| Message | Meaning | What to do |
| --- | --- | --- |
| `Unknown pseudo-class :first` | A jQuery-only selector | Take the first item of `elementsIn`, or use `firstIn` |

## Verify

```sh
bun run typecheck
bun run lint
bun run test
bun run test:docs
bun run build && bun run test:runtimes
```
