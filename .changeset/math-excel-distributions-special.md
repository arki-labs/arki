---
'@arki/math': minor
---

New distributions, shape statistics and Bessel functions, enough for Excel's statistical and engineering functions.

- `@arki/math/distributions`: `gammaDistribution(shape, scale)`, `betaDistribution(a, b, min, max)`, `lognormal(mu, sigma)`, `weibull(shape, scale)`, `hypergeometric(population, successes, draws)` and `negativeBinomial(successes, p)`, each with pdf or pmf, cdf, sf and quantile. The hypergeometric and negative binomial densities use Loader's saddle-point form, so a population in the billions keeps its digits.
- `@arki/math/stats`: `skewness` and `kurtosis` (sample by default, `ddof: 0` for population; Excel `SKEW`, `SKEW.P`, `KURT`), `geometricMean` and `harmonicMean`.
- New entry `@arki/math/special`: `besselJ`, `besselY`, `besselI`, `besselK` of integer order (order first, as in J_n(x)), and `MAX_BESSEL_ORDER`.
- `DiscreteDistribution.quantile(0)` is documented as the support's lower bound (it is above 0 only for `hypergeometric`).

Every new function is measured against mpmath (new fixture `test/reference/fixtures/special.json`; new entries in `distributions.json`) with bounds published in docs/accuracy.md, and checked against Microsoft's documented Excel examples. Excel's own Bessel values are accurate to about 1e-7; ours match mpmath.

no demo impact: no demo uses these functions.
