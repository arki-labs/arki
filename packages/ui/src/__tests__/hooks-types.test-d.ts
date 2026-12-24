import { expectTypeOf } from 'vitest';

import { useDebouncedValue } from '../hooks/debounce';
import { useLocalStorage } from '../hooks/local-storage';
import type { PaginationItem, PaginationOptions } from '../hooks/pagination';

// Why: callers write no type arguments, so the stored and debounced types must follow the input.
type Settings = { dark: boolean };
declare const settings: Settings;

// Hooks may only run inside a component or another hook, so the checks sit in a hook nobody calls.
export function useInferredTypes(): void {
  expectTypeOf(useLocalStorage('k', settings)).toEqualTypeOf<
    [Settings, (value: Settings) => void, () => void]
  >();
  expectTypeOf(useLocalStorage<Settings>('k')).toEqualTypeOf<
    [Settings | null, (value: Settings) => void, () => void]
  >();
  expectTypeOf(useDebouncedValue(settings, 100)).toEqualTypeOf<[Settings, () => void]>();
  expectTypeOf(useDebouncedValue(3, 100)[0]).toEqualTypeOf<number>();
}

// Why: callers build option objects and read range items, so the shape is public.
expectTypeOf<PaginationItem>().toEqualTypeOf<number | 'dots'>();
expectTypeOf<PaginationOptions>().toEqualTypeOf<{
  total: number;
  page?: number;
  initialPage?: number;
  siblings?: number;
  boundaries?: number;
  onChange?: (page: number) => void;
}>();
