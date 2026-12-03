import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  useDebouncedCallback,
  useDebouncedState,
  useDebouncedValue,
} from '../hooks/debounce';
import { deleteFromStorage, useLocalStorage, writeStorage } from '../hooks/local-storage';
import { usePagination } from '../hooks/pagination';
import { useTimeout } from '../hooks/timeout';
import { useToggle, useToggleState } from '../hooks/toggle';

describe('useDebouncedValue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the old value until the delay has passed, then takes the latest one', () => {
    // Why: a search box must not fire on every keystroke, only after typing pauses.
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 200), {
      initialProps: { value: 'a' },
    });
    rerender({ value: 'ab' });
    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(result.current[0]).toBe('a');
    rerender({ value: 'abc' });
    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(result.current[0]).toBe('a');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current[0]).toBe('abc');
  });

  it('cancel drops the pending change', () => {
    // Why: callers cancel when the user leaves the field, so a stale value must not land later.
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 100), {
      initialProps: { value: 1 },
    });
    rerender({ value: 2 });
    act(() => {
      result.current[1]();
      vi.advanceTimersByTime(500);
    });
    expect(result.current[0]).toBe(1);
  });

  it('leading applies the first change at once', () => {
    // Why: leading mode gives instant feedback for the first change, then waits.
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 100, { leading: true }),
      { initialProps: { value: 1 } },
    );
    rerender({ value: 2 });
    expect(result.current[0]).toBe(2);
  });
});

describe('useDebouncedCallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once after the pause with the last arguments', () => {
    // Why: rapid calls must collapse into one call with the newest data.
    const calls: number[] = [];
    const { result } = renderHook(() => useDebouncedCallback((n: number) => calls.push(n), 50));
    act(() => {
      result.current(1);
      result.current(2);
      vi.advanceTimersByTime(49);
    });
    expect(calls).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(calls).toEqual([2]);
  });

  it('flush runs the pending call now and cancel drops it', () => {
    // Why: flush saves on blur; cancel stops a call that no longer applies.
    const calls: string[] = [];
    const { result } = renderHook(() => useDebouncedCallback((s: string) => calls.push(s), 50));
    act(() => {
      result.current('a');
      result.current.flush();
    });
    expect(calls).toEqual(['a']);
    act(() => {
      result.current('b');
      result.current.cancel();
      vi.advanceTimersByTime(100);
    });
    expect(calls).toEqual(['a']);
  });

  it('drops the pending call on unmount, but flushes it with flushOnUnmount', () => {
    // Why: a pending call must not run after unmount unless the caller asked to save it.
    const dropped: number[] = [];
    const kept: number[] = [];
    const a = renderHook(() => useDebouncedCallback((n: number) => dropped.push(n), 50));
    const b = renderHook(() =>
      useDebouncedCallback((n: number) => kept.push(n), { delay: 50, flushOnUnmount: true }),
    );
    act(() => {
      a.result.current(1);
      b.result.current(1);
    });
    a.unmount();
    b.unmount();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(dropped).toEqual([]);
    expect(kept).toEqual([1]);
  });

  it('calls the newest callback, not the one from the first render', () => {
    // Why: a stale closure would send old state.
    const seen: string[] = [];
    const { result, rerender } = renderHook(
      ({ tag }) => useDebouncedCallback(() => seen.push(tag), 50),
      { initialProps: { tag: 'old' } },
    );
    act(() => {
      result.current();
    });
    rerender({ tag: 'new' });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(seen).toEqual(['new']);
  });
});

describe('useDebouncedState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lands the new value only after the delay', () => {
    // Why: same promise as useDebouncedValue but for values set from code.
    const { result } = renderHook(() => useDebouncedState('x', 100));
    act(() => {
      result.current[1]('y');
      vi.advanceTimersByTime(99);
    });
    expect(result.current[0]).toBe('x');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current[0]).toBe('y');
  });
});

