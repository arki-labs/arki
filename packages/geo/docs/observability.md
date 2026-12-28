# Observability: @arki/geo

Spans from `@arki/geo/geocoding` (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                                                                                 | When                                                                          | Attributes                                                                                                    |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `geo.geocode`, `geo.reverse_geocode`                                                 | each lookup                                                                   | `geo.cache` (`hit`, `miss` or `off`), `geo.provider` of the provider that answered, `failure.code` on failure |
| `geo.<provider>.geocode`, `geo.<provider>.reverse_geocode` (`geo.nominatim.geocode`) | each provider call, under the lookup; a fallback makes one per provider tried | `geo.provider`, `failure.code` on failure                                                                     |
| `geo.batch_geocode`                                                                  | each `batchGeocode`; each address is a `geo.geocode` under it                 | `geo.batch.size`, `failure.code` on failure                                                                   |

A returned failure sets `failure.code`. The span status is error only for a fault: `geo.provider_rejected` (502) or `geo.provider_unreachable` (503). Nothing found, invalid coordinates, a rate limit and a cancellation leave it unset. The address, the coordinates, the cache key, provider messages and API keys are never attributes.

Metrics: `geo.operations` (counter; `operation` = `geocode`, `reverse_geocode`, `batch_geocode` or `<provider>.<lookup>`, `outcome` = `success`, `failure` or `error`).

Not instrumented: the cache read and write as their own spans — the lookup span says whether the cache answered (`geo.cache`), and an `@arki/kv` cache spans its own `kv.get` and `kv.set`. The root entry and `./react` — pure computation and map components, no I/O of their own.
