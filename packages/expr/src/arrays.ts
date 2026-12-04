/**
 * Array constants (Excel's `{1,2;3,4}`) as function inputs. All of their code
 * lives here: the tokenizer and parser for braces, the `arrayArguments`
 * checks, how each domain passes an array to a function, and how `print`,
 * `toLatex` and `fromJSON` handle an array node. The core modules only call
 * `arrays()` (in `language.ts`) where an array can appear, and the excel
 * language installs this support with {@link withArrayConstants}, so an app
 * on `scientific` never loads it.
 *
 * An array is never a value of its own: only an argument the function's
 * definition lists in `arrayArguments` takes one, and it reaches the
 * implementation as an {@link ArrayArgument} of the domain's numbers, built
 * once at compile. An array anywhere else (under `+`, as a scalar argument, as
 * the whole result) is the `misplaced-array` error.
 */
import { InvalidArgumentError } from '@arki/math/errors';
import { is, recordSchema } from '@arki/schema';

import type { ArrayElement, ArrayNode, Node } from './ast.js';
import type { Builtin, ExactTree, HostFunction, Ir as ExactIr } from './exact.js';
import type { Ir as FloatIr } from './float-ir.js';
import type { GapCheck } from './bindings.js';
import type { FloatImplementation } from './float.js';
import type { Reader } from './json.js';
import type { FunctionSpec, Language } from './language.js';
import type { Token, TokenKind } from './lexer.js';
import type { ResolvedLimits } from './limits.js';
import type { Syntax } from './syntax.js';
import { ExprLimitError, ParseError } from './errors.js';
import { invalid } from './json.js';
import { installArrays } from './language.js';
import { tokenize } from './lexer.js';
import { describe, Parser } from './parser.js';

/** An array constant as a function receives it: `rows × columns` values of the domain, row by row. */
export type ArrayArgument<T> = {
  readonly rows: number;
  readonly columns: number;
  /** Row-major: `{1,2;3,4}` is `[1, 2, 3, 4]`. `TRUE` and `FALSE` read as the language's values for them (1 and 0). */
  readonly values: readonly T[];
  /**
   * `logical[i]` is `true` when `values[i]` was written `TRUE` or `FALSE`, so a
   * function can follow Excel and skip logicals inside arrays
   * (`SUMPRODUCT({TRUE},{5})` is 0), reject them, or count them as 1 and 0.
   * Read it as `array.logical?.[i] === true`: every array constant has it, and
   * an array a function builds itself (a scalar as 1×1) may leave it out.
   */
  readonly logical?: readonly boolean[];
};

/**
 * The implementation of a function whose definition declares
 * `arrayArguments`: each argument in those positions arrives as an
 * {@link ArrayArgument} when the formula wrote an array constant there, or as
 * a plain value when it wrote a scalar (Excel reads `SUMPRODUCT(5)` as a 1×1
 * array). Any other function stays a plain function of numbers.
 */
export type ArrayFunction<T> = { readonly arrays: (...args: (T | ArrayArgument<T>)[]) => T };

// ---------------------------------------------------------------------------
// Reading: tokens and the parser
// ---------------------------------------------------------------------------

/**
 * The tokens of `source` with array constants: `{` and `}`, and inside them
 * `;` (a row) and the column mark (`,`, or `.` when the decimal mark is `,`,
 * as Excel writes it there). Those characters become spaces for the core
 * lexer, so the spans of every other token stay as typed, and inside braces
 * a `.` never continues a dotted name (`{TRUE.FALSE}` is two values).
 */
function arrayTokens(source: string, syntax: Syntax, maxTokens: number, dottedNames: boolean): Token[] {
  const column = syntax.decimal === '.' ? ',' : '.';
  const marks: Token[] = [];
  let blanked = '';
  let braces = 0;
  for (let index = 0; index < source.length; index++) {
    const char = source.charAt(index);
    let kind: TokenKind | undefined;
    if (char === '{') {
      kind = '{';
      braces++;
    } else if (char === '}') {
      kind = '}';
      braces = Math.max(0, braces - 1);
    } else if (braces > 0 && char === ';') {
      kind = 'row';
    } else if (braces > 0 && char === column) {
      kind = 'column';
    }
    if (kind === undefined) {
      blanked += char;
    } else {
      blanked += ' ';
      marks.push({ kind, start: index, end: index + 1, text: char });
    }
  }
  const core = tokenize(blanked, syntax, maxTokens, dottedNames);
  if (marks.length === 0) return core;
  const tokens: Token[] = [];
  let next = 0;
  for (const token of core) {
    for (let mark = marks[next]; mark !== undefined && mark.start < token.start; mark = marks[++next]) tokens.push(mark);
    tokens.push(token);
  }
  // The core lexer counted its own tokens; the marks count too (the `end` token never does).
  if (tokens.length - 1 > maxTokens) throw new ExprLimitError('tokens', maxTokens, tokens.length - 1);
  return tokens;
}

