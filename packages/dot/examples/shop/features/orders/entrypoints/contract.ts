import { oc } from '@orpc/contract';

import { z } from '@arki/contracts';
import { errorMap } from '@arki/failure/orpc';

import { SignInRequired } from '../../../rules';

/** The orders API: each call, what it takes, what it returns, and how it may refuse. */
export const ordersContract = {
  payOrder: oc
    .input(z.object({ orderId: z.string() }))
    .output(z.object({ paid: z.boolean() }))
    .errors(errorMap(SignInRequired)),
  shippingCountries: oc.output(z.array(z.string())),
};
