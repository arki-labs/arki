/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the return type: TypeScript does not type what a function throws;
 * - law 2, the provider fallback order: a runtime behaviour, held by the service tests;
 * - law 3, no cached misses or failures: a runtime behaviour;
 * - law 4, span attributes: the attributes are a runtime value, held by the telemetry tests;
 * - law 5, beyond the root's exports: that `./react` does no I/O is a runtime behaviour;
 * - law 6, no direct `@vis.gl/react-google-maps` import in apps: an app's import graph;
 * - law 7, optional peers: `package.json` fields;
 * - law 8, JSDoc on every error code: held by `arki-library-check`;
 * - law 9, write each type once: a restated type still compiles when it is right;
 * - laws 10 and 11, exports and changesets: process rules.
 */
import { describe, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { Coordinates } from './core/types.js';
import type { GeocodeOutcome } from './geocoding/service.js';
import { parseCoordinates } from './core/coordinates.js';
import { createGeocodingService } from './geocoding/service.js';
import * as root from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const outcome: GeocodeOutcome;

describe('the laws the compiler holds', () => {
  it('law 1: untrusted input gives a failure in the return type, checked before use', () => {
    const parsed = parseCoordinates('40.7128, -74.0060');
    if (!isFailure(parsed)) {
      const point: Coordinates = parsed;
      void point;
    }
    // @ts-expect-error -- the text may not be coordinates: the result may be `geo.invalid_coordinates`
    const unchecked: Coordinates = parseCoordinates('40.7128, -74.0060');
    // @ts-expect-error -- the address may not be found: the outcome may be a failure with no `latitude`
    void outcome.latitude;
    void unchecked;
  });

  it('law 5: geocoding is not on the root entry', () => {
    void createGeocodingService;
    void root.parseCoordinates;
    // @ts-expect-error -- the root exports no geocoding: it lives on `@arki/geo/geocoding`
    void root.createGeocodingService;
  });
});
