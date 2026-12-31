// Cross-runtime smoke test. Runs the BUILT package (dist/) under each runtime in package.json
// through `bun run test:runtimes`: parse a broken page, select, read and change it.

import { closest, copyOf, elementsIn, firstIn, firstText, parseHtml, removeAll, textContent } from '../dist/index.js';

let checks = 0;
function check(condition, message) {
  if (!condition) throw new Error(`smoke check failed: ${message}`);
  checks += 1;
}

const document = parseHtml('<title>T</title><table><tr><td class="a">One<sup>1</sup><td>Two</table><p>open');
check(firstText('head > title', document) === 'T', 'a fragment gets its head');
check(firstIn('table > tbody > tr > td.a', document) !== undefined, 'a table gets its tbody');
check(elementsIn('td', document).length === 2, 'two cells');
const cell = firstIn('td.a', document);
check(cell !== undefined && closest(cell, 'table')?.name === 'table', 'closest finds the table');
const copy = copyOf(firstIn('table', document));
removeAll('sup', copy);
check(textContent(copy) === 'OneTwo' && firstText('td.a', document) === 'One1', 'a copy changes alone');

console.log(`${checks} smoke checks passed`);
