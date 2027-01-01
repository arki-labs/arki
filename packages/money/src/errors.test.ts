import { describe, expect, it } from 'vitest';

import { Currency } from './currency.js';
import {
  CurrencyMismatchError,
  ExchangeRateError,
  MathError,
  MONEY_ERROR_CODES,
  MONEY_TYPE_ERROR_CODES,
  MoneyError,
  MoneyTypeError,
  ProviderAmountError,
  UnknownCurrencyError,
} from './errors.js';
import { createConverter } from './exchange.js';
import { money } from './money.js';
import { RationalMoney } from './rational.js';

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('MoneyError codes', () => {
  it('keeps the four money-only codes stable, so callers can match on them across releases', () => {
    expect(MONEY_ERROR_CODES).toEqual({
      currencyMismatch: 'ARKI_MONEY_E001',
      unknownCurrency: 'ARKI_MONEY_E002',
      exchangeRate: 'ARKI_MONEY_E003',
      providerAmount: 'ARKI_MONEY_E004',
    });
    expect(new ExchangeRateError('x')).toMatchObject({ code: 'ARKI_MONEY_E003' });
    expect(new ProviderAmountError('x')).toMatchObject({ code: 'ARKI_MONEY_E004' });
  });

  it('puts the code and a remediation on a currency mismatch', () => {
    const usd = money('1', 'USD');
    // @ts-expect-error -- Money<'EUR'> and Money<'USD'> do not mix
    const error = caught(() => money('1', 'EUR').plus(usd));
    expect(error).toBeInstanceOf(CurrencyMismatchError);
    expect(error).toMatchObject({ code: 'ARKI_MONEY_E001', left: 'EUR', right: 'USD' });
    expect(error instanceof MoneyError && error.remediation.length > 0).toBe(true);
  });

  it('keeps the offending currency text apart from the error code, so the code stays machine-readable', () => {
    const error = caught(() => Currency.of('ZZZ'));
    expect(error).toBeInstanceOf(UnknownCurrencyError);
    expect(error).toBeInstanceOf(MathError);
    expect(error).toMatchObject({ code: 'ARKI_MONEY_E002', currencyCode: 'ZZZ' });
  });
});

describe('MoneyTypeError codes', () => {
  it('keeps the four type codes stable', () => {
    expect(MONEY_TYPE_ERROR_CODES).toEqual({
      argumentType: 'ARKI_MONEY_E005',
      roundingMode: 'ARKI_MONEY_E006',
      coercion: 'ARKI_MONEY_E007',
      privateConstructor: 'ARKI_MONEY_E008',
    });
  });

  it('codes a value of the wrong type, and stays a TypeError', () => {
    // @ts-expect-error -- plain JavaScript may pass anything
    const amount = caught(() => money(null, 'EUR'));
    expect(amount).toBeInstanceOf(MoneyTypeError);
    expect(amount).toBeInstanceOf(TypeError);
    expect(amount).not.toBeInstanceOf(MathError);
    expect(amount).toMatchObject({ code: 'ARKI_MONEY_E005' });
    expect(amount instanceof MoneyTypeError && amount.remediation.length > 0).toBe(true);
    // @ts-expect-error -- plain JavaScript may pass a number for a currency
    expect(caught(() => money(1, 42))).toMatchObject({ code: 'ARKI_MONEY_E005' });
    // @ts-expect-error -- plain JavaScript may pass a plain object for a rate
    expect(caught(() => createConverter([{ base: 'EUR' }]))).toMatchObject({ code: 'ARKI_MONEY_E005' });
    // @ts-expect-error -- plain JavaScript may pass an object as a ratio
    expect(caught(() => money(10, 'EUR').allocate([{}, 1]))).toMatchObject({ code: 'ARKI_MONEY_E005' });
  });

  it('codes a misspelled rounding mode', () => {
    // @ts-expect-error -- plain JavaScript may misspell the mode
    const error = caught(() => money('19.99', 'EUR').times('1.19', 'halfeven'));
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toMatchObject({ code: 'ARKI_MONEY_E006' });
  });

  it('codes a money value used as a plain number', () => {
    expect(caught(() => +money('19.99', 'EUR'))).toMatchObject({ code: 'ARKI_MONEY_E007' });
    expect(caught(() => +RationalMoney.of('1/3', 'EUR'))).toMatchObject({ code: 'ARKI_MONEY_E007' });
  });

  it('codes a direct call of a private constructor', () => {
    const Ctor: new (...args: unknown[]) => unknown = Object.getPrototypeOf(money(1, 'EUR')).constructor;
    const error = caught(() => new Ctor(1, 2, Currency.of('EUR')));
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toMatchObject({ code: 'ARKI_MONEY_E008' });
  });
});
