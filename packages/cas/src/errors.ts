/**
 * The codes a {@link CasError} carries: one per reason a cas verb rejects its input. This object is the one
 * list; `CasErrorCode` is derived from it, and `arki-error-index` reads each entry's JSDoc.
 * Internal module: the public names are re-exported by `index.ts`.
 */

/** Every `CasError` code, keyed by a camelCase name. The values are the codes apps match on and translate by. */
export const CAS_ERROR_CODES = {
  /**
   * The input calls a function the verb has no rule for (`derivative` of `gamma(x)`), or holds an array constant.
   *
   * @fix Remove the function at `span`, or compute this case numerically.
   * @verify cd packages/cas && bun run vitest run src/derivative.test.ts src/simplify.test.ts
   */
  unsupportedFunction: 'unsupported-function',
  /**
   * `derivative` met a function with jumps (`floor`, `ceil`, `round`, `sign`, ...), which has no derivative there.
   *
   * @fix Differentiate where the input is differentiable.
   * @verify cd packages/cas && bun run vitest run src/derivative.test.ts
   */
  notDifferentiable: 'not-differentiable',
  /**
   * The input holds a value outside the reals, such as `i`. Version 0.x is real-only.
   *
   * @fix Remove the value at `span`; cas works over the reals.
   * @verify cd packages/cas && bun run vitest run src/polynomial.test.ts
   */
  notInDomain: 'not-in-domain',
  /**
   * The `variable` argument is not a name, or it names a constant or function of the language (`pi`, `sin`).
   *
   * @fix Pass a name that is not a constant or function of the language.
   * @verify cd packages/cas && bun run vitest run src/polynomial.test.ts src/derivative.test.ts
   */
  badVariable: 'bad-variable',
  /**
   * `polynomialIn` got an input that is not a rational function: it holds a function call or a non-integer power.
   *
   * @fix Pass an input built from + - * / and integer powers only.
   * @verify cd packages/cas && bun run vitest run src/polynomial.test.ts
   */
  notRational: 'not-rational',
  /**
   * `factor` or `gcd` got a quotient, or a function of the variable, where it needs a polynomial.
   *
   * @fix Pass a polynomial: no division by the variable and no function of it at `span`.
   * @verify cd packages/cas && bun run vitest run src/polynomial.test.ts src/factor.test.ts
   */
  notPolynomial: 'not-polynomial',
  /**
   * `factor` or `gcd` got a constant with no zero test, such as `sqrt(2)`: cas tests zero only for rationals, π and e.
   *
   * @fix Replace the constant at `span` with a name.
   * @verify cd packages/cas && bun run vitest run src/polynomial.test.ts src/factor.test.ts
   */
  unsupportedConstant: 'unsupported-constant',
} as const;
