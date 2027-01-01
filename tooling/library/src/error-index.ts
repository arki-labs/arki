#!/usr/bin/env bun
/**
 * `arki-error-index`: reads every error code a package defines and writes
 * `dist/errors.json`, the data behind `https://arki.dev/errors/<code>`.
 *
 * Three shapes carry a code:
 *  - thrown: a property of a `*_ERROR_CODES` / `*ErrorCode(s)` object whose value is a string
 *    literal (`duplicateRouterKey: 'dot.duplicate_router_key'`). The property's JSDoc is the entry.
 *  - thrown, with its message text: a property of such an object whose value is an object literal
 *    with string-literal `what` and `next` fields (`CONFLICT: { what: '...', next: '...' }`). The
 *    property name is the code, `what` the summary and `next` the fix, so the error class builds its
 *    message from the same text. The property's JSDoc holds only `@verify`.
 *  - failure: a `defineFailure('<pkg>.<code>', ...)` call. The JSDoc of its declaration is the entry.
 *
 * In the JSDoc, the summary is "what happened"; `@fix <text>` says what to do; `@verify <command>`
 * says how to check the fix worked.
 *
 *   arki-error-index [--out dist/errors.json]     (run in a package directory)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import ts from 'typescript';
import { z } from 'zod';

import type { ErrorEntry } from './error-index-schema';
import { errorIndexSchema } from './error-index-schema';
import { complain, say } from './report';

/** Base of the public page of one code. Dotted failure codes are used as they are. */
export const ERROR_DOCS_URL = 'https://arki.dev/errors';

export function errorDocsUrl(code: string): string {
  return `${ERROR_DOCS_URL}/${code}`;
}

const REGISTRY_NAME = /(?:ERROR_CODES|ErrorCodes?)$/;
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', '__fixtures__', 'fixtures', 'dist']);
const SKIPPED_FILE = /\.(?:test|test-d|spec|d)\.tsx?$/;

function collapse(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

/** The last JSDoc block on a node: its summary and the text of its `@fix` and `@verify` tags. */
function readDoc(node: ts.Node): Pick<ErrorEntry, 'what' | 'fix' | 'verify'> {
  const block = ts.getJSDocCommentsAndTags(node).findLast(comment => ts.isJSDoc(comment));
  const tagText = (name: string): string | null => {
    const tag = block?.tags?.find(candidate => candidate.tagName.text === name);
    const text = tag === undefined ? '' : collapse(ts.getTextOfJSDocComment(tag.comment) ?? '');
    return text === '' ? null : text;
  };
  return {
    what: collapse(ts.getTextOfJSDocComment(block?.comment) ?? ''),
    fix: tagText('fix'),
    verify: tagText('verify'),
  };
}

/** The text of a string-literal `name` field of `object`, or `''` when it has none. */
function fieldText(object: ts.ObjectLiteralExpression, name: string): string {
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const key = property.name;
    if (!(ts.isIdentifier(key) || ts.isStringLiteralLike(key)) || key.text !== name) continue;
    const value = unwrap(property.initializer);
    return ts.isStringLiteralLike(value) ? collapse(value.text) : '';
  }
  return '';
}

/** `{...} as const` and `satisfies` wrappers hide the object literal; peel them. */
function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isParenthesizedExpression(current)) {
    current = current.expression;
  }
  return current;
}

