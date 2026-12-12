import type { Provided } from '@arki/dot/feature';
import { infra } from '@arki/dot';

import type { Order } from '../features/orders/model/order';

/** A signed-in visitor: the session token in their cookie, and who they are. */
export type Session = { readonly token: string; readonly email: string };

/**
 * The shop's database. A stand-in that keeps each table in memory, so the example runs with nothing installed; a
 * real app puts its Postgres client here.
 */
export const database = infra({
  name: 'database',
  provides: {
    db: () => ({ orders: new Map<string, Order>(), sessions: new Map<string, Session>() }),
  },
});

export type Database = Provided<typeof database.provides.db>;
