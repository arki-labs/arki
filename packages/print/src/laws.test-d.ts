/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 3, the schema runs before any partner call: an order of calls is a runtime behaviour;
 * - law 4, misuse throws through `invariant`: TypeScript does not type what a function throws;
 * - law 5, `PrintUncertain` after a timeout: which failure a fault becomes is a runtime behaviour;
 * - law 6, beyond the closed status list: mapping a partner word to a status happens at runtime;
 * - law 7, beyond the `Money` type: parsing the partner's decimal text is a runtime behaviour;
 * - law 8, raw body and constant time: a runtime behaviour;
 * - law 9, live tests against the real APIs: a test rule.
 */
import type { z } from 'zod';
import { describe, expectTypeOf, it } from 'vitest';

import type { Money } from '@arki/money';
import { isFailure } from '@arki/failure';

import type {
  CreateOrderInput,
  GelatoClient,
  LuluClient,
  PrintClient,
  PrintOrder,
  PrintOrderStatus,
  PrintQuote,
  QuoteInput,
} from './index.js';
import type { quoteInputSchema } from './zod.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const client: PrintClient;
declare const quoteInput: QuoteInput;
declare const orderInput: CreateOrderInput;

describe('the laws the compiler holds', () => {
  it('law 1: both partners have the same method names and inputs', () => {
    expectTypeOf<keyof GelatoClient>().toEqualTypeOf<keyof LuluClient>();
    expectTypeOf<Parameters<GelatoClient['quote']>>().toEqualTypeOf<Parameters<LuluClient['quote']>>();
    // @ts-expect-error -- a method only one partner has breaks the shared shape
    expectTypeOf<keyof GelatoClient | 'gelatoOnly'>().toEqualTypeOf<keyof LuluClient>();
    // @ts-expect-error -- an input only one partner takes breaks the shared shape
    expectTypeOf<[QuoteInput & { readonly gelatoOnly: true }]>().toEqualTypeOf<Parameters<LuluClient['quote']>>();
  });

  it('law 2: each input schema produces exactly its shared type', () => {
    expectTypeOf<z.output<typeof quoteInputSchema>>().toEqualTypeOf<QuoteInput>();
    // @ts-expect-error -- a schema that drops a field no longer matches its type
    expectTypeOf<Omit<z.output<typeof quoteInputSchema>, 'currency'>>().toEqualTypeOf<QuoteInput>();
  });

  it('law 4: a partner call returns a value or a failure, so the value is not usable before the check', async () => {
    const order = await client.createOrder(orderInput);
    // @ts-expect-error -- the result may be a failure such as `PrintUncertain`, not yet an order
    const unchecked: PrintOrder = order;
    const quote = await client.quote(quoteInput);
    // @ts-expect-error -- the result may be a failure such as `PrintRejected`, not yet a quote
    const uncheckedQuote: PrintQuote = quote;
    if (isFailure(order) || isFailure(quote)) return;
    const checked: readonly [PrintOrder, PrintQuote] = [order, quote];
    void [unchecked, uncheckedQuote, checked];
  });

  it('law 6: the status list is closed, so a guessed status does not compile', () => {
    const shipped: PrintOrderStatus = 'shipped';
    // @ts-expect-error -- `printing` is not a listed status; an unknown one is `PrintUnexpectedAnswer`
    const guessed: PrintOrderStatus = 'printing';
    void [shipped, guessed];
  });

  it('law 7: prices are `Money`, never a float', async () => {
    const quote = await client.quote(quoteInput);
    if (isFailure(quote)) return;
    const price: Money = quote.print;
    // @ts-expect-error -- a price is `Money` built from the partner's text, not a number
    const float: number = quote.print;
    void [price, float];
  });
});
