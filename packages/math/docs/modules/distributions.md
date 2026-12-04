Back to the [README](../../README.md#documentation).

# @arki/math/distributions

Each factory returns an immutable object with `cdf`, `quantile`
and `pdf` or `pmf`, plus `mean` and `variance` (`undefined` where the moment
does not exist, `Infinity` where it diverges). Parameters are validated up
front; nothing returns `NaN`.

```ts
import { binomial, chiSquare, fisherF, noncentralT, normal, poisson, standardNormal, studentT } from '@arki/math/distributions';

normal().quantile(0.975); // 1.959963984540054
standardNormal.cdf(1.96); // 0.9750021048517795   N(0, 1), built once and shared
normal(100, 15).cdf(130); // 0.9772498680518208
studentT(10).quantile(0.975); // 2.2281388519862744
chiSquare(1).quantile(0.95); // 3.841458820694124
fisherF(3, 10).cdf(3.708265); // ≈ 0.95
noncentralT(10, 1).cdf(2); // 0.8076115625 — power analysis without jstat
binomial(10, 0.5).pmf(5); // 0.24609375
poisson(3).cdf(2); // 0.42319008112684353
```

Six more cover the rest of Excel's statistical distributions. Each comment
names the Excel call it matches, so a sheet formula maps over directly:

```ts
import { betaDistribution, gammaDistribution, hypergeometric, lognormal, negativeBinomial, weibull } from '@arki/math/distributions';

gammaDistribution(9, 2).cdf(10.00001131); // 0.06809400386978708   GAMMA.DIST(x, 9, 2, TRUE): shape, scale
gammaDistribution(9, 2).quantile(0.068094); // 10.000011191437185   GAMMA.INV
betaDistribution(8, 10, 1, 3).cdf(2); // 0.6854705810546873   BETA.DIST(2, 8, 10, TRUE, 1, 3): bounds last
lognormal(3.5, 1.2).cdf(4); // 0.0390835557068005   LOGNORM.DIST: mean and sd of ln X
weibull(20, 100).cdf(105); // 0.9295813900692769   WEIBULL.DIST(x, shape, scale, TRUE)
hypergeometric(20, 8, 4).pmf(1); // 0.36326109391124883   HYPGEOM.DIST(1, 4, 8, 20, FALSE): population, marked, draws
negativeBinomial(5, 0.25).cdf(10); // 0.31351405847817515   NEGBINOM.DIST(10, 5, 0.25, TRUE): failures before the 5th success
```

`gammaDistribution` and `betaDistribution` carry the longer name because
`gamma` and `beta` are the special functions. `betaDistribution(a, b, min, max)`
lives on `[min, max]` (default `[0, 1]`). `negativeBinomial` takes a fractional
number of successes too (the Pólya form). The hypergeometric and negative
binomial densities use Loader's saddle-point form, so a population in the
billions keeps its digits. A discrete `quantile(0)` is the lowest value the
support holds, which for `hypergeometric` can be above 0.

For p-values, use the survival function instead of `1 - cdf(x)` — the
subtraction loses the tail: `1 - normal().cdf(9)` is `0`, while
`normal().sf(9)` is `1.13e-19`. Discrete `quantile(p)` is exactly "the
smallest `k` with `cdf(k) ≥ p`".

The special functions underneath — `erf`, `erfc`, `erfInv`, `gamma`, `gammaLn`, `beta`, `betaLn`,
`regularizedGammaP`, `regularizedBeta` — are exported too; the Bessel functions are in
[special](special.md). Every one of them, and every
distribution method, is measured against mpmath far into the tails; the bounds are in
[Accuracy](../accuracy.md).
