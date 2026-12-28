# @arki/geo

> Distance maths, address geocoding and Google Maps components for TypeScript apps.

Work out the distance and bearing between two points, turn an address into coordinates, and show a map in React. Use it when you need these jobs and straight-line (great-circle) distance is enough.

## Install

```sh
bun add @arki/geo
```

The distance maths needs no other package. Add peers only for the entries you use:

```sh
bun add react react-dom @vis.gl/react-google-maps
# npm install react react-dom @vis.gl/react-google-maps
```

- `react` and `react-dom` are for `@arki/geo/react`. Without them the import fails with a module-not-found error.
- `@vis.gl/react-google-maps` is for `@arki/geo/react/google-maps`. Same error without it.
- `@arki/geo/geocoding` installs the geocoder library `node-geocoder` for you. Import it only on the server.

## Quick start

Coordinates are `{ lat, lng }` in WGS84. Distance defaults to kilometres.

```ts run
import { bearingToDirection, calculateBearing, calculateDistance } from '@arki/geo';

const paris = { lat: 48.8566, lng: 2.3522 };
const london = { lat: 51.5074, lng: -0.1278 };

const km = calculateDistance(paris, london);
const miles = calculateDistance(paris, london, 'mi');
const heading = bearingToDirection(calculateBearing(paris, london));

if (Math.round(km) !== 344 || miles >= km) throw new Error('unexpected distance');
if (heading !== 'NNW') throw new Error(`unexpected heading ${heading}`);
```

Functions that take untrusted input return a failure instead of throwing. `validateCoordinates`
and `parseCoordinates` give `InvalidCoordinates` for a bad value.

```ts run
import { InvalidCoordinates, parseCoordinates } from '@arki/geo';

const point = parseCoordinates('48.8566, 2.3522');
if (InvalidCoordinates.is(point)) throw new Error('should parse');
if (point.lat !== 48.8566) throw new Error('wrong latitude');

const bad = parseCoordinates('north pole');
if (!InvalidCoordinates.is(bad)) throw new Error('should fail');
```

## When not to use this

- You need routing, travel time or isochrones. This package gives straight-line (great-circle) distance.
- You need geometry on a projected plane or polygon maths. Use a GIS library.
- You need Mapbox or Leaflet components. Only Google Maps components ship today.

## Runtime support

