import type { RegisterSWOptions } from 'vite-plugin-pwa/types';
import { describe, expectTypeOf, it } from 'vitest';

import type { RegisterPwaOptions } from './client.js';

describe('RegisterPwaOptions', () => {
  // The options are the plugin's own, never a hand copy: a callback the plugin renames or retypes
  // must fail here instead of silently going missing at runtime.
  it('passes the plugin options through with their own types', () => {
    expectTypeOf<RegisterPwaOptions['onNeedReload']>().toEqualTypeOf<RegisterSWOptions['onNeedReload']>();
    expectTypeOf<RegisterPwaOptions['onRegisteredSW']>().toEqualTypeOf<RegisterSWOptions['onRegisteredSW']>();
    expectTypeOf<RegisterPwaOptions['immediate']>().toEqualTypeOf<RegisterSWOptions['immediate']>();
  });

  // autoUpdate reloads the page when a deploy's worker takes over; onNeedReload is how an app
  // takes that reload over and shows a notice instead.
  it('accepts onNeedReload', () => {
    expectTypeOf<{ onNeedReload: () => void }>().toExtend<RegisterPwaOptions>();
  });
});