/** The parser of a language with `arrayConstants`: `{1,2;3,4}` is one more primary. */
class ArrayParser extends Parser {
  protected override parsePrimary(): Node {
    return this.current.kind === '{' ? this.parseArray() : super.parsePrimary();
  }

  /** Rows split by `row` tokens, values by `column` tokens, every row the same length. */
  private parseArray(): Node {
    const open = this.advance();
    this.enter();
    const rows: ArrayElement[][] = [];
    let row: ArrayElement[] = [];
    let deepest = 0;
    let close: Token | undefined;
    while (close === undefined) {
      row.push(this.parseElement());
      deepest = Math.max(deepest, this.depth);
      const token = this.current;
      if (token.kind === 'column') {
        this.advance();
        continue;
      }
      if (token.kind !== 'row' && token.kind !== '}') {
        if (token.kind === 'end') throw this.error('unexpected-end', open, 'This "{" is never closed', ['}']);
        throw this.error('unexpected-token', token, `Expected "}" but found "${describe(token, this.source)}"`, [
          'column',
          'row',
          '}',
        ]);
      }
      const first = rows[0];
      if (first !== undefined && row.length !== first.length) {
        throw this.error(
          'unexpected-token',
          token,
          `Every row of an array constant needs the same number of values: the first row has ${first.length}, this one ${row.length}`,
          [],
        );
      }
      rows.push(row);
      this.advance();
      if (token.kind === '}') close = token;
      row = [];
    }
    this.leave();
    return this.finish({ kind: 'array', rows, span: { start: open.start, end: close.end } }, deepest + 1);
  }

  /** A value of an array constant: a number, a signed number, or a constant of the language. */
  private parseElement(): ArrayElement {
    const token = this.current;
    const next = this.tokens[this.index + 1];
    if (token.kind === 'number') {
      this.advance();
      return this.finish({ kind: 'number', raw: token.text, span: { start: token.start, end: token.end } }, 1);
    }
    if ((token.kind === '-' || token.kind === '+') && next?.kind === 'number') {
      this.advance();
      this.advance();
      const arg = this.finish({ kind: 'number', raw: next.text, span: { start: next.start, end: next.end } }, 1);
      return this.finish({ kind: 'unary', op: token.kind, arg, span: { start: token.start, end: next.end } }, 2);
    }
    const constant = token.kind === 'name' ? this.language.constantSpec(token.text) : undefined;
    if (constant !== undefined) {
      this.advance();
      return this.finish({ kind: 'name', name: constant.name, span: { start: token.start, end: token.end } }, 1);
    }
    const message =
      token.kind === '{'
        ? 'An array constant cannot hold another array'
        : token.kind === 'column' || token.kind === 'row' || token.kind === '}'
          ? 'Missing value in the array constant: write a number, such as 0'
          : `An array constant holds numbers and constants such as TRUE, not "${describe(token, this.source)}"`;
    throw this.error(token.kind === 'end' ? 'unexpected-end' : 'unexpected-token', token, message, [
      'number',
      'constant',
    ]);
  }
}

// ---------------------------------------------------------------------------
// Definitions and calls
// ---------------------------------------------------------------------------

/** True when argument `index` of `spec` takes an array. */
export function takesArray(spec: FunctionSpec | undefined, index: number): boolean {
  const declared = spec?.arrayArguments;
  if (declared === undefined) return false;
  return 'from' in declared ? index >= declared.from : declared.includes(index);
}

function isPosition(index: unknown, max: number): boolean {
  return typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 && index < max;
}

/**
 * Checks a function's `arrayArguments`: argument positions below its maximum
 * arity, or `{ from }` below it. A bad one is a bug in the definition, so it
 * throws. `defineLanguage` leaves the check here, where only the languages
 * with arrays load it.
 */
function checkArguments(spec: FunctionSpec): void {
  const declared: unknown = spec.arrayArguments;
  if (declared === undefined) return;
  const max = spec.arity[1];
  const items: readonly unknown[] = Array.isArray(declared) ? declared : [];
  const valid = Array.isArray(declared)
    ? items.length > 0 && items.every(index => isPosition(index, max))
    : typeof declared === 'object' && declared !== null && isPosition(Reflect.get(declared, 'from'), max);
  if (!valid) {
    throw new InvalidArgumentError(
      `Function "${spec.name}": arrayArguments must be argument positions below ${max}, or { from } below it`,
    );
  }
}

/** A function's implementation must match its definition: `{ arrays }` exactly when it declares `arrayArguments`. */
function mismatch(name: string, declared: boolean): InvalidArgumentError {
  return new InvalidArgumentError(
    declared
      ? `Function "${name}" declares arrayArguments: its implementation must be { arrays: (...args) => value }`
      : `Function "${name}" has an { arrays } implementation but its definition declares no arrayArguments`,
  );
}

