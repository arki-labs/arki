/** Debounced value, callback and state hooks: wait for a pause before a change or call takes effect. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

type DebouncedValueOptions = { leading?: boolean };

/** Returns `[debouncedValue, cancel]`. `leading: true` applies the first change at once. */
export function useDebouncedValue<T>(
  value: T,
  wait: number,
  options: DebouncedValueOptions = {},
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

/**
 * The debounced function and its timer, built outside React. The hook keeps one and hands it the latest
 * callback and delay after each render, so render never reads or writes the timer.
 */
function createDebouncer<Args extends unknown[]>(callback: (...args: Args) => void, delay: number) {
  let latest = callback;
  let wait = delay;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let pendingArgs: Args | undefined;
  const cancel = () => {
    clearTimeout(timeout);
    timeout = undefined;
    pendingArgs = undefined;
  };
  const flush = () => {
    const args = pendingArgs;
    cancel();
    if (args) latest(...args);
  };
  const debounced = (...args: Args) => {
    clearTimeout(timeout);
    pendingArgs = args;
    timeout = setTimeout(flush, wait);
  };
  return {
    debounced: Object.assign(debounced, { flush, cancel }),
    update: (next: (...args: Args) => void, nextDelay: number) => {
      latest = next;
      wait = nextDelay;
    },
  };
}

/**
 * A debounced copy of `callback`. It also has `flush()` (run the pending call now) and `cancel()`.
 * It keeps one identity; a new `delay` applies from the next call.
 */
export function useDebouncedCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  options: number | DebouncedCallbackOptions,
) {
  const { delay, flushOnUnmount = false } =
    typeof options === 'number' ? { delay: options } : options;
  const [{ debounced, update }] = useState(() => createDebouncer(callback, delay));
  // A layout effect, not render, passes the latest callback: flush() may run from an event handler right after a render.
  useLayoutEffect(() => {
    update(callback, delay);
  });

  useEffect(() => (flushOnUnmount ? debounced.flush : debounced.cancel), [flushOnUnmount, debounced]);

  return debounced;
}

/** Like `useState`, but the new value lands after a pause. Returns `[value, setValue]`. */
export function useDebouncedState<T>(
  defaultValue: T,
  wait: number,
  options: DebouncedValueOptions = {},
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
