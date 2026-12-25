/**
 * @arki/print: print-on-demand books. The root holds the shared shape; each partner is its own
 * entry with the same methods: `@arki/print/gelato`, `@arki/print/lulu`. Input schemas are in
 * `@arki/print/zod`.
 */
import type { GelatoClient } from './gelato.js';
import type { LuluClient } from './lulu.js';

export {
  PrintOrderNotFound,
  PrintPageCountUnsupported,
  PrintRejected,
  PrintUncertain,
  PrintUnexpectedAnswer,
  PrintWebhookUnverified,
} from './failures.js';
export { bookBindings, bookSizes, printOrderStatuses, printPartners } from './types.js';
export type {
  BookBinding,
  BookSize,
  CoverBox,
  CoverDimensions,
  CreateOrderInput,
  PageRules,
  PrintAddress,
  PrintFileLayout,
  PrintFiles,
  PrintOrder,
  PrintOrderStatus,
  PrintOrderUpdate,
  PrintPartner,
  PrintProduct,
  PrintQuote,
  PrintTracking,
  PrintWebhook,
  QuoteInput,
  ShippingMethod,
} from './types.js';
export type { GelatoClient, GelatoOptions } from './gelato.js';
export type { LuluClient, LuluOptions } from './lulu.js';

/**
 * Any partner client. Every method takes the same input, so an app can fall back from one partner
 * to another with the same call: `const order = await client.createOrder(input)`.
 */
export type PrintClient = GelatoClient | LuluClient;
