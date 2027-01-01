/**
 * `@arki/expr`: a safe expression language on `@arki/math`. This entry parses
 * and prints; it holds no numeric code. Evaluation lives in the domain
 * entries.
 */
export type { ArrayArgument, ArrayFunction } from './arrays.js';
export type {
  ArrayElement,
  ArrayNode,
  BinaryNode,
  BinaryOperator,
  CallNode,
  CallNotation,
  Equation,
  Expr,
  FactorialNode,
  GroupNode,
  NameNode,
  Node,
  NumberNode,
  PercentNode,
  UnaryNode,
  Warning,
  WarningCode,
} from './ast.js';
export { children, walk } from './ast.js';
export type { Budget, ExprErrorCode, ParseErrorCode, ParseFailure, Span } from './errors.js';
export { EXPR_ERROR_CODES, ExprLimitError, ExprTypeError, ParseError } from './errors.js';
export type { FromJSONOptions } from './json.js';
export { fromJSON } from './json.js';
export type {
  BoundLanguage,
  ConstantDefinition,
  ConstantSpec,
  FunctionDefinition,
  FunctionSpec,
  Language,
  LanguageDefinition,
  LanguageRules,
} from './language.js';
export { defineLanguage, scientific } from './language.js';
export type { Limits } from './limits.js';
export type { Names } from './names.js';
export { names } from './names.js';
export type { ParseOptions } from './parser.js';
export { parse, parseEquation } from './parser.js';
export type { PrintOptions, PrintStyle } from './print.js';
export { print } from './print.js';
export type { Syntax, SyntaxDefinition } from './syntax.js';
export { canonical, decimalComma, defineSyntax, parseSyntax, syntaxFor } from './syntax.js';
