/**
 * Every failure this package raises on purpose extends `MathError` from
 * `@arki/math`, so one `instanceof MathError` catches both libraries. The
 * money-only failures also extend `MoneyError`. Wrong runtime types (a number
 * where a `Money` was required, or `money + 1`) throw a {@link MoneyTypeError}:
 * a built-in `TypeError` that carries a code too. Nothing here returns `NaN` or
 * `null` as a hidden failure channel.
 *
 * Each class carries a stable `code` and a one-sentence `remediation`. Match
 * on the code, never on the message. The money-only codes are listed in
 * {@link MONEY_ERROR_CODES} and {@link MONEY_TYPE_ERROR_CODES}; the shared
 * classes keep their `ARKI_MATH_*` codes.
 */

import { MathError } from '@arki/math/errors';

export {
  DivisionByZeroError,
  EmptyDataError,
  InvalidArgumentError,
  MathError,
  NumberFormatError,
  NumericRangeError,
  ResourceLimitError,
  RoundingNecessaryError,
  UnsupportedFeatureError,
} from '@arki/math/errors';

/** Stable error codes of the failures that only `@arki/money` raises. */
export const MONEY_ERROR_CODES = {
  /**
   * Two amounts in different currencies were combined or compared.
   *
   * @fix Convert both amounts to one currency first with `@arki/money/exchange`, then combine them.
   * @verify cd packages/money && bun run vitest run src/errors.test.ts
   */
  currencyMismatch: 'ARKI_MONEY_E001',
  /**
   * The currency code is not in the ISO 4217 table and no custom currency was given.
   *
   * @fix Use an ISO 4217 code, or pass a `Currency.custom({ code, scale })` object instead of a code.
   * @verify cd packages/money && bun run vitest run src/errors.test.ts
   */
  unknownCurrency: 'ARKI_MONEY_E002',
  /**
   * No exchange rate is known for the pair, or a rate is invalid.
   *
   * @fix Pass a rate for the pair, or opt in to `inverse` or `via` on the converter. Rates must be positive.
   * @verify cd packages/money && bun run vitest run src/exchange.test.ts
   */
  exchangeRate: 'ARKI_MONEY_E003',
  /**
   * An amount cannot be expressed in a payment provider's units.
   *
   * @fix Round the amount to the provider's step first, or choose a currency the provider documents.
   * @verify cd packages/money && bun run vitest run src/stripe.test.ts
   */
  providerAmount: 'ARKI_MONEY_E004',
} as const;

/** The code of a {@link MoneyError} raised by `@arki/money` itself. */
export type MoneyErrorCode = (typeof MONEY_ERROR_CODES)[keyof typeof MONEY_ERROR_CODES];

/** Base class of the failures that only money can have. */
export abstract class MoneyError extends MathError {}

/** Two amounts in different currencies were combined or compared. */
export class CurrencyMismatchError extends MoneyError {
  readonly code = MONEY_ERROR_CODES.currencyMismatch;
  readonly remediation = 'Convert both amounts to one currency first, for example with an exchange rate.';
  /** Code of the currency on the left-hand side. */
  readonly left: string;
  /** Code of the currency on the right-hand side. */
  readonly right: string;

  constructor(left: string, right: string) {
    super(
      left === right
        ? `Cannot combine two different definitions of ${left}; they disagree on the number of decimals`
        : `Cannot combine ${left} with ${right}`,
    );
    this.left = left;
    this.right = right;
  }
}

/** The code is not in the shipped ISO 4217 table and no custom currency was supplied for it. */
export class UnknownCurrencyError extends MoneyError {
  readonly code = MONEY_ERROR_CODES.unknownCurrency;
  readonly remediation = 'Use a three-letter ISO 4217 code, or create the currency with Currency.custom().';
  /** The currency code that was not found. */
  readonly currencyCode: string;

  constructor(code: string) {
    super(
      `Unknown currency ${JSON.stringify(code)}. ISO 4217 codes are three upper-case letters; ` +
        'for anything else create one with Currency.custom()',
    );
    this.currencyCode = code;
  }
}

