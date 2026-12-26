/** Sheet: a panel that slides in from a screen edge. */
'use client';

import * as React from 'react';
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog';

import { XIcon } from '@arki/icons/phosphor';

import { withAsChild } from './as-child.js';
import type { AsChildProp } from './as-child.js';
import { cn } from './cn.js';

/** Whether the sheet is open and modal; `SheetContent` makes the page behind it inert only then. */
const SheetModalContext = React.createContext<{ open: boolean; modal: boolean }>({ open: false, modal: false });

function Sheet({ open, defaultOpen = false, onOpenChange, modal = true, ...props }: SheetPrimitive.Root.Props) {
  // Base UI keeps the open state private; mirror it for the uncontrolled case.
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const handleOpenChange = React.useCallback(
    (next: boolean, details: SheetPrimitive.Root.ChangeEventDetails) => {
      onOpenChange?.(next, details);
      if (!details.isCanceled) setUncontrolledOpen(next);
    },
    [onOpenChange],
  );
  const modalState = React.useMemo(
    () => ({ open: open ?? uncontrolledOpen, modal: modal === true }),
    [modal, open, uncontrolledOpen],
  );
  return (
    <SheetModalContext value={modalState}>
      <SheetPrimitive.Root
        data-slot="sheet"
        open={open}
        defaultOpen={defaultOpen}
        modal={modal}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </SheetModalContext>
  );
}

/** How many open sheets hold each element inert, so closing one never frees the page under another. */
const inertHolds = new WeakMap<Element, number>();

function holdInert(element: Element): boolean {
  const holds = inertHolds.get(element) ?? 0;
  // A live region (the toast list) must keep speaking; an element the page made inert stays the page's.
  if (holds === 0 && (element.hasAttribute('aria-live') || element.hasAttribute('inert'))) return false;
  inertHolds.set(element, holds + 1);
  element.setAttribute('inert', '');
  return true;
}

function releaseInert(element: Element) {
  const holds = (inertHolds.get(element) ?? 1) - 1;
  if (holds > 0) {
    inertHolds.set(element, holds);
    return;
  }
  inertHolds.delete(element);
  element.removeAttribute('inert');
}

/**
 * Makes everything outside the sheet `inert` while a modal sheet is open: Tab, a screen reader's
 * virtual cursor and the pointer cannot reach the page behind it. Base UI's focus guards and
 * `aria-hidden` do the same job; `inert` holds even where they slip.
 * From the sheet's own portal up to `<body>`, every sibling on the way is held: the page, and for
 * a sheet opened from inside another sheet (its portal nests in the parent's), the parent sheet's
 * content too. The sheet's own portal (its backdrop and focus guards) and the path to it stay live.
 * A layout effect, so the page is freed before Base UI returns focus to the opener.
 */
function useInertOutside(popup: HTMLElement | null, active: boolean) {
  React.useLayoutEffect(() => {
    if (!active || popup == null) return;
    const body = popup.ownerDocument.body;
    const held: Element[] = [];
    // The sheet's own portal; a popup placed straight in `<body>` is its own.
    let inside: Element | null = popup.parentElement === body ? popup : popup.parentElement;
    while (inside != null && inside !== body && inside.parentElement != null) {
      const keep = inside;
      held.push(...[...inside.parentElement.children].filter((element) => element !== keep && holdInert(element)));
      inside = inside.parentElement;
    }
    return () => {
      for (const element of held) releaseInert(element);
    };
  }, [active, popup]);
}

function SheetTrigger({
  asChild,
  children,
  ...props
}: SheetPrimitive.Trigger.Props & AsChildProp) {
  return (
    <SheetPrimitive.Trigger
      data-slot="sheet-trigger"
      {...props}
      {...withAsChild({ asChild, children })}
    />
  );
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-black/50 transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

function SheetContent({
  className,
  children,
  side = 'right',
  ref,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  const { open, modal } = React.useContext(SheetModalContext);
  const [popup, setPopup] = React.useState<HTMLDivElement | null>(null);
  useInertOutside(popup, open && modal);
  const popupRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      setPopup(node);
      if (typeof ref === 'function') ref(node);
      else if (ref != null) ref.current = node;
    },
    [ref],
  );
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Popup
        ref={popupRef}
        aria-modal={modal || undefined}
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          'bg-background fixed z-50 flex flex-col gap-4 shadow-lg outline-none transition duration-200 ease-in-out data-starting-style:opacity-0 data-ending-style:opacity-0',
          side === 'right' &&
            'inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm data-starting-style:translate-x-[2.5rem] data-ending-style:translate-x-[2.5rem]',
          side === 'left' &&
            'inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm data-starting-style:-translate-x-[2.5rem] data-ending-style:-translate-x-[2.5rem]',
          side === 'top' &&
            'inset-x-0 top-0 h-auto border-b data-starting-style:-translate-y-[2.5rem] data-ending-style:-translate-y-[2.5rem]',
          side === 'bottom' &&
            'inset-x-0 bottom-0 h-auto border-t data-starting-style:translate-y-[2.5rem] data-ending-style:translate-y-[2.5rem]',
          className,
        )}
        {...props}
      >
        {children}
        {/* On phones a 44 px tap area around the 16 px icon; the negative margin keeps the icon where it was. */}
        <SheetPrimitive.Close className="ring-offset-background data-open:bg-secondary absolute top-4 right-4 rounded-xs max-md:-m-3.5 max-md:p-3.5 opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none">
          <XIcon className="size-4" weight="regular" />
          <span className="sr-only">Close</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Popup>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-header" className={cn('flex flex-col gap-1.5 p-4', className)} {...props} />;
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-footer" className={cn('mt-auto flex flex-col gap-2 p-4', className)} {...props} />;
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn('text-foreground font-semibold tracking-tight', className)}
      {...props}
    />
  );
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  );
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger };
