/**
 * Languages (RFC §9): the whitelist of callable functions and named constants.
 * Nothing is callable unless the language passed to `parse` registers it. A
 * language holds names, arities, LaTeX command names and its reading rules,
 * never numeric code; each domain's `compile` supplies the implementations,
 * unless a domain entry bound them to the language (`@arki/expr/excel/float`).
 *
 * Tables live in private `Map`s behind frozen lookup functions, so a name like
 * `constructor`, `__proto__` or `toString` is just a name that is not there.
 */
import { InvalidArgumentError } from '@arki/math/errors';

import type { Node } from './ast.js';
import { isName } from './lexer.js';

export type FunctionSpec = {
  /** The registered spelling. With `case: 'insensitive'` the parser writes it into the tree: `sum(1)` is stored as `SUM(1)`. */
  readonly name: string;
  /** Inclusive bounds on the argument count. */
  readonly arity: readonly [min: number, max: number];
  /** LaTeX command for the function name (e.g. `\\sin`); `undefined` means `\\operatorname{name}`. */
  readonly latex: string | undefined;
  /** Steps one call counts against the `steps` budget (RFC §11). 1 unless the host declared more. */
  readonly cost: number;
  /** Steps a call counts on top of `cost`, read from its arguments; see {@link FunctionDefinition}. */
  readonly extraCost: FunctionDefinition['extraCost'];
  /** The arguments that take an array constant; see {@link FunctionDefinition}. */
  readonly arrayArguments: FunctionDefinition['arrayArguments'];
};

export type ConstantSpec = {
  /** The registered spelling, written into the tree like a function's. */
  readonly name: string;
  readonly latex: string | undefined;
};

export type FunctionDefinition = {
  /** An exact count, or inclusive `[min, max]`. */
  readonly arity: number | readonly [number, number];
  readonly latex?: string;
  /** Steps one call counts against the `steps` budget: a positive integer, default 1. */
  readonly cost?: number;
  /**
   * Steps a call counts on top of `cost`, read from its argument nodes at
   * compile: a non-negative integer. For a function whose work grows with an
   * argument, such as a Bessel order; an argument that is not a literal must
   * count its worst case, since the budget is checked before any call runs.
   */
  readonly extraCost?: (args: readonly Node[]) => number;
  /**
   * The arguments that take an array constant (`{1,2;3,4}`, in a language with
   * the `arrayConstants` rule): zero-based positions (`[0]` for Excel's
   * `LARGE(array, k)`), or `{ from }` for every argument from that position on
   * (`{ from: 0 }` for `SUMPRODUCT`). The implementation is then
   * `{ arrays: (...args) => value }` and receives each array as an
   * `ArrayArgument`. Each array value counts one step.
   */
  readonly arrayArguments?: readonly number[] | { readonly from: number };
};

export type ConstantDefinition = { readonly latex?: string };

/**
 * The values each language rule takes, the default first. The one list:
 * {@link LanguageRules} is derived from it, and `defineLanguage` checks
 * against it.
 */
const RULE_VALUES = {
  /**
   * `'insensitive'`: `sum`, `Sum` and `SUM` are one function, folded over
   * ASCII letters only, whatever the locale. The tree and `print` keep the
   * registered spelling. Variables stay case-sensitive: the host declares them.
   * Default `'sensitive'`.
   */
  case: ['sensitive', 'insensitive'],
  /** A `.` between two letters or digits continues a name: `NORM.DIST`, `T.INV.2T`. Default `false`. */
  dottedNames: [false, true],
  /** `'left'`: `2^3^2` is `(2^3)^2` = 64, as in a spreadsheet. Default `'right'`: `2^(3^2)` = 512. */
  power: ['right', 'left'],
  /** `'before-power'`: `-2^2` is `(-2)^2` = 4, as in a spreadsheet. Default `'after-power'`: `-(2^2)` = -4. */
  negation: ['after-power', 'before-power'],
  /**
   * A function name not followed by `(` reads as a name, so a declared
   * variable may share it: `PV(rate, 12, -100) * rate`. Default `false`: a
   * function name always needs `(`.
   */
  variablesShadowFunctions: [false, true],
  /**
   * Reads array constants: `{1,2,3}` (a row), `{1;2;3}` (a column),
   * `{1,2;3,4}` (two rows). Values are numbers, signed numbers and constants
   * (`TRUE`). Rows are always split by `;`; values in a row by `,`, or by `.`
   * when the syntax writes decimals with `,` (Excel's convention there).
   * Default `false`.
   */
  arrayConstants: [false, true],
} as const;

