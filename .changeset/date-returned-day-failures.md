---
'@arki/date': minor
---

A day that does not exist is now a returned failure, not a throw. `toPickerDate` returns `NotRepresentable` (`date.not_representable`) when the zone skipped the day, and `nthWeekdayOfMonth` returns `NoSuchDay` (`date.no_such_day`) when the month has no such day. Both are exported from the root, with `NotRepresentableData` and `NoSuchDayData`. The thrown codes they replace, `ARKI_DATE_E020` and `ARKI_DATE_E023`, are removed from `DATE_ERROR_CODES`. `lastWeekdayOfMonth` still returns a `PlainDate`. The oRPC and SuperJSON codecs still throw on a bad wire value, as oRPC's contract asks; text of the wrong type now throws a coded `DateError` (`ARKI_DATE_E021`). Type tests no longer land in `dist`. See `docs/upgrades/0.5.5-to-0.6.0.md`.

no demo impact: no demo calls `toPickerDate` or `nthWeekdayOfMonth`.
