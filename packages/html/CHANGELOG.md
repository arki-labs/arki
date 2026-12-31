# @arki/html

## 0.1.0

### Minor Changes

- ac0328d: New package `@arki/html`: HTML parsed the way a browser parses it (parse5), with CSS selectors (css-select) and node helpers (domutils) over plain domhandler nodes. `parseHtml`, `elementsIn`, `firstIn`, `firstText`, `matchesSelector`, `closest`, `removeAll` and `copyOf`, plus `textContent`, `append`, `prepend`, `removeElement`, `replaceElement`, `getChildren`, `getOuterHTML`, `isTag`, `isText` and `Text`. It replaces cheerio for reading pages.

  docs: README (cheerio table, limits), `llms.txt`, `docs/agent-guide.md`, `AGENTS.md`.
  no demo impact: no demo reads HTML.

## Unreleased

- First version: `parseHtml`, `elementsIn`, `firstIn`, `firstText`, `matchesSelector`, `closest`, `removeAll`, `copyOf`, with the domutils and domhandler helpers they work with.