/** How a language reads names and operators. `scientific` uses every default. */
export type LanguageRules = {
  readonly [Rule in keyof typeof RULE_VALUES]: (typeof RULE_VALUES)[Rule][number];
};

const DEFAULT_RULES: LanguageRules = Object.freeze({
  case: 'sensitive',
  dottedNames: false,
  power: 'right',
  negation: 'after-power',
  variablesShadowFunctions: false,
  arrayConstants: false,
});

type FunctionTable = Readonly<Record<string, FunctionDefinition>>;
type ConstantTable = Readonly<Record<string, ConstantDefinition>>;

export type LanguageDefinition<
  Functions extends FunctionTable = FunctionTable,
  Constants extends ConstantTable = ConstantTable,
  Base extends Language = Language,
> = {
  /**
   * Start from this language: its names and its rules. Redefining one of its
   * names is a conflict. From a bound language (`@arki/expr/excel/float`), the
   * new language keeps the bound implementations; only its own names need code.
   */
  readonly extends?: Base;
  readonly functions?: Functions;
  readonly constants?: Constants;
  /** Rules that differ from the base language (or from the defaults). */
  readonly rules?: Partial<LanguageRules>;
};

/**
 * A language. The type parameters carry its function and constant names, so
 * a domain's `compile` can require an implementation for each host name.
 */
export type Language<FunctionName extends string = string, ConstantName extends string = string> = {
  /** The spec for `name`, folded first when the language is case-insensitive. */
  readonly functionSpec: (name: string) => FunctionSpec | undefined;
  readonly constantSpec: (name: string) => ConstantSpec | undefined;
  /** Registered function names, sorted. */
  readonly functionNames: () => FunctionName[];
  /** Registered constant names, sorted. */
  readonly constantNames: () => ConstantName[];
  readonly rules: LanguageRules;
  /** The domain whose implementations this language carries, such as `'float'`; absent for a names-only language. */
  readonly bound?: string;
};

/** Keys the type-only record of the names a bound table implements; nothing is stored under it. */
declare const carriedNames: unique symbol;

/**
 * A language that carries one domain's implementations, so that domain's
 * `compile` and `evaluate` need no `functions` option for the carried names.
 * A language built with `extends` from it carries the same ones; the names it
 * adds are not carried and need host code.
 */
export type BoundLanguage<
  FunctionName extends string = string,
  ConstantName extends string = string,
  Domain extends string = string,
  CarriedFunction extends string = FunctionName,
  CarriedConstant extends string = ConstantName,
> = Language<FunctionName, ConstantName> & {
  readonly bound: Domain;
  /** Type only, never set: the names the bound table implements. */
  readonly [carriedNames]?: { readonly functions: CarriedFunction; readonly constants: CarriedConstant };
};

/** The function names a bound language's table implements; `never` for a names-only language. */
export type CarriedFunctionOf<L> = L extends {
  readonly bound: string;
  readonly [carriedNames]?: { readonly functions: infer Name extends string };
}
  ? Name
  : never;
/** The constant names a bound language's table implements; `never` for a names-only language. */
export type CarriedConstantOf<L> = L extends {
  readonly bound: string;
  readonly [carriedNames]?: { readonly constants: infer Name extends string };
}
  ? Name
  : never;

/** What `defineLanguage` returns: bound when `Base` is, carrying exactly `Base`'s names. */
type DefinedLanguage<FunctionName extends string, ConstantName extends string, Base> = Base extends {
  readonly bound: infer Domain extends string;
}
  ? BoundLanguage<
      FunctionName | FunctionNameOf<Base>,
      ConstantName | ConstantNameOf<Base>,
      Domain,
      CarriedFunctionOf<Base>,
      CarriedConstantOf<Base>
    >
  : Language<FunctionName | FunctionNameOf<Base>, ConstantName | ConstantNameOf<Base>>;

