import { describe, expect, expectTypeOf, it } from 'vitest';

import { InvalidArgumentError, ResourceLimitError } from './errors.js';
import { MAX_BESSEL_ORDER, besselI, besselJ, besselK, besselY } from './special.js';

describe("Excel's documented examples", () => {
  // Excel's own Bessel values are approximations, good to about 1e-7: its BESSELJ(1.9, 2) page shows
  // 0.329925829 where the true value is 0.3299257276923872 (mpmath, 20 digits). So each case checks
  // the true value to the published bound and Excel's printed value to the 2e-7 Excel itself keeps.
  const cases: [string, number, number, number][] = [
    // https://support.microsoft.com/en-us/office/besseli-function-8d33855c-9a8d-444b-98e0-852267b1c0df
    ['BESSELI(1.5, 1)', besselI(1, 1.5), 0.981_666_428_577_907_6, 0.981_666_428],
    // https://support.microsoft.com/en-us/office/besselj-function-839cb181-48de-408b-9d80-bd02982d94f7
    ['BESSELJ(1.9, 2)', besselJ(2, 1.9), 0.329_925_727_692_387_2, 0.329_925_829],
    // https://support.microsoft.com/en-us/office/besselk-function-606d11bc-06d3-4d53-9ecb-2803e2b90b70
    ['BESSELK(1.5, 1)', besselK(1, 1.5), 0.277_387_800_456_843_8, 0.277_387_804],
    // https://support.microsoft.com/en-us/office/bessely-function-f3a356b3-da89-42c3-8974-2da54d6353a2
    ['BESSELY(2.5, 1)', besselY(1, 2.5), 0.145_918_137_966_785_8, 0.145_918_138],
  ];
  for (const [formula, got, exact, documented] of cases) {
    it(`${formula} is ${exact}; Excel documents ${documented}`, () => {
      expect(Math.abs(got / exact - 1)).toBeLessThan(5e-15);
      expect(Math.abs(got - documented)).toBeLessThan(2e-7);
    });
  }
});

describe('identities that tie the four functions together', () => {
  it('Wronskian J_{n+1}·Y_n − J_n·Y_{n+1} = 2/(πx) across every method region', () => {
    for (const x of [0.3, 1.9, 2.1, 7.5, 24.9, 25.1, 60, 1e4]) {
      for (const n of [0, 1, 5, 30]) {
        const w = besselJ(n + 1, x) * besselY(n, x) - besselJ(n, x) * besselY(n + 1, x);
        expect(Math.abs(w * ((Math.PI * x) / 2) - 1)).toBeLessThan(1e-12);
      }
    }
  });

  it('modified Wronskian I_n·K_{n+1} + I_{n+1}·K_n = 1/x', () => {
    for (const x of [0.01, 1.9, 2.1, 10, 29, 31, 200]) {
      for (const n of [0, 1, 4, 12]) {
        const w = besselI(n, x) * besselK(n + 1, x) + besselI(n + 1, x) * besselK(n, x);
        expect(Math.abs(w * x - 1)).toBeLessThan(1e-13);
      }
    }
  });

  it('negative orders and arguments follow the reflection rules', () => {
    expect(besselJ(-3, 2.5)).toBe(-besselJ(3, 2.5));
    expect(besselJ(-4, 2.5)).toBe(besselJ(4, 2.5));
    expect(besselJ(3, -2.5)).toBe(-besselJ(3, 2.5));
    expect(besselJ(-3, -2.5)).toBe(besselJ(3, 2.5));
    expect(besselY(-3, 2.5)).toBe(-besselY(3, 2.5));
    expect(besselI(-3, 2.5)).toBe(besselI(3, 2.5));
    expect(besselI(3, -2.5)).toBe(-besselI(3, 2.5));
    expect(besselI(2, -2.5)).toBe(besselI(2, 2.5));
    expect(besselK(-3, 2.5)).toBe(besselK(3, 2.5));
  });
});

describe('limits', () => {
  it('at x = 0', () => {
    expect(besselJ(0, 0)).toBe(1);
    expect(besselJ(2, 0)).toBe(0);
    expect(besselI(0, 0)).toBe(1);
    expect(besselI(5, 0)).toBe(0);
    expect(besselY(0, 0)).toBe(-Infinity);
    expect(besselY(-1, 0)).toBe(Infinity);
    expect(besselK(3, 0)).toBe(Infinity);
  });

  it('at infinity', () => {
    expect(besselJ(1, Infinity)).toBe(0);
    expect(besselJ(1, -Infinity)).toBe(0);
    expect(besselY(1, Infinity)).toBe(0);
    expect(besselK(1, Infinity)).toBe(0);
    expect(besselI(1, Infinity)).toBe(Infinity);
    expect(besselI(1, -Infinity)).toBe(-Infinity);
  });

  it('overflow and underflow land on ±Infinity and 0, never NaN', () => {
    expect(besselI(0, 720)).toBe(Infinity);
    expect(besselI(0, 705)).toBeLessThan(Infinity);
    expect(besselK(0, 760)).toBe(0);
    expect(besselK(0, 700)).toBeGreaterThan(0);
    expect(besselY(500, 0.01)).toBe(-Infinity);
    expect(besselK(500, 0.01)).toBe(Infinity);
    expect(besselJ(500, 0.01)).toBe(0);
    expect(Object.is(besselJ(1, 1e-320), 0) || besselJ(1, 1e-320) > 0).toBe(true);
  });

  it('never returns -0', () => {
    expect(Object.is(besselJ(3, -1e-200), -0)).toBe(false);
    expect(Object.is(besselI(3, -1e-200), -0)).toBe(false);
  });
});

describe('errors', () => {
  it('rejects a non-integer, unsafe or too large order', () => {
    expect(() => besselJ(1.5, 1)).toThrow(InvalidArgumentError);
    expect(() => besselY(Number.NaN, 1)).toThrow(InvalidArgumentError);
    expect(() => besselI(2 ** 60, 1)).toThrow(InvalidArgumentError);
    expect(() => besselK(MAX_BESSEL_ORDER + 1, 1)).toThrow(ResourceLimitError);
    expect(() => besselJ(-MAX_BESSEL_ORDER - 1, 1)).toThrow(ResourceLimitError);
    expect(besselJ(MAX_BESSEL_ORDER, 1e6)).toBeTypeOf('number');
  });

  it('rejects NaN and negative x where the function is complex', () => {
    expect(() => besselJ(0, Number.NaN)).toThrow(InvalidArgumentError);
    expect(() => besselY(0, -1)).toThrow(InvalidArgumentError);
    expect(() => besselK(0, -1)).toThrow(InvalidArgumentError);
  });

  it('rejects non-numbers', () => {
    // @ts-expect-error -- a string is not an order
    expect(() => besselJ('1', 1)).toThrow(TypeError);
    // @ts-expect-error -- a string is not an argument
    expect(() => besselK(1, '1')).toThrow(TypeError);
  });
});

describe('types', () => {
  it('take two numbers and return a number', () => {
    expectTypeOf(besselJ).toEqualTypeOf<(n: number, x: number) => number>();
    expectTypeOf(besselY).toEqualTypeOf<(n: number, x: number) => number>();
    expectTypeOf(besselI).toEqualTypeOf<(n: number, x: number) => number>();
    expectTypeOf(besselK).toEqualTypeOf<(n: number, x: number) => number>();
    expectTypeOf<typeof MAX_BESSEL_ORDER>().toEqualTypeOf<100_000>();
  });
});
