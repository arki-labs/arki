/** One line of an order: what it is, how many, and the price of one, in cents. */
export type Item = { readonly name: string; readonly quantity: number; readonly priceCents: number };

/** An order. It starts placed; then it is paid, or cancelled. */
export type Order = {
  readonly id: string;
  readonly email: string;
  readonly items: readonly Item[];
  readonly totalCents: number;
  readonly status: 'placed' | 'paid' | 'cancelled';
};
