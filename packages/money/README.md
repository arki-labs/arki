# @arki/money

> Exact money amounts in JavaScript: add, split, convert and format without float mistakes.

`@arki/money` holds an amount and its currency together as whole minor units (`19.99 EUR` is `1999` at 2 decimals), so nothing rounds unless you pass a rounding mode. Use it for prices, totals, taxes and payouts.

`Money<'EUR'>` cannot be added to `Money<'USD'>`: the compiler stops it, and the runtime throws too. The currency table (ISO 4217) ships with the package, so a value has the same decimals on every device. It runs on Node, Bun, Deno, browsers and React Native. Speed and size numbers are in [docs/benchmarks.md](docs/benchmarks.md).

**Contents**

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Observability](#observability)
- [Creating money](#creating-money)
- [Rounding](#rounding)
- [Splitting](#splitting)
- [Currencies](#currencies)
- [Output](#output)
- [Reading what people type](#reading-what-people-type)
- [Converting currencies](#converting-currencies)
- [Payment providers](#payment-providers)
- [Exact steps and several currencies](#exact-steps-and-several-currencies)
- [Validation and databases](#validation-and-databases)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/money
# or: npm install @arki/money
```

`@arki/math` and `@arki/failure` come with it. Install `@arki/math` yourself only when you import it in your own code. `zod` (4.x) and `drizzle-orm` (1.x) are optional peers, used only by `@arki/money/zod` and `@arki/money/drizzle/*`. Nothing else needs setup.

## Quick start

Add, multiply with an explicit rounding mode, and split without losing a cent.

```ts run
import { money, sum } from '@arki/money';

const price = money('19.99', 'EUR');
const total = sum([price, money('5.01', 'EUR')]);
total.toString(); // 25.00 EUR
price.times(3).toString(); // 59.97 EUR
// price.times('1.19') throws RoundingNecessaryError: 23.7881 does not fit
price.times('1.19', 'halfEven').toString(); // 23.79 EUR
money('100', 'EUR').allocate([1, 1, 1]).map(String); // [ '33.34 EUR', '33.33 EUR', '33.33 EUR' ]
// money('1', 'EUR').plus(money('1', 'USD')) is a compile error, and throws CurrencyMismatchError at run time
```

## When not to use this

- You are doing float calculators where cents do not matter (an interest chart, a unit converter). Use `@arki/math` and `formatCurrency`.
- You need a currency outside ISO 4217 as a global registry. Custom currencies are plain objects you pass in; there is no registry.
- You need to track money of one currency in a ledger with its own rounding rules and audit trail. This package is the value type, not the ledger.
- You need locale-aware parsing on Hermes for Apple platforms. `parseMoney` with a `locale` throws there; pass `symbols`.

## Runtime support

Node 20+, Bun, Deno, modern browsers and React Native on Hermes V1. On Hermes for Apple platforms, `parseMoney` with a `locale` throws; pass `symbols` instead. Details and the test table are in [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Each task has a complete section below.

- **Make an amount.** [Creating money](#creating-money): strings are the safest input.
- **Round, or split a bill without losing a cent.** [Rounding](#rounding) and [Splitting](#splitting).
- **Show it, or read what a person typed.** [Output](#output) and [Reading what people type](#reading-what-people-type).
- **Convert currencies.** [Converting currencies](#converting-currencies).
- **Send an amount to Stripe or store it in a database.** [Payment providers](#payment-providers) and [Validation and databases](#validation-and-databases).

## Observability

Pure computation: its Drizzle column types only convert values and run no queries, so no spans or metrics.

## Creating money

| Call                                                | Result                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `money('19.99', 'EUR')`                             | From major units. Strings are the safest input.                                       |
| `money(19.99, 'EUR')`                               | A number is read as written. `0.1 + 0.2` arrives as `0.30000000000000004` and throws. |
| `money('1.005', 'EUR', { rounding: 'halfEven' })`   | Extra digits need a rounding mode.                                                    |
| `money('0.1234', 'EUR', { scale: 4 })`              | Keep more decimals, for unit prices.                                                  |
| `Money.fromMinor(1999, 'EUR')`                      | From cents. Also takes a `bigint` or an integer string, as databases return `BIGINT`. |
| `Money.zero('EUR')`                                 | Zero.                                                                                 |
| `Money.parse('19.99 EUR')` / `Money.fromJSON(json)` | Reads what `toString()` / `toJSON()` write; returns a failure for bad input.          |
| `Money.of(m, 'EUR')`                                | Checks a `Money<string>` is EUR and narrows its type to `Money<'EUR'>`.               |

`money()` also accepts a `Decimal` or a `Rational` from `@arki/math`.

`isMoney(value)` tells you whether an unknown value is a `Money`. It is true for any currency, and it narrows the type to `Money`.

## Rounding

Rounding modes: `up`, `down`, `ceiling`, `floor`, `halfUp`, `halfDown`, `halfEven`, `unnecessary`.

There is no default mode. `times`, `dividedBy`, `percentage`, `toScale` and `roundToStep` return the exact result when it fits, and throw `RoundingNecessaryError` when it does not and no mode was given. `plus`, `minus`, `allocate`, `split` and `sum` are always exact.

Cash rounding is a step, because it is set by each country's law, not by the currency:

```ts
import { money } from '@arki/money';

money('1.025', 'CHF', { scale: 3 }).roundToStep('0.05', 'halfUp'); // 1.050 CHF
```

For a calculation with several steps, round once at the end through `@arki/math`:

```ts
import { ratio } from '@arki/math/rational';
import { money } from '@arki/money';
import { toRational } from '@arki/money/exact';

const price = money('19.99', 'EUR');
const share = toRational(price).times(ratio(1, 3)).plus(ratio(1, 7));
money(share, 'EUR', { rounding: 'halfEven' });
```

## Splitting

`allocate(ratios, { remainder })` and `split(parts, { remainder })` always add back to the whole. Both make at most 10 000 parts: more throws `ResourceLimitError` (`split makes at most 10000 parts`), so one call cannot build an unbounded array. Leftover units go to the parts whose exact share lost the most (`'largest'`, the default), or from the start (`'first'`) or end (`'last'`). A zero ratio never receives a unit. Ratios may be decimals: `allocate(['0.5', '0.25', '0.25'])`.

## Currencies

```ts
import { Currency, money } from '@arki/money';

Currency.of('EUR'); // { code: 'EUR', numeric: '978', scale: 2, iso: true }
Currency.fromNumeric('978'); // EUR
Currency.of('ZZZ'); // throws UnknownCurrencyError (Intl would accept it)
const btc = Currency.custom({ code: 'BTC', scale: 8 });
money('0.00012', btc); // 0.00012000 BTC
```

Custom currencies are not registered globally. Keep the object and pass it where you would pass a code. Codes that ISO defines without decimals (gold `XAU`, test code `XTS`) use 0.

## Output

| Call                                                     | Result                                                  |
| -------------------------------------------------------- | ------------------------------------------------------- |
| `toString()`                                             | `'19.99 EUR'`, locale-free                              |
| `toJSON()`                                               | `{ amount: '19.99', currency: 'EUR' }`                  |
| `toDecimalString()`                                      | `'19.99'`, for `NUMERIC` columns                        |
| `toMinorUnits()` / `toMinorBigInt()` / `toMinorNumber()` | `1999`, for `BIGINT` columns and payment APIs           |
| `toNumber()`                                             | Nearest float, for charts only                          |
| `+price`                                                 | Throws. A `Money` never turns into a float by accident. |

```ts
import { money } from '@arki/money';
import { createMoneyFormatter, formatMoney } from '@arki/money/format';

formatMoney(money('1234.5', 'EUR'), { locale: 'de-DE' }); // '1.234,50 €'
formatMoney(money(-5, 'USD'), { accounting: true }); // '($5.00)'
const de = createMoneyFormatter({ locale: 'de-DE' }); // binds options once, for loops
```

Formatting passes the amount to `Intl` as exact text, so digits past 2^53 survive. If the runtime lacks a feature you asked for (Hermes on iOS lacks some), it throws `UnsupportedFeatureError` instead of printing something else.

## Reading what people type

```ts
import { isMoneyFailure } from '@arki/money';
import { createMoneyParser, parseMoney } from '@arki/money/parse';

parseMoney('1.234,56 €', 'EUR', { locale: 'de-DE' }); // 1234.56 EUR
parseMoney('₹1,23,456.78', 'INR', { locale: 'en-IN' }); // 123456.78 INR
parseMoney('($1,234.56)', 'USD'); // -1234.56 USD
parseMoney('$10', 'CAD'); // 10.00 CAD — you say which currency, so '$' is never guessed
parseMoney('1,23,4', 'USD'); // InvalidMoneyText (money.invalid_text): grouping does not match the locale

const form = createMoneyParser('EUR', { locale: 'de-DE' }); // reads the locale once; UnsupportedLocale for a bad tag
if (!isMoneyFailure(form)) form.parse('12,505 €'); // RoundingNecessary (money.rounding_necessary): too many decimals
```

Separators, digits, minus sign and currency symbols come from `Intl` for the locale. Parsing is strict: wrong grouping, the other locale's decimal separator, two signs, mixed digit scripts or a different currency's symbol return `InvalidMoneyText` instead of being guessed. Text without grouping (`'1234.5'`) is always accepted. On runtimes without `formatToParts` (Hermes on iOS), pass `symbols: { decimal: ',', group: '.' }` instead of a locale.

## Converting currencies

```ts
import { money } from '@arki/money';
import { convert, createConverter, exchangeRate, ratesFrom } from '@arki/money/exchange';

const rates = ratesFrom({ base: 'EUR', rates: { USD: '1.0832', GBP: '0.8571' } });
const fx = createConverter(rates, { inverse: true, via: 'EUR' });
fx.convert(money('1234.56', 'USD'), 'GBP', { rounding: 'halfEven' }); // 976.87 GBP, USD → EUR → GBP rounded once
fx.rate('USD', 'GBP').toString(); // 'USD/GBP 8571/10832'

convert(money(100, 'EUR'), exchangeRate('EUR', 'USD', '1.0832')); // 108.32 USD
```

Rates are exact fractions, never floats, so inverse and cross rates add no error. A conversion rounds once, at the end; converting in two rounded steps above would give 976.86. Reversed rates (`inverse`) and routing through a base currency (`via`) are opt-in, because a bid rate reversed is not an ask rate. There is no network code: fetch rates from wherever you trust and pass them in. Read a fetched table with `parseRates`, which returns `UnknownCurrency`, `InvalidMoneyText` or `InvalidExchangeRate` for a bad entry; `ratesFrom` is the throwing builder for a table written in your code.

## Payment providers

```ts
import { money } from '@arki/money';
import { fromStripeAmount, toStripe, toStripeAmount } from '@arki/money/stripe';

toStripe(money('10.99', 'EUR')); // { amount: 1099, currency: 'eur' }
toStripeAmount(money(5, 'ISK')); // 500 — Stripe sends ISK with two decimals that are always 00
toStripeAmount(money('10.50', 'MGA')); // throws ProviderAmountError — MGA is zero-decimal at Stripe
toStripeAmount(money('10.45', 'HUF'), 'payout'); // throws — HUF payouts must be whole forints
fromStripeAmount(1099, 'usd'); // 10.99 USD; a payload Stripe has no rule for returns ProviderAmount
```

Rules come from docs.stripe.com/currencies, checked on 2026-10-12 (`STRIPE_RULES_VERSION`). Stripe documents no rule for currencies with 3 or 4 decimals, so those throw instead of being guessed. For other providers, describe their units with `toProviderUnits(money, { scale, step })` and `fromProviderUnits` from `@arki/money/provider`.

## Exact steps and several currencies

```ts
import { money } from '@arki/money';
import { MoneyBag } from '@arki/money/bag';
import { createConverter, ratesFrom } from '@arki/money/exchange';
import { RationalMoney } from '@arki/money/rational';

const third = RationalMoney.of(100, 'EUR').dividedBy(3); // '100/3 EUR', no rounding yet
third.plus(third).plus(third).toMoney(); // 100.00 EUR — three rounded thirds would give 99.99
third.times('1.19').toMoney({ rounding: 'halfEven' }); // 39.67 EUR, rounded once

const fx = createConverter(ratesFrom({ base: 'EUR', rates: { USD: '1.0832', GBP: '0.8571' } }), { inverse: true });
const wallet = MoneyBag.of(money('1.07', 'USD'), money('1.06', 'GBP')); // two balances, never one fake total
wallet.convert(fx, 'EUR', { rounding: 'halfEven' }); // 2.22 EUR; rounding each balance first gives 2.23
```

A `RationalMoney` is an exact fraction of major units that keeps its currency, so EUR and USD still cannot mix halfway through a calculation. A `MoneyBag` holds one exact balance per currency and drops zeros.

## Validation and databases

```ts
import { z } from 'zod';

import { money } from '@arki/money';
import { moneyInputSchema, moneySchema } from '@arki/money/zod';

const order = z.object({ total: moneySchema('EUR', { min: money(0, 'EUR') }) });
order.parse({ total: { amount: '19.99', currency: 'EUR' } }).total; // Money<'EUR'>
moneyInputSchema('EUR', { locale: 'de-DE' }).parse('1.234,56 €'); // form field
```

```ts
import { pgTable } from 'drizzle-orm/pg-core';

import { moneyDecimal, moneyJson, moneyMinor } from '@arki/money/drizzle/pg'; // or /drizzle/mysql, /drizzle/sqlite

const prices = pgTable('prices', {
  total: moneyMinor('total', { currency: 'EUR' }), // bigint of cents ↔ Money<'EUR'>
  unit: moneyDecimal('unit', { currency: 'EUR', scale: 4 }), // numeric(19, 4)
  price: moneyJson('price'), // jsonb { amount, currency } ↔ Money in any currency
});
```

| Column         | Postgres        | MySQL / MariaDB | SQLite                               |
| -------------- | --------------- | --------------- | ------------------------------------ |
| `moneyMinor`   | `bigint`        | `bigint`        | `integer`                            |
| `moneyDecimal` | `numeric(p, s)` | `decimal(p, s)` | `text` (SQLite has no exact decimal) |
| `moneyJson`    | `jsonb`         | `json`          | `text`                               |

SQLite drivers usually return numbers, which are exact up to 2^53 minor units. A bigger stored amount throws on read instead of turning into a wrong value; switch the driver to big integers to read it (libSQL `intMode: 'bigint'`, better-sqlite3 `safeIntegers()`).

The schemas take the JSON shape as input, so tRPC and oRPC clients infer what to send. The columns read text from every driver, so no value passes through a float, and writing another currency or a value that needs rounding throws. `zod` (4.x) and `drizzle-orm` (1.x) are optional peer dependencies, used only by their subpaths.

## Failure behaviour

Parsers return, builders throw. No call returns `NaN` or a rounded guess.

Values from outside (typed text, JSON, provider payloads) go through a door that returns the value or an `@arki/failure` value: `Money.parse`, `Money.fromJSON`, `RationalMoney.fromJSON`, `Currency.parse`, `Currency.parseNumeric`, `parseMoney`, `createMoneyParser`, `parseRates`, `fromProviderUnits` and `fromStripeAmount`. Each failure is listed once in `MONEY_FAILURES`; check with `isMoneyFailure(result)` or `InvalidMoneyText.is(result)`, and match on `code`. Failures carry no input text, so they are safe to log or send.

| Code                       | Failure               | Status | What to do                                                  |
| -------------------------- | --------------------- | ------ | ----------------------------------------------------------- |
| `money.invalid_text`       | `InvalidMoneyText`    | 400    | Show the expected format, such as `19.99 EUR`; do not guess |
| `money.invalid_shape`      | `InvalidMoneyShape`   | 400    | Send `{ amount, currency }` as strings                      |
| `money.unknown_currency`   | `UnknownCurrency`     | 400    | Use an ISO 4217 code, or pass your custom currencies        |
| `money.rounding_necessary` | `RoundingNecessary`   | 400    | Ask for fewer decimals, or pass a rounding mode             |
| `money.out_of_range`       | `AmountOutOfRange`    | 400    | Send minor units past 2^53 as a string or bigint            |
| `money.input_too_large`    | `InputTooLarge`       | 413    | Refuse the input; real amounts are far shorter              |
| `money.unsupported_locale` | `UnsupportedLocale`   | 400    | Pass a valid BCP 47 tag, or `symbols`                       |
| `money.provider_amount`    | `ProviderAmount`      | 422    | Check the provider amount; never round it to fit            |
| `money.invalid_rate`       | `InvalidExchangeRate` | 400    | Check the rate feed; every rate is above 0                  |

Builders and arithmetic (`money`, `Money.of`, `Money.fromMinor`, `Currency.of`, `times`, `dividedBy`, `plus`) throw, because their input is your code's. Never pass outside text to a builder.

Every deliberate failure extends `MathError` from `@arki/math`, so one `instanceof` catches both libraries. Money-only errors extend `MoneyError`: `CurrencyMismatchError`, `UnknownCurrencyError`, `ExchangeRateError`, `ProviderAmountError`. Each has a stable `code` and a `remediation`; match on the code, never on the message. The money-only codes are `ARKI_MONEY_E001` (`CurrencyMismatchError`), `E002` (`UnknownCurrencyError`; the bad text is `currencyCode`), `E003` (`ExchangeRateError`) and `E004` (`ProviderAmountError`), also exported as `MONEY_ERROR_CODES`. Shared ones keep their `ARKI_MATH_*` codes: `RoundingNecessaryError`, `DivisionByZeroError`, `InvalidArgumentError`, `NumberFormatError`, `NumericRangeError`, `ResourceLimitError`, `EmptyDataError`, `UnsupportedFeatureError`.

A value of the wrong runtime type throws a `MoneyTypeError`. It is a built-in `TypeError` with a `code` and a `remediation`, and it is not a `MathError`: it means untyped data or a cast reached the call. The codes are in `MONEY_TYPE_ERROR_CODES`: `ARKI_MONEY_E005` (an argument of the wrong type), `E006` (an unknown rounding mode), `E007` (`Money` or `RationalMoney` used as a plain number, such as `+price`) and `E008` (`new Money()` and the other private constructors).

How to handle them:

- **`RoundingNecessaryError`:** the exact result does not fit the scale. Pass a rounding mode, or let a step keep more decimals.
- **`CurrencyMismatchError`:** two currencies met. Convert first with `@arki/money/exchange`.
- **`NumberFormatError` or `InvalidArgumentError` from input:** show the user the bad text and ask again. Do not retry.
- **`ProviderAmountError`:** a provider amount cannot be sent as is (for example a 3-decimal currency on Stripe). Choose another currency or amount.

## Limits

- **Hybrid storage.** `units` is a `number` while it is a safe integer, and a `bigint` beyond that. This is the canonical form, and `-0` never occurs. The change is invisible to callers: the value stays exact.
- **No default rounding.** `times`, `dividedBy`, `percentage`, `toScale` and `roundToStep` return the exact result when it fits and throw `RoundingNecessaryError` when it does not and no mode was given. There is no global rounding setting.
- **Currency decimals come from the shipped ISO 4217 table** (178 currencies, published 2026-09-17), never from `Intl`. A code outside the table is `UnknownCurrencyError`.
- **Money is not frozen.** Freezing costs more than the arithmetic. Do not mutate the fields.
- **SQLite drivers** that return numbers are exact up to 2^53 minor units. A bigger stored amount throws on read.
- **Stripe no longer documents 3-decimal currencies**, so they throw `ProviderAmountError`.

Boundary example: the 2^53 edge changes the storage type, not the value.

```ts run
import { Money } from '@arki/money';

const edge = Money.fromMinor(Number.MAX_SAFE_INTEGER, 'EUR');
const past = edge.plus(Money.fromMinor(1, 'EUR'));
if (typeof edge.units !== 'number') throw new Error('a safe integer must stay a number');
if (typeof past.units !== 'bigint') throw new Error('past 2^53 the units must become a bigint');
if (past.units !== BigInt(Number.MAX_SAFE_INTEGER) + 1n) throw new Error('the sum lost precision');

let threw = false;
try {
  Money.fromMinor(1999, 'EUR').times('1.19');
} catch {
  threw = true; // 23.7881 EUR does not fit 2 decimals and no rounding mode was given
}
if (!threw) throw new Error('an inexact times must throw without a rounding mode');
```

## Public imports

| Import                      | What it gives you                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `@arki/money`               | `Money`, `money`, `Currency`, `factor`, `sum`, `average`, `min`, `max` and the errors. |
| `@arki/money/currency`      | `Currency` alone, for a smaller bundle.                                            |
| `@arki/money/errors`        | The error classes.                                                                 |
| `@arki/money/exact`         | `toDecimal` and `toRational`, the bridges to `@arki/math`.                         |
| `@arki/money/format`        | `formatMoney`, `formatMoneyToParts`, `createMoneyFormatter`.                       |
| `@arki/money/parse`         | `parseMoney` and `createMoneyParser`, for text people type.                        |
| `@arki/money/exchange`      | Exchange rates and conversion: `exchangeRate`, `ratesFrom`, `parseRates`, `convert`, `createConverter`. |
| `@arki/money/provider`      | `toProviderUnits` and `fromProviderUnits` for payment providers.                   |
| `@arki/money/stripe`        | `toStripe`, `toStripeAmount`, `fromStripeAmount`, `stripeRule`.                    |
| `@arki/money/rational`      | `RationalMoney`, an amount with an exact fraction.                                 |
| `@arki/money/bag`           | `MoneyBag`, amounts in several currencies.                                         |
| `@arki/money/zod`           | Zod schemas: `moneySchema`, `anyMoneySchema`, `moneyInputSchema`, `currencyCodeSchema`. |
| `@arki/money/drizzle/pg`    | Drizzle columns for Postgres: `moneyMinor`, `moneyDecimal`, `moneyJson`.           |
| `@arki/money/drizzle/mysql` | The same columns for MySQL.                                                        |
| `@arki/money/drizzle/sqlite`| The same columns for SQLite.                                                       |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map and the rules.
- [Runtime support](docs/runtimes.md) and [Benchmarks](docs/benchmarks.md): where it is tested, and how fast and small it is.
- [llms.txt](llms.txt): the short index for agents.
- [CHANGELOG](CHANGELOG.md): what changed in each version.

## Support

Report a bug or ask a question in the [Arki issue tracker](https://github.com/arki-labs/arki/issues). Include the currency, the operation and the error `code`.

## License

MIT. See [LICENSE](./LICENSE).
