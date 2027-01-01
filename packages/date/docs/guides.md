# @arki/date: guides

Longer how-tos for one topic each. Back to the [README](../README.md).

## Durations

A `Duration` keeps calendar fields (years…days) and exact fields (hours…ns) apart because a day is not always 24 hours and a month is never 30 days. `addDuration`/`subDuration` combine like with like (`P1Y − P2M = P10M`, `PT2H − PT30M = PT1H30M`) and refuse to mix groups of opposite sign (`P1D − PT1H` throws — give it a zoned `relativeTo` through `normalizeDuration`). `humanizeDuration` uses `Intl.NumberFormat` unit style and `Intl.ListFormat` — no `Intl.DurationFormat`, which Node 22 lacks.

## Intervals

```ts
import { intervalLength, splitByUnit, subtract, type Instant, type Interval, type ZonedDateTime } from '@arki/date';

declare const availability: Interval<Instant>;
declare const booking: Interval<Instant>;
declare const shift: Interval<ZonedDateTime>;

const free = subtract(availability, booking); // 0, 1 or 2 pieces
const byDay = [...splitByUnit(shift, 'day')]; // aligned pieces; partial first/last kept
intervalLength(shift, 'hour', { fractional: true });
```

Iteration (`each`, `range`, `splitByUnit`) is lazy and bounded: more than `maxItems` (10 000) throws rather than truncating.

## Testing time

```ts run
import { MockClock } from '@arki/clock';
import { createDateContext } from '@arki/date/fluent';

const clock = new MockClock(new Date('2026-10-09T09:00:00Z'));
const dates = createDateContext({ clock, timeZone: 'Europe/Bucharest', locale: 'ro-RO' });
const deadline = dates.now().add({ hours: 2 });
if (!deadline.isFuture()) throw new Error('two hours from now is in the future');
clock.advance(3 * 60 * 60 * 1000);
if (!deadline.isPast()) throw new Error('three hours later it is past');
```

There is no package-level `setTestNow`: a global test clock leaks across tests and requests. Pass a clock.

## Format tokens

`format(value, pattern)` takes the date-fns v4 Unicode tokens (same output, en-US):

| Field      | Tokens                                          | Field        | Tokens                                    |
| ---------- | ----------------------------------------------- | ------------ | ----------------------------------------- |
| year       | `y` `yy` `yyyy` `yo`, ISO week-year `R` `RRRR`  | hour         | `h` `hh` `H` `HH` `K` `k` (+ `o`)         |
| quarter    | `Q` `QQ` `QQQ` `QQQQ` `Qo`                      | minute / sec | `m` `mm` `s` `ss` (+ `o`)                 |
| month      | `M` `MM` `MMM` `MMMM` `Mo`, stand-alone `L…`    | fraction     | `S` `SS` `SSS` (truncated)                |
| week / day | ISO week `I` `II`, day `d` `dd` `do`, `D` `DDD` | AM/PM        | `a` `aaa` `aaaa` `b` (noon/midnight)      |
| weekday    | `E` `EEEE` `EEEEE`, ISO `i` `iiii` `io`         | zone         | `X` `XX` `XXX` `x…` `O` `OOOO` `z` `zzzz` |
| presets    | `P` `PP` `PPP` `PPPP` `p` `pp` `Pp` `PPpp`      | literal      | `'text'`, `''` for a quote                |

Any other letter throws. Time tokens on a `PlainDate`, and zone tokens on a value without a zone, throw too. For locale-native output use `formatIntl(value, { dateStyle: 'long', locale })`.

## Parsing text

`parse` is the inverse of `format` for the same tokens (no ordinals or presets): the whole text must match, names are matched case-insensitively in the pattern's locale, and bad or impossible text returns an `InvalidDateText` failure. A bad pattern throws.

