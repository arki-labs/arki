/** Providers that set the default Phosphor size, colour and weight for a design system or a subtree. */
'use client';

import { useContext } from 'react';
import { IconContext } from '@phosphor-icons/react';
import type { IconWeight } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

/**
 * Shape of the values consumed by Phosphor's `<IconContext.Provider>`.
 * Mirrors `IconContextValue` from `@phosphor-icons/react` but kept local so
 * callers don't have to import from the underlying package.
 */
export type PhosphorDefaults = {
  color?: string;
  size?: number | string;
  weight?: IconWeight;
  mirrored?: boolean;
};

/**
 * Ready-made Phosphor defaults for the three design systems this package was built for.
 *
 * Mount one provider near the app root. Its size, weight and colour apply to every
 * Phosphor icon underneath, so one change shifts the whole app. Apps outside those
 * design systems should use `PhosphorIconDefaults` with their own values.
 */
export const ATELIER_PHOSPHOR_DEFAULTS = {
  weight: 'duotone',
  size: 20,
  color: 'currentColor',
} satisfies PhosphorDefaults;

export const WORKBENCH_PHOSPHOR_DEFAULTS = {
  weight: 'regular',
  size: 20,
  color: 'currentColor',
} satisfies PhosphorDefaults;

export const TRIBUNAL_PHOSPHOR_DEFAULTS = {
  weight: 'regular',
  size: 20,
  color: 'currentColor',
} satisfies PhosphorDefaults;

type ProviderProps = {
  children: ReactNode;
  /**
   * Override individual defaults for a subtree (e.g. switch a section to
   * `weight="bold"` without re-mounting the design-system root).
   */
  overrides?: PhosphorDefaults;
};

export function AtelierIconDefaults({ children, overrides }: ProviderProps) {
  return (
    <IconContext.Provider value={{ ...ATELIER_PHOSPHOR_DEFAULTS, ...overrides }}>
      {children}
    </IconContext.Provider>
  );
}

export function WorkbenchIconDefaults({ children, overrides }: ProviderProps) {
  return (
    <IconContext.Provider value={{ ...WORKBENCH_PHOSPHOR_DEFAULTS, ...overrides }}>
      {children}
    </IconContext.Provider>
  );
}

export function TribunalIconDefaults({ children, overrides }: ProviderProps) {
  return (
    <IconContext.Provider value={{ ...TRIBUNAL_PHOSPHOR_DEFAULTS, ...overrides }}>
      {children}
    </IconContext.Provider>
  );
}

/**
 * Sets the size, colour and weight of every Phosphor icon below it.
 * Pass your own `defaults` object.
 */
export function PhosphorIconDefaults({
  children,
  defaults,
}: {
  children: ReactNode;
  defaults: PhosphorDefaults;
}) {
  return <IconContext.Provider value={defaults}>{children}</IconContext.Provider>;
}

/**
 * Subtree-scoped overrides that *merge* with the inherited Phosphor context
 * instead of replacing it. Use this when one region of the UI should opt out
 * of the defaults set above it (e.g. logos and footer chrome staying on
 * `weight: 'regular'` while the rest of the app uses another weight).
 *
 * Unlike `IconContext.Provider`, which replaces the entire context value,
 * this wrapper preserves the parent's size/color/weight and only changes
 * the fields you pass in `overrides`.
 */
export function PhosphorIconScope({
  children,
  overrides,
}: {
  children: ReactNode;
  overrides: PhosphorDefaults;
}) {
  const inherited = useContext(IconContext);
  return (
    <IconContext.Provider value={{ ...inherited, ...overrides }}>{children}</IconContext.Provider>
  );
}