/** Static tooling: throws ERR_E003 when a recognized factory cannot be indexed. Every error entry one source file defines. `file` is the path shown in `source`. */
export function readErrorEntries(sourceText: string, file: string, packageName: string): ErrorEntry[] {
  const sourceFile = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const entries: ErrorEntry[] = [];
  // A one-file checker binds lexical symbols without loading imports or executing source.
  const program = ts.createProgram(
    [file],
    { noLib: true, noResolve: true },
    {
      getSourceFile: name => (name === file ? sourceFile : undefined),
      getDefaultLibFileName: () => '',
      writeFile: () => {
        throw new Error('error index never emits compiler output');
      },
      getCurrentDirectory: () => '',
      getDirectories: () => [],
      fileExists: name => name === file,
      readFile: name => (name === file ? sourceText : undefined),
      getCanonicalFileName: name => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
    },
  );
  const checker = program.getTypeChecker();
  const canonicalImport = (node: ts.Node): boolean => {
    let current = node;
    while (!ts.isImportDeclaration(current)) {
      if (ts.isSourceFile(current)) return false;
      current = current.parent;
    }
    // The factory package consumes its own canonical factory through local imports.
    return (
      ts.isStringLiteral(current.moduleSpecifier) &&
      (current.moduleSpecifier.text === '@arki/failure' ||
        (packageName === '@arki/failure' && current.moduleSpecifier.text.startsWith('.'))) &&
      !current.importClause?.isTypeOnly
    );
  };
  const resolveFactory = (
    expression: ts.Expression,
    seen = new Set<ts.Symbol>(),
  ): 'factory' | 'namespace' | 'mutable' | undefined => {
    const value = unwrap(expression);
    const member = ts.isElementAccessExpression(value) ? unwrap(value.argumentExpression) : undefined;
    if (
      (ts.isPropertyAccessExpression(value) && value.name.text === 'defineFailure') ||
      (ts.isElementAccessExpression(value) &&
        member !== undefined &&
        ts.isStringLiteralLike(member) &&
        member.text === 'defineFailure')
    ) {
      const namespace = resolveFactory(value.expression, seen);
      return namespace === 'namespace' ? 'factory' : namespace === 'mutable' ? 'mutable' : undefined;
    }
    if (!ts.isIdentifier(value)) return undefined;
    const symbol = checker.getSymbolAtLocation(value);
    // Bare calls occur in factory-owning source and compiler-only fixtures.
    if (symbol === undefined) return value.text === 'defineFailure' ? 'factory' : undefined;
    if (seen.has(symbol)) return undefined;
    seen.add(symbol);
    for (const declaration of symbol.declarations ?? []) {
      if (
        ts.isImportSpecifier(declaration) &&
        canonicalImport(declaration) &&
        !declaration.isTypeOnly &&
        (declaration.propertyName ?? declaration.name).text === 'defineFailure'
      )
        return 'factory';
      if (ts.isNamespaceImport(declaration) && canonicalImport(declaration)) return 'namespace';
      if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent)) {
        const property = declaration.propertyName ?? declaration.name;
        const key = ts.isComputedPropertyName(property) ? unwrap(property.expression) : property;
        const owner = declaration.parent.parent;
        if (
          !declaration.dotDotDotToken &&
          (ts.isStringLiteralLike(key) || (!ts.isComputedPropertyName(property) && ts.isIdentifier(key))) &&
          key.text === 'defineFailure' &&
          ts.isVariableDeclaration(owner) &&
          owner.initializer !== undefined
        ) {
          const namespace = resolveFactory(owner.initializer, seen);
          if (namespace === 'namespace' || namespace === 'mutable') {
            return namespace === 'namespace' &&
              ts.isVariableDeclarationList(owner.parent) &&
              (owner.parent.flags & ts.NodeFlags.Const) !== 0
              ? 'factory'
              : 'mutable';
          }
        }
      }
      if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
        const target = resolveFactory(declaration.initializer, seen);
        if (target !== undefined) {
          return ts.isVariableDeclarationList(declaration.parent) &&
            (declaration.parent.flags & ts.NodeFlags.Const) !== 0
            ? target
            : 'mutable';
        }
      }
    }
    return undefined;
  };
  const at = (node: ts.Node): string =>
    `${file}:${String(sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1)}`;

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const initializer = unwrap(node.initializer);
      if (REGISTRY_NAME.test(node.name.text) && ts.isObjectLiteralExpression(initializer)) {
        for (const property of initializer.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          const value = unwrap(property.initializer);
          if (ts.isStringLiteralLike(value)) {
            entries.push({
              code: value.text,
              package: packageName,
              kind: 'thrown',
              ...readDoc(property),
              source: at(property),
            });
          } else if (
            ts.isObjectLiteralExpression(value) &&
            (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name))
          ) {
            // The message text is the entry: a summary or `@fix` in the JSDoc would be the same text twice.
            const what = fieldText(value, 'what');
            const next = fieldText(value, 'next');
            entries.push({
              code: property.name.text,
              package: packageName,
              kind: 'thrown',
              what,
              fix: next === '' ? null : next,
              verify: readDoc(property).verify,
              source: at(property),
            });
          }
        }
      } else if (ts.isCallExpression(initializer)) {
        const factory = resolveFactory(initializer.expression);
        if (factory === 'factory' || factory === 'mutable') {
          const [argument] = initializer.arguments;
          const code = argument === undefined ? undefined : unwrap(argument);
          if (factory === 'mutable' || code === undefined || !ts.isStringLiteralLike(code)) {
            // Static tooling throws on incomplete coverage; it never imports or evaluates a module.
            throw new Error(
              `ERR_E003 cannot statically index failure definition at ${at(node)}: use a constant factory alias and literal code`,
            );
          }
          entries.push({ code: code.text, package: packageName, kind: 'failure', ...readDoc(node), source: at(node) });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return entries;
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (!SKIPPED_DIRS.has(item.name)) found.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(item.name) && !SKIPPED_FILE.test(item.name)) {
      found.push(full);
    }
  }
  return found;
}