The distance maths runs everywhere. Geocoding runs on the server (Node, Bun, Deno). The React entries need React 18 or later. Full table: [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Format a point and find the box around it:

```ts run
import { formatCoordinates, createBoundsFromRadius } from '@arki/geo';

const paris = { lat: 48.8566, lng: 2.3522 };

console.log(formatCoordinates(paris, 3)); // a text form of the point with 3 decimals
const bounds = createBoundsFromRadius(paris, 10); // a box 10 km around the point
if (bounds.north <= paris.lat) throw new Error('unexpected bounds');
```

Turn an address into coordinates: see [Geocoding](#geocoding). Show a distance in React: see [React](#react).

## Geocoding

`createGeocodingService` takes a config and an optional cache. The cache needs `get` and `set`, so an `@arki/kv` instance fits. Every provider key in the config is required. Write `{ enabled: false }` for the ones you do not use.

`geocodingEnv` reads the provider settings from environment variables:

| Variable | Used for |
| --- | --- |
| `GEOCODING_PROVIDER`, `GEOCODING_FALLBACK_PROVIDERS`, `GEOCODING_PROVIDERS` | Which provider answers first, and which ones follow. |
| `GOOGLE_MAPS_API_KEY` | Google. |
| `MAPBOX_ACCESS_TOKEN` | Mapbox. |
| `HERE_API_KEY`, `HERE_APP_ID` | HERE. |
| `OPENCAGE_API_KEY` | OpenCage. |
| `LOCATIONIQ_API_KEY` | LocationIQ. |
| `GEOCODIO_API_KEY` | Geocodio (US only). |
| `NOMINATIM_BASE_URL` | Nominatim (the default needs no key). |
| `GEOCODING_CACHE_ENABLED`, `GEOCODING_CACHE_TTL`, `GEOCODING_CACHE_KEY_PREFIX` | The result cache. |

Spans and metrics are listed in [docs/observability.md](docs/observability.md).

```ts skip="calls a live geocoding provider"
import { AddressNotFound } from '@arki/geo';
import { createGeocodingService } from '@arki/geo/geocoding';

const geocoding = createGeocodingService({
  provider: 'nominatim',
  fallbackProviders: [],
  google: { enabled: false },
  mapbox: { enabled: false },
  nominatim: { enabled: true },
  locationiq: { enabled: false },
  here: { enabled: false },
  opencage: { enabled: false },
  geocodio: { enabled: false },
  cache: { enabled: false, ttl: 2_592_000, keyPrefix: 'geo:' },
});

const result = await geocoding.geocode('1600 Amphitheatre Parkway');
if (AddressNotFound.is(result)) throw new Error('no provider knows this address');
```

## Failure behaviour

Arguments that are your own constants throw the invariant failure `ARKI_FAILURE_E008`. That is a bug to fix, not an outcome to handle. It happens for a `precision` that is not a number from 0 to 100 (`formatCoordinates`, `formatCoordinatesWithCardinals`, `roundCoordinates`, `formatBounds`), a bearing that is not finite (`bearingToDirection`), and a marker index that is not a whole number of at least 0 (`getMarkerColor`). Everything else that can go wrong with outside input is returned as a failure value. Check it with `.is(value)`, for example `AddressNotFound.is(result)`. Import every failure from `@arki/geo`.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `AddressNotFound` | `geo.address_not_found` | `geocode`: every provider that answered found nothing. A provider with no result passes to the next one first. It is not cached. | Ask the user to check the address. |
| `NoAddressAtLocation` | `geo.no_address_at_location` | `reverseGeocode`: no provider finds an address, for example a point at sea. | Show the raw coordinates. |
| `ProviderRateLimited` | `geo.provider_rate_limited` | No provider answered, and one was rate limited. `retryAfterMs` comes from `Retry-After`. | Wait `retryAfterMs`, then retry. |
| `ProviderUnreachable` | `geo.provider_unreachable` | An outage or a timeout (`timeoutMs` in the config, default 10 s). | Retry later. |
| `ProviderRejected` | `geo.provider_rejected` | A provider refused the request, usually a bad API key. | Fix the key. |
| `GeocodingCancelled` | `geo.cancelled` | Your `signal` aborted the call. | Stop. |
| `InvalidCoordinates` | `geo.invalid_coordinates` | A value is out of range or not a number (`validateCoordinates`, `parseCoordinates`). | Ask for a valid point. |

The provider failures carry the list of attempts. `batchGeocode(addresses, concurrency)` maps each address to what `geocode` returned for it.

## React

```tsx skip="needs a browser and React rendering"
import { useDistance } from '@arki/geo/react';

export function Away({ from, to }: { from: { lat: number; lng: number }; to: { lat: number; lng: number } }) {
  const km = useDistance(from, to, 'km');
  return <span>{km === null ? 'unknown' : `${km.toFixed(1)} km`}</span>;
}
```

`useDistance` returns `null` when either point is `null`. Import the Google Maps components from `@arki/geo/react/google-maps`, not from `@vis.gl/react-google-maps`.

## Limits

- Distance uses the haversine formula on a sphere (Earth radius 6371 km). Error is up to about 0.5%.
- The geocoding cache stores results by a hash of the address. It does not cache failures.
- Provider rate limits and terms of use are yours to follow.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/geo` | `Coordinates`, `Bounds`, distance, bearing, bounds, formatting and every failure. Runs everywhere. |
| `@arki/geo/geocoding` | `GeocodingService`, `createGeocodingService` and `geocodingEnv`. Server only. |
| `@arki/geo/react` | Everything in `@arki/geo`, plus `useCoordinates`, `useDistance`, `useBoundsFromCoordinates` and `useBoundsFromRadius`. |
| `@arki/geo/react/google-maps` | `GoogleMapsProvider`, `GoogleMap`, `GoogleMarker`, `LocationPicker`, street view and polyline helpers. |
| `@arki/geo/zod` | `geocodeResultSchema`, `addressComponentsSchema` and `providerAttemptSchema`, the Zod schemas for geocoding results. |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [API reference](docs/api.md): every export.
- [Runtime support](docs/runtimes.md) and [Observability](docs/observability.md).
- [`llms.txt`](llms.txt): the short map an agent reads first.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the geocoding provider and the failure `code`.