/** The function names a language registers. */
export type FunctionNameOf<L> = L extends Language<infer Name, string> ? Name : never;
/** The constant names a language registers. */
export type ConstantNameOf<L> = L extends Language<string, infer Name> ? Name : never;

const languages = new WeakSet<object>();
/** A language built with `extends` from a bound one, to the bound language whose table it shares. */
const boundBases = new WeakMap<object, Language>();

/** True when `value` was built by `defineLanguage`. */
export function isLanguage(value: unknown): value is Language {
  return typeof value === 'object' && value !== null && languages.has(value);
}

/** Narrows a key from `Object.keys(table)` to the table's own key type; a real check, not a cast. */
function isOwnKey<T extends object>(table: T, key: string): key is Extract<keyof T, string> {
  return Object.hasOwn(table, key);
}

function isCount(count: unknown): count is number {
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
}

function arityOf(name: string, arity: unknown): readonly [number, number] {
  if (isCount(arity)) return Object.freeze([arity, arity] as const);
  if (Array.isArray(arity) && arity.length === 2) {
    const [min, max]: unknown[] = arity;
    if (isCount(min) && isCount(max) && min <= max) return Object.freeze([min, max] as const);
  }
  throw new InvalidArgumentError(
    `Function "${name}": arity must be a non-negative integer or [min, max] with min <= max`,
  );
}

function latexOf(name: string, definition: unknown): string | undefined {
  if (typeof definition !== 'object' || definition === null) {
    throw new InvalidArgumentError(`"${name}": the definition must be an object`);
  }
  const latex = 'latex' in definition ? definition.latex : undefined;
  if (latex !== undefined && typeof latex !== 'string') {
    throw new InvalidArgumentError(`"${name}": latex must be a string`);
  }
  return latex;
}

/** A frozen copy of `arrayArguments`: positions below the arity's maximum, or `{ from }` below it. */
function arrayArgumentsOf(name: string, value: unknown, max: number): FunctionDefinition['arrayArguments'] {
  if (value === undefined) return undefined;
  const fits = (index: unknown): index is number => isCount(index) && index < max;
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    const positions: number[] = [];
    for (const index of items) if (fits(index)) positions.push(index);
    if (positions.length > 0 && positions.length === items.length) return Object.freeze(positions);
  } else if (typeof value === 'object' && value !== null) {
    const from: unknown = Reflect.get(value, 'from');
    if (fits(from)) return Object.freeze({ from });
  }
  throw new InvalidArgumentError(
    `Function "${name}": arrayArguments must be argument positions below ${max}, or { from } below it`,
  );
}

function functionSpecOf(name: string, entry: unknown, extraCost: FunctionDefinition['extraCost']): FunctionSpec {
  const latex = latexOf(name, entry);
  const has = (key: string): unknown =>
    typeof entry === 'object' && entry !== null && key in entry ? Reflect.get(entry, key) : undefined;
  const arity = arityOf(name, has('arity'));
  const cost = has('cost') ?? 1;
  if (typeof cost !== 'number' || !Number.isSafeInteger(cost) || cost < 1) {
    throw new InvalidArgumentError(`Function "${name}": cost must be a positive integer`);
  }
  const arrayArguments = arrayArgumentsOf(name, has('arrayArguments'), arity[1]);
  return Object.freeze({ name, arity, latex, cost, extraCost, arrayArguments });
}

/**
 * Steps one call counts beyond its own node: `cost − 1` plus what `extraCost`
 * reads from `args`; 0 for a host function the language does not declare. A
 * bad `extraCost` result is a bug in the definition, so it throws.
 */
export function extraSteps(spec: FunctionSpec | undefined, args: readonly Node[]): number {
  if (spec === undefined) return 0;
  const extra = spec.extraCost?.(args) ?? 0;
  if (!Number.isSafeInteger(extra) || extra < 0) {
    throw new InvalidArgumentError(`Function "${spec.name}": extraCost must be a non-negative integer`);
  }
  return spec.cost - 1 + extra;
}

/** Upper-cases ASCII `a`–`z` only, so the fold never depends on the locale and Greek names stay as typed. */
export function foldAscii(name: string): string {
  let folded = '';
  for (const char of name) folded += char >= 'a' && char <= 'z' ? char.toUpperCase() : char;
  return folded;
}

