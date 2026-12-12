/**
 * Refused on purpose: a usecase that asks for something the orders feature does not have. `bun run typecheck` proves
 * the refusal: if the line ever compiled, its `@ts-expect-error` would be unused and fail the check.
 */
import { ordersSetup } from './feature';

type Warehouse = { readonly inStock: (item: string) => boolean };

// @ts-expect-error -- the orders feature has no `warehouse`, so this usecase cannot be added
export const withStockCheck = ordersSetup.usecases({
  checkStock: (deps: { warehouse: Warehouse }) => (item: string) => deps.warehouse.inStock(item),
});
