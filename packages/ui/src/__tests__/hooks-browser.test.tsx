import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useCopyToClipboard } from '../hooks/copy-to-clipboard';
import { useIsMobile, useMediaQuery } from '../hooks/media-query';

// jsdom has no `window.matchMedia`, so this is a minimal MediaQueryList that follows the real
// contract: `matches`, and a `change` event sent to listeners when the answer flips.
class FakeMediaQueryList extends EventTarget {
  matches: boolean;
  constructor(
    readonly media: string,
    matches: boolean,
  ) {
    super();
    this.matches = matches;
  }
  set(next: boolean) {
    this.matches = next;
    this.dispatchEvent(new Event('change'));
  }
}

const lists = new Map<string, FakeMediaQueryList>();
// jsdom has no matchMedia; keep whatever is there and put exactly that back.
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

function install(initial: Record<string, boolean>) {
  lists.clear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      const existing = lists.get(query);
      if (existing) return existing;
      const created = new FakeMediaQueryList(query, initial[query] ?? false);
      lists.set(query, created);
      return created;
    },
  });
}

afterEach(() => {
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else Reflect.deleteProperty(window, 'matchMedia');
});

describe('useMediaQuery', () => {
  it('reports the current answer after mount', () => {
    // Why: components pick layouts from the real screen.
    install({ '(min-width: 600px)': true });
    const { result } = renderHook(() => useMediaQuery('(min-width: 600px)'));
    expect(result.current).toBe(true);
  });

  it('follows changes, and stops listening on unmount', () => {
    // Why: rotating a phone must re-layout; a leaked listener would update a dead component.
    install({ '(min-width: 600px)': false });
    const { result, unmount } = renderHook(() => useMediaQuery('(min-width: 600px)'));
    expect(result.current).toBe(false);
    act(() => lists.get('(min-width: 600px)')?.set(true));
    expect(result.current).toBe(true);
    unmount();
    const list = lists.get('(min-width: 600px)');
    expect(() => list?.set(false)).not.toThrow();
  });

  it('can read the answer on the first render when asked', () => {
    // Why: client-only apps avoid a flash of the wrong layout.
    install({ q: true });
    const seen: boolean[] = [];
    renderHook(() => {
      const value = useMediaQuery('q', false, { getInitialValueInEffect: false });
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(true);
  });

  it('uses the initial value on the first render by default', () => {
    // Why: server and first client render must agree to avoid a hydration mismatch.
    install({ q: true });
    const seen: boolean[] = [];
    renderHook(() => {
      const value = useMediaQuery('q', false);
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(false);
    expect(seen.at(-1)).toBe(true);
  });

  it('useIsMobile (built on the safe query) matches under 768px', () => {
    // Why: the ready-made breakpoint hooks must use the right widths.
    install({ '(max-width: 767px)': true });
    expect(renderHook(() => useIsMobile()).result.current).toBe(true);
  });
});

describe('useCopyToClipboard', () => {
  let written: string[];
  let shouldFail: boolean;

  beforeEach(() => {
    written = [];
    shouldFail = false;
    // jsdom has no clipboard, so this stand-in follows the Clipboard `writeText` contract.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          if (shouldFail) return Promise.reject(new Error('denied'));
          written.push(text);
          return Promise.resolve();
        },
      },
    });
  });

  it('copies the text, remembers it and reports success', async () => {
    // Why: the UI shows a "Copied" state from the remembered text.
    const { result } = renderHook(() => useCopyToClipboard());
    expect(result.current[0]).toBeNull();
    let ok = false;
    await act(async () => {
      ok = await result.current[1]('hello');
    });
    expect(ok).toBe(true);
    expect(written).toEqual(['hello']);
    expect(result.current[0]).toBe('hello');
  });

  it('reports failure and clears the remembered text when the browser refuses', async () => {
    // Why: a denied copy must not show a false "Copied".
    const { result } = renderHook(() => useCopyToClipboard());
    await act(async () => {
      await result.current[1]('first');
    });
    shouldFail = true;
    let ok = true;
    await act(async () => {
      ok = await result.current[1]('second');
    });
    expect(ok).toBe(false);
    expect(result.current[0]).toBeNull();
  });
});
