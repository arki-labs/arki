/**
 * The public geocoding shapes: one spelling for longitude, options objects instead of
 * positional numbers, and provider settings a caller may leave out.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { Coordinates } from '../core/types.js';
import type { GeocodingConfig } from './types.js';
import type { GeocodingService } from './service.js';

describe('geocoding types', () => {
  it('reverseGeocode takes the shared { lat, lng } shape', () => {
    expectTypeOf<Parameters<GeocodingService['reverseGeocode']>[0]>().toEqualTypeOf<Coordinates>();
    expectTypeOf<Coordinates>().toEqualTypeOf<{ lat: number; lng: number }>();
  });

  it('batchGeocode names its concurrency', () => {
    type BatchOptions = NonNullable<Parameters<GeocodingService['batchGeocode']>[1]>;
    expectTypeOf<BatchOptions['concurrency']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<BatchOptions['signal']>().toEqualTypeOf<AbortSignal | undefined>();
  });

  it('every provider setting is optional', () => {
    expectTypeOf<GeocodingConfig['google']>().toEqualTypeOf<{ enabled: boolean; apiKey?: string } | undefined>();
    expectTypeOf<GeocodingConfig['nominatim']>().toEqualTypeOf<{ enabled: boolean; baseUrl?: string } | undefined>();
  });
});
