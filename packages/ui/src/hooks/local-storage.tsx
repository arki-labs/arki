/** `useLocalStorage` and its write and delete helpers, synced across tabs and components. Values are stored as JSON. */
import { useCallback, useMemo, useSyncExternalStore } from 'react';

const CHANGE_EVENT = 'arki-ui:local-storage';

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function notify(key: string) {
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: key }));
}

/** Store `value` as JSON under `key` and update every `useLocalStorage` reading that key. */
export function writeStorage<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
  notify(key);
}

/** Remove `key` and update every `useLocalStorage` reading it. */
export function deleteFromStorage(key: string): void {
  localStorage.removeItem(key);
  notify(key);
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const readServer = () => null;

export function useLocalStorage<T = string>(
  key: string,
  defaultValue: T,
): [T, (value: T) => void, () => void];
export function useLocalStorage<T = string>(
  key: string,
): [T | null, (value: T) => void, () => void];
export function useLocalStorage<T = string>(key: string, defaultValue: T | null = null) {
  const raw = useSyncExternalStore(subscribe, () => readRaw(key), readServer);

  const value = useMemo<T | null>(() => {
    if (raw === null) return defaultValue;
    try {
      // Stored JSON is trusted to match T: the caller wrote it with the same key.
      return JSON.parse(raw);
    } catch {
      return defaultValue;
    }
    // defaultValue is read only when nothing is stored, so a new object each render must not re-parse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);

  const write = useCallback((next: T) => writeStorage(key, next), [key]);
  const remove = useCallback(() => deleteFromStorage(key), [key]);
  return [value, write, remove];
}
