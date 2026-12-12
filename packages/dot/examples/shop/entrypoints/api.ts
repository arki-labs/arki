import { RPCHandler } from '@orpc/server/fetch';

import { entrypoint } from '@arki/dot';
import { providesOf, servicesOf } from '@arki/dot/feature';

import { features } from '../features';
import { orders } from '../features/orders/feature';
import { sessions } from '../infra/sessions';

/** The API: runs each call the website sends, knowing who is calling. */
export const api = entrypoint({
  name: 'api',
  needs: { sessions: sessions.provides.sessions, ...providesOf(features) },
  provides: {
    api: services => {
      const handler = new RPCHandler({ orders: orders.router });
      return {
        handle: async (request: Request) => {
          const context = { customer: services.sessions.customerOf(request), services: servicesOf(services, features) };
          const { response } = await handler.handle(request, { prefix: '/api', context });
          return response ?? new Response('Not found', { status: 404 });
        },
      };
    },
  },
});
