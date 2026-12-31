# @arki/html

HTML parsed the way a browser parses it, with CSS selectors and node helpers over it. `parseHtml` runs [parse5](https://github.com/inikulin/parse5) (the HTML5 parsing rules, the same parser cheerio uses) into [domhandler](https://github.com/fb55/domhandler) nodes. [css-select](https://github.com/fb55/css-select) finds elements in them and [domutils](https://github.com/fb55/domutils) reads and changes them.

There is no wrapper object. Every helper takes and returns plain domhandler nodes, so `element.attribs.href`, `element.children` and `element.parent` are there to read with no cast.

## Install

```sh
bun add @arki/html
```

## Quick start

```ts run
import { elementsIn, firstText, parseHtml, removeAll, textContent } from '@arki/html';

const document = parseHtml('<h1>Poems</h1><ul><li>One<sup>1</sup></li><li>Two</li></ul>');
removeAll('sup', document);
const titles = elementsIn('li', document).map(item => textContent(item));

if (firstText('h1', document) !== 'Poems') throw new Error('no heading');
if (titles.join(',') !== 'One,Two') throw new Error(`unexpected items: ${titles.join(',')}`);
```

## When not to use this

- You need a live DOM with layout, events or scripts: use a browser.
- You need `document.querySelector` and the rest of the DOM API on the server: use a DOM implementation such as linkedom or happy-dom.
- You need to fetch the page: this package never touches the network. Fetch it yourself and pass the text in.

## Runtime support

Node, Bun, Deno and browsers. The one entry uses no platform API: parse5, css-select and domutils are plain JavaScript. `bun run test:runtimes` proves each runtime on the built package.

## Public imports

| Import | What it gives |
| --- | --- |
| `parseHtml(html)` | The page's `Document`. A fragment gets `html`, `head` and `body`, a table gets its `tbody`, and unclosed tags close where a browser closes them. |
| `elementsIn(selector, root)` | Every element under `root` that matches, in page order. |
| `firstIn(selector, root)` | The first element under `root` that matches, or `undefined`. |
| `firstText(selector, root)` | The text of `firstIn`, or `''` when nothing matches. |
| `matchesSelector(node, selector)` | `true` when `node` is an element that matches. |
| `closest(node, selector)` | The nearest of `node` and its ancestors that matches, or `undefined`. |
| `removeAll(selector, root)` | Removes every match with everything in it. |
| `copyOf(element)` | A deep copy in a document of its own, to change without touching the page. |
| From domutils | `textContent`, `append`, `prepend`, `removeElement`, `replaceElement`, `getChildren`, `getOuterHTML`. |
| From domhandler | `isTag`, `isText`, `Text`, and the types `AnyNode`, `Document`, `Element`. |

### From cheerio

| cheerio | @arki/html |
| --- | --- |
| `cheerio.load(html)` | `parseHtml(html)` |
| `$(selector)` | `elementsIn(selector, document)` |
| `$(selector).first()` | `firstIn(selector, document)` (`undefined` when none) |
| `$(selector).first().text()` | `firstText(selector, document)` |
| `$(el).find(selector)` | `elementsIn(selector, el)` |
| `$(el).text()` | `textContent(el)` |
| `$(el).attr('href')` | `el.attribs.href` |
| `$(el).is(selector)` | `matchesSelector(el, selector)` |
| `$(el).closest(selector)` | `closest(el, selector)` |
| `$(selector).remove()` | `removeAll(selector, document)` |
| `$(el).replaceWith(text)` | `replaceElement(el, new Text(text))` |
| `$(el).after(text)` | `append(el, new Text(text))` |

## Failure behaviour

Parsing never fails: parse5 turns any text into a document, as a browser does. A selector css-select cannot read (a typo, or a jQuery-only selector such as `:first` or `:eq`) throws, because it is a bug in the calling code, not bad input.

| Thrown message | Meaning | What to do |
| --- | --- | --- |
| `Unknown pseudo-class :first` | A jQuery-only selector | Take the first item of `elementsIn`, or use `firstIn` |

## Limits

- `elementsIn` and `firstIn` search under `root`, never `root` itself. Use `matchesSelector` to test the root.
- `append(el, node)` and `prepend(el, node)` add a sibling after or before `el`, not a child.
- Changes are in place. `copyOf` first when the page must stay as it was.
- Selectors are css-select's: CSS selectors level 4 plus `:has` and `:contains`, no jQuery extensions.

## Benchmarks

<!-- bench:start -->
Not measured yet. Run `bun run bench --profile publish --write-readme` on an idle machine to fill this section.
<!-- bench:end -->
