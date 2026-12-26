import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '../sheet';

function Page({ withInner = false, outerOpen }: { withInner?: boolean; outerOpen?: boolean }) {
  const [innerOpen, setInnerOpen] = useState(false);
  return (
    <>
      <nav>
        <a href="#today">Today</a>
      </nav>
      <Sheet {...(outerOpen === undefined ? {} : { open: outerOpen })}>
        <SheetTrigger>Explain</SheetTrigger>
        <SheetContent>
          <SheetTitle>Explanation</SheetTitle>
          <button type="button">Share</button>
          {withInner && (
            <Sheet open={innerOpen} onOpenChange={setInnerOpen}>
              <SheetTrigger>Share card</SheetTrigger>
              <SheetContent>
                <SheetTitle>Share card</SheetTitle>
                <SheetClose>Done</SheetClose>
              </SheetContent>
            </Sheet>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

// Why: a keyboard or screen-reader reader in a sheet must never land on the dimmed page behind it
// (EverSeek blind review: 13 to 17 of 20 Tabs escaped). The page is `inert` while the sheet is open,
// is freed when it closes, and focus goes back to the button that opened it.
describe('Sheet holds the reader', () => {
  it('makes the page behind inert and marks the sheet modal while it is open', async () => {
    const user = userEvent.setup();
    const { container } = render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Explain' }));

    const dialog = await screen.findByRole('dialog', { name: 'Explanation' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(container.hasAttribute('inert')).toBe(true);

    for (let step = 0; step < 6; step += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it('frees the page and returns focus to the opener on Escape', async () => {
    const user = userEvent.setup();
    const { container } = render(<Page />);
    const opener = screen.getByRole('button', { name: 'Explain' });
    await user.click(opener);
    await screen.findByRole('dialog', { name: 'Explanation' });

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(container.hasAttribute('inert')).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('keeps the page inert while a sheet opened from a sheet closes', async () => {
    const user = userEvent.setup();
    const { container } = render(<Page withInner />);
    await user.click(screen.getByRole('button', { name: 'Explain' }));
    const outer = await screen.findByRole('dialog', { name: 'Explanation' });
    await user.click(screen.getByRole('button', { name: 'Share card' }));
    await screen.findByRole('dialog', { name: 'Share card' });

    await user.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Share card' })).toBeNull());
    expect(container.hasAttribute('inert')).toBe(true);
    expect(outer.closest('[inert]')).toBeNull();
  });

  // Why: with a sheet opened from a sheet, the reader is in the inner one. Tab and a screen reader
  // must not wander back into the explanation underneath, and closing either sheet frees exactly
  // what it held.
  it('makes the parent sheet inert while a sheet opened from it is open, and frees it on close', async () => {
    const user = userEvent.setup();
    const { container } = render(<Page withInner />);
    await user.click(screen.getByRole('button', { name: 'Explain' }));
    await screen.findByRole('dialog', { name: 'Explanation' });
    const share = screen.getByRole('button', { name: 'Share' });
    await user.click(screen.getByRole('button', { name: 'Share card' }));
    const inner = await screen.findByRole('dialog', { name: 'Share card' });

    expect(share.closest('[inert]')).not.toBeNull();
    expect(inner.closest('[inert]')).toBeNull();
    for (let step = 0; step < 4; step += 1) {
      await user.tab();
      expect(inner.contains(document.activeElement)).toBe(true);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Share card' })).toBeNull());
    expect(share.closest('[inert]')).toBeNull();
    expect(container.hasAttribute('inert')).toBe(true);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.querySelector('[inert]')).toBeNull();
  });

  it('frees the page and the parent sheet when the parent closes with the inner sheet still open', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page withInner outerOpen />);
    await screen.findByRole('dialog', { name: 'Explanation' });
    await user.click(screen.getByRole('button', { name: 'Share card' }));
    await screen.findByRole('dialog', { name: 'Share card' });
    expect(screen.getByRole('button', { name: 'Share', hidden: true }).closest('[inert]')).not.toBeNull();

    rerender(<Page withInner outerOpen={false} />);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.querySelector('[inert]')).toBeNull();
  });

  it('leaves a non-modal sheet beside a usable page', async () => {
    render(
      <Sheet defaultOpen modal={false}>
        <SheetContent>
          <SheetTitle>Filters</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Filters' });
    expect(dialog.hasAttribute('aria-modal')).toBe(false);
    expect(document.querySelector('[inert]')).toBeNull();
  });
});

// Why: a phone user closes a sheet with a thumb, and a 16 px target is easy to miss (Fitts's law). On phones the
// Close button stands 44 px square; a negative margin takes its padding back, so the icon stays where it was.
describe('SheetContent close button', () => {
  it('is 44 px square on phones, around the same 16 px icon in the same place', async () => {
    render(
      <Sheet defaultOpen>
        <SheetContent>
          <SheetTitle>Filters</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const close = await screen.findByRole('button', { name: 'Close' });
    expect(close.className).toContain('top-4 right-4');
    expect(close.className).toContain('max-md:p-3.5');
    expect(close.className).toContain('max-md:-m-3.5');
  });
});
