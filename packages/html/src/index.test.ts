import { describe, expect, test } from 'vitest';

import { closest, copyOf, elementsIn, firstIn, firstText, matchesSelector, parseHtml, removeAll, textContent } from './index.js';

// Real pages are often broken HTML; reading them like a browser does is why parse5 is the parser.
const page = `<!doctype html><title>Poems</title>
<div class="poem"><p>First line<br>second line<sup>1</sup></p>
<table><tr><td class="author">Ana Blandiana<td>1942</table>
<p>Unclosed paragraph
<a href="/a">One</a><a href="/b">Two</a>`;

describe('parseHtml', () => {
  test('gives a fragment the html, head and body a browser gives it, and closes what the page left open', () => {
    const document = parseHtml(page);
    expect(firstText('head title', document)).toBe('Poems');
    expect(elementsIn('body > div.poem > p', document)).toHaveLength(2);
    // A table gets the tbody a browser adds.
    expect(firstIn('div.poem > table > tbody > tr > td.author', document)).toBeDefined();
  });
});

describe('selectors', () => {
  const document = parseHtml(page);

  test('a selector list matches in page order, not list order', () => {
    expect(elementsIn('a, td.author', document).map(element => textContent(element))).toEqual(['Ana Blandiana', 'One', 'Two']);
    expect(firstText('a, td.author', document)).toBe('Ana Blandiana');
  });

  test('a missing element is undefined, and its text is empty', () => {
    expect(firstIn('h1', document)).toBeUndefined();
    expect(firstText('h1', document)).toBe('');
  });

  test(':has works, so a filter on what an element holds is a selector', () => {
    expect(elementsIn('div:has(td.author)', document)).toHaveLength(1);
  });

  test('closest finds the element itself or the nearest ancestor that matches', () => {
    const cell = firstIn('td.author', document);
    if (cell === undefined) throw new Error('no author cell');
    expect(closest(cell, 'td')).toBe(cell);
    expect(matchesSelector(closest(cell, 'div') ?? cell, 'div.poem')).toBe(true);
    expect(closest(cell, 'article')).toBeUndefined();
  });
});

describe('changes', () => {
  test('removeAll takes the matches out with what they hold', () => {
    const document = parseHtml(page);
    removeAll('sup, table', document);
    expect(firstText('div.poem', document)).not.toContain('1942');
    expect(firstText('div.poem', document)).not.toContain('1');
  });

  test('copyOf changes a copy and leaves the page as it was', () => {
    const document = parseHtml(page);
    const poem = firstIn('div.poem', document);
    if (poem === undefined) throw new Error('no poem');
    const copy = copyOf(poem);
    removeAll('table', copy);
    expect(textContent(copy)).not.toContain('Ana Blandiana');
    expect(textContent(poem)).toContain('Ana Blandiana');
  });
});
