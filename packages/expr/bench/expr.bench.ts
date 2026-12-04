// Speed and size of @arki/expr against mathjs (pruned with create() to the
// functions these formulas use, numbers only) and expr-eval; the Excel
// language against fast-formula-parser and hot-formula-parser (formula text)
// and formula.js (the same functions called from JavaScript).
// Run: `bun run bench` (explore) or `bun run bench --profile publish --write-readme` on an idle machine.
//
// Every `compare` group is checked before timing: each ranked library must
// return the same value as @arki/expr on every input, within 4 ulps (RFC §14).
// No parse cache keyed by text and no input-shaped fast paths: every run of
// `parse` and `evaluate` does the whole work again.
//
// Never game a benchmark. No fast path keyed to the benchmark's input shape, no
// memoizing by input to win repeated calls, no deferring measured work out of
// the timed call, no weakened validation, no edited contract or inputs to dodge
// a loss. Report a loss with its real cause and honest options.

import * as formulajs from '@formulajs/formulajs';

import type { Expression } from 'expr-eval';
import { Parser } from 'expr-eval';
import FastFormulaParser from 'fast-formula-parser';
import { Parser as HotFormulaParser } from 'hot-formula-parser';
import { HyperFormula } from 'hyperformula';
import {
  absDependencies,
  addDependencies,
  bignumberDependencies,
  compileDependencies,
  cosDependencies,
  create,
  divideDependencies,
  evaluateDependencies,
  expDependencies,
  multiplyDependencies,
  parseDependencies,
  powDependencies,
  roundDependencies,
  sinDependencies,
  sqrtDependencies,
  subtractDependencies,
  unaryMinusDependencies,
} from 'mathjs';

import { compare, defineSuite, scenario, size } from '@arki/bench';
import { parse } from '@arki/expr';
import { compile as compileDecimal, evaluate as evaluateDecimal } from '@arki/expr/decimal';
import { excel as excelFloat } from '@arki/expr/excel/float';
import { compile, evaluate } from '@arki/expr/float';
import { orThrow } from '@arki/failure';

const math = create(
  {
    absDependencies,
    addDependencies,
    compileDependencies,
    cosDependencies,
    divideDependencies,
    evaluateDependencies,
    expDependencies,
    multiplyDependencies,
    parseDependencies,
    powDependencies,
    sinDependencies,
    sqrtDependencies,
    subtractDependencies,
    unaryMinusDependencies,
  },
  { number: 'number' },
);
const exprEval = new Parser();
/** mathjs pruned to the decimal cases, on BigNumber (decimal.js) with 64 significant digits. */
const mathBig = create(
  {
    addDependencies,
    bignumberDependencies,
    compileDependencies,
    divideDependencies,
    evaluateDependencies,
    multiplyDependencies,
    parseDependencies,
    roundDependencies,
    subtractDependencies,
  },
  { number: 'BigNumber', precision: 64 },
);
/** The same pruned set as `math` above, as source for the bundle-size case. */
const MATHJS_DEPENDENCIES = [
  'abs',
  'add',
  'compile',
  'cos',
  'divide',
  'evaluate',
  'exp',
  'multiply',
  'parse',
  'pow',
  'sin',
  'sqrt',
  'subtract',
  'unaryMinus',
]
  .map(name => `${name}Dependencies`)
  .join(', ');

const MAGNITUDE = (1n << 63n) - 1n;

/** Maps a double's bit pattern (sign and magnitude) to an integer that orders like the double. */
function ordered(bits = 0n): bigint {
  return bits < 0n ? -(bits & MAGNITUDE) : bits;
}

/** Distance in units in the last place; non-finite values are only equal to themselves. */
function ulps(a: number, b: number): number {
  if (Object.is(a, b) || a === b) return 0;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.POSITIVE_INFINITY;
  const bits = new BigInt64Array(new Float64Array([a, b]).buffer);
  const distance = ordered(bits[0]) - ordered(bits[1]);
  return Number(distance < 0n ? -distance : distance);
}

