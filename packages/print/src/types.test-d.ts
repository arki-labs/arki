import { expectTypeOf } from 'vitest';

import type { GelatoClient, LuluClient, PrintClient, PrintFileLayout, PrintOrderStatus, PrintOrderUpdate } from './index.js';

// One shared shape: both clients have the same methods taking the same input, so an app falls back
// from Gelato to Lulu with the same call.
expectTypeOf<keyof GelatoClient>().toEqualTypeOf<keyof LuluClient>();
expectTypeOf<Parameters<GelatoClient['quote']>>().toEqualTypeOf<Parameters<LuluClient['quote']>>();
expectTypeOf<Parameters<GelatoClient['createOrder']>>().toEqualTypeOf<Parameters<LuluClient['createOrder']>>();
expectTypeOf<Parameters<GelatoClient['coverDimensions']>>().toEqualTypeOf<Parameters<LuluClient['coverDimensions']>>();
expectTypeOf<Parameters<GelatoClient['verifyWebhook']>>().toEqualTypeOf<Parameters<LuluClient['verifyWebhook']>>();

// A union client can still be called: every method resolves to a value or a failure.
expectTypeOf<PrintClient['getOrder']>().toBeCallableWith('order-id');
expectTypeOf<PrintClient['parseWebhook']>().returns.extract<PrintOrderUpdate>().toEqualTypeOf<PrintOrderUpdate>();

// The status list and file layouts are closed.
expectTypeOf<PrintOrderStatus>().toEqualTypeOf<'created' | 'in_production' | 'shipped' | 'delivered' | 'cancelled' | 'failed'>();
expectTypeOf<PrintFileLayout>().toEqualTypeOf<'single-pdf' | 'cover-and-interior'>();