/** The rules of a new language: the base's (or the defaults), then the definition's own. Misuse from untyped code throws. */
function rulesOf(own: Partial<LanguageRules> | undefined, base: LanguageRules): LanguageRules {
  const rules: LanguageRules = { ...base, ...own };
  for (const rule of Object.keys(RULE_VALUES)) {
    if (!isOwnKey(RULE_VALUES, rule)) continue;
    const allowed: readonly unknown[] = RULE_VALUES[rule];
    if (!allowed.includes(rules[rule])) {
      throw new InvalidArgumentError(`Unknown value for the language rule ${rule}`);
    }
  }
  return Object.freeze(rules);
}

/**
 * Builds a language. Names must match the expression `name` grammar (a
 * letter, then letters, digits or `_`; with `dottedNames`, also `.` between
 * them). A name defined twice — as a function and a constant, again on top
 * of `extends`, or twice up to case in a case-insensitive language — throws
 * `InvalidArgumentError`.
 */
export function defineLanguage<
  const Functions extends FunctionTable = Readonly<Record<never, FunctionDefinition>>,
  const Constants extends ConstantTable = Readonly<Record<never, ConstantDefinition>>,
  Base extends Language = Language<never, never>,
>(
  definition: LanguageDefinition<Functions, Constants, Base>,
): DefinedLanguage<Extract<keyof Functions, string>, Extract<keyof Constants, string>, Base>;
// The implementation signature: the overload above states the precise names, which only the types track.
export function defineLanguage(definition: LanguageDefinition): Language {
  const base = definition.extends;
  if (base !== undefined && !isLanguage(base)) {
    throw new InvalidArgumentError('extends must be a language built by defineLanguage');
  }
  const rules = rulesOf(definition.rules, base?.rules ?? DEFAULT_RULES);
  const insensitive = rules.case === 'insensitive';
  const key = (name: string): string => (insensitive ? foldAscii(name) : name);
  // Keyed by the folded name when case-insensitive; each spec keeps the registered spelling.
  const functions = new Map<string, FunctionSpec>();
  const constants = new Map<string, ConstantSpec>();
  const functionNames: string[] = [];
  const constantNames: string[] = [];

  const claim = (name: string): string => {
    if (!isName(name, rules.dottedNames)) {
      throw new InvalidArgumentError(`"${name}" is not a valid name: use a letter, then letters, digits or _`);
    }
    const folded = key(name);
    if (functions.has(folded) || constants.has(folded)) {
      throw new InvalidArgumentError(`Name conflict: "${name}" is already defined in this language`);
    }
    return folded;
  };

  if (base !== undefined) {
    for (const name of base.functionNames()) {
      const spec = base.functionSpec(name);
      if (spec !== undefined) functions.set(claim(name), spec);
      functionNames.push(name);
    }
    for (const name of base.constantNames()) {
      const spec = base.constantSpec(name);
      if (spec !== undefined) constants.set(claim(name), spec);
      constantNames.push(name);
    }
  }

  const functionTable = definition.functions;
  if (functionTable !== undefined) {
    for (const name of Object.keys(functionTable)) {
      if (!isOwnKey(functionTable, name)) continue;
      functions.set(claim(name), functionSpecOf(name, functionTable[name], functionTable[name]?.extraCost));
      functionNames.push(name);
    }
  }
  const constantTable = definition.constants;
  if (constantTable !== undefined) {
    for (const name of Object.keys(constantTable)) {
      if (!isOwnKey(constantTable, name)) continue;
      constants.set(claim(name), Object.freeze({ name, latex: latexOf(name, constantTable[name]) }));
      constantNames.push(name);
    }
  }
  functionNames.sort();
  constantNames.sort();

  const language = Object.freeze({
    // Two lookups, picked once: a case-sensitive language pays nothing for the fold.
    functionSpec: insensitive
      ? (name: string) => functions.get(foldAscii(name))
      : (name: string) => functions.get(name),
    constantSpec: insensitive
      ? (name: string) => constants.get(foldAscii(name))
      : (name: string) => constants.get(name),
    functionNames: () => [...functionNames],
    constantNames: () => [...constantNames],
    rules,
    // Extending a bound language keeps its domain: the new language shares the bound table.
    ...(base?.bound === undefined ? {} : { bound: base.bound }),
  });
  languages.add(language);
  if (base?.bound !== undefined) boundBases.set(language, boundBases.get(base) ?? base);
  return language;
}

