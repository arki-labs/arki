import type { ServicesBag } from '@arki/dot/feature';
import { rpcFor } from '@arki/dot/orpc';

/** Who is calling: a signed-in customer. */
export type Customer = { readonly email: string };

/** What every API call gets: who is calling (null when signed out) and the app's services. */
export type RequestContext = { readonly customer: Customer | null; readonly services: ServicesBag };

/** Builds a feature's API calls on this request context. */
export const { implement } = rpcFor<RequestContext>();
