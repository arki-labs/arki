/** `useTimeout`: run a callback after a delay, cleared on unmount. A `null` delay pauses it. */
import { useEffect, useRef } from 'react';

export function useTimeout(callback: () => void, delay: number | null): void {
  const latestCallback = useRef(callback);
  latestCallback.current = callback;

  useEffect(() => {
    if (delay === null) return;
    const id = setTimeout(() => latestCallback.current(), delay);
    return () => clearTimeout(id);
  }, [delay]);
}
