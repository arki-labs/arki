/** Exchange the entries at `first` and `second`, in place. Both indexes must be in range. */
export function swap<Item>(items: Item[], first: number, second: number): void {
  const held = items[first]!;
  items[first] = items[second]!;
  items[second] = held;
}
