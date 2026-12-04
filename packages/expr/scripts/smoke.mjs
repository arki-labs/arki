// Cross-runtime smoke test. Runs the BUILT package (dist/) under Node, Bun and
// Deno via `bun run test:runtimes`, and is bundled for the browser and Hermes.
// It exercises each export once, plus a 256-deep expression (RFC §18); the
// unit tests cover the details.

import { isFailure } from '@arki/failure';

import { evaluate as evaluateComplex } from '../dist/complex.js';
import { evaluate as evaluateDecimal } from '../dist/decimal.js';
import { excel as excelDecimal } from '../dist/excel/decimal.js';
import { excel as excelFloat } from '../dist/excel/float.js';
import { excel, excelError } from '../dist/excel/index.js';
import { excel as excelRational } from '../dist/excel/rational.js';
import { compile, evaluate } from '../dist/float.js';
import {
  decimalComma,
  defineLanguage,
  ExprLimitError,
  fromJSON,
  names,
  parse,
  parseEquation,
  ParseError,
  print,
  scientific,
} from '../dist/index.js';
import { toLatex } from '../dist/latex.js';
import { evaluate as evaluateRational } from '../dist/rational.js';

// Parsers and evaluate(text) return a failure; `code` names it and its cause.
const detail = cause =>
  cause instanceof ParseError ? cause.code : cause instanceof ExprLimitError ? cause.budget : cause.message;
const code = run => {
  const result = run();
  return isFailure(result) ? `${result.code}:${detail(result.cause)}` : 'none';
};

const deep = `${'('.repeat(255)}x${')'.repeat(255)}`;
const gaps = compile(parse('1/x'), { variables: ['x'] }).sample(new Float64Array([0, 2]), new Float64Array(2));

const physics = defineLanguage({ extends: scientific, functions: { hypot: { arity: [2, 16] } } });

const checks = [
  ['canonical print', print(parse('2x^2 + sin(x)')), '2 * x^2 + sin(x)'],
  ['display print', print(parse('2x^2 − √x'), { style: 'display' }), '2x^2 − √x'],
  ['decimal comma', print(parse('log(0,50; 2)', { syntax: decimalComma })), 'log(0.50, 2)'],
  ['equation', print(parseEquation('x^2 = 2x')), 'x^2 = 2 * x'],
  ['names', names(parse('pi*x + |y|')).variables.join(), 'x,y'],
  ['host language', print(parse('hypot(3, 4)', { language: physics })), 'hypot(3, 4)'],
  ['fromJSON', print(fromJSON(JSON.parse(JSON.stringify(parse('1/2x'))))), '1 / 2 * x'],
  ['not a function', code(() => parse('foo(x)')), 'expr.invalid_text:not-a-function'],
  ['unbalanced bar', code(() => parse('|x|y|')), 'expr.invalid_text:unbalanced-bar'],
  ['256-deep expression', print(parse(deep)), deep],
  ['float evaluate', evaluate('2^10 - 1'), 1023],
  ['float degrees', evaluate('sin(90)', { angle: 'deg' }), 1],
  ['float 256-deep expression', compile(parse(deep), { variables: ['x'] }).at(3), 3],
  ['float typed error', code(() => evaluate('1/0')), 'expr.no_value:Division by zero: 1 / 0'],
  ['float sample gap', `${gaps[0]},${gaps[1]}`, 'NaN,0.5'],
  ['latex', toLatex(parse('sqrt(x)/2')), '\\frac{\\sqrt{x}}{2}'],
  ['decimal evaluate', evaluateDecimal('0.1 + 0.2 + 10/3', { scale: 2, rounding: 'halfEven' }).toString(), '3.63'],
  ['rational evaluate', evaluateRational('8^(2/3) + 1/3').toString(), '13/3'],
  ['rational digits budget', code(() => evaluateRational('9^9^9')), 'expr.over_budget:digits'],
  ['excel names', print(parse('-2^2 + true', { language: excel })), '(-2)^2 + TRUE'],
  ['excel float', evaluate('-2^2 + 2^3^2 + TRUE', { language: excelFloat }), 69],
  ['excel float error', excelError(evaluate('0^0', { language: excelFloat })), '#NUM!'],
  ['excel decimal', evaluateDecimal('0.1 + 0.2 + 2^3^2', { language: excelDecimal }).toString(), '64.3'],
  ['excel rational', evaluateRational('1/3 + FALSE', { language: excelRational }).toString(), '1/3'],
  ['complex principal branch', `${evaluateComplex('sqrt(-4)')} ${evaluateComplex('ln(-1)')}`, '2i 3.141592653589793i'],
  [
    '100 000 parentheses',
    code(() => parse(`${'('.repeat(100000)}x`, { limits: { length: 200000, tokens: 200000 } })),
    'expr.over_budget:depth',
  ],
];

const runtime =
  typeof HermesInternal !== 'undefined'
    ? 'hermes'
    : typeof Deno !== 'undefined'
      ? `deno ${Deno.version.deno}`
      : typeof Bun !== 'undefined'
        ? `bun ${Bun.version}`
        : typeof navigator !== 'undefined' && navigator.userAgent && !navigator.userAgent.includes('Node')
          ? `browser ${navigator.userAgent}`
          : `node ${globalThis.process?.version ?? ''}`;

let failed = 0;
for (const [name, actual, expected] of checks) {
  if (actual !== expected) {
    failed++;
    console.error(`FAIL ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const summary = `${runtime}: ${checks.length - failed}/${checks.length} smoke checks passed`;
if (failed > 0) {
  console.error(summary);
  if (typeof globalThis.process !== 'undefined') globalThis.process.exit(1);
  throw new Error(summary);
}
console.log(summary);
