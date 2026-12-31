import { expectTypeOf, test } from 'vitest';

import type { AnyNode, Document, Element, Text } from './index.js';
import { closest, copyOf, elementsIn, firstIn, firstText, matchesSelector, parseHtml, removeAll } from './index.js';

// The helpers hand back domhandler's own node types, so a caller reads `attribs`, `children` and `parent`
// with no cast and no wrapper. A change that widens one of these to `AnyNode` or `unknown` fails here.
test('parseHtml returns a domhandler Document', () => {
  expectTypeOf(parseHtml).parameters.toEqualTypeOf<[html: string]>();
  expectTypeOf(parseHtml).returns.toEqualTypeOf<Document>();
});

test('searches take a node or a list of nodes and return elements', () => {
  expectTypeOf(elementsIn).parameters.toEqualTypeOf<[selector: string, root: AnyNode | AnyNode[]]>();
  expectTypeOf(elementsIn).returns.toEqualTypeOf<Element[]>();
  expectTypeOf(firstIn).returns.toEqualTypeOf<Element | undefined>();
  expectTypeOf(firstText).returns.toEqualTypeOf<string>();
  expectTypeOf(closest).returns.toEqualTypeOf<Element | undefined>();
  expectTypeOf(copyOf).returns.toEqualTypeOf<Element>();
  expectTypeOf(removeAll).returns.toEqualTypeOf<void>();
});

test('matchesSelector is a plain boolean, not a type guard', () => {
  // A guard would narrow the false branch to "not an element", which is wrong for an element that does not match.
  expectTypeOf(matchesSelector).returns.toEqualTypeOf<boolean>();
  const check = (node: AnyNode): void => {
    if (!matchesSelector(node, 'p')) expectTypeOf(node).toEqualTypeOf<AnyNode>();
  };
  expectTypeOf(check).toBeFunction();
});

test('the re-exported Text node is the domhandler class', () => {
  expectTypeOf<Text>().toHaveProperty('data').toEqualTypeOf<string>();
});
