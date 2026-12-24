/** `useTimeout`: run a callback after a delay, cleared on unmount. A `null` delay pauses it. */
import { useEffect, useEffectEvent } from 'react';

export function useTimeout(callback: () => void, delay: number | null): void {
  // The timer always runs the latest callback; a new callback does not restart it.
  const onTimeout = useEffectEvent(callback);

  useEffect(() => {
    if (delay === null) return;
    const id = setTimeout(() => onTimeout(), delay);
    return () => clearTimeout(id);
  }, [delay]);
}
