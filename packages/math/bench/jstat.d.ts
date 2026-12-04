// jstat ships no types: declare only what math.bench.ts calls. It has to live in
// an ambient file, because a module file cannot augment an untyped package.
declare module 'jstat' {
  const jStat: {
    mean(values: readonly number[]): number;
    stdev(values: readonly number[], sample?: boolean): number;
    percentile(values: readonly number[], k: number, exclusive?: boolean): number;
    normal: { cdf(x: number, mean: number, sd: number): number; inv(p: number, mean: number, sd: number): number };
    studentt: { inv(p: number, df: number): number };
    gamma: {
      cdf(x: number, shape: number, scale: number): number;
      inv(p: number, shape: number, scale: number): number;
    };
    beta: { cdf(x: number, a: number, b: number): number; inv(p: number, a: number, b: number): number };
    lognormal: { cdf(x: number, mu: number, sigma: number): number };
    weibull: { cdf(x: number, scale: number, shape: number): number };
    hypgeom: { cdf(k: number, population: number, successes: number, draws: number): number };
    negbin: { cdf(k: number, successes: number, p: number): number };
    skewness(values: readonly number[]): number;
    geomean(values: readonly number[]): number;
  };
  export default jStat;
}
