import { render, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { UI_ERROR_CODES, UiError } from '../errors';
import { SidebarProvider, useSidebar } from '../sidebar';
import { Timeline, TimelineItem } from '../timeline';

describe('UiError codes', () => {
  it('throws ARKI_UI_E001 with a remediation when useSidebar runs outside SidebarProvider', () => {
    // WHY: agents fix errors by code; a plain Error gave them only the message.
    const quiet = vi.spyOn(console, 'error').mockReturnValue();
    const outside = () => renderHook(() => useSidebar());
    expect(outside).toThrow(UiError);
    expect(outside).toThrow(
      expect.objectContaining({ code: UI_ERROR_CODES.missingParent, remediation: expect.stringContaining('parent') }),
    );
    expect(outside).toThrow('useSidebar must be used within a SidebarProvider.');
    quiet.mockRestore();
    expect(renderHook(() => useSidebar(), { wrapper: SidebarProvider }).result.current.open).toBe(true);
  });

  it('throws ARKI_UI_E001 when a TimelineItem renders outside a Timeline', () => {
    const quiet = vi.spyOn(console, 'error').mockReturnValue();
    expect(() => render(<TimelineItem />)).toThrow(expect.objectContaining({ code: 'ARKI_UI_E001' }));
    quiet.mockRestore();
    expect(() => render(<Timeline><TimelineItem /></Timeline>)).not.toThrow();
  });
});
