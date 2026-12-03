/** Debounced value, callback and state hooks: wait for a pause before a change or call takes effect. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type DebouncedValueOptions = { leading?: boolean };

/** Returns `[debouncedValue, cancel]`. `leading: true` applies the first change at once. */
export function useDebouncedValue<T>(
  value: T,
  wait: number,
  options: DebouncedValueOptions = { leading: false },
): [T, () => void] {
  const [debounced, setDebounced] = useState(value);
  const isMounted = useRef(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isCoolingDown = useRef(false);

  const cancel = useCallback(() => {
    clearTimeout(timeout.current);
  }, []);

  useEffect(() => {
    if (!isMounted.current) return;
    if (!isCoolingDown.current && options.leading) {
      isCoolingDown.current = true;
      setDebounced(value);
      return;
    }
    cancel();
    timeout.current = setTimeout(() => {
      isCoolingDown.current = false;
      setDebounced(value);
    }, wait);
  }, [value, options.leading, wait, cancel]);

  useEffect(() => {
    isMounted.current = true;
    return cancel;
  }, [cancel]);

  return [debounced, cancel];
}

type DebouncedCallbackOptions = { delay: number; flushOnUnmount?: boolean };

/** A debounced copy of `callback`. It also has `flush()` (run the pending call now) and `cancel()`. */
export function useDebouncedCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  options: number | DebouncedCallbackOptions,
): ((...args: Args) => void) & { flush: () => void; cancel: () => void } {
  const { delay, flushOnUnmount = false } =
    typeof options === 'number' ? { delay: options } : options;
  const latestCallback = useRef(callback);
  latestCallback.current = callback;
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingArgs = useRef<Args | undefined>(undefined);

  const cancel = useCallback(() => {
    clearTimeout(timeout.current);
    timeout.current = undefined;
    pendingArgs.current = undefined;
  }, []);

  const flush = useCallback(() => {
    const args = pendingArgs.current;
    cancel();
    if (args) latestCallback.current(...args);
  }, [cancel]);

  useEffect(() => (flushOnUnmount ? flush : cancel), [flushOnUnmount, flush, cancel]);

  return useMemo(() => {
    const debounced = (...args: Args) => {
      clearTimeout(timeout.current);
      pendingArgs.current = args;
      timeout.current = setTimeout(flush, delay);
    };
    return Object.assign(debounced, { flush, cancel });
  }, [delay, flush, cancel]);
}

/** Like `useState`, but the new value lands after a pause. Returns `[value, setValue]`. */
export function useDebouncedState<T>(
  defaultValue: T,
  wait: number,
  options: DebouncedValueOptions = { leading: false },
): [T, (newValue: T) => void] {
  const [value, setValue] = useState(defaultValue);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isCoolingDown = useRef(false);

  useEffect(() => () => clearTimeout(timeout.current), []);

  const setDebounced = useCallback(
    (newValue: T) => {
      clearTimeout(timeout.current);
      if (!isCoolingDown.current && options.leading) {
        isCoolingDown.current = true;
        setValue(newValue);
      } else {
        timeout.current = setTimeout(() => {
          isCoolingDown.current = false;
          setValue(newValue);
        }, wait);
      }
    },
    [options.leading, wait],
  );

  return [value, setDebounced];
}
