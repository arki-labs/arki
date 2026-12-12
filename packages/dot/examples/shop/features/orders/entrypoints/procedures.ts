import { step } from '@arki/dot/orpc';
import { orThrow } from '@arki/failure';

import type { ordersImplementer } from '../feature';
import { signedIn } from '../../../rules';

/** The code behind each API call: check the rule, then run the usecase. */
export const ordersProcedures = (api: typeof ordersImplementer) => ({
  payOrder: api.payOrder
    .use(step(signedIn))
    .handler(async ({ context, input }) => {
      const result = orThrow(await context.usecases.payOrder(input.orderId));
      return { paid: result.ok };
    }),
  shippingCountries: api.shippingCountries.handler(() => ['FR', 'DE', 'RO']),
});
