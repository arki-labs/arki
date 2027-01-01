/**
 * ERR_E004: a plain throw in shipped source. Agents fix errors by code, and a
 * plain `Error` has none. Refused forms, read with the TypeScript parser (so
 * comments and strings never match):
 *  - `throw new Error(...)`, `throw Error(...)`, and the same for the other
 *    built-in error classes (`TypeError`, `RangeError`, `SyntaxError`, ...);
 *  - `throw '<text>'` and template literals.
 * A coded subclass (`throw new QueueConfigError(...)`), a rethrow
 * (`throw error`) and an `AggregateError` of caught errors pass.
 *
 * Shipped: a code file under `src/` that the package.json `files` list packs,
 * minus tests, type tests, specs, fixtures and test folders (even when `files`
 * forgets to drop them).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import type { Manifest } from './manifest';
import { isShipped } from './docs';
import { ERR_RULES } from './error-index';

/**
 * The built-in error classes. A throw of one of them carries no code.
 * `AggregateError` is not here: it carries caught errors, each with its own
 * code, so throwing it is a rethrow of several values.
 */
const BUILT_IN_ERRORS = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError']);

const CODE_FILE = /\.[cm]?[jt]sx?$/;
const NOT_SHIPPED_FILE = /\.(?:test|spec|test-d|fixture)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/;
const NOT_SHIPPED_DIR = new Set(['__tests__', 'tests', 'test', 'fixtures', '__fixtures__', 'node_modules']);

/** True when `expression` is a built-in error class by name (`Error`, not `QueueError`). */
function isBuiltInError(expression: ts.Expression): boolean {
  return ts.isIdentifier(expression) && BUILT_IN_ERRORS.has(expression.text);
}

/** True when a throw of `expression` carries no code. */
export function isPlainThrow(expression: ts.Expression): boolean {
  let current = expression;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  if (ts.isNewExpression(current) || ts.isCallExpression(current)) return isBuiltInError(current.expression);
  return ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current) || ts.isTemplateExpression(current);
}

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith('x')) return file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.JSX;
  return /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** The 1-based lines of every plain throw in one source text. */
export function plainThrowLines(sourceText: string, file: string): number[] {
  const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, scriptKind(file));
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isThrowStatement(node) && isPlainThrow(node.expression)) {
      lines.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

/** Package-relative `src/**` code files npm packs, tests and fixtures left out. `/`-separated. */
export function shippedSourceFiles(dir: string, manifest: Pick<Manifest, 'files'>): string[] {
  const root = path.join(dir, 'src');
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && CODE_FILE.test(entry.name) && !NOT_SHIPPED_FILE.test(entry.name))
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter(file => !file.split('/').some(part => NOT_SHIPPED_DIR.has(part)) && isShipped(manifest.files, file))
    .toSorted();
}

/**
 * ERR_E004 findings, one per file: `<file>: <count> (line a, line b)`. The
 * baseline matches on the file and the count (see `findingKey`), so a moved
 * line keeps its entry while a new throw in the same file fails the run.
 */
export function checkPlainThrows(dir: string, manifest: Pick<Manifest, 'files'>): string[] {
  return shippedSourceFiles(dir, manifest).flatMap(file => {
    const lines = plainThrowLines(readFileSync(path.join(dir, file), 'utf8'), file);
    if (lines.length === 0) return [];
    const where = lines.map(line => `line ${String(line)}`).join(', ');
    return [`ERR_E004 ${ERR_RULES.ERR_E004}: ${file}: ${String(lines.length)} (${where})`];
  });
}
