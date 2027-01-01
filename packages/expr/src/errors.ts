/**
 * Parsers of outside values return, builders throw. `parse`, `parseEquation`,
 * `fromJSON`, `evaluate(text)`, `syntaxFor(locale)` and `parseSyntax(stored)`
 * return the failures below; the thrown `ParseError` or `ExprLimitError` is the
 * failure's `cause`, with the span for the caret. `compile`, `compileEquation`,
 * `defineLanguage`, `defineSyntax` and compiled functions take typed values the
 * caller built, so they throw: a `ParseError` for a name or arity the language
 * rejects, or one of math's own errors for the values, unchanged.
 */
import type { FailureOf } from '@arki/failure';
import { defineFailure } from '@arki/failure';
import { MathError, ResourceLimitError } from '@arki/math/errors';

/** A range of the source text, as UTF-16 offsets (`start` inclusive, `end` exclusive). */
export type Span = { readonly start: number; readonly end: number };

/** Why a text, AST or language was rejected. Apps translate messages by this code. */
export type ParseErrorCode =
  | 'unexpected-token'
  | 'unexpected-end'
  | 'unbalanced-paren'
  | 'unbalanced-bar'
  | 'bad-number'
  | 'not-a-function'
  | 'unknown-name'
  | 'arity'
  | 'name-conflict'
  | 'not-in-domain'
  | 'misplaced-array';

/** The input text (or a stored AST) is not an expression this language accepts. */
export class ParseError extends MathError {
  readonly code: ParseErrorCode;
  readonly remediation = 'Fix the text at `span`; `expected` lists what fits there.';
  readonly span: Span;
  /** Same as `span.start`: where to put the caret. */
  readonly position: number;
  /** What the parser would have accepted at `span`, e.g. `['(']` or `['number', 'name']`. */
  readonly expected: readonly string[];
  /** The text found at `span`, or `'end of input'`. */
  readonly found: string;

  constructor(
    message: string,
    details: {
      readonly code: ParseErrorCode;
      readonly span: Span;
      readonly expected?: readonly string[];
      readonly found: string;
    },
  ) {
    super(message);
    this.code = details.code;
    this.span = { start: details.span.start, end: details.span.end };
    this.position = details.span.start;
    this.expected = Object.freeze([...(details.expected ?? [])]);
    this.found = details.found;
  }
}

/** The budget a limit applies to (RFC §11). Parsing checks the first four. */
export type Budget = 'length' | 'tokens' | 'depth' | 'nodes' | 'steps' | 'digits';

/**
 * The text given to `parse`, `parseEquation` or `evaluate`, or the stored JSON given to `fromJSON`, is not an expression the language accepts. `cause` is the `ParseError`, with `span`, `expected` and `found` for the caret.
 *
 * @fix Show the user the span from `cause` and ask for the expression again; do not retry the same text.
 * @verify cd packages/expr && bun run vitest run src/complex.test.ts src/grammar.test.ts src/json.test.ts
 */
export const InvalidExpression = /* @__PURE__ */ defineFailure('expr.invalid_text', {
  status: 400,
  message: 'The text is not an expression this language accepts.',
  remediation: 'Fix the text at the span of the cause, then evaluate again.',
});

/**
 * The text given to `parse`, `parseEquation` or `evaluate`, or the JSON given to `fromJSON`, went over a length, token, depth, node, step or digit budget. `cause` is the `ExprLimitError`.
 *
 * @fix Reject the input as too large, or raise `options.limits` on purpose.
 * @verify cd packages/expr && bun run vitest run src/complex.test.ts src/hostile.test.ts
 */
export const ExpressionOverBudget = /* @__PURE__ */ defineFailure('expr.over_budget', {
  status: 400,
  message: 'The expression is over its budget.',
  remediation: 'Shorten the expression, or raise the budget in options.limits on purpose.',
});

/**
 * The expression has no value in its domain: `x/0`, `0^i`, `sqrt(-1)` in a real domain, an overflow, or an exact result that needs a rounding mode. `cause` is the `@arki/math` error.
 *
 * @fix Show the user that the expression has no value; read `cause.code` for which rule, or pass a rounding mode for an exact domain.
 * @verify cd packages/expr && bun run vitest run src/complex.test.ts src/rational.test.ts src/decimal.test.ts
 */
export const NoValue = /* @__PURE__ */ defineFailure('expr.no_value', {
  status: 400,
  message: 'The expression has no value in this domain.',
  remediation: 'Change the expression, or for Decimal and Rational pass a rounding mode.',
});

/**
 * `syntaxFor` got a locale tag the runtime's `Intl` rejects.
 *
 * @fix Pass a BCP 47 tag such as `'de-DE'`, or a syntax preset (`canonical`, `decimalComma`).
 * @verify cd packages/expr && bun run vitest run src/language.test.ts
 */
export const InvalidLocale = /* @__PURE__ */ defineFailure('expr.invalid_locale', {
  status: 400,
  message: 'The locale is not a valid BCP 47 tag.',
  remediation: 'Pass a BCP 47 locale tag such as de-DE, or a syntax preset.',
});