```ts
import { parseDate, parseDateTime, parseZoned } from '@arki/date';

parseDate('20 May 2026', 'd MMMM yyyy'); // PlainDate 2026-05-20
parseDateTime('2026-05-20 09:30 PM', 'yyyy-MM-dd hh:mm a'); // PlainDateTime
parseZoned('20/05/2026 09:30', 'dd/MM/yyyy HH:mm', 'Europe/Bucharest'); // wall clock in that zone
parseZoned('2026-05-20T09:30+03:00', "yyyy-MM-dd'T'HH:mmxxx", 'UTC'); // exact, shown in UTC
parseDate('nope', 'yyyy-MM-dd'); // InvalidDateText, data.reason 'no_match'
```

For lenient ISO text (`2026-05-20`, `2026-W41-5`, `20260520T1030`) use `parseISO`, which returns an `Instant` (or `InvalidDateText`) and reads zone-less text in `options.timeZone` (runtime zone by default).

## Validating input (`@arki/date/zod`)

Schemas take an ISO string or an already-built value and output the Temporal value, so router inputs infer `string | PlainDate` and handlers receive a `PlainDate`:

```ts
import { z } from 'zod';

import { instantSchema, intervalSchema, plainDateSchema, timeZoneSchema } from '@arki/date/zod';

const input = z.object({
  day: plainDateSchema(),
  stay: intervalSchema(plainDateSchema()),
  seenAt: instantSchema(),
  timeZone: timeZoneSchema(), // canonical IANA id
});
```

`zod` is an optional peer dependency; the subpath is not re-exported from the package root.

## React (`@arki/date/react`)

```ts
import { useNow, useRelativeTime, useToday } from '@arki/date/react';
import type { Instant } from '@arki/date';

declare const user: { timeZone: string };
declare const post: { publishedAt: Instant };

const now = useNow({ every: 1000 }); // Instant, re-read every second
const today = useToday({ timeZone: user.timeZone }); // PlainDate, re-renders only when the date changes
const label = useRelativeTime(post.publishedAt, { numeric: 'auto' }); // "yesterday", refreshed each minute
```

Every hook takes `clock` so tests can drive it with a `MockClock`. The first render reads the clock synchronously, so server and client agree. `react` is an optional peer dependency.

## Sending values over oRPC and SuperJSON (`@arki/date/orpc`)

oRPC and SuperJSON keep `Date` but not Temporal values: without help an `Instant` arrives as a string typed as `Instant`, or as `{}`. Register the codecs on both ends:

```ts
import { RPCLink } from '@orpc/client/fetch';
import SuperJSON from 'superjson';

import { registerTemporalTypes, temporalJsonSerializers } from '@arki/date/orpc';

const link = new RPCLink({ url: 'https://api.example.com/rpc', customJsonSerializers: temporalJsonSerializers }); // web and native clients
registerTemporalTypes(SuperJSON); // where the TanStack Query client dehydrates with SuperJSON
```

The server side uses the same list:

```ts skip="needs @orpc/server and an app router, which this package does not depend on"
import { RPCHandler } from '@orpc/server/fetch';

import { temporalJsonSerializers } from '@arki/date/orpc';

new RPCHandler(appRouter, { customJsonSerializers: temporalJsonSerializers });
```

Values travel as ISO text and are checked on arrival. The codecs use oRPC custom type ids 100–104 (`TEMPORAL_RPC_TYPES`).

## Loaders and server functions (`@arki/date/tanstack`)

TanStack Start sends loader data, server-function results and the SSR payload through seroval, which keeps `Date` but throws on a Temporal value. Register the adapters once in `src/start.ts`:

```ts skip="needs @tanstack/react-start, which this package does not depend on"
import { createStart } from '@tanstack/react-start';

import { temporalSerializationAdapters } from '@arki/date/tanstack';

export const startInstance = createStart(() => ({
  serializationAdapters: temporalSerializationAdapters,
}));
```

Values travel as ISO / RFC 9557 text, so a `ZonedDateTime` keeps its zone and an `Instant` its nanoseconds.

## Pickers and `Date`

`fromDate(d)` keeps the **instant**. `fromPickerDate(d, { basis: 'local' })` keeps the **calendar fields** the picker showed (`new Date(2026, 0, 31)` → `2026-01-31`). They are different on purpose; `toPickerDate` round-trips and returns `NotRepresentable` for a day the zone skipped.


