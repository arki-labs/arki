/**
 * MDETERM in the exact domains: the determinant of fractions, computed on
 * integers. Decimal and Rational share it; float uses LU in doubles.
 */
import type { Rational } from '@arki/math/rational';
import { lcm } from '@arki/math/integer';
import { ratio } from '@arki/math/rational';

import type { ArrayArgument } from '../../arrays.js';

/**
 * The exact determinant of a square array of fractions. Each row is first
 * scaled to integers by the least common multiple of its denominators
 * (det(D·A) = det(A)·Π dᵢ); Bareiss's fraction-free elimination then keeps
 * every entry an integer minor of the matrix, so the digits stay bounded and
 * every division is exact.
 */
export function exactDeterminant(array: ArrayArgument<Rational>): Rational {
  const n = array.rows;
  const entries: bigint[] = [];
  let scale = 1n;
  for (let row = 0; row < n; row++) {
    const values = array.values.slice(row * n, (row + 1) * n);
    const common = values.reduce((multiple, value) => lcm(multiple, value.denominator), 1n);
    for (const value of values) entries.push(value.numerator * (common / value.denominator));
    scale *= common;
  }
  const at = (row: number, column: number): bigint => entries[row * n + column] ?? 0n;
  let sign = 1n;
  let previous = 1n;
  for (let k = 0; k < n - 1; k++) {
    if (at(k, k) === 0n) {
      let pivot = k + 1;
      while (pivot < n && at(pivot, k) === 0n) pivot++;
      if (pivot === n) return ratio(0);
      for (let column = k; column < n; column++) {
        const held = at(k, column);
        entries[k * n + column] = at(pivot, column);
        entries[pivot * n + column] = held;
      }
      sign = -sign;
    }
    for (let row = k + 1; row < n; row++) {
      for (let column = k + 1; column < n; column++) {
        entries[row * n + column] = (at(row, column) * at(k, k) - at(row, k) * at(k, column)) / previous;
      }
    }
    previous = at(k, k);
  }
  return ratio(sign * at(n - 1, n - 1), scale);
}