/**
 * `parseSyntax` got a stored value that is not a syntax: an unknown mark, or a decimal comma with the `,` separator.
 *
 * @fix Store `canonical` or `decimalComma`, or `{ decimal: '.', separator: ',' | ';' }` or `{ decimal: ',', separator: ';' }`, optionally with `times: 'x'` and `divide: ':'`.
 * @verify cd packages/expr && bun run vitest run src/language.test.ts
 */
export const InvalidSyntax = /* @__PURE__ */ defineFailure('expr.invalid_syntax', {
  status: 400,
  message: 'The stored value is not a syntax.',
  remediation:
    'Store a decimal mark of "." or "," and a separator of "," or ";", never "," for both; times may be "x" and divide ":".',
});

/** Stable codes of the errors `@arki/expr` defines and throws itself. `ParseError` carries its own `code` list. */
export const EXPR_ERROR_CODES = {
  /**
   * An Excel function's own rule has no value for its arguments, so it throws `ExcelError` with Excel's error value (`#DIV/0!`, `#NUM!`, `#N/A`, `#VALUE!`). `evaluate` returns it as the `cause` of `NoValue`.
   *
   * @fix Show the error value where Excel would (`excelError(failure)` from `@arki/expr/excel` reads it), and change the arguments to the function's documented range.
   * @verify cd packages/expr && bun run vitest run src/excel/excel.test.ts
   */
  excel: 'ARKI_EXPR_E001',
  /**
   * `parse` or `parseEquation` got a text that is not a string. The types already forbid it, so this is a bug in untyped code that called it. It is thrown as {@link ExprTypeError}, which is a `TypeError`.
   *
   * @fix Pass the text as a string; convert a number or an unknown value with `String(value)` only if it really is formula text.
   * @verify cd packages/expr && bun run vitest run src/grammar.test.ts
   */
  notText: 'ARKI_EXPR_E002',
} as const;

/** The code of an error `@arki/expr` defines and throws itself: a value of {@link EXPR_ERROR_CODES}. */
export type ExprErrorCode = (typeof EXPR_ERROR_CODES)[keyof typeof EXPR_ERROR_CODES];

/** A call with a value of the wrong type, such as a non-string text for `parse`. A bug, so it is thrown. It is a `TypeError`. */
export class ExprTypeError extends TypeError {
  readonly code: ExprErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: ExprErrorCode, message: string, remediation: string) {
    super(`${code}: ${message}`);
    this.name = 'ExprTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}

/** What `parse`, `parseEquation` and `fromJSON` return instead of a tree. The one list; {@link ParseFailure} is derived from it. */
export const PARSE_FAILURES = [InvalidExpression, ExpressionOverBudget] as const;

/** What `evaluate(text)` returns instead of a value: the parse failures, then {@link NoValue}. {@link EvaluateFailure} is derived from it. */
// A spread is not side-effect free to a bundler, so the pure call lets entries that never parse drop these lists.
export const EVALUATE_FAILURES = /* @__PURE__ */ (() => [...PARSE_FAILURES, NoValue] as const)();

/** Every failure this package returns. */
export const EXPR_FAILURES = /* @__PURE__ */ (() => [...EVALUATE_FAILURES, InvalidLocale, InvalidSyntax] as const)();

/** A failure value returned by `parse`, `parseEquation` and `fromJSON`. */
export type ParseFailure = FailureOf<(typeof PARSE_FAILURES)[number]>;

/** A failure value returned by `evaluate(text)`. */
export type EvaluateFailure = FailureOf<(typeof EVALUATE_FAILURES)[number]>;

/**
 * `parse`, `parseEquation` and `fromJSON` read outside text: a thrown
 * `ParseError` or `ExprLimitError` becomes its returned failure, with the error
 * as `cause`. Anything else (a non-string argument, a language that is not
 * built by `defineLanguage`: a bug) is thrown on.
 */
export function parseFailure(error: unknown) {
  if (error instanceof ParseError) return InvalidExpression({ cause: error });
  if (error instanceof ExprLimitError) return ExpressionOverBudget({ cause: error });
  throw error;
}

/**
 * `evaluate` reads outside text: a thrown `ParseError`, `ExprLimitError` or
 * `@arki/math` error becomes its returned failure, with the error as `cause`.
 * Anything else (an aborted signal's reason, a bug) is thrown on.
 */
export function evaluationFailure(error: unknown) {
  if (error instanceof ParseError) return InvalidExpression({ cause: error });
  if (error instanceof ExprLimitError) return ExpressionOverBudget({ cause: error });
  if (error instanceof MathError) return NoValue({ cause: error });
  throw error;
}

/** An input went over one of its budgets. Thrown before the expensive work, never after. */
export class ExprLimitError extends ResourceLimitError {
  readonly budget: Budget;
  readonly limit: number;
  /** The size seen when the budget broke; for streaming checks this is `limit + 1`. */
  readonly actual: number;

  constructor(budget: Budget, limit: number, actual: number) {
    super(`Expression ${budget} budget exceeded: ${actual} > ${limit}`);
    this.budget = budget;
    this.limit = limit;
    this.actual = actual;
  }
}
