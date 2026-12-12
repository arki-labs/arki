import type { DepsOf } from '@arki/dot/feature';
import { defineFeature, entrypointOnly } from '@arki/dot/feature';
import { rpc } from '@arki/dot/orpc';

import { database } from '../../infra/database';
import { mailer } from '../../infra/mailer';
import { payments } from '../../infra/payments';
import { implement } from '../../request';
import { prices } from './domain-services/prices';
import { ordersContract } from './entrypoints/contract';
import { ordersProcedures } from './entrypoints/procedures';
import { refunds } from './features/refunds/feature';
import { orderStore } from './infra/order-store';
import { payOrder } from './usecases/pay-order';
import { placeOrder } from './usecases/place-order';

export const ordersSetup = defineFeature('orders')
  .needs({
    db: entrypointOnly(database.provides.db),
    payments: payments.provides.payments,
    mailer: mailer.provides.mailer,
  })
  .infra(orderStore)
  .domainServices({ prices })
  .features(refunds);

/** What a usecase may ask for. Each usecase file picks the parts it uses. */
export type Deps = DepsOf<typeof ordersSetup>;

const ordersLogic = ordersSetup.usecases({ placeOrder, payOrder });

export const ordersImplementer = implement(ordersContract).with(ordersLogic);

export const orders = ordersLogic.entrypoints(rpc(ordersContract, ordersImplementer, ordersProcedures));