/** True when the language registers exactly this spelling, so a domain built-in of that name may serve it. */
export function registersExactly(spec: { readonly name: string } | undefined, name: string): boolean {
  return spec !== undefined && spec.name === name;
}

/**
 * A copy of `language` that says it carries `domain`'s implementations. Each
 * domain entry keeps its table in its own private map keyed by this copy
 * (`bindFloat`, `bindDecimal` and `bindRational` in `bindings.ts`).
 */
export function boundCopy<F extends string, C extends string, const D extends string>(
  language: Language<F, C>,
  domain: D,
): BoundLanguage<F, C, D> {
  if (!isLanguage(language) || language.bound !== undefined) {
    throw new InvalidArgumentError('Only a names-only language from defineLanguage can be bound');
  }
  const bound = Object.freeze({ ...language, bound: domain });
  languages.add(bound);
  return bound;
}

/**
 * The implementation table a domain bound to `language` (or to the bound
 * language it extends), or `undefined` for a names-only language. A language
 * bound to another domain is misuse and throws.
 */
export function boundTable<T>(tables: WeakMap<object, T>, language: Language, domain: string): T | undefined {
  if (language.bound === undefined) return undefined;
  const table = tables.get(boundBases.get(language) ?? language);
  if (table === undefined) {
    throw new InvalidArgumentError(
      `The language is bound to ${language.bound}, not ${domain}: import it from the ${domain} entry`,
    );
  }
  return table;
}

const unary = (latex?: string): FunctionDefinition => (latex === undefined ? { arity: 1 } : { arity: 1, latex });

/**
 * The built-in language: trigonometric, inverse, hyperbolic and inverse
 * hyperbolic functions (with the `sec csc cot` families), `exp ln log log10
 * log2 sqrt cbrt nthRoot pow abs sign ceil floor round fix factorial gamma mod`,
 * and the constants `pi`, `e` and `i`. `log(x)` is the natural log;
 * `log(x, b)` takes a base.
 */
export const scientific = defineLanguage({
  functions: {
    sin: unary('\\sin'),
    cos: unary('\\cos'),
    tan: unary('\\tan'),
    sec: unary('\\sec'),
    csc: unary('\\csc'),
    cot: unary('\\cot'),
    asin: unary('\\arcsin'),
    acos: unary('\\arccos'),
    atan: unary('\\arctan'),
    asec: unary(),
    acsc: unary(),
    acot: unary(),
    sinh: unary('\\sinh'),
    cosh: unary('\\cosh'),
    tanh: unary('\\tanh'),
    sech: unary(),
    csch: unary(),
    coth: unary('\\coth'),
    asinh: unary(),
    acosh: unary(),
    atanh: unary(),
    asech: unary(),
    acsch: unary(),
    acoth: unary(),
    exp: unary('\\exp'),
    ln: unary('\\ln'),
    log: { arity: [1, 2], latex: '\\log' },
    log10: unary('\\log_{10}'),
    log2: unary('\\log_{2}'),
    sqrt: unary('\\sqrt'),
    cbrt: unary(),
    nthRoot: { arity: [1, 2] },
    pow: { arity: 2 },
    abs: unary(),
    sign: unary('\\operatorname{sgn}'),
    ceil: unary(),
    floor: unary(),
    round: unary(),
    fix: unary(),
    factorial: unary(),
    gamma: unary('\\Gamma'),
    mod: { arity: 2 },
  },
  constants: {
    pi: { latex: '\\pi' },
    e: { latex: 'e' },
    i: { latex: 'i' },
  },
});

/** The functions of `scientific`; every domain implements them (or rejects them as `not-in-domain`). */
export type ScientificFunction = FunctionNameOf<typeof scientific>;
/** The constants of `scientific`. */
export type ScientificConstant = ConstantNameOf<typeof scientific>;
