import type { Deps } from '../feature';

/** Pay for an order: check the rules, charge the card, save it as paid, email a receipt. */
export const payOrder = (deps: Pick<Deps, 'orders' | 'payments' | 'mailer'>) => async (orderId: string) => {
  const order = await deps.orders.find(orderId);
  if (order === null) return { ok: false, refused: 'not-found' } as const;
  if (order.status === 'paid') return { ok: false, refused: 'already-paid' } as const;
  if (order.status === 'cancelled') return { ok: false, refused: 'cancelled' } as const;

  await deps.payments.charge(order.email, order.totalCents);
  await deps.orders.save({ ...order, status: 'paid' });
  await deps.mailer.send({ to: order.email, subject: 'Your receipt', text: `You paid ${order.totalCents} cents.` });
  return { ok: true, paid: order.id } as const;
};
