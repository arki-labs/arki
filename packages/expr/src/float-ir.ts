/**
 * The float domain's resolved tree, apart from the `@arki/expr/float` entry so
 * the array support (`src/arrays.ts`) can build host calls without making it
 * public.
 */
import type { GapCheck } from './bindings.js';
import type { Binary, Impl, Unary } from './float-builtins.js';
import type { FloatFunction } from './float.js';

export type BinaryOp = '+' | '-' | '*' | '/' | '^';

/** The resolved tree: names are slots or numbers, groups and unary `+` are gone. */
export type Ir =
  | { readonly k: 'num'; readonly value: number }
  | { readonly k: 'var'; readonly slot: number }
  | { readonly k: 'prod'; readonly factors: readonly Ir[] }
  | { readonly k: 'neg'; readonly arg: Ir }
  | { readonly k: 'bin'; readonly op: BinaryOp; readonly left: Ir; readonly right: Ir }
  | { readonly k: 'unary'; readonly impl: Impl<Unary>; readonly arg: Ir }
  | { readonly k: 'binary'; readonly impl: Impl<Binary>; readonly left: Ir; readonly right: Ir }
  | {
      readonly k: 'host';
      readonly name: string;
      readonly fn: FloatFunction;
      readonly args: readonly Ir[];
      /** The bound language's gap rule: in `sample`, an error it accepts is `NaN`. */
      readonly isGap: GapCheck | undefined;
    };
