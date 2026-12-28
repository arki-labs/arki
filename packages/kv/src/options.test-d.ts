/**
 * One options object builds a `KV`: the URL is named, so a namespace can never be passed where the
 * rate-limit prefix belongs. `createKV` reads the URL from `KV_URL`, so it refuses a `url`, and it
 * can give `null` (no Redis in development), which every caller must handle.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { KvOptions } from './index.js';
import { createKV, KV } from './index.js';

describe('KV options', () => {
  it('takes one object with a required url', () => {
    expectTypeOf<KvOptions>().toEqualTypeOf<{
      readonly url: string;
      readonly namespace?: string;
      readonly rateLimitPrefix?: string;
      readonly allowUnverifiedTls?: boolean;
      readonly commandTimeoutMs?: number;
    }>();
    expectTypeOf(KV).constructorParameters.toEqualTypeOf<[KvOptions]>();
    // @ts-expect-error the positional form is gone
    void new KV('redis://localhost:6379', 'pizzeria');
    // @ts-expect-error the url is required
    void new KV({ namespace: 'pizzeria' });
  });

  it('createKV takes the same options without the url and may give null', () => {
    expectTypeOf(createKV).parameter(0).toEqualTypeOf<Omit<KvOptions, 'url'> | undefined>();
    expectTypeOf(createKV).returns.toEqualTypeOf<KV | null>();
    // @ts-expect-error createKV reads the url from KV_URL
    void createKV({ url: 'redis://localhost:6379' });
  });
});
