// Speed of @arki/html against cheerio, the HTML library most projects use to read pages.
// Run: `bun run bench` (explore) or `bun run bench --profile publish --write-readme`.
//
// Both parse with parse5 and select with css-select, so every ranked row must return the same
// text for every page below. The pages are broken the way real pages are: unclosed tags,
// tables without tbody, a fragment without html or body.

import * as cheerio from 'cheerio';

import { compare, defineSuite } from '@arki/bench';
import type { Document } from '@arki/html';
import { elementsIn, parseHtml, textContent } from '@arki/html';

type Read = { html: string; selector: string };

const row = (index: number): string => `<tr><td class="name">Poem ${index}<td class="year">${1900 + (index % 120)}`;
const listPage = `<!doctype html><title>Poems</title><table>${Array.from({ length: 300 }, (_, index) => row(index)).join('')}</table>`;
const article = `<!doctype html><html><head><title>A long article</title></head><body>
<nav><a href="/">Home</a><a href="/poems">Poems</a></nav>
<article><h1>Title</h1>${'<p>A paragraph with <b>bold</b>, <i>italic</i> and a <a href="/x">link</a>.\n'.repeat(200)}</article>
<footer><p>Footer</p></footer></body></html>`;
const fragment = '<div class="poem"><p>First line<br>second line<sup>1</sup><p>Unclosed<ul><li>One<li>Two</ul>';

const reads: readonly Read[] = [
  { html: listPage, selector: 'td.name' },
  { html: listPage, selector: 'tr:has(td.year) > td.year' },
  { html: article, selector: 'article p > a, nav a' },
  { html: fragment, selector: 'div.poem p, li' },
  { html: '', selector: 'p' },
];

const arkiTexts = (document: Document, selector: string): string =>
  elementsIn(selector, document)
    .map(element => textContent(element))
    .join('|');

const cheerioTexts = ($: cheerio.CheerioAPI, selector: string): string =>
  $(selector)
    .toArray()
    .map(element => $(element).text())
    .join('|');

// Parsed once, outside the timed call, for both libraries alike: the select table measures selection only.
// The table's inputs are page numbers, because a parsed page is too large and circular to send to a bench worker.
const parsed = reads.map(read => ({ selector: read.selector, arki: parseHtml(read.html), cheerio: cheerio.load(read.html) }));
const pageNumbers = reads.map((_, index) => index);
const parsedPage = (index: number): (typeof parsed)[number] => {
  const page = parsed[index];
  if (page === undefined) throw new Error(`no page ${index}`);
  return page;
};

export default defineSuite({
  id: '@arki/html',
  intro:
    'Speed of `@arki/html` against cheerio. Both parse with parse5 and select with css-select, so the tables measure what the wrapper costs. Each table only ranks rows that returned the same text on every page.',
  notes: [
    'Pages: a 300-row table, a 200-paragraph article and a broken fragment, plus an empty page. Text of every match is joined with `|` and compared before timing.',
    'cheerio wraps each match in a jQuery-style object to read its text; `@arki/html` reads the domhandler node directly.',
  ],
  groups: [
    compare<Read>({
      id: 'parse-and-read',
      title: 'Parse a page and read the text of every match',
      contract: { id: 'html-parse-read/v1', description: 'parse5 rules; the text of every match in page order, joined with |' },
      inputs: reads,
      baseline: 'arki',
      cases: {
        arki: { label: '@arki/html parseHtml + elementsIn', package: '@arki/html', run: (read: Read) => arkiTexts(parseHtml(read.html), read.selector) },
        cheerio: { label: 'cheerio load + $(selector)', package: 'cheerio', run: (read: Read) => cheerioTexts(cheerio.load(read.html), read.selector) },
      },
    }),
    compare<number>({
      id: 'select-and-read',
      title: 'Read the text of every match on a parsed page',
      contract: { id: 'html-select-read/v1', description: 'the text of every match in page order, joined with |' },
      inputs: pageNumbers,
      baseline: 'arki',
      cases: {
        arki: { label: '@arki/html elementsIn', package: '@arki/html', run: (index: number) => arkiTexts(parsedPage(index).arki, parsedPage(index).selector) },
        cheerio: { label: 'cheerio $(selector)', package: 'cheerio', run: (index: number) => cheerioTexts(parsedPage(index).cheerio, parsedPage(index).selector) },
      },
    }),
  ],
});
