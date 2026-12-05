/**
 * A page shows the id `captureException` returns as its error reference, so the type must say
 * "an id, or nothing when error reporting is off". A handler that returns nothing must not type-check.
 */
import { expectTypeOf, test } from 'vitest';

import type { CaptureHandler } from './error-reporting-bridge';
import { captureException } from './error-reporting-bridge';

test('captureException returns the event id, or undefined when error reporting is off', () => {
  expectTypeOf(captureException).returns.toEqualTypeOf<string | undefined>();
});

test('a capture handler must return the event id it sent, or undefined', () => {
  expectTypeOf<ReturnType<CaptureHandler>>().toEqualTypeOf<string | undefined>();
  expectTypeOf<(error: unknown) => void>().not.toExtend<CaptureHandler>();
});