describe('useTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires after the delay, not before', () => {
    // Why: the whole point is a delayed call.
    let fired = 0;
    renderHook(() => useTimeout(() => (fired += 1), 100));
    act(() => {
      vi.advanceTimersByTime(99);
    });
    expect(fired).toBe(0);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(fired).toBe(1);
  });

  it('does not fire after unmount', () => {
    // Why: a late call into an unmounted component is a bug.
    let fired = 0;
    const { unmount } = renderHook(() => useTimeout(() => (fired += 1), 100));
    unmount();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(fired).toBe(0);
  });

  it('a null delay pauses it, and a real delay starts it', () => {
    // Why: callers pause timers (a toast on hover) by passing null.
    let fired = 0;
    const { rerender } = renderHook(
      ({ delay }: { delay: number | null }) => useTimeout(() => (fired += 1), delay),
      { initialProps: { delay: null as number | null } },
    );
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(fired).toBe(0);
    rerender({ delay: 100 });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(fired).toBe(1);
  });

  it('runs the newest callback', () => {
    // Why: a stale closure would use old state.
    const seen: string[] = [];
    const { rerender } = renderHook(({ tag }) => useTimeout(() => seen.push(tag), 100), {
      initialProps: { tag: 'old' },
    });
    rerender({ tag: 'new' });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(seen).toEqual(['new']);
  });
});

describe('useToggle', () => {
  it('flips a boolean and accepts an explicit value', () => {
    // Why: the common on/off switch must flip and also be settable.
    const { result } = renderHook(() => useToggle());
    expect(result.current[0]).toBe(false);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
  });

  it('cycles through a list and can jump to a value or use an updater', () => {
    // Why: tabs and view modes cycle through more than two values.
    const { result } = renderHook(() => useToggle(['a', 'b', 'c']));
    act(() => result.current[1]());
    expect(result.current[0]).toBe('b');
    act(() => result.current[1]('a'));
    expect(result.current[0]).toBe('a');
    act(() => result.current[1]((current) => (current === 'a' ? 'c' : 'a')));
    expect(result.current[0]).toBe('c');
    act(() => result.current[1]());
    expect(result.current[0]).toBe('a');
  });

  it('useToggleState is the same hook', () => {
    // Why: both names are public and must not drift.
    expect(useToggleState).toBe(useToggle);
  });
});

describe('useLocalStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns the default when nothing is stored, and null with no default', () => {
    // Why: first visit must show the default, not crash.
    expect(renderHook(() => useLocalStorage('k1', 'dflt')).result.current[0]).toBe('dflt');
    expect(renderHook(() => useLocalStorage<string>('k1')).result.current[0]).toBeNull();
  });

  it('writes JSON and updates a second component in the same tab', () => {
    // Why: two components showing one setting must stay in step without a reload.
    const a = renderHook(() => useLocalStorage('theme', { dark: false }));
    const b = renderHook(() => useLocalStorage('theme', { dark: false }));
    act(() => a.result.current[1]({ dark: true }));
    expect(a.result.current[0]).toEqual({ dark: true });
    expect(b.result.current[0]).toEqual({ dark: true });
    expect(localStorage.getItem('theme')).toBe('{"dark":true}');
  });

  it('survives a reload: a fresh render reads the stored value', () => {
    // Why: the point of local storage is that the value outlives the page.
    const first = renderHook(() => useLocalStorage('count', 0));
    act(() => first.result.current[1](7));
    first.unmount();
    const second = renderHook(() => useLocalStorage('count', 0));
    expect(second.result.current[0]).toBe(7);
  });

  it('reacts to the storage event from another tab', () => {
    // Why: a change made in another tab must show up here.
    const { result } = renderHook(() => useLocalStorage('tab', 'one'));
    act(() => {
      localStorage.setItem('tab', JSON.stringify('two'));
      window.dispatchEvent(new StorageEvent('storage', { key: 'tab' }));
    });
    expect(result.current[0]).toBe('two');
  });

  it('delete resets to the default, in every component', () => {
    // Why: removing a setting must bring back the default everywhere.
    const a = renderHook(() => useLocalStorage('del', 'dflt'));
    const b = renderHook(() => useLocalStorage('del', 'dflt'));
    act(() => a.result.current[1]('set'));
    act(() => b.result.current[2]());
    expect(a.result.current[0]).toBe('dflt');
    expect(b.result.current[0]).toBe('dflt');
    expect(localStorage.getItem('del')).toBeNull();
  });

  it('writeStorage and deleteFromStorage update mounted hooks from outside React', () => {
    // Why: non-React code (a login handler) must be able to change a setting.
    const { result } = renderHook(() => useLocalStorage('ext', 1));
    act(() => writeStorage('ext', 5));
    expect(result.current[0]).toBe(5);
    act(() => deleteFromStorage('ext'));
    expect(result.current[0]).toBe(1);
  });

  it('falls back to the default when the stored text is not JSON', () => {
    // Why: a hand-edited or old value must not crash the page.
    localStorage.setItem('bad', '{oops');
    expect(renderHook(() => useLocalStorage('bad', 'safe')).result.current[0]).toBe('safe');
  });

  it('does not change other keys', () => {
    // Why: a write to one key must not leak into another.
    const other = renderHook(() => useLocalStorage('other', 'o'));
    act(() => writeStorage('mine', 'm'));
    expect(other.result.current[0]).toBe('o');
  });
});