/**
 * The 4-ulp contract as a normalization: a value within 4 ulps of the
 * reference for the same input becomes that reference, anything else stays
 * as it is and fails the harness's equality check.
 */
const within4Ulps =
  (references: readonly number[]) =>
  (value: number): number =>
    references.find(reference => ulps(reference, value) <= 4) ?? value;

function numberOf(value: unknown): number {
  return typeof value === 'number' ? value : Number.NaN;
}

const KEYPAD = '12.5*4-3^2/1.25';
const GRAPH = 'sin(x)*x^2 + 3*x - 1 + cos(2*x)/(1 + x^2) - sqrt(abs(x) + 1)*exp(-x/4) + x^3/6';
const TERMS = ['sin(x*1.5)*x^2', '3*x/(x^2+1)', 'sqrt(abs(x)+2)', 'cos(x/3)*exp(-x/5)', '(x-1)^3/7', 'abs(x-2)*0.25'];
const GENERATED = (() => {
  let text = TERMS[0] ?? '';
  for (let index = 1; text.length < 2000; index++) {
    text += `${index % 2 === 0 ? ' + ' : ' - '}${TERMS[index % TERMS.length] ?? ''}`;
  }
  return text;
})();
const AT = 0.5;
const parseInputs = [KEYPAD, GRAPH, GENERATED] as const;
const atHalf = (text: string): number => compile(parse(text), { variables: ['x'] }).at(AT);
const parseNormal = within4Ulps(parseInputs.map(text => atHalf(text)));

const POINTS = 10_000;
const CURVE = 'sin(x)*x^2 + 3*x - 1';
const XS = Float64Array.from({ length: POINTS }, (_, index) => -10 + (20 * index) / POINTS);
const curve = compile(parse(CURVE), { variables: ['x'] });
const curveReference = [...XS].map(x => curve.at(x));
const curveNormal = (values: ArrayLike<number>): number[] =>
  Array.from(values, (value, index) => within4Ulps([curveReference[index] ?? Number.NaN])(value));

const KEYPAD_INPUTS = ['2^10 - 1', KEYPAD, '(1 + 2)*3/4 - 0.5^3'] as const;

/** Six operations; the division does not terminate, so it rounds at scale 2. */
const PRICE = '(price * qty - discount) * (1 + vat) / months + fee';
const PRICE_SCOPE = { price: '19.99', qty: '3', discount: '5.00', vat: '0.19', months: '12', fee: '0.99' } as const;
const PRICE_VARIABLES = ['price', 'qty', 'discount', 'vat', 'months', 'fee'] as const;

function bigString(value: unknown): string {
  return mathBig.isBigNumber(value) ? value.toString() : 'not a BigNumber';
}

/** The contract for the price formula: the result rounded half-up to 2 decimals. */
function cents(text: string): string {
  return bigString(mathBig.round(mathBig.bignumber(text), 2));
}
const keypadNormal = within4Ulps(KEYPAD_INPUTS.map(text => evaluate(text)));

const fastFormula = new FastFormulaParser();
const hotFormula = new HotFormulaParser();

/**
 * HyperFormula 3.x (GPLv3, dev dependency only). It is a spreadsheet engine:
 * formulas live in sheets. `precisionRounding: 15` is its documented setting
 * for how many digits a result keeps; the default of 10 would round the
 * answer before the 1e-12 contract is checked.
 */
const hyperFormula = HyperFormula.buildEmpty({ licenseKey: 'gpl-v3', precisionRounding: 15 });
const hyperSheet = hyperFormula.getSheetId(hyperFormula.addSheet('bench'));
/** HyperFormula reads boolean literals as `TRUE()` and `FALSE()`; bare `TRUE` is a name it does not know. */
const hyperText = (text: string): string => `=${text.replaceAll('TRUE', 'TRUE()').replaceAll('FALSE', 'FALSE()')}`;
/** The rate lives in A1 and the payment formula in B1: HyperFormula has no variables, only cells. */
const hyperLoan = HyperFormula.buildFromArray([[0, '=PMT(A1/12, 360, 200000)']], {
  licenseKey: 'gpl-v3',
  precisionRounding: 15,
});
const hyperLoanSheet = hyperLoan.getSheetId('Sheet1');

/**
 * The Excel contract as a normalization: a number within 1e-12 of the
 * reference, relatively (Excel shows 15 digits; libraries differ in the last
 * few bits), becomes that reference. Anything else stays as it is and fails
 * the harness's equality check; a value that is not a number becomes NaN.
 */
const within12Digits =
  (references: readonly number[]) =>
  (value: unknown): number => {
    if (typeof value !== 'number') return Number.NaN;
    return references.find(reference => Math.abs(reference - value) <= 1e-12 * Math.abs(reference)) ?? value;
  };

/** hot-formula-parser returns `{ error, result }`; an error is not a value. */
function hotValue(parsed: { error: unknown; result: unknown }): unknown {
  return parsed.error === null ? parsed.result : parsed.error;
}

const excelAt = (text: string): number => orThrow(evaluate(text, { language: excelFloat }));

/** Formulas with literal arguments that every ranked library implements, across Excel's categories. */
const EXCEL_INPUTS = [
  'NORM.S.DIST(1.96, TRUE)',
  'NORM.INV(0.908789, 40, 1.5)',
  'BINOM.DIST(6, 10, 0.5, FALSE)',
  'T.DIST(60, 1, TRUE)',
  'GAMMALN(4.5)',
  'ERF(0.745)',
  'COMBIN(8, 2)',
  'ROUND(SQRT(2)*PI(), 4)',
  'SUM(1, 2, 3, 4, 5)/3',
] as const;

/** Microsoft's documented examples for PMT, FV, NPV and RATE. fast-formula-parser implements none of them. */
const FINANCIAL_INPUTS = [
  'PMT(0.05/12, 360, 200000)',
  'FV(0.06/12, 10, -200, -500, 1)',
  'NPV(0.1, -10000, 3000, 4200, 6800)',
  'RATE(48, -200, 8000)',
] as const;
/** The same calls in JavaScript, for formula.js, which has no formula parser. */
const FINANCIAL_CALLS: Readonly<Record<(typeof FINANCIAL_INPUTS)[number], () => unknown>> = {
  'PMT(0.05/12, 360, 200000)': () => formulajs.PMT(0.05 / 12, 360, 200_000),
  'FV(0.06/12, 10, -200, -500, 1)': () => formulajs.FV(0.06 / 12, 10, -200, -500, 1),
  'NPV(0.1, -10000, 3000, 4200, 6800)': () => formulajs.NPV(0.1, -10_000, 3000, 4200, 6800),
  'RATE(48, -200, 8000)': () => formulajs.RATE(48, -200, 8000),
};

/**
 * Microsoft's documented examples for array functions, with the ranges
 * written as array constants. fast-formula-parser reads these three; it has
 * no PERCENTILE.INC, QUARTILE.INC, LARGE, SLOPE or IRR on array constants
 * (each throws), and hot-formula-parser reads no array constant at all.
 */
const ARRAY_INPUTS = [
  'SUMPRODUCT({3,4;8,6;1,9}, {2,7;6,7;5,3})',
  'SUMX2MY2({2,3,9,1,8,7,5}, {6,5,11,7,5,4,4})',
  'CORREL({3,2,4,5,6}, {9,7,12,15,17})',
] as const;
const ARRAY_CALLS: Readonly<Record<(typeof ARRAY_INPUTS)[number], () => unknown>> = {
  'SUMPRODUCT({3,4;8,6;1,9}, {2,7;6,7;5,3})': () =>
    formulajs.SUMPRODUCT(
      [
        [3, 4],
        [8, 6],
        [1, 9],
      ],
      [
        [2, 7],
        [6, 7],
        [5, 3],
      ],
    ),
  'SUMX2MY2({2,3,9,1,8,7,5}, {6,5,11,7,5,4,4})': () => formulajs.SUMX2MY2([2, 3, 9, 1, 8, 7, 5], [6, 5, 11, 7, 5, 4, 4]),
  'CORREL({3,2,4,5,6}, {9,7,12,15,17})': () => formulajs.CORREL([3, 2, 4, 5, 6], [9, 7, 12, 15, 17]),
};
/** Array functions no formula-text rival reads from array constants; HyperFormula (a spreadsheet engine) does. */
const ARRAY_STATS_INPUTS = [
  'PERCENTILE.INC({1,3,2,4}, 0.3)',
  'QUARTILE.INC({1,2,4,7,8,9,10,12}, 1)',
  'LARGE({3,5,3,5,4;4,2,4,6,7}, 3)',
  'SLOPE({2,3,9,1,8,7,5}, {6,5,11,7,5,4,4})',
  'IRR({-70000,12000,15000,18000,21000,26000})',
] as const;

/** A loan payment at 10 000 annual rates from 1% to 20%. */
const LOAN = 'PMT(rate/12, 360, 200000)';
const RATES = Float64Array.from({ length: POINTS }, (_, index) => 0.01 + (0.19 * index) / POINTS);

const excelNormal = within12Digits(EXCEL_INPUTS.map(text => excelAt(text)));
const financialNormal = within12Digits(FINANCIAL_INPUTS.map(text => excelAt(text)));
const arrayNormal = within12Digits(ARRAY_INPUTS.map(text => excelAt(text)));
const arrayStatsNormal = within12Digits(ARRAY_STATS_INPUTS.map(text => excelAt(text)));
// A scenario has no contract check, so the HyperFormula values are checked here, untimed.
for (const text of ARRAY_STATS_INPUTS) {
  const hyper = arrayStatsNormal(hyperFormula.calculateFormula(hyperText(text), hyperSheet));
  if (hyper !== excelAt(text)) throw new Error(`HyperFormula differs on ${text}: ${String(hyper)}`);
}
const loan = compile(parse(LOAN, { language: excelFloat }), { language: excelFloat, variables: ['rate'] });
const loanReference = Array.from(RATES, rate => loan({ rate }));
const loanNormal = (values: ArrayLike<number>): number[] =>
  Array.from(values, (value, index) => within12Digits([loanReference[index] ?? Number.NaN])(value));

export default defineSuite({
  id: '@arki/expr',
  intro:
    'Speed and size of `@arki/expr` against mathjs (pruned with `create()` to the functions these formulas use, with `{ number: "number" }`) and expr-eval, and of its Excel language against fast-formula-parser, hot-formula-parser and formula.js. Each table only ranks libraries that returned the same value as `@arki/expr` on every input, within 4 ulps. Published numbers come only from an idle-machine run and keep every case, including the ones where `@arki/expr` is slower.',
  notes: [
    '`@arki/expr` resolves names, checks the language and the budgets at parse and compile time; `f()` and `f.at()` check every operation and throw typed errors instead of returning NaN or Infinity. `f.sample()` is the unchecked IEEE path, where NaN marks a gap.',
    'mathjs `compile().evaluate()` takes a scope object per point. expr-eval is timed through `Expression.evaluate`; its `toJSFunction` builds code with `new Function`, which `@arki/expr` never does, so it is timed as compile only.',
    'Parse results are compared by evaluating each parsed tree at x = 0.5 (untimed).',
    'Excel groups: `@arki/expr` with the `excel` language from `@arki/expr/excel/float` against fast-formula-parser and hot-formula-parser, which read formula text, and formula.js, which has the functions but no parser (shown as a different contract). fast-formula-parser implements none of PMT, FV, NPV and RATE, so it has no row in the financial groups. hot-formula-parser has no compile step: it reads the text again for every rate. HyperFormula 3.x (GPLv3, the last free line; version 4 is proprietary) is a dev-only rival: it is a spreadsheet engine, so every HyperFormula row is `differs`, with `precisionRounding: 15` set (its default of 10 digits fails the 1e-12 contract). It needs `TRUE()` and `FALSE()` for the boolean literals, which the one-shot row rewrites inside the timed call.',
    'Excel array groups: Microsoft\'s documented examples with the ranges written as array constants. hot-formula-parser reads no array constant, so it has no row. fast-formula-parser reads SUMPRODUCT, SUMX2MY2 and CORREL but throws on PERCENTILE.INC, QUARTILE.INC, LARGE, SLOPE and IRR, and returns -181 for Microsoft\'s MDETERM example (Excel: 88), so the second group ranks no rival and MDETERM has no group. HyperFormula has no MDETERM. formula.js is left out of the second group: its IRR returns 0.0866309480595222 for Microsoft\'s example, 2.7e-10 away relatively, which fails the 1e-12 contract.',
  ],
  groups: [
    compare<string>({
      id: 'parse',
      title: 'Parse (15-char keypad input, 80-char graph formula, generated 2 KB formula)',
      contract: { id: 'expr-parse/v1', description: 'the parsed formula, evaluated at x = 0.5, within 4 ulps' },
      inputs: parseInputs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr parse',
          package: '@arki/expr',
          run: text => parse(text),
          normalize: expr => parseNormal(compile(expr, { variables: ['x'] }).at(AT)),
        }),
        mathjs: c({
          label: 'mathjs parse',
          package: 'mathjs',
          run: text => math.parse(text),
          normalize: node => parseNormal(numberOf(node.compile().evaluate({ x: AT }))),
        }),
        exprEval: c({
          label: 'expr-eval parse',
          package: 'expr-eval',
          run: (text): Expression => exprEval.parse(text),
          normalize: expression => {
            const value: unknown = expression.evaluate({ x: AT });
            return parseNormal(numberOf(value));
          },
        }),
      }),
    }),
    compare<string>({
      id: 'compile',
      title: 'Compile the 80-char formula',
      contract: { id: 'expr-compile/v1', description: 'the compiled formula at x = 0.5, within 4 ulps' },
      inputs: [GRAPH],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr compile',
          package: '@arki/expr',
          setup: text => parse(text),
          run: expr => compile(expr, { variables: ['x'] }),
          normalize: f => parseNormal(f.at(AT)),
        }),
        mathjs: c({
          label: 'mathjs compile',
          package: 'mathjs',
          setup: text => math.parse(text),
          run: node => node.compile(),
          normalize: compiled => parseNormal(numberOf(compiled.evaluate({ x: AT }))),
        }),
        exprEval: c({
          label: 'expr-eval toJSFunction',
          package: 'expr-eval',
          setup: (text): Expression => exprEval.parse(text),
          run: expression => expression.toJSFunction('x'),
          normalize: f => parseNormal(f(AT)),
        }),
      }),
    }),
    compare<string>({
      id: 'evaluate-10k',
      title: `Evaluate ${CURVE} at 10 000 points`,
      contract: { id: 'expr-evaluate-10k/v1', description: 'the 10 000 values, each within 4 ulps' },
      inputs: [CURVE],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr f.at loop',
          package: '@arki/expr',
          setup: text => ({ f: compile(parse(text), { variables: ['x'] }), out: new Float64Array(POINTS) }),
          run: ({ f, out }) => {
            for (let index = 0; index < POINTS; index++) out[index] = f.at(XS[index] ?? 0);
            return out;
          },
          normalize: curveNormal,
        }),
        sample: c({
          label: '@arki/expr f.sample',
          package: '@arki/expr',
          variant: true,
          setup: text => ({ f: compile(parse(text), { variables: ['x'] }), out: new Float64Array(POINTS) }),
          run: ({ f, out }) => f.sample(XS, out),
          normalize: curveNormal,
        }),
        mathjs: c({
          label: 'mathjs compile().evaluate loop',
          package: 'mathjs',
          setup: text => ({ f: math.compile(text), out: new Float64Array(POINTS) }),
          run: ({ f, out }) => {
            for (let index = 0; index < POINTS; index++) out[index] = numberOf(f.evaluate({ x: XS[index] ?? 0 }));
            return out;
          },
          normalize: curveNormal,
        }),
        exprEval: c({
          label: 'expr-eval Expression.evaluate loop',
          package: 'expr-eval',
          setup: text => ({ expression: exprEval.parse(text), out: new Float64Array(POINTS) }),
          run: ({ expression, out }) => {
            for (let index = 0; index < POINTS; index++) {
              const value: unknown = expression.evaluate({ x: XS[index] ?? 0 });
              out[index] = numberOf(value);
            }
            return out;
          },
          normalize: curveNormal,
        }),
      }),
    }),
    compare<string>({
      id: 'one-shot',
      title: 'One-shot keypad evaluation (parse + evaluate)',
      contract: { id: 'expr-one-shot/v1', description: 'the value of the keypad input, within 4 ulps' },
      inputs: KEYPAD_INPUTS,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr evaluate',
          package: '@arki/expr',
          run: text => orThrow(evaluate(text)),
          normalize: keypadNormal,
        }),
        mathjs: c({
          label: 'mathjs evaluate',
          package: 'mathjs',
          run: (text): unknown => math.evaluate(text),
          normalize: value => keypadNormal(numberOf(value)),
        }),
        exprEval: c({
          label: 'expr-eval Parser.evaluate',
          package: 'expr-eval',
          run: text => exprEval.evaluate(text),
          normalize: keypadNormal,
        }),
      }),
    }),
    compare<string>({
      id: 'decimal-one-shot',
      title: 'Decimal one-shot: 0.1 + 0.2 (parse + evaluate)',
      contract: { id: 'expr-decimal-one-shot/v1', description: 'the exact decimal result as a string' },
      inputs: ['0.1 + 0.2'],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr/decimal evaluate',
          package: '@arki/expr',
          run: text => orThrow(evaluateDecimal(text)),
          normalize: value => value.toString(),
        }),
        mathjs: c({
          label: 'mathjs evaluate (BigNumber)',
          package: 'mathjs',
          run: (text): unknown => mathBig.evaluate(text),
          normalize: bigString,
        }),
      }),
    }),
    compare<string>({
      id: 'decimal-price',
      title: `Decimal price formula at scale 2: ${PRICE}`,
      contract: { id: 'expr-decimal-price/v1', description: 'the result rounded half-up to 2 decimals' },
      inputs: [PRICE],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr/decimal compiled f(scope)',
          package: '@arki/expr',
          setup: text => compileDecimal(parse(text), { variables: PRICE_VARIABLES, scale: 2, rounding: 'halfUp' }),
          run: f => f(PRICE_SCOPE),
          normalize: value => cents(value.toString()),
        }),
        mathjs: c({
          label: 'mathjs compile().evaluate (BigNumber)',
          package: 'mathjs',
          setup: text => mathBig.compile(text),
          run: (compiled): unknown =>
            compiled.evaluate(
              Object.fromEntries(Object.entries(PRICE_SCOPE).map(([name, value]) => [name, mathBig.bignumber(value)])),
            ),
          normalize: value => cents(bigString(value)),
        }),
      }),
    }),
    compare<string>({
      id: 'excel-one-shot',
      title: 'Excel one-shot: parse and evaluate a formula with literal arguments (nine formulas)',
      contract: {
        id: 'expr-excel-one-shot/v1',
        description: 'the value Excel shows, within 1e-12 relatively',
      },
      inputs: EXCEL_INPUTS,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr evaluate, language excel (float)',
          package: '@arki/expr',
          run: text => orThrow(evaluate(text, { language: excelFloat })),
          normalize: excelNormal,
        }),
        fastFormula: c({
          label: 'fast-formula-parser parse',
          package: 'fast-formula-parser',
          run: (text): unknown => fastFormula.parse(text),
          normalize: excelNormal,
        }),
        hotFormula: c({
          label: 'hot-formula-parser parse',
          package: 'hot-formula-parser',
          run: text => hotFormula.parse(text),
          normalize: parsed => excelNormal(hotValue(parsed)),
        }),
        hyperFormula: c({
          label: 'HyperFormula 3 calculateFormula',
          package: 'hyperformula',
          differs:
            'a spreadsheet engine: the workbook and sheet are built outside the timed call, and TRUE/FALSE are rewritten to TRUE()/FALSE() inside it because HyperFormula does not read the bare words',
          run: text => hyperFormula.calculateFormula(hyperText(text), hyperSheet),
          normalize: excelNormal,
        }),
      }),
    }),
    compare<string>({
      id: 'excel-financial',
      title: 'Excel financial one-shot: PMT, FV, NPV and RATE (parse and evaluate)',
      contract: {
        id: 'expr-excel-financial/v1',
        description: 'the value Excel shows, within 1e-12 relatively',
      },
      inputs: FINANCIAL_INPUTS,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr evaluate, language excel (float)',
          package: '@arki/expr',
          run: text => orThrow(evaluate(text, { language: excelFloat })),
          normalize: financialNormal,
        }),
        hotFormula: c({
          label: 'hot-formula-parser parse',
          package: 'hot-formula-parser',
          run: text => hotFormula.parse(text),
          normalize: parsed => financialNormal(hotValue(parsed)),
        }),
        hyperFormula: c({
          label: 'HyperFormula 3 calculateFormula',
          package: 'hyperformula',
          differs: 'a spreadsheet engine: the workbook and sheet are built outside the timed call',
          run: text => hyperFormula.calculateFormula(hyperText(text), hyperSheet),
          normalize: financialNormal,
        }),
        formulajs: c({
          label: 'formula.js function call',
          package: '@formulajs/formulajs',
          differs: 'calls the JavaScript function with numbers: no formula text is read',
          setup: text => FINANCIAL_CALLS[text],
          run: call => call(),
          normalize: financialNormal,
        }),
      }),
    }),
    compare<string>({
      id: 'excel-arrays',
      title: 'Excel array constants one-shot: SUMPRODUCT, SUMX2MY2 and CORREL (parse and evaluate)',
      contract: {
        id: 'expr-excel-arrays/v1',
        description: 'the value Excel shows, within 1e-12 relatively',
      },
      inputs: ARRAY_INPUTS,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr evaluate, language excel (float)',
          package: '@arki/expr',
          run: text => orThrow(evaluate(text, { language: excelFloat })),
          normalize: arrayNormal,
        }),
        fastFormula: c({
          label: 'fast-formula-parser parse',
          package: 'fast-formula-parser',
          run: (text): unknown => fastFormula.parse(text),
          normalize: arrayNormal,
        }),
        hyperFormula: c({
          label: 'HyperFormula 3 calculateFormula',
          package: 'hyperformula',
          differs: 'a spreadsheet engine: the workbook and sheet are built outside the timed call',
          run: text => hyperFormula.calculateFormula(hyperText(text), hyperSheet),
          normalize: arrayNormal,
        }),
        formulajs: c({
          label: 'formula.js function call',
          package: '@formulajs/formulajs',
          differs: 'calls the JavaScript function with JavaScript arrays: no formula text is read',
          setup: text => ARRAY_CALLS[text],
          run: call => call(),
          normalize: arrayNormal,
        }),
      }),
    }),
    scenario<string>({
      id: 'excel-array-stats',
      title: 'Excel array constants one-shot: PERCENTILE.INC, QUARTILE.INC, LARGE, SLOPE and IRR (parse and evaluate)',
      note: 'No formula-text rival reads these from array constants, so nothing is ranked. HyperFormula is a spreadsheet engine (workbook and sheet built outside the timed call); its values match the `@arki/expr` values within 1e-12, checked when the suite loads.',
      inputs: ARRAY_STATS_INPUTS,
      cases: c => ({
        arki: c({
          label: '@arki/expr evaluate, language excel (float)',
          package: '@arki/expr',
          run: text => orThrow(evaluate(text, { language: excelFloat })),
        }),
        hyperFormula: c({
          label: 'HyperFormula 3 calculateFormula',
          package: 'hyperformula',
          run: text => hyperFormula.calculateFormula(hyperText(text), hyperSheet),
        }),
      }),
    }),
    compare<string>({
      id: 'excel-loan-10k',
      title: `Excel ${LOAN} at 10 000 rates`,
      contract: {
        id: 'expr-excel-loan-10k/v1',
        description: 'the 10 000 payments, each within 1e-12 relatively',
      },
      inputs: [LOAN],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/expr compiled f(scope), language excel (float)',
          package: '@arki/expr',
          setup: text => ({
            f: compile(parse(text, { language: excelFloat }), { language: excelFloat, variables: ['rate'] }),
            out: new Float64Array(POINTS),
          }),
          run: ({ f, out }) => {
            for (let index = 0; index < POINTS; index++) out[index] = f({ rate: RATES[index] ?? 0 });
            return out;
          },
          normalize: loanNormal,
        }),
        hotFormula: c({
          label: 'hot-formula-parser setVariable + parse loop',
          package: 'hot-formula-parser',
          setup: text => ({ text, out: new Float64Array(POINTS) }),
          run: ({ text, out }) => {
            for (let index = 0; index < POINTS; index++) {
              hotFormula.setVariable('rate', RATES[index] ?? 0);
              const { error, result } = hotFormula.parse(text);
              out[index] = error === null && typeof result === 'number' ? result : Number.NaN;
            }
            return out;
          },
          normalize: loanNormal,
        }),
        hyperFormula: c({
          label: 'HyperFormula 3 setCellContents + getCellValue loop',
          package: 'hyperformula',
          differs:
            'a spreadsheet engine: the formula sits in a cell outside the timed call, and each rate is a cell write that recalculates the dependent cell',
          setup: () => new Float64Array(POINTS),
          run: out => {
            for (let index = 0; index < POINTS; index++) {
              hyperLoan.setCellContents({ sheet: hyperLoanSheet, row: 0, col: 0 }, RATES[index] ?? 0);
              const payment = hyperLoan.getCellValue({ sheet: hyperLoanSheet, row: 0, col: 1 });
              out[index] = typeof payment === 'number' ? payment : Number.NaN;
            }
            return out;
          },
          normalize: loanNormal,
        }),
        formulajs: c({
          label: 'formula.js PMT loop',
          package: '@formulajs/formulajs',
          differs: 'calls PMT from JavaScript: no formula is read or compiled',
          setup: () => new Float64Array(POINTS),
          run: out => {
            for (let index = 0; index < POINTS; index++) {
              const payment: unknown = formulajs.PMT((RATES[index] ?? 0) / 12, 360, 200_000);
              out[index] = typeof payment === 'number' ? payment : Number.NaN;
            }
            return out;
          },
          normalize: loanNormal,
        }),
      }),
    }),
    size({
      id: 'excel-bundle',
      title: 'Bundle: evaluate Excel formula text in float',
      baseline: 'arki',
      cases: {
        arki: {
          label: '@arki/expr/float evaluate + @arki/expr/excel/float',
          package: '@arki/expr',
          source: "export { evaluate } from '@arki/expr/float'; export { excel } from '@arki/expr/excel/float';",
        },
        fastFormula: {
          label: 'fast-formula-parser',
          package: 'fast-formula-parser',
          source: "export { default } from 'fast-formula-parser';",
        },
        hotFormula: {
          label: 'hot-formula-parser (Parser)',
          package: 'hot-formula-parser',
          source: "export { Parser } from 'hot-formula-parser';",
        },
        hyperFormula: {
          label: 'HyperFormula 3',
          package: 'hyperformula',
          differs: 'a whole spreadsheet engine (sheets, cells, dependency graph), not only a formula reader',
          source: "export { HyperFormula } from 'hyperformula';",
        },
      },
    }),
    size({
      id: 'bundle',
      title: 'Bundle: parse + compile to a float function',
      baseline: 'arki',
      cases: {
        arki: {
          label: '@arki/expr + @arki/expr/float',
          package: '@arki/expr',
          limit: '15 kB',
          source: "export { parse } from '@arki/expr'; export { compile } from '@arki/expr/float';",
        },
        mathjs: {
          label: 'mathjs pruned (create + the same functions, numbers only)',
          package: 'mathjs',
          source: `import { create, ${MATHJS_DEPENDENCIES} } from 'mathjs'; export const math = create({ ${MATHJS_DEPENDENCIES} }, { number: 'number' });`,
        },
        exprEval: {
          label: 'expr-eval (Parser)',
          package: 'expr-eval',
          source: "export { Parser } from 'expr-eval';",
        },
      },
    }),
  ],
});