/** The `arrays` function of an implementation, checked against the definition. */
function runOf<R>(name: string, spec: FunctionSpec | undefined, run: R | undefined): R {
  const declared = spec?.arrayArguments !== undefined;
  if (spec !== undefined) checkArguments(spec);
  if (!declared || typeof run !== 'function') throw mismatch(name, declared);
  return run;
}

/** The `arrays` function of a host implementation (a plain function has none). */
function hostRun<T>(implementation: HostFunction<T> | ArrayFunction<T>): ArrayFunction<T>['arrays'] | undefined {
  if (typeof implementation === 'function') return undefined;
  // An untyped caller may pass any object (the domains' table checks let objects through): look before reading.
  const run: unknown = is(implementation, recordSchema) ? implementation.arrays : undefined;
  return typeof run === 'function' ? implementation.arrays : undefined;
}

/**
 * The array a function receives for `node`, each value read by the domain's
 * own `value` (a literal, a signed literal or a constant such as `TRUE`). A
 * hand-built ragged or empty array is a bug and throws.
 */
function arrayArgument<T>(node: ArrayNode, value: (element: ArrayElement) => T | undefined): ArrayArgument<T> {
  const columns = node.rows[0]?.length ?? 0;
  const values: T[] = [];
  const logical: boolean[] = [];
  for (const row of node.rows) {
    if (columns === 0 || row.length !== columns) {
      throw new InvalidArgumentError('An array constant needs at least one value and rows of one length');
    }
    for (const element of row) {
      const read = value(element);
      if (read === undefined) throw new InvalidArgumentError('An array value must be a number literal or a constant');
      values.push(read);
      logical.push(element.kind === 'name' && /^(?:true|false)$/i.test(element.name));
    }
  }
  return Object.freeze({
    rows: node.rows.length,
    columns,
    values: Object.freeze(values),
    logical: Object.freeze(logical),
  });
}

/**
 * A call's arguments, split: each array constant in a position that takes one
 * is read now (one step for the array; its values count as nodes), every
 * other argument stays a node for the domain to build. `merge` puts the
 * scalars' values back between the arrays.
 */
function split<T>(
  spec: FunctionSpec | undefined,
  args: readonly Node[],
  value: (element: ArrayElement) => T | undefined,
  step: () => void,
): { readonly scalars: readonly Node[]; readonly merge: (values: readonly T[]) => (T | ArrayArgument<T>)[] } {
  const slots: (ArrayArgument<T> | undefined)[] = [];
  const scalars: Node[] = [];
  for (const [index, arg] of args.entries()) {
    if (arg.kind === 'array' && takesArray(spec, index)) {
      step();
      slots.push(arrayArgument(arg, value));
    } else {
      slots.push(undefined);
      scalars.push(arg);
    }
  }
  const merge = (values: readonly T[]): (T | ArrayArgument<T>)[] => {
    let next = 0;
    return slots.map(slot => {
      if (slot !== undefined) return slot;
      const scalar = values[next++];
      if (scalar === undefined) throw new InvalidArgumentError('A scalar argument has no value');
      return scalar;
    });
  };
  return { scalars, merge };
}

/** The float builder, as the support uses it. */
type FloatTree = { build(node: Node, depth: number): FloatIr; cost: number };

