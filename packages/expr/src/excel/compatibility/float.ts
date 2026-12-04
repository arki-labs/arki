/**
 * Float implementations of the compatibility functions. The type requires one for every name.
 *
 * Each old name calls its modern twin from `statistical/float.ts`, so the two
 * cannot drift. Only the argument shape differs: a name without the
 * `cumulative` flag fixes it (NORMSDIST, LOGNORMDIST and BETADIST are the
 * cumulative distribution; HYPGEOMDIST and NEGBINOMDIST the probability mass),
 * and TDIST picks the tail. An error names the twin that raised it.
 */
import { ExcelError } from '../errors.js';
import { statisticalFloat } from '../statistical/float.js';
import type { FloatTable } from '../tables.js';
import type { compatibilityNames } from './names.js';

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
  if (count === 1) return statisticalFloat['T.DIST.RT'](x, df);
  if (count === 2) return statisticalFloat['T.DIST.2T'](x, df);
  throw new ExcelError('#NUM!', `TDIST needs tails of 1 or 2, got ${tails}`);
}

export const compatibilityFloat: FloatTable<typeof compatibilityNames> = {
  STDEV: statisticalFloat['STDEV.S'],
  STDEVP: statisticalFloat['STDEV.P'],
  VAR: statisticalFloat['VAR.S'],
  VARP: statisticalFloat['VAR.P'],
  MODE: statisticalFloat['MODE.SNGL'],
  NORMDIST: statisticalFloat['NORM.DIST'],
  NORMINV: statisticalFloat['NORM.INV'],
  NORMSDIST: z => statisticalFloat['NORM.S.DIST'](z, CUMULATIVE),
  NORMSINV: statisticalFloat['NORM.S.INV'],
  TDIST: tDist,
  TINV: statisticalFloat['T.INV.2T'],
  CHIDIST: statisticalFloat['CHISQ.DIST.RT'],
  CHIINV: statisticalFloat['CHISQ.INV.RT'],
  FDIST: statisticalFloat['F.DIST.RT'],
  FINV: statisticalFloat['F.INV.RT'],
  BETADIST: (x, alpha, beta, ...bounds) => statisticalFloat['BETA.DIST'](x, alpha, beta, CUMULATIVE, ...bounds),
  BETAINV: statisticalFloat['BETA.INV'],
  BINOMDIST: statisticalFloat['BINOM.DIST'],
  CRITBINOM: statisticalFloat['BINOM.INV'],
  EXPONDIST: statisticalFloat['EXPON.DIST'],
  GAMMADIST: statisticalFloat['GAMMA.DIST'],
  GAMMAINV: statisticalFloat['GAMMA.INV'],
  LOGINV: statisticalFloat['LOGNORM.INV'],
  LOGNORMDIST: (x, center, deviation) => statisticalFloat['LOGNORM.DIST'](x, center, deviation, CUMULATIVE),
  NEGBINOMDIST: (failures, successes, p) => statisticalFloat['NEGBINOM.DIST'](failures, successes, p, MASS),
  HYPGEOMDIST: (sampleS, sample, populationS, population) =>
    statisticalFloat['HYPGEOM.DIST'](sampleS, sample, populationS, population, MASS),
  POISSON: statisticalFloat['POISSON.DIST'],
  WEIBULL: statisticalFloat['WEIBULL.DIST'],
  CONFIDENCE: statisticalFloat['CONFIDENCE.NORM'],
};
