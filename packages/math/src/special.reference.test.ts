/**
 * Bessel functions against mpmath at 40 digits (fixtures/special.json, built by
 * test/reference/gen_special.py).
 *
 * J and Y oscillate, so near each of their zeros no method keeps relative
 * accuracy; their error is measured against the modulus
 * M_n(x) = √(J_n(x)² + Y_n(x)²), the size of the wave at x. Where the function
 * is monotone (x below the order) M equals |Y| and that is plain relative
 * accuracy. I and K are positive and monotone: plain relative error. These are
 * the bounds the README's accuracy table publishes.
 */
import { describe, expect, it } from 'vitest';

import fixture from '../test/reference/fixtures/special.json' with { type: 'json' };
import { besselI, besselJ, besselK, besselY } from './special.js';

const FUNCTIONS: Record<string, (n: number, x: number) => number> = { besselJ, besselY, besselI, besselK };

/** Published guarantees (README "Accuracy"): error / scale at the worst point. */
const BOUNDS: Record<string, number> = { besselJ: 3e-15, besselY: 8e-15, besselI: 5e-15, besselK: 2e-13 };

describe('Bessel functions against mpmath', () => {
  it('has a published bound for every reference group, and a reference group for every bound', () => {
    expect(fixture.entries.map(entry => entry.name).toSorted()).toEqual(Object.keys(BOUNDS).toSorted());
  });

  for (const entry of fixture.entries) {
    const bound = BOUNDS[entry.name] ?? 0;
    it(`${entry.name}: ≤ ${bound} of the scale`, () => {
      const f = FUNCTIONS[entry.name];
      if (!f) throw new Error(`no function ${entry.name}`);
      let error = 0;
      let at = '';
      for (const [n = Number.NaN, x = Number.NaN, want = Number.NaN, scale = Number.NaN] of entry.points) {
        const got = f(n, x);
        const e = want === 0 ? Math.abs(got) : Math.abs(got - want) / scale;
        if (!(e <= error)) {
          error = Number.isNaN(e) ? Infinity : e;
          at = `${entry.name}(${n}, ${x}): got ${got}, want ${want}`;
        }
      }
      expect(entry.points.length).toBeGreaterThan(100);
      expect(error <= bound, `max error ${error.toExponential(2)} at ${at}`).toBe(true);
    });
  }
});