/** Each value of the array counts a step, as its node would anywhere else. */
const arraySupport = {
  /** Parses `text` in a language with `arrayConstants` (`parse` calls it for such a language). */
  parser(
    text: string,
    syntax: Syntax,
    limits: ResolvedLimits,
    language: Language,
    variables: ReadonlySet<string> | undefined,
  ): Parser {
    const tokens = arrayTokens(text, syntax, limits.tokens, language.rules.dottedNames);
    return new ArrayParser(text, tokens, language, variables, limits);
  },

  /** The `misplaced-array` error for an array constant where no array is taken. */
  misplaced(node: Node): ParseError {
    return new ParseError(
      'An array constant is only a function argument that takes an array, such as SUMPRODUCT({1,2},{3,4})',
      { code: 'misplaced-array', span: node.span, found: 'array constant' },
    );
  },

  /** A float call of a function that takes arrays, or of an `{ arrays }` implementation. */
  float(
    tree: FloatTree,
    name: string,
    fn: FloatImplementation,
    spec: FunctionSpec | undefined,
    args: readonly Node[],
    depth: number,
    isGap: GapCheck | undefined,
  ): FloatIr {
    const run = runOf(name, spec, hostRun(fn));
    const call = split(
      spec,
      args,
      element => {
        const ir = tree.build(element, depth + 1);
        return ir.k === 'num' ? ir.value : undefined;
      },
      () => {
        tree.cost++;
      },
    );
    const scalars = call.scalars.map(arg => tree.build(arg, depth));
    return { k: 'host', name, fn: (...values) => run(...call.merge(values)), args: scalars, isGap };
  },

  /**
   * An exact-domain call: a library function (`bound`, its `arrays` sees the
   * rounding context and is folded like `variadic`) or a host function (`host`).
   */
  exact<T, S>(
    tree: ExactTree<T, S>,
    name: string,
    spec: FunctionSpec | undefined,
    args: readonly Node[],
    depth: number,
    bound: Builtin<T, S> | undefined,
    host?: HostFunction<T> | ArrayFunction<T>,
  ): ExactIr<T, S> {
    let exact = true;
    const call = split(
      spec,
      args,
      element => {
        const ir = tree.build(element, depth + 1);
        if (ir.k !== 'num') return;
        exact &&= ir.exact;
        return ir.value;
      },
      tree.step,
    );
    const scalars = call.scalars.map(arg => tree.build(arg, depth));
    if (bound !== undefined) {
      const run = runOf(name, spec, bound.arrays);
      return tree.fold({
        k: 'variadic',
        f: (values, env) => {
          if (!exact) env.exact = false;
          return run(call.merge(values), env);
        },
        args: scalars,
      });
    }
    const run = runOf(name, spec, host === undefined ? undefined : hostRun(host));
    // A host function is never folded: like any host call, it runs at each evaluation.
    return {
      k: 'variadic',
      f: (values, env) => {
        if (!exact) env.exact = false;
        const result = run(...call.merge(values));
        if (!tree.domain.is(result)) {
          throw new InvalidArgumentError(`${name}(…) returned a value that is not a ${tree.domain.name}`);
        }
        return result;
      },
      args: scalars,
    };
  },

  /** `{1,2;3,4}`, as Excel writes it: no spaces; `.` between values when the decimal mark is `,`. */
  print(node: ArrayNode, value: (element: ArrayElement) => string, decimalComma: boolean): string {
    const column = decimalComma ? '.' : ',';
    return `{${node.rows.map(row => row.map(element => value(element)).join(column)).join(';')}}`;
  },

  /** A `bmatrix`. */
  latex(node: ArrayNode, value: (element: ArrayElement) => string): string {
    const rows = node.rows.map(row => row.map(element => value(element)).join(' & '));
    return `\\begin{bmatrix}${rows.join(' \\\\ ')}\\end{bmatrix}`;
  },

  /** The rows of a stored array node: at least one, all the same non-zero length, of literal values. */
  readRows(reader: Reader, value: unknown, path: string, span: Node['span'], next: number): ArrayElement[][] {
    if (!Array.isArray(value)) throw invalid(path, ['an array of rows'], value, span);
    const rows: unknown[] = value;
    if (rows.length === 0) throw invalid(path, ['at least one row'], 'no rows', span);
    if (rows.length > reader.limits.nodes) throw new ExprLimitError('nodes', reader.limits.nodes, rows.length);
    let columns = -1;
    return rows.map((row, index) => {
      const rowPath = `${path}[${index}]`;
      if (!Array.isArray(row)) throw invalid(rowPath, ['an array of values'], row, span);
      const items: unknown[] = row;
      if (items.length === 0 || (columns !== -1 && items.length !== columns)) {
        throw invalid(rowPath, [columns === -1 ? 'at least one value' : `${columns} values`], items.length, span);
      }
      columns = items.length;
      return items.map((item, column) => {
        const itemPath = `${rowPath}[${column}]`;
        return storedElement(reader.language, reader.node(item, itemPath, next), itemPath);
      });
    });
  },
};

/** A stored value of an array constant: a number, a signed number or a constant of the language. */
function storedElement(language: Language, node: Node, path: string): ArrayElement {
  if (node.kind === 'number') return node;
  if (node.kind === 'unary' && node.arg.kind === 'number') {
    return { kind: node.kind, op: node.op, arg: node.arg, span: node.span };
  }
  if (node.kind === 'name' && language.constantSpec(node.name) !== undefined) return node;
  throw invalid(path, ['a number, a signed number or a constant'], node.kind, node.span);
}

/** What the core modules call through `arrays()`. */
export type ArraySupport = typeof arraySupport;

/**
 * Turns array constants on for `language`, which sets the `arrayConstants`
 * rule: installs this support for the core modules and checks the
 * `arrayArguments` of every function now, so a bad table fails at load. The
 * excel language is built through it.
 */
export function withArrayConstants<L extends Language>(language: L): L {
  if (!language.rules.arrayConstants) {
    throw new InvalidArgumentError('withArrayConstants needs a language with the arrayConstants rule');
  }
  installArrays(arraySupport);
  for (const name of language.functionNames()) {
    const spec = language.functionSpec(name);
    if (spec !== undefined) checkArguments(spec);
  }
  return language;
}
