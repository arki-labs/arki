/** Resizable: panels the user can drag to resize. */
'use client';

import type { LayoutStorage } from 'react-resizable-panels';
import * as React from 'react';
import * as ResizablePrimitive from 'react-resizable-panels';

import { DotsSixVerticalIcon } from '@arki/icons/phosphor';

import { cn } from './cn.js';

type GroupProps = React.ComponentProps<typeof ResizablePrimitive.Group>;
type PanelProps = React.ComponentProps<typeof ResizablePrimitive.Panel>;

/** localStorage, read only when the library asks: absent during SSR; a throw from blocked storage is caught by the library. */
const browserStorage: LayoutStorage = {
  getItem: name => (typeof localStorage === 'undefined' ? null : localStorage.getItem(name)),
  setItem: (name, value) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(name, value);
  },
};

/** react-resizable-panels reads a bare number as pixels. A panel size in this file is a percentage, as it was before. */
function toPercent(size: number | string | undefined) {
  return typeof size === 'number' ? `${size}%` : size;
}

/** The group, saving its layout under `autoSaveId`. The library ignores a saved layout that does not fit the panels. */
function SavedLayoutGroup({
  autoSaveId,
  storage,
  ...props
}: GroupProps & { autoSaveId: string; storage: LayoutStorage }) {
  const saved = ResizablePrimitive.useDefaultLayout({ id: autoSaveId, storage });
  return (
    <ResizablePrimitive.Group
      defaultLayout={saved.defaultLayout}
      onLayoutChanged={saved.onLayoutChanged}
      {...props}
    />
  );
}

/**
 * A panel group. With `autoSaveId`, the layout is saved to `storage` (default localStorage) and
 * restored on mount; a saved layout that does not fit (wrong shape, or a different panel count) is
 * ignored and the default layout is used.
 */
function ResizablePanelGroup({
  direction,
  autoSaveId,
  storage = browserStorage,
  className,
  ...props
}: Omit<GroupProps, 'orientation'> & {
  direction: NonNullable<GroupProps['orientation']>;
  autoSaveId?: string;
  storage?: LayoutStorage;
}) {
  const groupProps = {
    'data-slot': 'resizable-panel-group',
    orientation: direction,
    className: cn('h-full w-full', className),
    ...props,
  };
  if (autoSaveId == null) return <ResizablePrimitive.Group {...groupProps} />;
  return <SavedLayoutGroup autoSaveId={autoSaveId} storage={storage} {...groupProps} />;
}

/** A panel. Numeric sizes are percentages of the group. */
function ResizablePanel({ defaultSize, minSize, maxSize, collapsedSize, ...props }: PanelProps) {
  return (
    <ResizablePrimitive.Panel
      data-slot="resizable-panel"
      defaultSize={toPercent(defaultSize)}
      minSize={toPercent(minSize)}
      maxSize={toPercent(maxSize)}
      collapsedSize={toPercent(collapsedSize)}
      {...props}
    />
  );
}

function ResizableHandle({
  withHandle,
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Separator> & {
  withHandle?: boolean;
}) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        'bg-border focus-visible:ring-ring relative flex w-px items-center justify-center after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:ring-offset-1 focus-visible:outline-hidden aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:-translate-y-1/2 aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:[&>div]:rotate-90',
        className,
      )}
      {...props}
    >
      {withHandle && (
        <div className="bg-border z-10 flex h-4 w-3 items-center justify-center rounded-xs border">
          <DotsSixVerticalIcon className="size-2.5" weight="regular" />
        </div>
      )}
    </ResizablePrimitive.Separator>
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
