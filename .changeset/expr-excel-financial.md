---
'@arki/expr': minor
---

The 22 financial functions of the `excel` language: PV, FV, PMT, NPER, IPMT, PPMT, CUMIPMT, CUMPRINC, RATE, ISPMT, NPV, EFFECT, NOMINAL, PDURATION, RRI, SLN, SYD, DB, DDB, VDB, DOLLARDE and DOLLARFR.

- One time-value-of-money equation on Excel's sign rule (money paid out is negative; `type` other than 0 is the start of the period) runs through PV, FV, PMT, NPER, IPMT, PPMT, CUMIPMT, CUMPRINC and RATE. NPV discounts its first value one period; DB rounds its rate to 3 places, as Microsoft documents.
- Float implements all 22. Decimal implements all but RATE, on exact fractions rounded once to the context: a fractional power or a logarithm rounds from 20 guard digits (and reports `exact: false`) unless the answer comes out exact. Rational implements the five with an exact answer for every input: SLN, SYD, ISPMT, DOLLARDE, DOLLARFR. The rest are `not-in-domain` there.
- RATE runs Newton from the guess, then a bracketed bisection. Where Excel's 20 Newton steps give #NUM! but a rate exists, it returns that rate (a documented difference).
- VDB walks at most 100 000 periods per call; past that it is over the `steps` budget.

no docs impact: the Excel docs land with slice S7. no demo impact: no demo uses the Excel entries.
