import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { DialogOverlay } from '../dialog';
import { Dialog, DialogContent, DialogTitle } from '../dialog';

function overlayIn(container: ParentNode): Element | null {
  return container.querySelector('[data-slot="dialog-overlay"]');
}

// Why: a dialog that previews the page behind it (a theme picker) must be able to dim that page
// less, or not at all, without reaching into the dialog's markup from app CSS.
describe('DialogContent overlay', () => {
  it('takes the props of DialogOverlay, or false', () => {
    expectTypeOf<ComponentProps<typeof DialogContent>['overlay']>().toEqualTypeOf<
      ComponentProps<typeof DialogOverlay> | false | undefined
    >();
  });

  it('dims the page by half when no overlay option is given', async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    await screen.findByRole('dialog', { name: 'Settings' });
    expect(overlayIn(document.body)?.className).toContain('bg-black/50');
  });

  it('lets the caller replace the overlay colour', async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent overlay={{ className: 'bg-black/10' }}>
          <DialogTitle>Themes</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    await screen.findByRole('dialog', { name: 'Themes' });
    const className = overlayIn(document.body)?.className ?? '';
    expect(className).toContain('bg-black/10');
    expect(className).not.toContain('bg-black/50');
    expect(className).toContain('fixed inset-0');
  });

  it('renders no overlay when overlay is false', async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent overlay={false}>
          <DialogTitle>Preview</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    await screen.findByRole('dialog', { name: 'Preview' });
    expect(overlayIn(document.body)).toBeNull();
  });
});

// Why: a phone user closes a dialog with a thumb, and a 16 px target is easy to miss (Fitts's law). On phones the
// Close button stands 44 px square; a negative margin takes its padding back, so the icon stays where it was.
describe('DialogContent close button', () => {
  it('is 44 px square on phones, around the same 16 px icon in the same place', async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const close = await screen.findByRole('button', { name: 'Close' });
    expect(close.className).toContain('top-4 right-4');
    expect(close.className).toContain('max-md:p-3.5');
    expect(close.className).toContain('max-md:-m-3.5');
  });
});
