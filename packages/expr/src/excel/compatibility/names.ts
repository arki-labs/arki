/**
 * Compatibility functions of the Excel language: the old names Excel keeps
 * for workbooks from Excel 2007 and before, each one a modern statistical
 * function under another name. Names, arities and step costs, no numeric
 * code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `stdev` reads as `STDEV`.
 *
 * A name with the arguments of its modern twin reuses the twin's entry. A
 * name that drops the twin's `cumulative` flag (NORMSDIST, LOGNORMDIST,
 * BETADIST, HYPGEOMDIST, NEGBINOMDIST) or takes `tails` (TDIST) keeps the
 * twin's cost with its own arity.
 */
import { statisticalNames } from '../statistical/names.js';
import type { ExcelNames } from '../tables.js';

export const compatibilityNames = {
  STDEV: statisticalNames['STDEV.S'],
  STDEVP: statisticalNames['STDEV.P'],
  VAR: statisticalNames['VAR.S'],
  VARP: statisticalNames['VAR.P'],
  MODE: statisticalNames['MODE.SNGL'],
  NORMDIST: statisticalNames['NORM.DIST'],
  NORMINV: statisticalNames['NORM.INV'],
  NORMSDIST: { ...statisticalNames['NORM.S.DIST'], arity: 1 },
  NORMSINV: statisticalNames['NORM.S.INV'],
  TDIST: { ...statisticalNames['T.DIST.2T'], arity: 3 },
  TINV: statisticalNames['T.INV.2T'],
  CHIDIST: statisticalNames['CHISQ.DIST.RT'],
  CHIINV: statisticalNames['CHISQ.INV.RT'],
  FDIST: statisticalNames['F.DIST.RT'],
  FINV: statisticalNames['F.INV.RT'],
  BETADIST: { ...statisticalNames['BETA.DIST'], arity: [3, 5] },
  BETAINV: statisticalNames['BETA.INV'],
  BINOMDIST: statisticalNames['BINOM.DIST'],
  CRITBINOM: statisticalNames['BINOM.INV'],
  EXPONDIST: statisticalNames['EXPON.DIST'],
  GAMMADIST: statisticalNames['GAMMA.DIST'],
  GAMMAINV: statisticalNames['GAMMA.INV'],
  LOGINV: statisticalNames['LOGNORM.INV'],
  LOGNORMDIST: { ...statisticalNames['LOGNORM.DIST'], arity: 3 },
  NEGBINOMDIST: { ...statisticalNames['NEGBINOM.DIST'], arity: 3 },
  HYPGEOMDIST: { ...statisticalNames['HYPGEOM.DIST'], arity: 4 },
  POISSON: statisticalNames['POISSON.DIST'],
  WEIBULL: statisticalNames['WEIBULL.DIST'],
  CONFIDENCE: statisticalNames['CONFIDENCE.NORM'],
  // Array functions: the same array arguments as the twin.
  PERCENTILE: statisticalNames['PERCENTILE.INC'],
  PERCENTRANK: statisticalNames['PERCENTRANK.INC'],
  QUARTILE: statisticalNames['QUARTILE.INC'],
  COVAR: statisticalNames['COVARIANCE.P'],
  CHITEST: statisticalNames['CHISQ.TEST'],
  FTEST: statisticalNames['F.TEST'],
  TTEST: statisticalNames['T.TEST'],
  ZTEST: statisticalNames['Z.TEST'],
} as const satisfies ExcelNames;