describe('usePagination', () => {
  const rangeFor = (total: number, active: number, extra: { siblings?: number; boundaries?: number } = {}) =>
    renderHook(() => usePagination({ total, initialPage: active, ...extra })).result.current.range;

  it('shows every page when they all fit', () => {
    // Why: no ellipsis for a short list.
    expect(rangeFor(5, 1)).toEqual([1, 2, 3, 4, 5]);
    expect(rangeFor(7, 4)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('puts an ellipsis only on the right near the start', () => {
    // Why: the first pages stay reachable and the end is hinted.
    expect(rangeFor(20, 1)).toEqual([1, 2, 3, 4, 5, 'dots', 20]);
  });

  it('puts an ellipsis only on the left near the end', () => {
    // Why: the last pages stay reachable and the start is hinted.
    expect(rangeFor(20, 20)).toEqual([1, 'dots', 16, 17, 18, 19, 20]);
  });

  it('puts an ellipsis on both sides in the middle', () => {
    // Why: the current page and its neighbours stay visible.
    expect(rangeFor(20, 10)).toEqual([1, 'dots', 9, 10, 11, 'dots', 20]);
  });

  it('honours siblings and boundaries', () => {
    // Why: callers tune how much context shows.
    expect(rangeFor(30, 15, { siblings: 2, boundaries: 2 })).toEqual([
      1, 2, 'dots', 13, 14, 15, 16, 17, 'dots', 29, 30,
    ]);
  });

  it('moves with next, previous, first, last and never leaves 1..total', () => {
    // Why: buttons must not run past the ends.
    const { result } = renderHook(() => usePagination({ total: 3 }));
    expect(result.current.active).toBe(1);
    act(() => result.current.previous());
    expect(result.current.active).toBe(1);
    act(() => result.current.next());
    act(() => result.current.next());
    act(() => result.current.next());
    expect(result.current.active).toBe(3);
    act(() => result.current.first());
    expect(result.current.active).toBe(1);
    act(() => result.current.last());
    expect(result.current.active).toBe(3);
    act(() => result.current.setPage(99));
    expect(result.current.active).toBe(3);
  });

  it('calls onChange, and in controlled mode leaves the page to the parent', () => {
    // Why: a controlled list owns its page; the hook only reports requests.
    const seen: number[] = [];
    const { result } = renderHook(() =>
      usePagination({ total: 10, page: 4, onChange: (p) => seen.push(p) }),
    );
    act(() => result.current.next());
    expect(seen).toEqual([5]);
    expect(result.current.active).toBe(4);
  });

  it('returns an empty range for zero pages', () => {
    // Why: an empty result list must not show page 1.
    expect(rangeFor(0, 1)).toEqual([]);
  });
});
