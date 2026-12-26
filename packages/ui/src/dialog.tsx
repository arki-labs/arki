/** Dialog: a modal window. */
'use client';

import * as React from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';

import { XIcon } from '@arki/icons/phosphor';

import type { AsChildProp } from './as-child.js';
import { withAsChild } from './as-child.js';
import { cn } from './cn.js';

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ asChild, children, ...props }: DialogPrimitive.Trigger.Props & AsChildProp) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} {...withAsChild({ asChild, children })} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal {...props} />;
}

function DialogClose({ asChild, children, ...props }: DialogPrimitive.Close.Props & AsChildProp) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} {...withAsChild({ asChild, children })} />;
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 isolate z-50 bg-black/50 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The dialog window, rendered in a portal above a dimming overlay.
 *
 * `overlay` controls that overlay: props for it (merged over the default `bg-black/50`), or
 * `false` to render none, e.g. a picker that previews the page behind it.
 *
 * @example
 * <DialogContent overlay={{ className: 'bg-black/10' }}>…</DialogContent>
 */
function DialogContent({
  className,
  children,
  overlay = {},
  ...props
}: DialogPrimitive.Popup.Props & {
  overlay?: React.ComponentProps<typeof DialogOverlay> | false;
}) {
  return (
    <DialogPortal>
      {overlay === false ? null : <DialogOverlay {...overlay} />}
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          'bg-background fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border p-6 shadow-lg transition duration-200 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 sm:max-w-lg',
          className,
        )}
        {...props}
      >
        {children}
        {/* On phones a 44 px tap area around the 16 px icon; the negative margin keeps the icon where it was. */}
        <DialogPrimitive.Close className="ring-offset-background data-open:bg-accent data-open:text-muted-foreground absolute top-4 right-4 rounded-xs max-md:-m-3.5 max-md:p-3.5 opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4">
          <XIcon weight="regular" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-2 text-center sm:text-left', className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-lg leading-none font-semibold tracking-tight', className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
