/**
 * The names-only Excel language, apart from `index.ts` so the domain entries
 * can bind it while `index.ts` reads their tables for `excelDomains`.
 */
import { withArrayConstants } from '../arrays.js';
import { defineLanguage } from '../language.js';
import { compatibilityNames } from './compatibility/names.js';
import { engineeringNames } from './engineering/names.js';
import { financialNames } from './financial/names.js';
import { mathTrigNames } from './math-trig/names.js';
import { statisticalNames } from './statistical/names.js';

/**
 * The Excel language: every function of phase 1, the constants `TRUE` (1) and
 * `FALSE` (0), and array constants (`{1,2;3,4}`) as inputs to the functions
 * that take arrays.
 */
export const excel = withArrayConstants(
  defineLanguage({
    rules: {
      case: 'insensitive',
      dottedNames: true,
      power: 'left',
      negation: 'before-power',
      variablesShadowFunctions: true,
      arrayConstants: true,
    },
    functions: {
      ...mathTrigNames,
      ...statisticalNames,
      ...financialNames,
      ...engineeringNames,
      ...compatibilityNames,
    },
    constants: { TRUE: {}, FALSE: {} },
  }),
);