const packageJsonSchema = z.object({ name: z.string() });

/** The index of one package directory: every entry under `src/`, sorted by code. */
export function buildErrorIndex(packageDir: string): ErrorEntry[] {
  const { name } = packageJsonSchema.parse(JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8')));
  const srcDir = path.join(packageDir, 'src');
  if (!existsSync(srcDir)) return [];
  const entries = sourceFiles(srcDir).flatMap(file =>
    readErrorEntries(readFileSync(file, 'utf8'), path.relative(packageDir, file), name),
  );
  return errorIndexSchema.parse(entries).toSorted((a, b) => a.code.localeCompare(b.code));
}

/** Entries that lack a nonempty summary, `@fix` or `@verify`. The rule ERR_E001 of `arki-library-check` reports these. */
export function missingErrorDocs(entries: readonly ErrorEntry[]): ErrorEntry[] {
  return entries.filter(
    entry =>
      collapse(entry.what) === '' ||
      entry.fix === null ||
      collapse(entry.fix) === '' ||
      entry.verify === null ||
      collapse(entry.verify) === '',
  );
}

export const ERR_RULES = {
  ERR_E001: 'error code lacks summary, @fix or @verify in its JSDoc',
  ERR_E002: 'error code has multiple definitions',
  ERR_E004: 'plain throw in shipped source',
} as const;

/** Codes with more than one original definition. Re-exports create no entries. */
export function duplicateErrorCodes(entries: readonly ErrorEntry[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.code)) duplicates.add(entry.code);
    seen.add(entry.code);
  }
  return [...duplicates].toSorted();
}

/**
 * ERR_E001/ERR_E002 findings for `arki-library-check`, one per code. No line number:
 * the baseline matches findings by text, so moving a code must not unbaseline it.
 */
export function checkErrorDocs(packageDir: string): string[] {
  const entries = buildErrorIndex(packageDir);
  const missing = missingErrorDocs(entries).map(entry => {
    const lacking = [
      collapse(entry.what) === '' ? 'summary' : null,
      entry.fix === null || collapse(entry.fix) === '' ? '@fix' : null,
      entry.verify === null || collapse(entry.verify) === '' ? '@verify' : null,
    ].filter(tag => tag !== null);
    return `ERR_E001 ${ERR_RULES.ERR_E001}: ${entry.code} (no ${lacking.join(', ')})`;
  });
  return [...missing, ...duplicateErrorCodes(entries).map(code => `ERR_E002 ${ERR_RULES.ERR_E002}: ${code}`)];
}

function main(): number {
  const { values } = parseArgs({ options: { out: { type: 'string', default: 'dist/errors.json' } } });
  const packageDir = process.cwd();
  const entries = buildErrorIndex(packageDir);
  const out = path.resolve(packageDir, values.out);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(entries, null, 2)}\n`);
  const missing = missingErrorDocs(entries).length;
  say(`arki-error-index: ${String(entries.length)} code(s), ${String(missing)} without summary/@fix/@verify -> ${out}`);
  if (entries.length === 0) complain('arki-error-index: no error codes found under src/');
  const duplicates = duplicateErrorCodes(entries);
  for (const code of duplicates) complain(`ERR_E002 ${ERR_RULES.ERR_E002}: ${code}`);
  return duplicates.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(main());
