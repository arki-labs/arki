/**
 * HTML read the way a browser reads it, and CSS selectors over it. parse5 parses (the HTML5 rules, the same parser
 * cheerio uses) into domhandler nodes, so css-select runs on them and domutils reads and changes them. No wrapper
 * object: every helper takes and returns plain domhandler nodes.
 */
import { is, selectAll, selectOne } from 'css-select';
import { Document, cloneNode, isTag } from 'domhandler';
import type { AnyNode, Element } from 'domhandler';
import { removeElement, textContent } from 'domutils';
import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';

export type { AnyNode, Document, Element } from 'domhandler';
export { isTag, isText, Text } from 'domhandler';
export { append, getChildren, getOuterHTML, prepend, removeElement, replaceElement, textContent } from 'domutils';

/** A page's document, parsed the way a browser does: a fragment gets its `html`, `head` and `body` too. */
export const parseHtml = (html: string): Document => parse(html, { treeAdapter: adapter });

/** The elements under `root` (not `root` itself) that match `selector`, in page order. */
export const elementsIn = (selector: string, root: AnyNode | AnyNode[]): Element[] => selectAll<AnyNode, Element>(selector, root);

/** The first element under `root` that matches `selector`, in page order, or undefined when none does. */
export const firstIn = (selector: string, root: AnyNode | AnyNode[]): Element | undefined => selectOne<AnyNode, Element>(selector, root) ?? undefined;

/** The text of the first element under `root` that matches `selector`, or an empty string when none does. */
export function firstText(selector: string, root: AnyNode | AnyNode[]): string {
  const element = firstIn(selector, root);
  return element === undefined ? '' : textContent(element);
}

/**
 * True when `node` is an element that matches `selector`. Not a type guard on purpose: false does not mean "not an
 * element", so narrowing on it would be wrong. Check `isTag` first when the element type is needed.
 */
export const matchesSelector = (node: AnyNode, selector: string): boolean => isTag(node) && is<AnyNode, Element>(node, selector);

/** The nearest of `node` and its ancestors that matches `selector`. */
export function closest(node: AnyNode, selector: string): Element | undefined {
  for (let at: AnyNode | null = node; at !== null; at = at.parent) if (isTag(at) && matchesSelector(at, selector)) return at;
  return undefined;
}

/** Removes every element under `root` that matches `selector`, with everything in it. */
export function removeAll(selector: string, root: AnyNode | AnyNode[]): void {
  for (const element of elementsIn(selector, root)) removeElement(element);
}

/** A copy of `node` and everything in it, alone in a document of its own, to change without touching the page. */
export function copyOf(node: Element): Element {
  const copy = cloneNode(node, true);
  copy.parent = new Document([copy]);
  return copy;
}
