/**
 * Refused on purpose: `shippingCountries` says it never refuses, so the "signed in" rule, which can refuse, does not
 * fit it. `bun run typecheck` proves it through the `@ts-expect-error` below.
 */
import { step } from '@arki/dot/orpc';

import type { ordersImplementer } from '../feature';
import { signedIn } from '../../../rules';

export const signedInShipping = (api: typeof ordersImplementer) =>
  // @ts-expect-error -- `shippingCountries` does not list `SignInRequired`, so `signedIn` cannot attach to it
  api.shippingCountries.use(step(signedIn));
