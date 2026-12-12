/**
 * Refused on purpose: each line below asks for something a usecase of the orders feature cannot have. `bun run
 * typecheck` proves the refusals: if one ever compiled, its `@ts-expect-error` would be unused and fail the check.
 */
import type { Deps } from '../feature';

// @ts-expect-error -- the orders feature has no `warehouse`, so a usecase cannot ask for one
export type NeedsWarehouse = Pick<Deps, 'warehouse'>;

// @ts-expect-error -- `db` is for the entrypoints only: a usecase never sees the database
export type NeedsDatabase = Pick<Deps, 'db'>;
