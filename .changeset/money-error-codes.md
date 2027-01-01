---
'@arki/money': patch
---

Every wrong-type throw now has a stable code. It is a `MoneyTypeError`, which is still a `TypeError`: `ARKI_MONEY_E005` (wrong argument type), `E006` (unknown rounding mode), `E007` (money used as a plain number) and `E008` (private constructor called). The codes are exported as `MONEY_TYPE_ERROR_CODES`. An internal check in `format` now uses `invariant` from `@arki/failure`. `src/laws.test-d.ts` proves the laws the types hold (6, 8 and 9).

no demo impact: only the class and code of errors thrown for wrong runtime types change; every `instanceof TypeError` check still holds.
