import type { Item } from '../model/order';

/** What items cost. Shared by the orders feature and its refunds child; built once, when the app starts. */
export const prices = () => ({
  totalCents: (items: readonly Item[]) => items.reduce((sum, item) => sum + item.quantity * item.priceCents, 0),
});
