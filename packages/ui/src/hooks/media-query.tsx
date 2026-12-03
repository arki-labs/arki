/** `useMediaQuery` and the ready-made `useIsMobile`, `useIsTablet`, `useIsDesktop` hooks, safe for server rendering. */
import { useEffect, useState } from 'react';

const MOBILE_BREAKPOINT = 768;
const TABLET_BREAKPOINT = 1024;

/**
 * SSR-safe media query hook.
 * Returns defaultValue during SSR and initial hydration,
 * then updates to the actual value after the first effect runs.
 *
 * Built on `useMediaQuery` below, which reads the query in an effect.
 */
type MediaQueryOptions = { getInitialValueInEffect?: boolean };

/**
 * Whether the media query matches right now, updated when it changes.
 * With `getInitialValueInEffect` (the default) the first render returns `initialValue`, so the
 * server and the first client render agree.
 */
export function useMediaQuery(
  query: string,
  initialValue = false,
  { getInitialValueInEffect = true }: MediaQueryOptions = {},
): boolean {
  const [matches, setMatches] = useState(() =>
    getInitialValueInEffect || typeof window === 'undefined'
      ? initialValue
      : window.matchMedia(query).matches,
  );

  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);

  return matches;
}

function useSafeMediaQuery(query: string, defaultValue = false): boolean {
  return useMediaQuery(query, defaultValue, { getInitialValueInEffect: true });
}

export function useIsMobile() {
  return useSafeMediaQuery(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`, false);
}

export function useIsTablet() {
  return useSafeMediaQuery(`(max-width: ${TABLET_BREAKPOINT - 1}px)`, false);
}

export function useIsDesktop() {
  return useSafeMediaQuery(`(min-width: ${TABLET_BREAKPOINT}px)`, false);
}

export function useIsTabletOrDesktop() {
  return useSafeMediaQuery(`(min-width: ${TABLET_BREAKPOINT}px)`, false);
}

export function useIsTouchDevice() {
  return useSafeMediaQuery(`(pointer: coarse)`, false);
}

