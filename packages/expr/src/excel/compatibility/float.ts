/**
 * Float implementations of the compatibility functions. The type requires one for every name.
 *
 * Each old name calls its modern twin from `statistical/float.ts`, so the two
 * cannot drift. Only the argument shape differs: a name without the
 * `cumulative` flag fixes it (NORMSDIST, LOGNORMDIST and BETADIST are the
 * cumulative distribution; HYPGEOMDIST and NEGBINOMDIST the probability mass),
 * and TDIST picks the tail. The list names (STDEV, VAR, MODE, …) and the
 * array names (PERCENTILE, QUARTILE, COVAR, TTEST, …) take the twin's array
 * arguments unchanged. An error names the old function the formula
 * called, never the twin (`renamed.ts`).
 */
import type { ArrayFunction } from '../../arrays.js';
import { ExcelError } from '../errors.js';
import type { FloatFunction } from '../../float.js';
import { statisticalFloat } from '../statistical/float.js';
import type { FloatTable } from '../tables.js';
import type { compatibilityNames } from './names.js';
import { renamed } from './renamed.js';

type OldName = Extract<keyof typeof compatibilityNames, string>;
type TwinName = keyof typeof statisticalFloat;
/** The twins that take plain numbers; the others take array constants. */
type ScalarTwin = {
  [Name in TwinName]: (typeof statisticalFloat)[Name] extends FloatFunction ? Name : never;
}[TwinName];
type ArrayTwin = Exclude<TwinName, ScalarTwin>;

/** The twin under the old name: same arguments, errors named for `old`. */
function alias(old: OldName, twin: ScalarTwin): FloatFunction {
  return renamed(statisticalFloat[twin], old, twin);
}

/** An array twin under the old name: same array arguments, errors named for `old`. */
function arrayAlias(old: OldName, twin: ArrayTwin): ArrayFunction<number> {
  return { arrays: renamed(statisticalFloat[twin].arrays, old, twin) };
}

/** An adapter around the twin, with the twin's errors named for `old`. */
function adapted(old: OldName, twin: ScalarTwin, call: FloatFunction): FloatFunction {
  return renamed(call, old, twin);
}

const rightTail = alias('TDIST', 'T.DIST.RT');
const twoTails = alias('TDIST', 'T.DIST.2T');

const CUMULATIVE = 1;
const MASS = 0;

/**
 * Excel TDIST(x, degrees_freedom, tails): T.DIST.RT for one tail, T.DIST.2T for
 * two. Unlike T.DIST.RT, it rejects a negative x (`#NUM!`); `tails` is
 * truncated, and any value but 1 or 2 is `#NUM!`.
 */
function tDist(x: number, df: number, tails: number): number {
  if (!(x >= 0)) throw new ExcelError('#NUM!', `TDIST needs x >= 0, got ${x}`);
  const count = Math.trunc(tails);
  if (count === 1) return rightTail(x, df);
  if (count === 2) return twoTails(x, df);
  throw new ExcelError('#NUM!', `TDIST needs tails of 1 or 2, got ${tails}`);
}

export const compatibilityFloat: FloatTable<typeof compatibilityNames> = {
  STDEV: arrayAlias('STDEV', 'STDEV.S'),
  STDEVP: arrayAlias('STDEVP', 'STDEV.P'),
  VAR: arrayAlias('VAR', 'VAR.S'),
  VARP: arrayAlias('VARP', 'VAR.P'),
  MODE: arrayAlias('MODE', 'MODE.SNGL'),
  NORMDIST: alias('NORMDIST', 'NORM.DIST'),
  NORMINV: alias('NORMINV', 'NORM.INV'),
  NORMSDIST: adapted('NORMSDIST', 'NORM.S.DIST', z => statisticalFloat['NORM.S.DIST'](z, CUMULATIVE)),
  NORMSINV: alias('NORMSINV', 'NORM.S.INV'),
  TDIST: tDist,
  TINV: alias('TINV', 'T.INV.2T'),
  CHIDIST: alias('CHIDIST', 'CHISQ.DIST.RT'),
  CHIINV: alias('CHIINV', 'CHISQ.INV.RT'),
  FDIST: alias('FDIST', 'F.DIST.RT'),
  FINV: alias('FINV', 'F.INV.RT'),
  BETADIST: adapted('BETADIST', 'BETA.DIST', (x, alpha, beta, ...bounds) =>
    statisticalFloat['BETA.DIST'](x, alpha, beta, CUMULATIVE, ...bounds),
  ),
  BETAINV: alias('BETAINV', 'BETA.INV'),
  BINOMDIST: alias('BINOMDIST', 'BINOM.DIST'),
  CRITBINOM: alias('CRITBINOM', 'BINOM.INV'),
  EXPONDIST: alias('EXPONDIST', 'EXPON.DIST'),
  GAMMADIST: alias('GAMMADIST', 'GAMMA.DIST'),
  GAMMAINV: alias('GAMMAINV', 'GAMMA.INV'),
  LOGINV: alias('LOGINV', 'LOGNORM.INV'),
  LOGNORMDIST: adapted('LOGNORMDIST', 'LOGNORM.DIST', (x, center, deviation) =>
    statisticalFloat['LOGNORM.DIST'](x, center, deviation, CUMULATIVE),
  ),
  NEGBINOMDIST: adapted('NEGBINOMDIST', 'NEGBINOM.DIST', (failures, successes, p) =>
    statisticalFloat['NEGBINOM.DIST'](failures, successes, p, MASS),
  ),
  HYPGEOMDIST: adapted('HYPGEOMDIST', 'HYPGEOM.DIST', (sampleS, sample, populationS, population) =>
    statisticalFloat['HYPGEOM.DIST'](sampleS, sample, populationS, population, MASS),
  ),
  POISSON: alias('POISSON', 'POISSON.DIST'),
  WEIBULL: alias('WEIBULL', 'WEIBULL.DIST'),
  CONFIDENCE: alias('CONFIDENCE', 'CONFIDENCE.NORM'),
  PERCENTILE: arrayAlias('PERCENTILE', 'PERCENTILE.INC'),
  PERCENTRANK: arrayAlias('PERCENTRANK', 'PERCENTRANK.INC'),
  QUARTILE: arrayAlias('QUARTILE', 'QUARTILE.INC'),
  COVAR: arrayAlias('COVAR', 'COVARIANCE.P'),
  CHITEST: arrayAlias('CHITEST', 'CHISQ.TEST'),
  FTEST: arrayAlias('FTEST', 'F.TEST'),
  TTEST: arrayAlias('TTEST', 'T.TEST'),
  ZTEST: arrayAlias('ZTEST', 'Z.TEST'),
};
