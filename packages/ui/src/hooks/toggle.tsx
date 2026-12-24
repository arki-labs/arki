/** `useToggle`: cycle through a list of values, two booleans by default. */
import { useReducer } from 'react';

function rotate(state: readonly unknown[], action: unknown): readonly unknown[] {
  const next: unknown = typeof action === 'function' ? action(state[0]) : action;
  const index = Math.abs(state.indexOf(next));
  return [...state.slice(index), ...state.slice(0, index)];
}

export function useToggle(): [boolean, (value?: boolean) => void];
export function useToggle<T>(options: readonly T[]): [T, (value?: T | ((current: T) => T)) => void];
export function useToggle(options: readonly unknown[] = [false, true]) {
  const [[current], toggle] = useReducer(rotate, options);
  return [current, toggle];
}

export { useToggle as useToggleState };