/** No exchange rate is known for the pair, or a rate is invalid (zero, negative, conflicting). */
export class ExchangeRateError extends MoneyError {
  readonly code = MONEY_ERROR_CODES.exchangeRate;
  readonly remediation = 'Add a positive rate for the pair to the exchange table, or fix the conflicting rates.';
}

/** An amount cannot be expressed in a payment provider's units (fraction it does not accept, wrong step, unsupported currency). */
export class ProviderAmountError extends MoneyError {
  readonly code = MONEY_ERROR_CODES.providerAmount;
  readonly remediation = 'Round the amount to a step the provider accepts, or use a currency the provider supports.';
}

/**
 * Stable codes of the {@link MoneyTypeError}s `@arki/money` throws when a value has the wrong runtime type. The types
 * stop all of these at compile time, so each one means untyped data or a cast reached the call.
 */
export const MONEY_TYPE_ERROR_CODES = {
  /**
   * An argument has the wrong runtime type: an amount that is not a number, string, bigint, `Decimal`, `Rational` or
   * `Factor`, a ratio that is not a number, bigint or decimal string, a currency that is not a code or a `Currency`,
   * or a converter rate that is not an `ExchangeRate`.
   *
   * @fix Pass the type the signature names. Read outside data with `Money.parse`, `parseMoney` or `Currency.parse` first.
   * @verify cd packages/money && bun run vitest run src/errors.test.ts
   */
  argumentType: 'ARKI_MONEY_E005',
  /**
   * The rounding mode is not one of the known names (a misspelling such as `'halfeven'`).
   *
   * @fix Pass one of `'halfEven'`, `'halfUp'`, `'halfDown'`, `'up'`, `'down'`, `'ceiling'`, `'floor'` or `'unnecessary'`.
   * @verify cd packages/money && bun run vitest run src/errors.test.ts
   */
  roundingMode: 'ARKI_MONEY_E006',
  /**
   * A `Money` or `RationalMoney` was used as a plain number (`price + 1`, `+third`).
   *
   * @fix Use the methods (`.plus()`, `.times()`, ...), or convert on purpose with `toDecimalString()`, `toMinorUnits()`, `toNumber()` or `toMoney()`.
   * @verify cd packages/money && bun run vitest run src/errors.test.ts
   */
  coercion: 'ARKI_MONEY_E007',
  /**
   * `new Money()`, `new Currency()`, `new Factor()`, `new ExchangeRate()`, `new RationalMoney()` or `new MoneyBag()`
   * was called directly. Their constructors are private.
   *
   * @fix Build values with `money()`, `Currency.of()`, `factor()`, `exchangeRate()`, `RationalMoney.of()` or `MoneyBag.of()`.
   * @verify cd packages/money && bun run vitest run src/errors.test.ts
   */
  privateConstructor: 'ARKI_MONEY_E008',
} as const;

/** The code of a {@link MoneyTypeError}. */
export type MoneyTypeErrorCode = (typeof MONEY_TYPE_ERROR_CODES)[keyof typeof MONEY_TYPE_ERROR_CODES];

/** What to do about each {@link MoneyTypeErrorCode}, in one sentence. */
const TYPE_REMEDIATION: Readonly<Record<MoneyTypeErrorCode, string>> = {
  ARKI_MONEY_E005: 'Pass the type the signature names, and read outside data with a parse function first.',
  ARKI_MONEY_E006: "Pass a known rounding mode such as 'halfEven'.",
  ARKI_MONEY_E007: 'Use the value methods, or convert on purpose with toDecimalString() or toNumber().',
  ARKI_MONEY_E008: 'Build the value with its factory function instead of new.',
};

/**
 * A value of the wrong runtime type reached `@arki/money`. It extends the built-in `TypeError`, so
 * `instanceof TypeError` still holds, and carries a stable `code` and a one-sentence `remediation`.
 * It is not a {@link MoneyError}: a wrong type is a bug in the caller, never a money outcome.
 */
export class MoneyTypeError extends TypeError {
  /** Stable machine-readable code, one of {@link MONEY_TYPE_ERROR_CODES}. */
  readonly code: MoneyTypeErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: MoneyTypeErrorCode, message: string) {
    super(message);
    this.name = 'MoneyTypeError';
    this.code = code;
    this.remediation = TYPE_REMEDIATION[code];
  }
}
